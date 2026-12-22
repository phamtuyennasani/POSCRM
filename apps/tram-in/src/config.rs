use std::{
    fs::{self, OpenOptions},
    io::{self, Write},
    net::IpAddr,
    path::{Path, PathBuf},
    sync::Mutex,
};

use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use reqwest::Url;
use serde::{Deserialize, Serialize};

use crate::{Failure, platform};

/// Thông tin ghép với máy chủ của quán.
#[derive(Clone, Default, Debug, PartialEq)]
pub struct Config {
    pub server: String,
    pub agent: String,
    pub branch: String,
    pub key: String,
}

/// Tệp trên đĩa giữ khóa đã mã hóa theo máy (Windows: DPAPI), chép tệp sang máy khác thì không dùng được.
#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct ConfigFile {
    server: String,
    #[serde(rename = "tram")]
    agent: String,
    #[serde(rename = "chiNhanh")]
    branch: String,
    #[serde(rename = "khoa")]
    sealed: String,
}

pub struct Store {
    path: PathBuf,
    config: Mutex<Config>,
}

impl Store {
    pub fn open(path: PathBuf) -> io::Result<Self> {
        let config = match fs::read(&path) {
            // Tệp hỏng hoặc chép từ máy khác: coi như chưa ghép, người dùng nhập mã mới.
            Ok(raw) => read_config(&raw).unwrap_or_default(),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Config::default(),
            Err(e) => return Err(e),
        };
        Ok(Self {
            path,
            config: Mutex::new(config),
        })
    }

    pub fn get(&self) -> Config {
        self.config.lock().unwrap().clone()
    }

    pub fn set(&self, c: Config) -> Result<(), Failure> {
        let mut config = self.config.lock().unwrap();
        let file = ConfigFile {
            server: c.server.clone(),
            agent: c.agent.clone(),
            branch: c.branch.clone(),
            sealed: if c.key.is_empty() {
                String::new()
            } else {
                BASE64.encode(platform::seal(c.key.as_bytes())?)
            },
        };
        write_file_atomic(&self.path, &serde_json::to_vec_pretty(&file)?)?;
        *config = c;
        Ok(())
    }
}

fn read_config(raw: &[u8]) -> Option<Config> {
    let f: ConfigFile = serde_json::from_slice(raw).ok()?;
    let sealed = BASE64.decode(f.sealed).ok().filter(|s| !s.is_empty())?;
    let key = String::from_utf8(platform::unseal(&sealed).ok()?).ok()?;
    Some(Config {
        server: f.server,
        agent: f.agent,
        branch: f.branch,
        key,
    })
}

/// Tùy chọn mở tệp chỉ chủ nhân đọc được. Trên Windows quyền do thư mục dữ liệu quyết định.
pub fn private_file() -> OpenOptions {
    #[allow(unused_mut)]
    let mut o = OpenOptions::new();
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut o, 0o600);
    o
}

/// Ghi ra tệp tạm rồi đổi tên, mất điện giữa chừng thì tệp cũ còn nguyên.
pub fn write_file_atomic(path: &Path, data: &[u8]) -> io::Result<()> {
    let tmp = with_suffix(path, ".tam");
    let write = || {
        let mut f = private_file()
            .create(true)
            .truncate(true)
            .write(true)
            .open(&tmp)?;
        f.write_all(data)?;
        f.sync_all()
    };
    write().inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })?;
    fs::rename(&tmp, path)
}

/// `TramIn.exe` + `.cu` → `TramIn.exe.cu`
pub fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut s = path.as_os_str().to_owned();
    s.push(suffix);
    s.into()
}

/// Nhận địa chỉ người dùng gõ ("tenquan.vn", "https://tenquan.vn/dang-nhap") và trả về phần gốc.
/// Ngoài mạng nội bộ thì bắt buộc HTTPS, vì khóa của trạm đi kèm mỗi lần gọi.
pub fn clean_server(input: &str) -> Result<String, String> {
    let s = input.trim();
    if s.is_empty() {
        return Err("Chưa nhập địa chỉ của quán".into());
    }
    let full = if s.contains("://") {
        s.to_owned()
    } else {
        format!("https://{s}")
    };
    let url = Url::parse(&full)
        .ok()
        .filter(|u| matches!(u.scheme(), "https" | "http"))
        .filter(|u| u.username().is_empty() && u.password().is_none());
    let Some((url, host)) = url
        .as_ref()
        .and_then(|u| Some((u, u.host_str().filter(|h| !h.is_empty())?)))
    else {
        return Err("Địa chỉ của quán chưa đúng, ví dụ tenquan.vn".into());
    };
    if url.scheme() == "http" && !local_host(host) {
        return Err("Địa chỉ trên internet phải bắt đầu bằng https://".into());
    }
    let port = url.port().map(|p| format!(":{p}")).unwrap_or_default();
    Ok(format!("{}://{host}{port}", url.scheme()))
}

fn local_host(host: &str) -> bool {
    if host == "localhost" {
        return true;
    }
    match host.trim_matches(['[', ']']).parse::<IpAddr>() {
        Ok(ip) => ip.is_loopback() || is_private(ip),
        Err(_) => false,
    }
}

/// Địa chỉ trong mạng nội bộ: 10.x, 172.16-31.x, 192.168.x, hoặc fc00::/7.
pub fn is_private(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => ip.is_private(),
        IpAddr::V6(ip) => ip.is_unique_local(),
    }
}
