//! Trạm in PosCRM: chương trình nhỏ trên máy Windows hoặc Mac ở mỗi chi nhánh. Tự gọi ra máy chủ của quán qua
//! HTTPS để lấy phiếu, gửi tới máy in LAN hoặc máy in đã cài trong máy, rồi báo kết quả (docs/plans/GD8, 8B).
//! Chương trình chỉ chuyển lệnh in: không có mẫu in hay quy tắc bán hàng ở đây.

// Bản đóng gói không mở cửa sổ lệnh; bản biên dịch thử thì có, để xem được lỗi.
#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod agent;
mod api;
mod config;
mod discover;
mod journal;
mod local_ui;
mod log;
#[cfg_attr(windows, path = "windows/mod.rs")]
#[cfg_attr(target_os = "macos", path = "macos/mod.rs")]
#[cfg_attr(not(any(windows, target_os = "macos")), path = "other.rs")]
mod platform;
mod printer;
#[cfg(any(windows, target_os = "macos"))]
mod status;
#[cfg(test)]
mod tests;
mod update;

use std::{error::Error, fs, path::Path, process::ExitCode, sync::Arc};

use tokio::sync::Notify;
use tokio_util::sync::CancellationToken;

/// Hai giá trị do lệnh đóng gói điền vào (dong-goi).
pub const VERSION: &str = match option_env!("TRAM_IN_BAN") {
    Some(v) => v,
    None => "0.0.0",
};
/// Khóa công khai ed25519 để kiểm tra bản cập nhật; trống thì không tự cập nhật.
pub const PUBLIC_KEY: &str = match option_env!("TRAM_IN_KHOA_CONG_KHAI") {
    Some(v) => v,
    None => "",
};

pub const LOCAL_ADDR: &str = "127.0.0.1:17600";

pub type Failure = Box<dyn Error + Send + Sync>;

/// Ghép lỗi với các nguyên nhân bên trong, vì nhiều thư viện chỉ ghi lý do thật ở lớp trong cùng.
pub fn describe(e: &(dyn Error + 'static)) -> String {
    let mut text = e.to_string();
    let mut next = e.source();
    while let Some(e) = next {
        let part = e.to_string();
        if !text.contains(&part) {
            text = format!("{text}: {part}");
        }
        next = e.source();
    }
    text
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args_os()
        .skip(1)
        .map(|a| a.to_string_lossy().into_owned())
        .collect();
    match args.first().map(String::as_str) {
        Some("chay") => return run_console(&args[1..]),
        // Bản đang chạy hỏi bản vừa tải về xem có mở được trên máy này không.
        Some(update::CHECK_COMMAND) => {
            println!("{VERSION}");
            return ExitCode::SUCCESS;
        }
        _ => {}
    }
    platform::run(&args)
}

/// Chạy ngay trong cửa sổ lệnh, dùng để thử trên máy lập trình:
/// `chay [-du-lieu thư-mục] [-dia-chi 127.0.0.1:17600]`
fn run_console(args: &[String]) -> ExitCode {
    let (mut dir, mut addr) = ("tram-in-du-lieu", LOCAL_ADDR);
    for pair in args.chunks(2) {
        match pair {
            [k, v] if k.trim_start_matches('-') == "du-lieu" => dir = v,
            [k, v] if k.trim_start_matches('-') == "dia-chi" => addr = v,
            _ => {
                eprintln!("Cách dùng: chay [-du-lieu thư-mục] [-dia-chi {LOCAL_ADDR}]");
                return ExitCode::from(2);
            }
        }
    }
    let result = runtime().and_then(|rt| {
        rt.block_on(async {
            let stop = CancellationToken::new();
            let on_key = stop.clone();
            tokio::spawn(async move {
                if tokio::signal::ctrl_c().await.is_ok() {
                    on_key.cancel();
                }
            });
            run_agent(stop, Arc::default(), Path::new(dir), addr).await
        })
    });
    if let Err(e) = result {
        eprintln!("Trạm in dừng: {}", describe(&*e));
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}

pub fn runtime() -> Result<tokio::runtime::Runtime, Failure> {
    // Một luồng là đủ: trạm gần như chỉ chờ mạng. Việc phải đứng chờ (bộ in của máy) có luồng riêng, xong
    // việc thì tự đóng.
    Ok(tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?)
}

/// Chạy trạm tới khi `stop` được bấm: phần lấy phiếu và trang trạng thái trên máy này. `wake` báo máy vừa thức
/// dậy sau khi ngủ.
pub async fn run_agent(
    stop: CancellationToken,
    wake: Arc<Notify>,
    dir: &Path,
    addr: &str,
) -> Result<(), Failure> {
    fs::create_dir_all(dir)?;
    let log = log::Log::open(dir.join("nhat-ky.log"));
    log.line(format!("Trạm in {VERSION} bắt đầu"));
    let open = || -> Result<_, Failure> {
        Ok((
            config::Store::open(dir.join("cau-hinh.json"))?,
            journal::Journal::open(dir.join("phieu-da-in.jsonl"))?,
            api::Http::new()?,
        ))
    };
    let (store, journal, http) =
        open().inspect_err(|e| log.line(format!("Không khởi động được: {}", describe(&**e))))?;
    if let Err(e) = journal.flush() {
        log.line(format!("Chưa ghi được sổ phiếu, sẽ thử lại: {e}"));
    }
    let updater = update::Updater::new(dir);
    let agent = Arc::new(agent::Agent::new(store, journal, log, updater, http));
    tokio::spawn(local_ui::serve(
        stop.clone(),
        addr.to_owned(),
        agent.clone(),
    ));
    let waking = agent.clone();
    tokio::spawn(async move {
        // Kết nối mở từ trước lúc máy ngủ đã chết mà hai bên không biết: chờ nó hết giờ là phiếu trễ tới 40 giây.
        loop {
            wake.notified().await;
            waking.reconnect();
        }
    });
    agent.run(&stop).await;
    agent.log.line("Trạm in dừng");
    Ok(())
}
