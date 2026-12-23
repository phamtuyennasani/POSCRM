//! Cài, cập nhật và gỡ. Mở TramIn.app là cài (hoặc cập nhật), rồi mở trang ghép với quán.

use std::{
    env, fs, io,
    net::{SocketAddr, TcpStream},
    os::unix::fs::{DirBuilderExt, PermissionsExt},
    path::{Path, PathBuf},
    process::{Command, ExitCode},
    thread::sleep,
    time::{Duration, Instant},
};

use super::{APP_TITLE, open_page, service, tray};
use crate::{
    Failure, LOCAL_ADDR, VERSION,
    config::with_suffix,
    describe, status,
    update::{newer, settle_swap},
};

/// Tên việc chạy nền và việc hiện biểu tượng trong launchd.
const SERVICE_LABEL: &str = "vn.poscrm.tramin";
const TRAY_LABEL: &str = "vn.poscrm.tramin.khay";
const EXE_NAME: &str = "TramIn";
pub const DATA_DIR: &str = "du-lieu";
const QUIET: &str = "-im-lang";
const ROOT: &str = "-goc";

/// Các chỗ trạm đặt tệp. Chạy thử thì cài vào một thư mục riêng, bằng quyền của người dùng, không đụng tới máy.
pub struct Layout {
    root: PathBuf,
    real: bool,
}

impl Layout {
    fn from_args(args: &[String]) -> Self {
        let at = args.iter().position(|a| a == ROOT);
        match at.and_then(|i| args.get(i + 1)) {
            Some(root) => Self {
                root: root.into(),
                real: false,
            },
            None => Self {
                root: "/".into(),
                real: true,
            },
        }
    }

    /// Chỉ root ghi được vào đây. /Applications thì mọi quản trị viên đều ghi được, nên chương trình chạy bằng
    /// quyền root không đặt ở đó.
    fn program_dir(&self) -> PathBuf {
        self.root.join("Library/PosCRM/TramIn")
    }
    fn exe(&self) -> PathBuf {
        self.program_dir().join(EXE_NAME)
    }
    fn data_dir(&self) -> PathBuf {
        self.program_dir().join(DATA_DIR)
    }
    /// Để người dùng mở lại trang của trạm từ thư mục Ứng dụng.
    fn app(&self) -> PathBuf {
        self.root.join("Applications/TramIn.app")
    }
    fn service_plist(&self) -> PathBuf {
        self.root
            .join(format!("Library/LaunchDaemons/{SERVICE_LABEL}.plist"))
    }
    fn tray_plist(&self) -> PathBuf {
        self.root
            .join(format!("Library/LaunchAgents/{TRAY_LABEL}.plist"))
    }
    fn domain(&self) -> String {
        if self.real {
            "system".into()
        } else {
            user_domain(user_id())
        }
    }
    /// Thêm vào cuối mỗi lệnh gọi lại chính chương trình này.
    fn arguments(&self) -> Vec<String> {
        if self.real {
            return Vec::new();
        }
        vec![ROOT.into(), self.root.display().to_string()]
    }
}

fn user_id() -> u32 {
    // SAFETY: chỉ đọc số của người đang dùng.
    unsafe { libc::getuid() }
}

fn user_domain(uid: u32) -> String {
    format!("gui/{uid}")
}

/// Các lệnh khác với mở TramIn.app:
///
/// - `cai` cài, cần quyền root; `go` gỡ sạch
/// - `dich-vu` launchd gọi khi bật máy; `khay` biểu tượng ở thanh menu
///
/// Thêm `-im-lang` để không hiện hộp thoại, `-goc thư-mục` để cài thử vào một thư mục riêng.
pub fn run(args: &[String]) -> ExitCode {
    let layout = Layout::from_args(args);
    let quiet = args.iter().any(|a| a == QUIET);
    match args.first().map(String::as_str) {
        Some("dich-vu") => service::run(),
        Some("khay") => tray::run(layout),
        Some("cai") => report(install(&layout)),
        Some("go") => remove(&layout, quiet),
        _ => open_app(&layout),
    }
}

