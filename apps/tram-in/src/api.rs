use std::time::Duration;

use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use reqwest::{Client, Method, Response, StatusCode, redirect::Policy};
use serde::{Deserialize, Deserializer, Serialize, de::DeserializeOwned};
use serde_json::{Value, json};

use crate::{
    VERSION,
    config::{Config, clean_server},
    journal::cut,
    platform,
    update::Release,
};

/// Một phiếu máy chủ giao: lệnh ESC/POS đã dựng sẵn và máy in cần gửi tới.
#[derive(Clone, Debug, Deserialize)]
pub struct Ticket {
    pub key: String,
    #[serde(default)]
    pub title: String,
    pub printer: Printer,
    #[serde(deserialize_with = "from_base64")]
    pub data: Vec<u8>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct Printer {
    pub id: String,
    pub name: String,
    /// Tên máy in trong Windows hoặc trong máy Mac; không có thì là máy in mạng ở `host`:`port`.
    pub windows: Option<String>,
    pub host: String,
    pub port: u16,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Device {
    pub kind: &'static str, // lan, hoặc windows: đã cài trong Windows hay trong máy Mac
    pub name: String,
    pub host: String,
    pub port: u16,
    pub detail: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct PollReply {
    pub tickets: Vec<Ticket>,
    pub scan: bool,
    pub agent: String,
    pub branch: String,
    pub release: Option<Release>,
}

fn from_base64<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<u8>, D::Error> {
    let s = String::deserialize(d)?;
    BASE64.decode(s).map_err(serde::de::Error::custom)
}

#[derive(Debug)]
pub struct ApiError {
    pub code: String,
    pub message: String,
}

impl ApiError {
    /// Trạm đã bị gỡ trên trang Quản lý.
    pub fn revoked(&self) -> bool {
        self.code == "AGENT_REVOKED"
    }
}

impl From<String> for ApiError {
    fn from(message: String) -> Self {
        Self {
            code: String::new(),
            message,
        }
    }
}

const MAX_REPLY: usize = 64 << 20;
const MAX_ERROR: usize = 64 << 10;
const BAD_REPLY: &str = "Máy chủ trả lời không đúng. Kiểm tra lại địa chỉ của quán.";

/// Đường gọi về máy chủ của quán.
pub struct Http(Client);

impl Http {
    pub fn new() -> reqwest::Result<Self> {
        Client::builder()
            .user_agent(format!("TramIn/{VERSION}"))
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(40))
            .tcp_keepalive(Duration::from_secs(15))
            .pool_max_idle_per_host(4)
            .pool_idle_timeout(Duration::from_secs(60))
            // Địa chỉ của quán không chuyển hướng. Bị chuyển hướng là sai địa chỉ hoặc wifi bắt đăng nhập.
            .redirect(Policy::none())
            .build()
            .map(Self)
    }

    /// Gọi máy chủ, trả về câu trả lời khi thành công. `limit` tính cả lúc đọc phần nội dung.
    pub async fn send(
        &self,
        cfg: &Config,
        method: Method,
        path: &str,
        body: Option<&Value>,
        limit: Duration,
    ) -> Result<Response, ApiError> {
        let mut req = self
            .0
            .request(method, format!("{}{path}", cfg.server))
            .timeout(limit)
            .header("Content-Type", "application/json");
        if !cfg.key.is_empty() {
            req = req.header("Authorization", format!("TramIn {}", cfg.key));
        }
        if let Some(body) = body {
            req = req.body(body.to_string());
        }
        let res = match req.send().await {
            Ok(res) => res,
            Err(e) => return Err(friendly(e).await),
        };
        let status = res.status();
        if status == StatusCode::OK {
            return Ok(res);
        }
        #[derive(Default, Deserialize)]
        #[serde(default)]
        struct Detail {
            code: String,
            message: String,
        }
        #[derive(Deserialize)]
        struct Reply {
            error: Detail,
        }
        let detail = read_all(res, MAX_ERROR)
            .await
            .ok()
            .and_then(|raw| serde_json::from_slice::<Reply>(&raw).ok())
            .map(|r| r.error)
            .unwrap_or_default();
        Err(ApiError {
            code: detail.code,
            message: if detail.message.is_empty() {
                format!(
                    "Máy chủ trả lời mã {}. Kiểm tra lại địa chỉ của quán.",
                    status.as_u16()
                )
            } else {
                detail.message
            },
        })
    }

    pub async fn post<T: DeserializeOwned>(
        &self,
        cfg: &Config,
        path: &str,
        body: &Value,
        limit: Duration,
    ) -> Result<T, ApiError> {
        let res = self
            .send(cfg, Method::POST, path, Some(body), limit)
            .await?;
        let raw = read_all(res, MAX_REPLY).await?;
        serde_json::from_slice(&raw).map_err(|_| BAD_REPLY.to_owned().into())
    }

    /// Đổi mã ghép dùng một lần lấy khóa riêng của trạm.
    pub async fn pair(&self, server: &str, code: &str, computer: &str) -> Result<Config, ApiError> {
        #[derive(Deserialize)]
        struct Reply {
            key: String,
            agent: String,
            branch: String,
        }
        let server = clean_server(server)?;
        let target = Config {
            server,
            ..Config::default()
        };
        let body = json!({
            "code": code,
            "computer": cut(computer, 100),
            "version": VERSION,
            "platform": platform::NAME,
        });
        let r: Reply = self
            .post(&target, "/api/tram-in/ghep", &body, Duration::from_secs(20))
            .await?;
        if r.key.is_empty() {
            return Err(BAD_REPLY.to_owned().into());
        }
        Ok(Config {
            key: r.key,
            agent: r.agent,
            branch: r.branch,
            ..target
        })
    }
}

async fn read_all(mut res: Response, limit: usize) -> Result<Vec<u8>, ApiError> {
    let mut out = Vec::new();
    loop {
        match res.chunk().await {
            Ok(Some(part)) if out.len() + part.len() <= limit => out.extend_from_slice(&part),
            Ok(Some(_)) => return Err(BAD_REPLY.to_owned().into()),
            Ok(None) => return Ok(out),
            Err(e) => return Err(friendly(e).await),
        }
    }
}

/// Đổi lỗi mạng sang câu người đứng quầy hiểu được, giữ lỗi gốc cho nhật ký.
pub async fn friendly(e: reqwest::Error) -> ApiError {
    let text = if e.is_connect() && !resolves(e.url()).await {
        "Không tìm thấy địa chỉ của quán. Kiểm tra internet và địa chỉ đã nhập"
    } else if e.is_timeout() {
        "Máy chủ của quán không trả lời. Kiểm tra internet"
    } else {
        "Không gọi được máy chủ của quán"
    };
    let mut cause: &dyn std::error::Error = &e;
    while let Some(next) = cause.source() {
        cause = next;
    }
    format!("{text} ({cause})").into()
}

async fn resolves(url: Option<&reqwest::Url>) -> bool {
    let Some((host, port)) = url.and_then(|u| Some((u.host_str()?, u.port_or_known_default()?)))
    else {
        return true;
    };
    let host = host.trim_matches(['[', ']']);
    match tokio::time::timeout(
        Duration::from_secs(5),
        tokio::net::lookup_host((host, port)),
    )
    .await
    {
        Ok(found) => found.is_ok_and(|mut a| a.next().is_some()),
        Err(_) => false,
    }
}
