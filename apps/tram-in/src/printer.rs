use std::{
    fmt,
    io::{self, ErrorKind},
    net::IpAddr,
    time::Duration,
};

use tokio::{
    io::AsyncWriteExt,
    net::{TcpStream, lookup_host},
    task::spawn_blocking,
    time::{Instant, timeout, timeout_at},
};

use crate::{api::Printer, config::is_private, platform};

#[derive(Clone, Debug, PartialEq)]
pub enum PrintError {
    Failed(String),
    /// Đã gửi phiếu đi nhưng không biết có ra giấy không. Không tự in lại, để thu ngân quyết định.
    Unsure(String),
}

impl fmt::Display for PrintError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let (Self::Failed(why) | Self::Unsure(why)) = self;
        f.write_str(why)
    }
}

pub async fn send_ticket(p: Printer, data: Vec<u8>) -> Result<(), PrintError> {
    if data.is_empty() {
        return Err(PrintError::Failed("Phiếu không có nội dung".into()));
    }
    if let Some(name) = p.windows.filter(|n| !n.is_empty()) {
        let deadline = std::time::Instant::now() + Duration::from_secs(60);
        return spawn_blocking(move || platform::send_windows(&name, &data, deadline))
            .await
            .unwrap_or_else(|e| Err(PrintError::Unsure(format!("Lỗi khi gửi phiếu: {e}"))));
    }
    // TRAM_IN_THU=1 cho phép 127.0.0.1 khi chạy thử.
    let testing = std::env::var("TRAM_IN_THU").is_ok_and(|v| v == "1");
    send_lan(&p.host, p.port, &data, testing)
        .await
        .map_err(PrintError::Failed)
}

/// Chỉ cho gửi tới máy trong mạng nội bộ: máy chủ có bị chiếm cũng không dùng trạm để gọi ra nơi khác được.
pub fn allowed_printer(ip: IpAddr, testing: bool) -> bool {
    let ip = ip.to_canonical();
    let link_local = match ip {
        IpAddr::V4(ip) => ip.is_link_local(),
        IpAddr::V6(ip) => ip.is_unicast_link_local(),
    };
    is_private(ip) || link_local || (testing && ip.is_loopback())
}

pub async fn send_lan(host: &str, port: u16, data: &[u8], testing: bool) -> Result<(), String> {
    let name = format!("{host}:{port}");
    let deadline = Instant::now() + Duration::from_secs(5);
    let addr = match timeout_at(deadline, lookup_host((host, port))).await {
        Ok(Ok(mut found)) => found.next(),
        _ => None,
    };
    let Some(addr) = addr else {
        return Err(format!("Không tìm thấy máy in {host} trong mạng"));
    };
    if !allowed_printer(addr.ip(), testing) {
        return Err(format!(
            "Địa chỉ máy in {host} không nằm trong mạng của quán"
        ));
    }
    let mut conn = timeout_at(deadline, TcpStream::connect(addr))
        .await
        .unwrap_or_else(|_| Err(ErrorKind::TimedOut.into()))
        .map_err(|e| format!("Máy in {name} {}", connect_reason(&e)))?;
    if !matches!(
        timeout(Duration::from_secs(20), conn.write_all(data)).await,
        Ok(Ok(()))
    ) {
        return Err(format!("Gửi phiếu tới máy in {name} bị đứt giữa chừng"));
    }
    // Báo hết dữ liệu rồi chờ máy in đóng kết nối. Đóng ngay khi máy in còn gửi trạng thái về có thể làm mất
    // phần cuối phiếu.
    let _ = conn.shutdown().await;
    let _ = timeout(
        Duration::from_secs(2),
        tokio::io::copy(&mut conn, &mut tokio::io::sink()),
    )
    .await;
    Ok(())
}

fn connect_reason(e: &io::Error) -> String {
    const WSAEHOSTDOWN: i32 = 10064;
    match e.kind() {
        ErrorKind::ConnectionRefused => "từ chối kết nối (máy in tắt hoặc sai cổng)".into(),
        ErrorKind::TimedOut => "không phản hồi sau 5 giây".into(),
        ErrorKind::HostUnreachable | ErrorKind::NetworkUnreachable => UNREACHABLE.into(),
        _ if e.raw_os_error() == Some(WSAEHOSTDOWN) => UNREACHABLE.into(),
        _ => format!("lỗi: {e}"),
    }
}

const UNREACHABLE: &str = "không tìm thấy trong mạng (kiểm tra dây mạng, địa chỉ IP)";