fn report(result: Result<(), Failure>) -> ExitCode {
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{}", describe(&*e));
            ExitCode::FAILURE
        }
    }
}

fn open_app(layout: &Layout) -> ExitCode {
    let running = status::ask(Duration::from_secs(2));
    // Trạm tự cập nhật nên có thể mới hơn chương trình trong thư mục Ứng dụng: khi đó chỉ mở trang.
    if running.is_none_or(|s| newer(VERSION, &s.version)) {
        let result = if layout.real {
            install_with_password()
        } else {
            install(layout)
        };
        if let Err(e) = result {
            let why = describe(&*e);
            eprintln!("{why}");
            tray::alert("Chưa cài được Trạm in", &why, &["Đóng"]);
            return ExitCode::FAILURE;
        }
    }
    show_tray(layout);
    let addr: SocketAddr = LOCAL_ADDR.parse().unwrap();
    for _ in 0..40 {
        // trạm vừa bật, chờ trang mở được
        if TcpStream::connect_timeout(&addr, Duration::from_secs(1)).is_ok() {
            break;
        }
        sleep(Duration::from_millis(250));
    }
    open_page();
    ExitCode::SUCCESS
}

fn remove(layout: &Layout, quiet: bool) -> ExitCode {
    let question = "Máy này sẽ ngừng in phiếu cho quán. Muốn dùng lại thì cài và ghép mã mới.";
    if !quiet && tray::alert("Gỡ Trạm in khỏi máy này?", question, &["Gỡ", "Giữ lại"]) != 0
    {
        return ExitCode::SUCCESS;
    }
    let result = if !layout.real || is_root() {
        uninstall(layout)
    } else {
        env::current_exe().map_err(Failure::from).and_then(|me| {
            run_as_root(&me, "go", "Trạm in PosCRM cần mật khẩu để gỡ khỏi máy này.")
        })
    };
    if !quiet {
        match &result {
            Err(e) => {
                tray::alert("Chưa gỡ được Trạm in", &describe(&**e), &["Đóng"]);
            }
            Ok(()) if layout.app().exists() => {
                let left = "Còn TramIn trong thư mục Ứng dụng, kéo vào Thùng rác là xong.";
                tray::alert("Đã gỡ Trạm in", left, &["Đóng"]);
            }
            Ok(()) => {
                tray::alert("Đã gỡ Trạm in", "", &["Đóng"]);
            }
        }
    }
    report(result)
}

/// Gỡ từ menu của biểu tượng: chạy riêng, vì gỡ thì tắt luôn biểu tượng.
pub fn start_removing(layout: &Layout) {
    use std::os::unix::process::CommandExt;
    let _ = Command::new(layout.exe())
        .arg("go")
        .args(layout.arguments())
        .process_group(0) // launchd tắt biểu tượng thì tắt cả nhóm của nó
        .spawn();
}

fn is_root() -> bool {
    // SAFETY: chỉ đọc quyền của tiến trình này.
    unsafe { libc::geteuid() == 0 }
}

/// Gói chương trình mà `exe` nằm trong đó, nếu có.
fn bundle_of(exe: &Path) -> Option<&Path> {
    exe.ancestors()
        .nth(3)
        .filter(|p| p.extension().is_some_and(|e| e == "app"))
}

/// Chép sang chỗ tạm rồi mới xin quyền root, để không phụ thuộc chỗ bộ cài đang nằm: macOS giữ riêng thư mục Tải
/// về, và chạy chương trình vừa tải từ một chỗ ẩn chỉ đọc.
fn install_with_password() -> Result<(), Failure> {
    let me = env::current_exe()?;
    let stage = env::temp_dir().join(format!("TramIn-cai-{}", std::process::id()));
    fs::DirBuilder::new().mode(0o700).create(&stage)?;
    let result = (|| {
        let exe = match bundle_of(&me) {
            Some(bundle) => {
                let copy = stage.join("TramIn.app");
                copy_bundle(bundle, &copy)?;
                copy.join(me.strip_prefix(bundle)?)
            }
            None => {
                let copy = stage.join(EXE_NAME);
                copy_exe(&me, &copy)?;
                copy
            }
        };
        run_as_root(
            &exe,
            "cai",
            "Trạm in PosCRM cần mật khẩu để cài vào máy này.",
        )
    })();
    let _ = fs::remove_dir_all(&stage);
    result
}

