use std::{convert::Infallible, sync::Arc, time::Duration};

use http_body_util::{BodyExt, Full, Limited};
use hyper::{
    Method, Request, Response, StatusCode,
    body::{Body, Bytes, Incoming},
    header::{
        CACHE_CONTROL, CONTENT_SECURITY_POLICY, CONTENT_TYPE, HOST, HeaderValue,
        X_CONTENT_TYPE_OPTIONS,
    },
    server::conn::http1,
    service::service_fn,
};
use hyper_util::rt::{TokioIo, TokioTimer};
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio::{net::TcpListener, time::sleep};
use tokio_util::sync::CancellationToken;

use crate::agent::Agent;

const PAGE: &str = include_str!("trang.html");
const PAGE_POLICY: &str = "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src data:; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'";

/// Phông chữ của PosCRM, để trang của trạm giống phần mềm ngay cả khi máy không cài phông này.
const FONTS: [(&str, &[u8]); 4] = [
    (
        "/chu/latin-400.woff2",
        include_bytes!("chu/latin-400.woff2"),
    ),
    (
        "/chu/latin-600.woff2",
        include_bytes!("chu/latin-600.woff2"),
    ),
    ("/chu/viet-400.woff2", include_bytes!("chu/viet-400.woff2")),
    ("/chu/viet-600.woff2", include_bytes!("chu/viet-600.woff2")),
];

pub type Reply = Response<Full<Bytes>>;

/// Mở trang trạng thái, chỉ nghe trên chính máy này.
pub async fn serve(stop: CancellationToken, addr: String, agent: Arc<Agent>) {
    let mut warned = false;
    let listener = loop {
        match TcpListener::bind(&addr).await {
            Ok(l) => break l,
            Err(e) if !warned => {
                agent
                    .log
                    .line(format!("Chưa mở được trang trạng thái ở {addr}: {e}"));
                warned = true;
            }
            Err(_) => {}
        }
        tokio::select! {
            () = stop.cancelled() => return,
            () = sleep(Duration::from_secs(10)) => {}
        }
    };
    let port = listener.local_addr().map_or(0, |a| a.port());
    accept(listener, stop, move |req| {
        let agent = agent.clone();
        async move { Ok::<_, Infallible>(handle(agent, port, req).await) }
    })
    .await;
}

/// Nhận kết nối và trả lời bằng `handler` tới khi `stop` được bấm.
pub async fn accept<F, R, E>(listener: TcpListener, stop: CancellationToken, handler: F)
where
    F: Fn(Request<Incoming>) -> R + Clone + Send + 'static,
    R: Future<Output = Result<Reply, E>> + Send + 'static,
    E: std::error::Error + Send + Sync + 'static,
{
    loop {
        let conn = tokio::select! {
            () = stop.cancelled() => return,
            c = listener.accept() => c,
        };
        let Ok((conn, _)) = conn else {
            sleep(Duration::from_millis(100)).await;
            continue;
        };
        let serving = http1::Builder::new()
            .timer(TokioTimer::new())
            .header_read_timeout(Duration::from_secs(5))
            .serve_connection(TokioIo::new(conn), service_fn(handler.clone()));
        tokio::spawn(stop.clone().run_until_cancelled_owned(async move {
            let _ = serving.await;
        }));
    }
}

pub async fn handle<B>(agent: Arc<Agent>, port: u16, req: Request<B>) -> Reply
where
    B: Body<Data: Send, Error: Into<Box<dyn std::error::Error + Send + Sync>>> + Send,
{
    // Trang web lạ mở trong trình duyệt trên máy này không gọi được: phải đúng tên máy (chặn mượn tên miền trỏ
    // về 127.0.0.1) và có tiêu đề riêng (trình duyệt không cho trang khác tự gắn).
    let header = |name: &str| req.headers().get(name).and_then(|v| v.to_str().ok());
    let host = header(HOST.as_str()).unwrap_or_default();
    let own_host = host == format!("127.0.0.1:{port}") || host == format!("localhost:{port}");
    if !own_host || (req.method() != Method::GET && header("X-Tram-In") != Some("1")) {
        return empty(StatusCode::FORBIDDEN);
    }
    let mut reply = route(agent, req).await;
    let headers = reply.headers_mut();
    headers
        .entry(CACHE_CONTROL)
        .or_insert(HeaderValue::from_static("no-store"));
    headers.insert(X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    reply
}

async fn route<B>(agent: Arc<Agent>, req: Request<B>) -> Reply
where
    B: Body<Data: Send, Error: Into<Box<dyn std::error::Error + Send + Sync>>> + Send,
{
    match (req.method(), req.uri().path()) {
        (&Method::GET, "/") => {
            let mut r = Response::new(Full::from(PAGE));
            let headers = r.headers_mut();
            headers.insert(
                CONTENT_TYPE,
                HeaderValue::from_static("text/html; charset=utf-8"),
            );
            headers.insert(
                CONTENT_SECURITY_POLICY,
                HeaderValue::from_static(PAGE_POLICY),
            );
            r
        }
        (&Method::GET, "/api/trang-thai") => reply(StatusCode::OK, &agent.status()),
        (&Method::POST, "/api/ghep") => {
            #[derive(Deserialize, Default)]
            #[serde(default)]
            struct Input {
                server: String,
                code: String,
            }
            let input = Limited::new(req.into_body(), 4 << 10)
                .collect()
                .await
                .ok()
                .and_then(|b| serde_json::from_slice::<Input>(&b.to_bytes()).ok());
            let Some(input) = input else {
                return empty(StatusCode::BAD_REQUEST);
            };
            // Mã ghép chỉ dùng được một lần: đã gửi đi thì làm cho xong, kể cả khi người dùng đóng trang.
            let pairing = tokio::spawn(async move { agent.pair(&input.server, &input.code).await });
            match pairing.await {
                Ok(Ok(())) => reply(StatusCode::OK, &json!({ "ok": true })),
                Ok(Err(why)) => reply(StatusCode::UNPROCESSABLE_ENTITY, &json!({ "error": why })),
                Err(_) => empty(StatusCode::INTERNAL_SERVER_ERROR),
            }
        }
        (&Method::GET, path) => match FONTS.iter().find(|(name, _)| *name == path) {
            Some((_, font)) => {
                let mut r = Response::new(Full::from(*font));
                let headers = r.headers_mut();
                headers.insert(CONTENT_TYPE, HeaderValue::from_static("font/woff2"));
                headers.insert(CACHE_CONTROL, HeaderValue::from_static("max-age=604800"));
                r
            }
            None => empty(StatusCode::NOT_FOUND),
        },
        _ => empty(StatusCode::NOT_FOUND),
    }
}

fn empty(status: StatusCode) -> Reply {
    let mut r = Reply::default();
    *r.status_mut() = status;
    r
}

pub fn reply(status: StatusCode, value: &impl Serialize) -> Reply {
    let mut r = Response::new(Full::from(serde_json::to_vec(value).unwrap_or_default()));
    *r.status_mut() = status;
    r.headers_mut().insert(
        CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    r
}
