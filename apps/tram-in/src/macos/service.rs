//! Chạy nền bằng launchd: bật máy là in được, không cần ai đăng nhập.

use std::{
    env, fs, io,
    path::{Path, PathBuf},
    process::{self, Command, ExitCode},
    sync::{Arc, Mutex, OnceLock},
    time::Duration,
};

use tokio::{
    signal::unix::{SignalKind, signal},
    sync::Notify,
    time::timeout,
};
use tokio_util::sync::CancellationToken;

use super::{install::DATA_DIR, power};
use crate::{
    Failure, LOCAL_ADDR, run_agent, runtime,
    update::{Updater, can_start, check_swap, settle_swap, swap_exe},
};

/// Tệp chương trình đang chạy nền. Chạy thử bằng lệnh `chay` thì không có, và không tự cập nhật.
static SERVICE: OnceLock<PathBuf> = OnceLock::new();

/// Dừng kiểu nào thì launchd cũng bật lại, trừ khi chính launchd bảo dừng.
pub fn run() -> ExitCode {
    let Ok(exe) = env::current_exe() else {
        return ExitCode::FAILURE;
    };
    let data = exe.with_file_name(DATA_DIR);
    if check_swap(&exe, &bad_file(&data)).unwrap_or(false) {
        return ExitCode::FAILURE; // đã trả bản cũ về chỗ, lần bật lại này là bản cũ
    }
    let _ = SERVICE.set(exe);
    match serve(&data) {
        Ok(()) => ExitCode::SUCCESS,
        Err(_) => ExitCode::FAILURE, // lý do đã ghi trong nhật ký
    }
}

fn serve(data: &Path) -> Result<(), Failure> {
    let rt = runtime()?;
    let result = rt.block_on(async {
        let mut asked = signal(SignalKind::terminate())?;
        let (stop, wake) = (CancellationToken::new(), Arc::new(Notify::new()));
        power::watch(wake.clone());
        let mut agent = {
            let (stop, data) = (stop.clone(), data.to_owned());
            tokio::spawn(async move { run_agent(stop, wake, &data, LOCAL_ADDR).await })
        };
        tokio::select! {
            r = &mut agent => r?,
            _ = asked.recv() => {
                stop.cancel();
                let _ = timeout(Duration::from_secs(12), agent).await;
                Ok(())
            }
        }
    });
    rt.shutdown_timeout(Duration::from_secs(1));
    result
}

fn bad_file(data: &Path) -> PathBuf {
    data.join("ban-loi.txt")
}

/// Quên bản từng chạy lỗi, để cài tay lại chính bản đó thì vẫn được.
pub fn forget_bad_version(data: &Path) {
    let _ = fs::remove_file(bad_file(data));
}

pub fn setup_updater(u: &mut Updater) {
    let Some(exe) = SERVICE.get() else {
        return;
    };
    let dir = exe.parent().unwrap_or(Path::new("/")).to_owned();
    u.dir = dir.clone();
    let settled = exe.clone();
    u.settle = Mutex::new(Some(Box::new(move || settle_swap(&settled))));
    u.apply = Some(Box::new(move |package, r| {
        let unpacked = dir.join("ban-moi");
        let result = unpack(package, &unpacked).and_then(|new_exe| {
            can_start(&new_exe, &r.version)?;
            swap_exe(exe, &new_exe, &r.version)
        });
        let _ = fs::remove_file(package);
        let _ = fs::remove_dir_all(&unpacked);
        result?;
        // launchd bật lại ngay, lần này bằng bản mới.
        process::exit(1);
    }));
}

/// Mở gói tải về, trả về chương trình bên trong. Gói đã được kiểm tra chữ ký trước khi tới đây.
fn unpack(package: &Path, to: &Path) -> Result<PathBuf, Failure> {
    match fs::remove_dir_all(to) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e.into()),
        _ => {}
    }
    let out = Command::new("/usr/bin/ditto")
        .args(["-x", "-k"])
        .args([package, to])
        .output()?;
    let exe = to.join("TramIn.app/Contents/MacOS/TramIn");
    if !out.status.success() || !exe.is_file() {
        let why = String::from_utf8_lossy(&out.stderr);
        return Err(format!("gói cập nhật không mở được: {}", why.trim()).into());
    }
    Ok(exe)
}
