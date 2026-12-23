//! Đóng gói Trạm in, ký, rồi đặt vào thư mục phat-hanh để trang Quản lý cho tải về và các trạm đang chạy tự cập
//! nhật (8B.10). Chạy từ thư mục gốc:
//!
//! - `pnpm tram-in:dong-goi` ra TramIn.exe cho Windows
//! - `pnpm tram-in:dong-goi-mac` ra TramIn-Mac.zip cho Mac chip Apple, chỉ chạy được trên máy Mac

#[path = "../../bieu-tuong.rs"]
mod icon;
mod mac;

use std::{
    env,
    error::Error,
    fs, io,
    path::{Path, PathBuf},
    process::{Command, ExitCode},
};

use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use ed25519_dalek::{Signer, SigningKey};
use serde_json::json;
use sha2::{Digest, Sha256};

type Result<T> = std::result::Result<T, Box<dyn Error>>;

const PUBLIC_KEY_FILE: &str = "khoa-cong-khai.txt";

/// Trên Windows dùng công cụ của Microsoft. Trên Mac và Linux dùng mingw-w64 để biên dịch chéo.
const WINDOWS_TARGET: &str = if cfg!(windows) {
    "x86_64-pc-windows-msvc"
} else {
    "x86_64-pc-windows-gnu"
};

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("Chưa đóng gói được: {e}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> Result<()> {
    let for_mac = match env::args().nth(1).as_deref() {
        None => false,
        Some("mac") if cfg!(target_os = "macos") => true,
        Some("mac") => return Err("bản Mac chỉ đóng gói được trên máy Mac".into()),
        Some(other) => return Err(format!("không hiểu {other:?}, chỉ có: mac").into()),
    };
    let root = env::var_os("CARGO_MANIFEST_DIR")
        .map(PathBuf::from)
        .and_then(|d| d.parent().map(Path::to_owned))
        .ok_or("chạy bằng pnpm tram-in:dong-goi")?;
    let version = fs::read_to_string(root.join("PHIEN-BAN"))?
        .trim()
        .to_owned();
    if !valid_version(&version) {
        return Err(format!("PHIEN-BAN phải có dạng 1.2.3, đang là {version:?}").into());
    }
    let key = signing_key(&root)?;
    let public = BASE64.encode(key.verifying_key().as_bytes());

    let out = env::var_os("TRAM_IN_DIR").map_or_else(|| root.join("phat-hanh"), PathBuf::from);
    fs::create_dir_all(&out)?;
    let (package, info_file, product) = if for_mac {
        let exe = build(&root, mac::TARGET, &version, &public)?;
        let package = out.join("TramIn-Mac.zip");
        mac::bundle(&exe, &version, &package)?;
        (package, "ban-mac.json", "PosCRM TramIn mac")
    } else {
        let exe = build(&root, WINDOWS_TARGET, &version, &public)?;
        let package = out.join("TramIn.exe");
        fs::copy(exe, &package)?;
        (package, "ban.json", "PosCRM TramIn")
    };

    let data = fs::read(&package)?;
    let sha: String = Sha256::digest(&data)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    // Phải giống Release::message() trong src/update.rs
    let message = format!("{product}\n{version}\n{sha}\n{}", data.len());
    let info = json!({
        "version": version,
        "sha256": sha,
        "size": data.len(),
        "signature": BASE64.encode(key.sign(message.as_bytes()).to_bytes()),
    });
    fs::write(out.join(info_file), format!("{info:#}\n"))?;
    println!(
        "Đã đóng gói Trạm in {version}: {} ({:.1} MB)",
        package.display(),
        data.len() as f64 / f64::from(1 << 20)
    );
    Ok(())
}

fn valid_version(v: &str) -> bool {
    let parts: Vec<&str> = v.split('.').collect();
    parts.len() == 3
        && parts
            .iter()
            .all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
}

