//! Hỏi trạm đang chạy trên máy này xem tình trạng ra sao, cho biểu tượng ở khay và bộ cài.

use std::{
    io::{Read, Write},
    net::TcpStream,
    time::Duration,
};

use serde::Deserialize;

use crate::LOCAL_ADDR;

/// Chỉ lấy phần cần dùng, và để dạng chữ: trạm có thể đang chạy bản khác với chương trình đang hỏi.
#[derive(Default, Deserialize)]
#[serde(default)]
pub struct Status {
    pub version: String,
    pub state: String,
}

/// Hỏi thẳng bằng một kết nối thường: biểu tượng mở suốt ngày, không đáng nạp cả phần gọi HTTPS cho một câu hỏi.
pub fn ask(limit: Duration) -> Option<Status> {
    let mut conn = TcpStream::connect_timeout(&LOCAL_ADDR.parse().ok()?, limit).ok()?;
    conn.set_read_timeout(Some(limit)).ok()?;
    let request =
        format!("GET /api/trang-thai HTTP/1.1\r\nHost: {LOCAL_ADDR}\r\nConnection: close\r\n\r\n");
    conn.write_all(request.as_bytes()).ok()?;
    let mut raw = Vec::new();
    conn.take(1 << 20).read_to_end(&mut raw).ok()?;
    let body = raw.windows(4).position(|w| w == b"\r\n\r\n")? + 4;
    serde_json::from_slice(&raw[body..]).ok()
}

/// Câu ngắn nói tình trạng; không hỏi được là trạm chưa chạy.
pub fn label(status: Option<&Status>) -> &'static str {
    let Some(status) = status else {
        return "chưa chạy";
    };
    match status.state.as_str() {
        "chua-ghep" => "chưa ghép với quán",
        "dang-noi" => "đang nối",
        "dang-noi-tot" => READY,
        "mat-ket-noi" => "mất kết nối",
        "da-go" => "đã bị gỡ",
        _ => "",
    }
}

pub const READY: &str = "sẵn sàng in";