/// Chạy `exe` bằng quyền root và chờ xong. macOS tự hỏi mật khẩu, trạm không thấy mật khẩu.
fn run_as_root(exe: &Path, command: &str, prompt: &str) -> Result<(), Failure> {
    const SCRIPT: &str = r#"on run argv
  try
    do shell script (item 1 of argv) with prompt (item 2 of argv) with administrator privileges
  on error why number code
    return (code as text) & " " & why
  end try
  return ""
end run"#;
    let shell = format!("{} {command} {QUIET}", quoted(exe));
    let out = Command::new("/usr/bin/osascript")
        .args(["-e", SCRIPT, &shell, prompt])
        .output()?;
    let reply = String::from_utf8_lossy(&out.stdout);
    match reply.trim().split_once(' ') {
        Some(("-128", _)) => Err("cần nhập mật khẩu máy Mac để cho phép".into()),
        Some((_, why)) => Err(why.to_owned().into()),
        None if !out.status.success() => Err(String::from_utf8_lossy(&out.stderr)
            .trim()
            .to_owned()
            .into()),
        None => Ok(()),
    }
}

/// Đặt trong dấu nháy đơn để sh không hiểu nhầm ký tự nào.
fn quoted(path: &Path) -> String {
    format!("'{}'", path.display().to_string().replace('\'', r"'\''"))
}

fn install(layout: &Layout) -> Result<(), Failure> {
    if layout.real && !is_root() {
        return Err("cần quyền quản trị".into());
    }
    let me = env::current_exe()?;
    stop_job(&layout.domain(), SERVICE_LABEL)?;

    let exe = layout.exe();
    let dir = layout.program_dir();
    fs::create_dir_all(&dir)?;
    // Biểu tượng chạy bằng người dùng thường, phải đọc được chương trình.
    for dir in dir.ancestors().take(2) {
        fs::set_permissions(dir, fs::Permissions::from_mode(0o755))?;
    }
    if me.canonicalize()? != exe.canonicalize().unwrap_or_default() {
        copy_exe(&me, &exe).map_err(|e| format!("không chép được chương trình: {e}"))?;
    }
    settle_swap(&exe);
    let data = layout.data_dir();
    match fs::DirBuilder::new().mode(0o700).create(&data) {
        Err(e) if e.kind() != io::ErrorKind::AlreadyExists => return Err(e.into()),
        _ => fs::set_permissions(&data, fs::Permissions::from_mode(0o700))?,
    }
    service::forget_bad_version(&data);
    if let Some(bundle) = bundle_of(&me)
        && let Err(e) = put_app(bundle, &layout.app())
    {
        // Chỉ là lối tắt, thiếu nó trạm vẫn in.
        eprintln!("Chưa chép được vào thư mục Ứng dụng: {e}");
    }

    let tray = [
        &[exe.display().to_string(), "khay".into()],
        &*layout.arguments(),
    ]
    .concat();
    write_plist(&layout.tray_plist(), TRAY_LABEL, &tray, TRAY_RULES)?;
    let service = [exe.display().to_string(), "dich-vu".into()];
    write_plist(
        &layout.service_plist(),
        SERVICE_LABEL,
        &service,
        SERVICE_RULES,
    )?;
    start_job(&layout.domain(), SERVICE_LABEL, &layout.service_plist())
        .map_err(|e| format!("không bật được trạm: {e}").into())
}

