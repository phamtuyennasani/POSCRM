use std::{
    fmt,
    io::{self, ErrorKind},
    net::IpAddr,
    time::Duration,
};

use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpStream, lookup_host},
    task::spawn_blocking,
    time::{Instant, sleep, timeout, timeout_at},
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
        return spawn_blocking(move || platform::send_system(&name, &data, deadline))
            .await
            .unwrap_or_else(|e| Err(PrintError::Unsure(format!("Lỗi khi gửi phiếu: {e}"))));
    }
    // TRAM_IN_THU=1 cho phép 127.0.0.1 khi chạy thử.
    let testing = std::env::var("TRAM_IN_THU").is_ok_and(|v| v == "1");
    send_lan(&p.host, p.port, &data, testing, STALL).await
}

/// Máy in không nhận thêm byte nào trong khoảng này thì coi là kẹt.
const STALL: Duration = Duration::from_secs(20);

/// Máy in đã xác nhận nhận được bao nhiêu byte, và đã đủ cả phiếu chưa.
#[derive(Clone, Copy, Debug)]
pub struct Delivery {
    pub bytes: u64,
    pub all: bool,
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

pub async fn send_lan(
    host: &str,
    port: u16,
    data: &[u8],
    testing: bool,
    stall: Duration,
) -> Result<(), PrintError> {
    let name = format!("{host}:{port}");
    let mut conn = connect(host, port, testing)
        .await
        .map_err(PrintError::Failed)?;
    let mut sent = 0;
    while sent < data.len() {
        // Máy in chậm mà vẫn nhận thì chờ, dù cả phiếu lâu hơn `stall`.
        match timeout(stall, conn.write(&data[sent..])).await {
            Ok(Ok(n)) if n > 0 => sent += n,
            _ => break,
        }
    }
    let received = if sent == data.len() {
        // Báo hết dữ liệu rồi chờ máy in nhận đủ.
        if !platform::COUNT_FIRST {
            let _ = conn.shutdown().await;
        }
        wait_received(&mut conn, sent, stall).await
    } else {
        let _ = conn.shutdown().await;
        Err(platform::delivery(&conn, sent).map_or(1, |d| d.bytes))
    };
    received.map_err(|bytes| {
        // Bỏ phần còn nằm trong bộ nhớ của máy tính, để nó không tự in ra lúc máy in chạy lại.
        let _ = conn.set_zero_linger();
        if bytes == 0 {
            PrintError::Failed(format!(
                "Máy in {name} không nhận phiếu (kiểm tra giấy, nắp máy, rồi tắt bật lại máy in)"
            ))
        } else {
            PrintError::Unsure(format!(
                "Máy in {name} ngừng nhận giữa chừng, có thể phiếu đã ra một phần. Kiểm tra giấy và dây mạng"
            ))
        }
    })
}

async fn connect(host: &str, port: u16, testing: bool) -> Result<TcpStream, String> {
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
    timeout_at(deadline, TcpStream::connect(addr))
        .await
        .unwrap_or_else(|_| Err(ErrorKind::TimedOut.into()))
        .map_err(|e| format!("Máy in {host}:{port} {}", connect_reason(&e)))
}

/// Chờ máy in nhận đủ phiếu. Lỗi kèm số byte máy in đã nhận: 0 là chắc chắn chưa in gì.
async fn wait_received(conn: &mut TcpStream, len: usize, stall: Duration) -> Result<(), u64> {
    let (mut received, mut moved) = (0, Instant::now());
    let (mut closed, mut broken) = (false, false);
    loop {
        // Nơi không hỏi được thì tin là máy in đã nhận khi gửi không lỗi.
        let d = platform::delivery(conn, len).unwrap_or(Delivery {
            bytes: len as u64,
            all: true,
        });
        if d.all {
            if platform::COUNT_FIRST {
                let _ = conn.shutdown().await;
            }
            // Chờ thêm cho máy in đóng kết nối. Đóng ngay khi máy in còn gửi trạng thái về có thể làm mất phần
            // cuối phiếu.
            if !closed && !broken {
                let _ = timeout(
                    Duration::from_secs(2),
                    tokio::io::copy(conn, &mut tokio::io::sink()),
                )
                .await;
            }
            return Ok(());
        }
        if d.bytes > received {
            (received, moved) = (d.bytes, Instant::now());
        }
        if broken || moved.elapsed() > stall {
            return Err(received);
        }
        const STEP: Duration = Duration::from_millis(50);
        if closed {
            sleep(STEP).await;
            continue;
        }
        match timeout(STEP, conn.read(&mut [0; 512])).await {
            Ok(Ok(0)) => closed = true,
            Ok(Err(_)) => broken = true, // máy in ngắt ngang: xem lại lần cuối đã nhận đủ chưa
            _ => {}
        }
    }
}

fn connect_reason(e: &io::Error) -> String {
    // Windows gọi lỗi này là WSAEHOSTDOWN, macOS là EHOSTDOWN.
    const HOST_DOWN: i32 = if cfg!(windows) { 10064 } else { 64 };
    match e.kind() {
        ErrorKind::ConnectionRefused => "từ chối kết nối (máy in tắt hoặc sai cổng)".into(),
        ErrorKind::TimedOut => "không phản hồi sau 5 giây".into(),
        ErrorKind::HostUnreachable | ErrorKind::NetworkUnreachable => UNREACHABLE.into(),
        _ if e.raw_os_error() == Some(HOST_DOWN) => UNREACHABLE.into(),
        _ => format!("lỗi: {e}"),
    }
}

const UNREACHABLE: &str = "không tìm thấy trong mạng (kiểm tra dây mạng, địa chỉ IP)";
