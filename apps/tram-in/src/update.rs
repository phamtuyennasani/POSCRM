use std::{
    fs, io,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{Arc, Mutex},
    time::Duration,
};

use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use ed25519_dalek::{Signature, VerifyingKey};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::{
    task::spawn_blocking,
    time::{Instant, sleep},
};

use crate::{
    Failure, PUBLIC_KEY, VERSION,
    agent::Agent,
    api::friendly,
    config::{Config, private_file, with_suffix, write_file_atomic},
    platform,
};

/// Bản cài đang có trên máy chủ của quán. Máy chủ chỉ chuyển tệp: chữ ký do máy đóng gói ký, nên máy chủ có
/// bị chiếm cũng không đưa được chương trình lạ vào máy ở quán (8B.10).
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct Release {
    pub version: String,
    pub sha256: String,
    pub size: u64,
    pub signature: String,
}

impl Release {
    /// Phải giống phần ký trong dong-goi/src/main.rs. Bản Mac ký kèm tên hệ điều hành, để máy chủ có đưa nhầm bản
    /// của máy khác thì trạm cũng không nhận.
    pub fn message(&self) -> String {
        let product = match platform::NAME {
            "mac" => "PosCRM TramIn mac",
            _ => "PosCRM TramIn",
        };
        format!(
            "{product}\n{}\n{}\n{}",
            self.version, self.sha256, self.size
        )
    }

    fn signed_by(&self, key: &str) -> bool {
        let check = || {
            let key: [u8; 32] = BASE64.decode(key).ok()?.try_into().ok()?;
            let signature = Signature::from_slice(&BASE64.decode(&self.signature).ok()?).ok()?;
            VerifyingKey::from_bytes(&key)
                .ok()?
                .verify_strict(self.message().as_bytes(), &signature)
                .ok()
        };
        check().is_some()
    }
}

/// So hai số phiên bản dạng 1.2.3.
pub fn newer(a: &str, b: &str) -> bool {
    let parts = |s: &str| {
        let mut p = s.split('.').map(|x| x.parse::<u32>().unwrap_or(0));
        [(); 3].map(|()| p.next().unwrap_or(0))
    };
    parts(a) > parts(b)
}

pub type ApplyFn = Box<dyn Fn(&Path, &Release) -> Result<(), Failure> + Send + Sync>;
pub type SettleFn = Box<dyn FnOnce() + Send>;

pub struct Updater {
    /// Ghi phiên bản từng cài mà không chạy được.
    pub bad_file: PathBuf,
    pub dir: PathBuf,
    pub public_key: String,
    /// Không có: máy này không tự cập nhật.
    pub apply: Option<ApplyFn>,
    /// Dọn bản cũ khi bản mới đã chạy ổn.
    pub settle: Mutex<Option<SettleFn>>,
    turn: Mutex<Turn>,
}

#[derive(Default)]
struct Turn {
    running: bool,
    next: Option<Instant>,
}

impl Updater {
    pub fn new(data_dir: &Path) -> Self {
        let mut u = Self {
            bad_file: data_dir.join("ban-loi.txt"),
            dir: data_dir.into(),
            public_key: PUBLIC_KEY.into(),
            apply: None,
            settle: Mutex::new(None),
            turn: Mutex::default(),
        };
        platform::setup_updater(&mut u);
        u
    }

    /// Gọi khi trạm đã nối tốt được một lúc.
    pub fn healthy(&self) {
        // Đang thay bản thì để yên: dọn lúc này là xóa luôn dấu dùng để quay về bản cũ. Giữ khóa tới khi dọn
        // xong để lượt cập nhật không chen vào.
        let turn = self.turn.lock().unwrap();
        if turn.running {
            return;
        }
        if let Some(settle) = self.settle.lock().unwrap().take() {
            settle();
        }
    }

    #[cfg(test)]
    pub fn running(&self) -> bool {
        self.turn.lock().unwrap().running
    }
}