/// KeepAlive: dừng vì lỗi, hoặc vừa thay bản mới, thì bật lại. Interactive: không để macOS làm chậm lúc in.
const SERVICE_RULES: &str = "  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>ExitTimeOut</key><integer>20</integer>
  <key>ProcessType</key><string>Interactive</string>
";
/// Người dùng ẩn biểu tượng thì thôi, lần đăng nhập sau mới hiện lại. Bật lại ngay khi vừa cập nhật.
const TRAY_RULES: &str = "  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>LimitLoadToSessionType</key><string>Aqua</string>
  <key>ProcessType</key><string>Interactive</string>
";

fn write_plist(path: &Path, label: &str, args: &[String], rules: &str) -> io::Result<()> {
    let args: String = args
        .iter()
        .map(|a| {
            let a = a.replace('&', "&amp;").replace('<', "&lt;");
            format!("<string>{a}</string>")
        })
        .collect();
    let text = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>{label}</string>
  <key>ProgramArguments</key><array>{args}</array>
  <key>RunAtLoad</key><true/>
{rules}</dict>
</plist>
"#
    );
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::write(path, text)?;
    // launchd không nhận tệp mà người khác sửa được.
    fs::set_permissions(path, fs::Permissions::from_mode(0o644))
}

/// Đọc rồi ghi thay vì chép, để không mang theo dấu "tải từ internet" của macOS. Đổi tên vào chỗ cũ chứ không ghi
/// đè, vì ghi đè lên chương trình đang chạy thì macOS tắt nó.
fn copy_exe(from: &Path, to: &Path) -> io::Result<()> {
    let tmp = with_suffix(to, ".tam");
    fs::write(&tmp, fs::read(from)?)?;
    fs::set_permissions(&tmp, fs::Permissions::from_mode(0o755))?;
    fs::rename(&tmp, to)
}

fn copy_bundle(from: &Path, to: &Path) -> Result<(), Failure> {
    let out = Command::new("/usr/bin/ditto")
        .arg("--noqtn")
        .args([from, to])
        .output()?;
    if !out.status.success() {
        let why = String::from_utf8_lossy(&out.stderr);
        return Err(format!("không chép được bộ cài: {}", why.trim()).into());
    }
    Ok(())
}

fn put_app(from: &Path, to: &Path) -> Result<(), Failure> {
    if from.canonicalize()? == to.canonicalize().unwrap_or_default() {
        return Ok(());
    }
    let tmp = to.with_file_name(".TramIn.app.tam");
    let _ = fs::remove_dir_all(&tmp);
    if let Some(dir) = to.parent() {
        fs::create_dir_all(dir)?;
    }
    copy_bundle(from, &tmp)?;
    let _ = fs::remove_dir_all(to);
    fs::rename(&tmp, to).map_err(|e| {
        let _ = fs::remove_dir_all(&tmp);
        e.into()
    })
}

fn launchctl(args: &[&str]) -> Result<(), String> {
    let out = Command::new("/bin/launchctl")
        .args(args)
        .output()
        .map_err(|e| e.to_string())?;
    if out.status.success() {
        return Ok(());
    }
    Err(String::from_utf8_lossy(&out.stderr).trim().to_owned())
}

fn loaded(target: &str) -> bool {
    launchctl(&["print", target]).is_ok()
}

fn stop_job(domain: &str, label: &str) -> Result<(), Failure> {
    let target = format!("{domain}/{label}");
    let until = Instant::now() + Duration::from_secs(25);
    while loaded(&target) {
        if Instant::now() > until {
            return Err("trạm đang chạy không chịu dừng, khởi động lại máy rồi thử lại".into());
        }
        let _ = launchctl(&["bootout", &target]);
        sleep(Duration::from_millis(300));
    }
    Ok(())
}

fn start_job(domain: &str, label: &str, plist: &Path) -> Result<(), String> {
    let target = format!("{domain}/{label}");
    let plist = plist.display().to_string();
    // Người dùng từng tắt trong Cài đặt hệ thống thì launchd nhớ, phải bật lại.
    let _ = launchctl(&["enable", &target]);
    let mut result = Ok(());
    // Vừa tắt việc cũ thì launchd có thể chưa nhận việc mới ngay.
    for _ in 0..10 {
        result = launchctl(&["bootstrap", domain, &plist]);
        if result.is_ok() || loaded(&target) {
            return Ok(());
        }
        sleep(Duration::from_millis(500));
    }
    result
}

