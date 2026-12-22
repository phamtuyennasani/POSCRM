//! Phần thay thế để chạy thử và kiểm thử trên máy lập trình. Bản dùng ở quán là bản Windows.

use std::{
    process::{Command, ExitCode},
    time::Instant,
};

use crate::{
    Failure,
    api::Device,
    printer::{Delivery, PrintError},
    update::Updater,
};

pub fn seal(b: &[u8]) -> Result<Vec<u8>, Failure> {
    Ok(b.to_vec())
}
pub fn unseal(b: &[u8]) -> Result<Vec<u8>, Failure> {
    Ok(b.to_vec())
}

pub fn windows_printers() -> Vec<Device> {
    Vec::new()
}

pub fn send_windows(_name: &str, _data: &[u8], _deadline: Instant) -> Result<(), PrintError> {
    Err(PrintError::Failed(
        "Máy này không phải Windows nên không in được máy in USB".into(),
    ))
}

/// Chỉ Windows mới cần hỏi: ở đây trả lời "không biết".
pub fn delivery(_: &tokio::net::TcpStream, _len: usize) -> Option<Delivery> {
    None
}

/// Giờ trên máy, dạng 22/12 21:05:09.
pub fn clock() -> String {
    chrono::Local::now().format("%d/%m %H:%M:%S").to_string()
}

pub fn trim_memory() {}

pub fn computer_name() -> String {
    match Command::new("hostname").output() {
        Ok(o) => String::from_utf8_lossy(&o.stdout).trim().to_owned(),
        Err(_) => String::new(),
    }
}

pub fn setup_updater(_: &mut Updater) {}

pub fn run(_args: &[String]) -> ExitCode {
    eprintln!("Trạm in dùng trên Windows. Chạy thử trên máy này: TramIn chay");
    ExitCode::from(2)
}