impl Agent {
    /// Xem có nên cập nhật không: bản mới hơn, đúng chữ ký, và quán đang rảnh.
    pub fn consider_update(self: &Arc<Self>, cfg: &Config, release: Option<Release>) {
        let u = &self.updater;
        let Some(r) = release.filter(|r| newer(&r.version, VERSION)) else {
            return;
        };
        if u.apply.is_none() || u.public_key.is_empty() || !self.idle() {
            return;
        }
        {
            let mut turn = u.turn.lock().unwrap();
            if turn.running || turn.next.is_some_and(|t| Instant::now() < t) {
                return;
            }
            if fs::read_to_string(&u.bad_file).is_ok_and(|bad| bad.trim() == r.version) {
                return;
            }
            turn.next = Some(Instant::now() + Duration::from_secs(30 * 60));
            if !r.signed_by(&u.public_key) {
                self.log.line(format!(
                    "Bản {} trên máy chủ không đúng chữ ký, bỏ qua",
                    r.version
                ));
                return;
            }
            turn.running = true;
        }
        let (me, cfg) = (self.clone(), cfg.clone());
        tokio::spawn(async move {
            if let Err(e) = me.update(&cfg, &r).await {
                me.log.line(format!("Chưa cập nhật được: {e}"));
            }
            me.updater.turn.lock().unwrap().running = false;
        });
    }

    async fn update(self: &Arc<Self>, cfg: &Config, r: &Release) -> Result<(), Failure> {
        self.log.line(format!("Đang tải bản {}", r.version));
        let path = self.download(cfg, r).await?;
        // Thay bản là khởi động lại trạm: trong lúc tải mà có phiếu mới thì chờ in xong đã.
        while !self.idle() {
            sleep(Duration::from_secs(5)).await;
        }
        self.log
            .line(format!("Cập nhật từ {VERSION} lên {}", r.version));
        let (me, r) = (self.clone(), r.clone());
        spawn_blocking(move || match &me.updater.apply {
            Some(apply) => apply(&path, &r),
            None => Ok(()),
        })
        .await?
    }

    async fn download(&self, cfg: &Config, r: &Release) -> Result<PathBuf, Failure> {
        let path = self.updater.dir.join("TramIn.moi");
        let result = self.download_to(&path, cfg, r).await;
        if result.is_err() {
            let _ = fs::remove_file(&path);
        }
        result.map(|()| path)
    }

    async fn download_to(&self, path: &Path, cfg: &Config, r: &Release) -> Result<(), Failure> {
        use io::Write;
        let mut res = self
            .http
            .send(
                cfg,
                Method::GET,
                &format!("/api/tram-in/bo-cai?may={}", platform::NAME),
                None,
                Duration::from_secs(10 * 60),
            )
            .await
            .map_err(|e| e.message)?;
        let mut file = private_file()
            .create(true)
            .truncate(true)
            .write(true)
            .open(path)?;
        let (mut hash, mut left) = (Sha256::new(), r.size);
        loop {
            let part = match res.chunk().await {
                Ok(Some(part)) => part,
                Ok(None) => break,
                Err(e) => return Err(friendly(e).await.message.into()),
            };
            // Dừng ngay khi tệp dài hơn thông báo.
            left = left
                .checked_sub(part.len() as u64)
                .ok_or("tệp tải về dài hơn thông báo")?;
            hash.update(&part);
            file.write_all(&part)?;
        }
        file.sync_all()?;
        if left != 0 || hex(&hash.finalize()) != r.sha256 {
            return Err("tệp tải về không khớp".into());
        }
        Ok(())
    }
}

pub const CHECK_COMMAND: &str = "kiem-tra";