/// Hiện biểu tượng cho người đang dùng máy.
fn show_tray(layout: &Layout) {
    let domain = user_domain(user_id());
    if start_job(&domain, TRAY_LABEL, &layout.tray_plist()).is_ok() {
        // Đã có sẵn trong launchd nhưng người dùng từng ẩn thì mở lại; đang mở thì lệnh này không làm gì.
        let _ = launchctl(&["kickstart", &format!("{domain}/{TRAY_LABEL}")]);
    }
}

/// Những người đang mở biểu tượng, vì máy có thể có nhiều người cùng đăng nhập.
fn tray_users(layout: &Layout) -> Vec<u32> {
    let Ok(out) = Command::new("/bin/ps")
        .args(["-axo", "uid=,command="])
        .output()
    else {
        return Vec::new();
    };
    let command = format!("{} khay", layout.exe().display());
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|line| line.trim_start().split_once(' '))
        .filter(|(_, what)| what.trim_start().starts_with(&command))
        .filter_map(|(uid, _)| uid.parse().ok())
        .collect()
}

fn uninstall(layout: &Layout) -> Result<(), Failure> {
    stop_job(&layout.domain(), SERVICE_LABEL)?;
    for uid in tray_users(layout) {
        stop_job(&user_domain(uid), TRAY_LABEL)?;
    }
    for plist in [layout.service_plist(), layout.tray_plist()] {
        gone(fs::remove_file(plist))?;
    }
    let dir = layout.program_dir();
    gone(fs::remove_dir_all(&dir))?;
    if let Some(parent) = dir.parent() {
        let _ = fs::remove_dir(parent); // chỉ xóa được khi đã trống
    }
    let _ = fs::remove_dir_all(layout.app());
    Ok(())
}

/// Không có sẵn thì cũng coi như đã xóa.
fn gone(result: io::Result<()>) -> io::Result<()> {
    match result {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

/// Câu hiện khi rê chuột vào biểu tượng.
pub fn tip(label: &str) -> String {
    format!("{APP_TITLE}: {label}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duong_dan_co_dau_nhay() {
        let path = Path::new("/tmp/máy của 'Quầy' $(ls)/TramIn");
        let out = Command::new("/bin/sh")
            .args(["-c", &format!("printf %s {}", quoted(path))])
            .output()
            .unwrap();
        assert_eq!(
            String::from_utf8(out.stdout).unwrap(),
            path.to_str().unwrap()
        );
    }

    #[test]
    fn nhan_ra_goi_chuong_trinh() {
        let exe = Path::new("/Users/a/Downloads/TramIn.app/Contents/MacOS/TramIn");
        assert_eq!(
            bundle_of(exe),
            Some(Path::new("/Users/a/Downloads/TramIn.app"))
        );
        assert_eq!(bundle_of(Path::new("/Library/PosCRM/TramIn/TramIn")), None);
    }

    /// Tệp giao cho launchd phải đọc được, kể cả khi đường dẫn có ký tự đặc biệt.
    #[test]
    fn tep_launchd_dung_dinh_dang() {
        let dir = tempfile::tempdir().unwrap();
        for rules in [SERVICE_RULES, TRAY_RULES] {
            let path = dir.path().join("a/b.plist");
            write_plist(&path, "thu", &["/a & <b>/TramIn".into()], rules).unwrap();
            let out = Command::new("/usr/bin/plutil")
                .args(["-extract", "ProgramArguments.0", "raw", "-o", "-"])
                .arg(&path)
                .output()
                .unwrap();
            assert_eq!(
                String::from_utf8_lossy(&out.stdout).trim(),
                "/a & <b>/TramIn"
            );
        }
    }
}
