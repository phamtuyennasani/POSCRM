//! Gói TramIn.app cho Mac chip Apple.

use std::{fs, path::Path, process::Command};

use crate::{Result, icon};

pub const TARGET: &str = "aarch64-apple-darwin";
pub const OLDEST: &str = "13.0";

/// Đặt chương trình vào TramIn.app, ký tạm, rồi nén thành `package`.
pub fn bundle(exe: &Path, version: &str, package: &Path) -> Result<()> {
    let app = exe.with_file_name("TramIn.app");
    if app.exists() {
        fs::remove_dir_all(&app)?;
    }
    let contents = app.join("Contents");
    for dir in ["MacOS", "Resources"] {
        fs::create_dir_all(contents.join(dir))?;
    }
    fs::copy(exe, contents.join("MacOS/TramIn"))?;
    fs::write(contents.join("Resources/bieu-tuong.icns"), icns())?;
    fs::write(contents.join("Info.plist"), info(version))?;
    // Chưa có chứng thư của Apple nên ký tạm ("-"): thiếu chữ ký này thì chip Apple không cho chạy, và macOS báo
    // bộ cài tải về "bị hỏng" thay vì cho người dùng chọn Vẫn mở.
    run(Command::new("/usr/bin/codesign")
        .args(["--force", "--sign", "-"])
        .arg(&app))?;
    run(Command::new("/usr/bin/codesign")
        .args(["--verify", "--strict"])
        .arg(&app))?;
    let _ = fs::remove_file(package);
    run(Command::new("/usr/bin/ditto")
        .args(["-c", "-k", "--norsrc", "--noextattr", "--keepParent"])
        .args([app.as_path(), package]))
}

fn run(command: &mut Command) -> Result<()> {
    let out = command.output()?;
    if out.status.success() {
        return Ok(());
    }
    let why = String::from_utf8_lossy(&out.stderr);
    Err(format!("{}: {}", command.get_program().display(), why.trim()).into())
}

/// LSUIElement: không hiện ở Dock, chỉ cài rồi mở trang của trạm.
fn info(version: &str) -> String {
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>vn.poscrm.tramin</string>
  <key>CFBundleName</key><string>TramIn</string>
  <key>CFBundleDisplayName</key><string>TramIn</string>
  <key>CFBundleExecutable</key><string>TramIn</string>
  <key>CFBundleIconFile</key><string>bieu-tuong</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>{version}</string>
  <key>CFBundleVersion</key><string>{version}</string>
  <key>CFBundleDevelopmentRegion</key><string>vi</string>
  <key>LSMinimumSystemVersion</key><string>{OLDEST}</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
"#
    )
}

/// Tệp .icns: phần đầu rồi các ảnh PNG, mỗi ảnh có tên theo kích thước.
fn icns() -> Vec<u8> {
    const MARGIN: f64 = 100.0 / 1024.0; // lề của mẫu biểu tượng macOS
    let mut images = Vec::new();
    for (name, size) in [
        (b"ic11", 32),
        (b"ic12", 64),
        (b"ic07", 128),
        (b"ic08", 256),
        (b"ic09", 512),
        (b"ic10", 1024),
    ] {
        let png = icon::draw(size, MARGIN);
        images.extend(name);
        images.extend((png.len() as u32 + 8).to_be_bytes());
        images.extend(png);
    }
    let mut out = b"icns".to_vec();
    out.extend((images.len() as u32 + 8).to_be_bytes());
    out.extend(images);
    out
}
