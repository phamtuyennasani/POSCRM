//! Phần chỉ có trên Mac: chạy nền cùng máy, cài và gỡ, bộ in CUPS, biểu tượng ở thanh menu.

mod cups;
mod install;
mod power;
mod service;
mod tray;

use std::{mem::zeroed, os::fd::AsRawFd, process::Command};

use chacha20poly1305::{ChaCha20Poly1305, Key, KeyInit, Nonce, aead::Aead};
use sha2::{Digest, Sha256};

pub use cups::{send_system, system_printers};
pub use install::run;
pub use service::setup_updater;

use crate::{Failure, LOCAL_ADDR, printer::Delivery};

/// Tên hệ điều hành báo cho máy chủ, để nhận đúng bản cập nhật.
pub const NAME: &str = "mac";

const APP_TITLE: &str = "Trạm in PosCRM";

/// Giờ trên máy, dạng 22/12 21:05:09.
pub fn clock() -> String {
    chrono::Local::now().format("%d/%m %H:%M:%S").to_string()
}

/// Trả lại cho macOS phần bộ nhớ chỉ dùng lúc khởi động.
pub fn trim_memory() {
    unsafe extern "C" {
        fn malloc_zone_pressure_relief(zone: *mut libc::c_void, goal: usize) -> usize;
    }
    // SAFETY: con trỏ rỗng nghĩa là mọi vùng nhớ của tiến trình này, 0 là trả lại hết phần đang trống.
    unsafe { malloc_zone_pressure_relief(std::ptr::null_mut(), 0) };
}

/// Tên máy như trong Cài đặt hệ thống, ví dụ "Mac mini quầy".
pub fn computer_name() -> String {
    let ask = |program: &str, args: &[&str]| {
        let out = Command::new(program).args(args).output().ok()?;
        let name = String::from_utf8_lossy(&out.stdout).trim().to_owned();
        (out.status.success() && !name.is_empty()).then_some(name)
    };
    ask("/usr/sbin/scutil", &["--get", "ComputerName"])
        .or_else(|| ask("/bin/hostname", &[]))
        .unwrap_or_default()
}

fn open_page() {
    let _ = Command::new("/usr/bin/open")
        .arg(format!("http://{LOCAL_ADDR}/"))
        .status();
}

/// macOS xóa số đếm của kết nối ngay khi máy in ngắt ngang, nên phải đếm xong rồi mới báo hết dữ liệu: có máy in
/// nghe báo hết là ngắt luôn.
pub const COUNT_FIRST: bool = true;

/// Hỏi macOS máy in đã xác nhận nhận được bao nhiêu trong `sent` byte vừa gửi. macOS nhận cả phiếu vào bộ nhớ của
/// mình ngay khi gửi, nên gửi không lỗi chưa có nghĩa là máy in đã nhận.
pub fn delivery(conn: &tokio::net::TcpStream, sent: usize) -> Option<Delivery> {
    const CLOSED: u8 = 0;
    // SAFETY: cấu trúc chỉ có số, toàn số 0 là hợp lệ; truyền đúng độ dài của nó.
    let info = unsafe {
        let mut info: libc::tcp_connection_info = zeroed();
        let mut size = size_of_val(&info) as libc::socklen_t;
        let result = libc::getsockopt(
            conn.as_raw_fd(),
            libc::IPPROTO_TCP,
            libc::TCP_CONNECTION_INFO,
            (&raw mut info).cast(),
            &mut size,
        );
        (result == 0).then_some(info)
    };
    match info {
        Some(info) if info.tcpi_state != CLOSED => {
            // Phần còn giữ để gửi lại là phần máy in chưa xác nhận.
            let bytes = (sent as u64).saturating_sub(info.tcpi_snd_sbbytes.into());
            Some(Delivery {
                bytes,
                all: bytes == sent as u64,
            })
        }
        // Kết nối đã đứt, số đếm không còn: có thể máy in đã nhận một phần.
        _ => Some(Delivery {
            bytes: 1,
            all: false,
        }),
    }
}

// ── Mã hóa khóa của trạm theo máy ──

/// Lấy từ mã phần cứng của máy, nên chép tệp cấu hình sang máy khác thì không mở được. Trên máy này tệp còn được
/// giữ bằng quyền: chỉ root đọc được thư mục dữ liệu.
fn machine_cipher() -> Result<ChaCha20Poly1305, Failure> {
    let mut id = [0u8; 16];
    let wait = libc::timespec {
        tv_sec: 5,
        tv_nsec: 0,
    };
    // SAFETY: macOS ghi đúng 16 byte vào `id`.
    if unsafe { libc::gethostuuid(id.as_mut_ptr(), &wait) } != 0 {
        return Err(std::io::Error::last_os_error().into());
    }
    let key = Sha256::new()
        .chain_update(b"PosCRM TramIn\n")
        .chain_update(id)
        .finalize();
    Ok(ChaCha20Poly1305::new(&Key::from(<[u8; 32]>::from(key))))
}

const NONCE: usize = 12;

pub fn seal(b: &[u8]) -> Result<Vec<u8>, Failure> {
    let mut nonce = [0; NONCE];
    getrandom::fill(&mut nonce)?;
    let sealed = machine_cipher()?
        .encrypt(&Nonce::from(nonce), b)
        .map_err(|_| "không mã hóa được khóa của trạm")?;
    Ok([&nonce, sealed.as_slice()].concat())
}

pub fn unseal(b: &[u8]) -> Result<Vec<u8>, Failure> {
    let (nonce, sealed) = b.split_first_chunk::<NONCE>().ok_or("khóa bị cụt")?;
    machine_cipher()?
        .decrypt(&Nonce::from(*nonce), sealed)
        .map_err(|_| "khóa của máy khác hoặc bị sửa".into())
}