/// Biên dịch bản dùng thật và trả về đường dẫn tệp chạy.
fn build(root: &Path, target: &str, version: &str, public: &str) -> Result<PathBuf> {
    let windows = target == WINDOWS_TARGET;
    let mut flags = Vec::new();
    if windows {
        // Gộp thư viện C vào tệp chạy: máy ở quán có thể chưa cài Visual C++ Redistributable.
        flags.push("-Ctarget-feature=+crt-static".to_owned());
    }
    // Không để đường dẫn trên máy đóng gói (có tên người dùng) nằm trong tệp chạy.
    let cargo_home = env::var_os("CARGO_HOME")
        .map(PathBuf::from)
        .or_else(|| Some(env::home_dir()?.join(".cargo")));
    for (path, name) in [(cargo_home, "cargo"), (Some(root.to_owned()), "tram-in")] {
        if let Some(path) = path {
            flags.push(format!("--remap-path-prefix={}={name}", path.display()));
        }
    }
    let cargo = env::var_os("CARGO").unwrap_or_else(|| "cargo".into());
    let status = Command::new(cargo)
        .current_dir(root)
        .args(["build", "--release", "--locked", "--package", "tram-in"])
        .args(["--target", target, "--target-dir", "target"])
        .env("CARGO_ENCODED_RUSTFLAGS", flags.join("\x1f"))
        .env("TRAM_IN_BAN", version)
        .env("TRAM_IN_KHOA_CONG_KHAI", public)
        .env("MACOSX_DEPLOYMENT_TARGET", mac::OLDEST)
        .status()?;
    if !status.success() {
        return Err(if cfg!(windows) || !windows {
            "biên dịch lỗi, xem các dòng ở trên".into()
        } else {
            format!(
                "biên dịch lỗi. Trên Mac cần: brew install mingw-w64 && rustup target add {target}"
            )
            .into()
        });
    }
    Ok(root
        .join("target")
        .join(target)
        .join("release")
        .join(if windows { "TramIn.exe" } else { "TramIn" }))
}

/// Đọc khóa ký ở ngoài thư mục mã nguồn, chưa có thì tạo. Mất khóa thì các trạm đang chạy không nhận bản mới
/// nữa, phải cài lại bằng tay từng máy.
fn signing_key(root: &Path) -> Result<SigningKey> {
    let testing = env::var_os("TRAM_IN_KHOA").map(PathBuf::from); // khóa thử, không ghi vào mã nguồn
    let path = match &testing {
        Some(p) => p.clone(),
        None => env::home_dir()
            .ok_or("không tìm thấy thư mục của người dùng")?
            .join(".poscrm")
            .join("tram-in.khoa"),
    };
    let public_file = root.join(PUBLIC_KEY_FILE);
    let known = fs::read_to_string(&public_file).unwrap_or_default();
    let known = known.trim();
    let at = path.display();
    let text = match fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            if !known.is_empty() && testing.is_none() {
                return Err(format!("không thấy khóa ký ở {at}. Chép khóa cũ về đó; nếu đã mất hẳn thì xóa {PUBLIC_KEY_FILE} rồi chạy lại và cài lại Trạm in ở từng máy").into());
            }
            let mut seed = [0; 32];
            getrandom::fill(&mut seed)?;
            let text = format!("{}\n", BASE64.encode(seed));
            write_secret(&path, &text)?;
            println!("Đã tạo khóa ký ở {at}. Cất thêm một bản ở nơi khác, đừng đưa vào mã nguồn.");
            text
        }
        Err(e) => return Err(e.into()),
    };
    let seed: [u8; 32] = BASE64
        .decode(text.trim())
        .ok()
        .and_then(|s| s.try_into().ok())
        .ok_or_else(|| format!("khóa ký ở {at} bị hỏng"))?;
    let key = SigningKey::from_bytes(&seed);
    if testing.is_none() {
        let public = BASE64.encode(key.verifying_key().as_bytes());
        if !known.is_empty() && known != public {
            return Err(format!(
                "khóa ký ở {at} không phải khóa đã dùng cho các trạm đang chạy ({PUBLIC_KEY_FILE})"
            )
            .into());
        }
        fs::write(public_file, format!("{public}\n"))?;
    }
    Ok(key)
}

fn write_secret(path: &Path, text: &str) -> io::Result<()> {
    use io::Write;
    let mut dir = fs::DirBuilder::new();
    dir.recursive(true);
    let mut file = fs::OpenOptions::new();
    file.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
        dir.mode(0o700);
        file.mode(0o600);
    }
    if let Some(parent) = path.parent() {
        dir.create(parent)?;
    }
    file.open(path)?.write_all(text.as_bytes())
}