/// Mở thử bản mới trước khi thay. Phần quay về bản cũ nằm trong chính chương trình, nên bản mới mà máy
/// không mở được (phần mềm diệt virus chặn, hệ điều hành cũ thiếu hàm) thì không tự quay về được.
pub fn can_start(exe: &Path, version: &str) -> Result<(), Failure> {
    let mut child = Command::new(exe)
        .arg(CHECK_COMMAND)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("bản mới không mở được trên máy này: {e}"))?;
    let until = std::time::Instant::now() + Duration::from_secs(15);
    while child.try_wait()?.is_none() {
        if std::time::Instant::now() > until {
            let _ = child.kill();
            let _ = child.wait();
            return Err("bản mới mở thử không thấy trả lời".into());
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    let out = child.wait_with_output()?;
    if !out.status.success() || String::from_utf8_lossy(&out.stdout).trim() != version {
        return Err(format!("bản mới mở thử bị lỗi ({})", out.status).into());
    }
    Ok(())
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Ghi lại lần cập nhật đang thử, để bản mới không chạy được thì quay về bản cũ.
#[derive(Serialize, Deserialize)]
struct SwapMarker {
    to: String,
    tries: u32,
}

fn old_of(exe: &Path) -> PathBuf {
    with_suffix(exe, ".cu")
}
fn marker_of(exe: &Path) -> PathBuf {
    with_suffix(exe, ".cap-nhat.json")
}
fn broken_of(exe: &Path) -> PathBuf {
    with_suffix(exe, ".loi")
}

/// Dời bản đang ở chỗ cài sang tên cũ. Windows không cho ghi đè chương trình đang chạy nhưng cho đổi tên.
pub fn set_aside(exe: &Path) -> io::Result<()> {
    let _ = fs::remove_file(old_of(exe));
    fs::rename(exe, old_of(exe))
}

/// Đặt bản mới vào chỗ bản đang chạy.
pub fn swap_exe(exe: &Path, new_exe: &Path, version: &str) -> Result<(), Failure> {
    let marker = SwapMarker {
        to: version.into(),
        tries: 0,
    };
    write_file_atomic(&marker_of(exe), &serde_json::to_vec(&marker)?)?;
    let result = set_aside(exe).and_then(|()| {
        fs::rename(new_exe, exe).inspect_err(|_| {
            let _ = fs::rename(old_of(exe), exe);
        })
    });
    if result.is_err() {
        let _ = fs::remove_file(marker_of(exe));
    }
    Ok(result?)
}

/// Chạy lúc khởi động. Bản mới khởi động quá ba lần mà chưa lần nào chạy ổn thì trả bản cũ về chỗ và trả về
/// `true` để nơi gọi khởi động lại.
pub fn check_swap(exe: &Path, bad_file: &Path) -> io::Result<bool> {
    let marker = marker_of(exe);
    let Ok(raw) = fs::read(&marker) else {
        return Ok(false);
    };
    let current = serde_json::from_slice::<SwapMarker>(&raw)
        .ok()
        .filter(|m| m.to == VERSION);
    let Some(mut m) = current else {
        let _ = fs::remove_file(&marker);
        return Ok(false);
    };
    m.tries += 1;
    if m.tries <= 3 {
        write_file_atomic(&marker, &serde_json::to_vec(&m)?)?;
        return Ok(false);
    }
    if !old_of(exe).exists() {
        let _ = fs::remove_file(&marker);
        return Ok(false);
    }
    let _ = fs::remove_file(broken_of(exe));
    fs::rename(exe, broken_of(exe))?;
    fs::rename(old_of(exe), exe).inspect_err(|_| {
        let _ = fs::rename(broken_of(exe), exe);
    })?;
    let _ = fs::remove_file(&marker);
    // Đã đổi về bản cũ thì phải báo khởi động lại, kể cả khi không ghi được tên bản lỗi.
    let _ = fs::write(bad_file, VERSION);
    Ok(true)
}

/// Gọi khi bản mới đã chạy ổn: dọn bản cũ.
pub fn settle_swap(exe: &Path) {
    for f in [marker_of(exe), old_of(exe), broken_of(exe)] {
        let _ = fs::remove_file(f);
    }
}
