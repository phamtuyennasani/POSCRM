//! Cài, cập nhật và gỡ. Bấm đúp vào TramIn.exe là cài (hoặc cập nhật), rồi mở trang ghép với quán.

use std::{
    env, fs, io,
    net::{SocketAddr, TcpStream},
    os::windows::process::CommandExt,
    path::Path,
    process::{Command, ExitCode},
    ptr::null_mut,
    thread::sleep,
    time::{Duration, Instant},
};

use windows_service::{
    service::{
        Service, ServiceAccess, ServiceAction, ServiceActionType, ServiceErrorControl,
        ServiceFailureActions, ServiceFailureResetPeriod, ServiceInfo, ServiceStartType,
        ServiceState, ServiceType,
    },
    service_manager::{ServiceManager, ServiceManagerAccess},
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, ERROR_CANCELLED, WAIT_FAILED},
    Security::{GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation},
    System::{
        Registry::{
            HKEY_LOCAL_MACHINE, REG_DWORD, REG_SZ, RegDeleteKeyValueW, RegDeleteTreeW,
            RegSetKeyValueW,
        },
        Threading::{
            CREATE_NO_WINDOW, GetCurrentProcess, GetExitCodeProcess, INFINITE, OpenProcessToken,
            WaitForSingleObject,
        },
    },
    UI::{
        Shell::{
            FOLDERID_CommonPrograms, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW, ShellExecuteExW,
        },
        WindowsAndMessaging::{
            IDYES, MB_ICONERROR, MB_ICONINFORMATION, MB_ICONQUESTION, MB_YESNO, SW_HIDE,
        },
    },
};

use super::{
    APP_TITLE, SERVICE_NAME, check, data_dir, installed_exe, known_folder, message_box, open_page,
    page_url, program_dir, same_path, service, system_dir, tray, wide,
};
use crate::{
    Failure, LOCAL_ADDR, VERSION,
    config::with_suffix,
    describe,
    update::{set_aside, settle_swap},
};

const RUN_KEY: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run";
const UNINSTALL_KEY: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\PosCRMTramIn";
const QUIET: &str = "-im-lang";

/// Các lệnh khác với bấm đúp:
///
/// - `cai` cài, cần quyền quản trị; `go` gỡ sạch
/// - `dich-vu` Windows gọi khi bật máy; `khay` biểu tượng ở khay hệ thống
///
/// Thêm `-im-lang` để không hiện hộp thoại.
pub fn run(args: &[String]) -> ExitCode {
    let quiet = args.iter().any(|a| a == QUIET);
    match args.first().map(String::as_str) {
        Some("dich-vu") => service::run(),
        Some("khay") => {
            tray::run();
            ExitCode::SUCCESS
        }
        Some("cai") => finish(install(), "", quiet),
        Some("go") => {
            let question = "Gỡ Trạm in khỏi máy này? Máy sẽ ngừng in phiếu cho quán.";
            if !quiet && message_box(question, MB_YESNO | MB_ICONQUESTION) != IDYES {
                return ExitCode::SUCCESS;
            }
            let result = if elevated() {
                uninstall()
            } else {
                run_elevated("go")
            };
            finish(result, "Đã gỡ Trạm in.", quiet)
        }
        _ => double_click(),
    }
}

fn finish(result: Result<(), Failure>, done: &str, quiet: bool) -> ExitCode {
    if let Err(e) = result {
        let why = describe(&*e);
        if !quiet {
            message_box(&format!("Không làm được: {why}"), MB_ICONERROR);
        }
        eprintln!("{why}");
        return ExitCode::FAILURE;
    }
    if !done.is_empty() && !quiet {
        message_box(done, MB_ICONINFORMATION);
    }
    ExitCode::SUCCESS
}

fn double_click() -> ExitCode {
    let installed = env::current_exe().is_ok_and(|me| same_path(&me, &installed_exe()));
    if (!installed || !service_running())
        && let Err(e) = run_elevated("cai")
    {
        let why = describe(&*e);
        message_box(&format!("Chưa cài được Trạm in: {why}"), MB_ICONERROR);
        return ExitCode::FAILURE;
    }
    // Biểu tượng ở khay chạy bằng người đang dùng máy, không chạy bằng quyền quản trị.
    tray::start();
    let addr: SocketAddr = LOCAL_ADDR.parse().unwrap();
    for _ in 0..40 {
        // dịch vụ vừa bật, chờ trang mở được
        if TcpStream::connect_timeout(&addr, Duration::from_secs(1)).is_ok() {
            break;
        }
        sleep(Duration::from_millis(250));
    }
    open_page();
    ExitCode::SUCCESS
}

fn elevated() -> bool {
    let (mut token, mut info, mut size) = (null_mut(), TOKEN_ELEVATION::default(), 0);
    // SAFETY: `info` đủ chỗ cho TokenElevation, `token` được đóng lại sau khi hỏi.
    unsafe {
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return false;
        }
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            (&raw mut info).cast(),
            size_of::<TOKEN_ELEVATION>() as u32,
            &mut size,
        );
        CloseHandle(token);
        ok != 0 && info.TokenIsElevated != 0
    }
}

/// Chạy lại chính chương trình này với quyền quản trị và chờ xong.
fn run_elevated(command: &str) -> Result<(), Failure> {
    let (verb, me) = (wide("runas"), wide(env::current_exe()?));
    let parameters = wide(format!("{command} {QUIET}"));
    let mut info = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS,
        lpVerb: verb.as_ptr(),
        lpFile: me.as_ptr(),
        lpParameters: parameters.as_ptr(),
        nShow: SW_HIDE,
        ..Default::default()
    };
    let mut code = 0;
    // SAFETY: các chuỗi còn sống trong lúc gọi, hProcess do Windows trả về và được đóng lại.
    unsafe {
        check(ShellExecuteExW(&mut info)).map_err(|e| -> Failure {
            if e.raw_os_error() == Some(ERROR_CANCELLED as i32) {
                return "cần bấm Yes để cho phép cài đặt".into();
            }
            e.into()
        })?;
        let waited = WaitForSingleObject(info.hProcess, INFINITE) != WAIT_FAILED
            && GetExitCodeProcess(info.hProcess, &mut code) != 0;
        let error = io::Error::last_os_error();
        CloseHandle(info.hProcess);
        if !waited {
            return Err(error.into());
        }
    }
    if code != 0 {
        return Err(format!("Windows báo lỗi khi cài đặt (mã {code})").into());
    }
    Ok(())
}

fn service_running() -> bool {
    // Hỏi bằng quyền thường, không mở quyền điều khiển dịch vụ.
    let state = ServiceManager::local_computer(None::<&str>, ServiceManagerAccess::CONNECT)
        .and_then(|m| m.open_service(SERVICE_NAME, ServiceAccess::QUERY_STATUS))
        .and_then(|s| s.query_status());
    state.is_ok_and(|s| {
        matches!(
            s.current_state,
            ServiceState::Running | ServiceState::StartPending
        )
    })
}

fn service_manager() -> windows_service::Result<ServiceManager> {
    ServiceManager::local_computer(
        None::<&str>,
        ServiceManagerAccess::CONNECT | ServiceManagerAccess::CREATE_SERVICE,
    )
}

fn install() -> Result<(), Failure> {
    if !elevated() {
        return Err("cần quyền quản trị".into());
    }
    let me = env::current_exe()?;
    let manager = service_manager()?;
    stop_service(&manager)?;
    tray::close();

    let exe = installed_exe();
    fs::create_dir_all(program_dir())?;
    if !same_path(&me, &exe) {
        copy_exe(&me, &exe).map_err(|e| format!("không chép được chương trình: {e}"))?;
    }
    settle_swap(&exe);
    fs::create_dir_all(data_dir())?;
    service::protect_data(&data_dir())
        .map_err(|e| format!("không khóa được thư mục dữ liệu: {e}"))?;
    service::forget_bad_version();

    let s = register_service(&manager, &exe)
        .map_err(|e| format!("không tạo được dịch vụ: {}", describe(&e)))?;
    register_app(&exe)?;
    s.start::<&str>(&[])?;
    Ok(())
}

fn register_service(m: &ServiceManager, exe: &Path) -> windows_service::Result<Service> {
    // Không khai báo phụ thuộc Print Spooler: ai đó khởi động lại bộ in của Windows thì trạm bị dừng theo và
    // không được bật lại. Bộ in chưa sẵn sàng thì phiếu báo lỗi rồi thử lại như thường.
    let info = ServiceInfo {
        name: SERVICE_NAME.into(),
        display_name: APP_TITLE.into(),
        service_type: ServiceType::OWN_PROCESS,
        start_type: ServiceStartType::AutoStart,
        error_control: ServiceErrorControl::Normal,
        executable_path: exe.into(),
        launch_arguments: vec!["dich-vu".into()],
        dependencies: vec![],
        account_name: None, // tài khoản LocalSystem
        account_password: None,
    };
    let access = ServiceAccess::QUERY_STATUS | ServiceAccess::CHANGE_CONFIG | ServiceAccess::START;
    let s = match m.open_service(SERVICE_NAME, access) {
        Ok(s) => {
            s.change_config(&info)?;
            s
        }
        Err(_) => m.create_service(&info, access)?,
    };
    s.set_description("Nhận phiếu in từ máy chủ của quán và gửi tới máy in tại chi nhánh.")?;
    // Dừng vì lỗi, hoặc vừa thay bản mới, thì Windows tự bật lại.
    let restart = |seconds| ServiceAction {
        action_type: ServiceActionType::Restart,
        delay: Duration::from_secs(seconds),
    };
    s.update_failure_actions(ServiceFailureActions {
        reset_period: ServiceFailureResetPeriod::After(Duration::from_secs(24 * 3600)),
        reboot_msg: None,
        command: None,
        actions: Some(vec![restart(3), restart(5), restart(30)]),
    })?;
    s.set_failure_actions_on_non_crash_failures(true)?;
    Ok(s)
}

fn register_app(exe: &Path) -> io::Result<()> {
    let exe = exe.display();
    set_text(RUN_KEY, SERVICE_NAME, &format!("\"{exe}\" khay"))?;
    for (name, value) in [
        ("DisplayName", APP_TITLE.to_owned()),
        ("DisplayVersion", VERSION.to_owned()),
        ("Publisher", "PosCRM".to_owned()),
        ("DisplayIcon", exe.to_string()),
        ("UninstallString", format!("\"{exe}\" go")),
        ("QuietUninstallString", format!("\"{exe}\" go {QUIET}")),
    ] {
        set_text(UNINSTALL_KEY, name, &value)?;
    }
    for name in ["NoModify", "NoRepair"] {
        set_value(UNINSTALL_KEY, name, REG_DWORD, &1u32.to_le_bytes())?;
    }
    // Lối tắt trong menu Start mở trang của trạm.
    if let Some(menu) = known_folder(&FOLDERID_CommonPrograms) {
        let link = format!(
            "[InternetShortcut]\r\nURL={}\r\nIconFile={exe}\r\nIconIndex=0\r\n",
            page_url()
        );
        let _ = fs::write(menu.join(START_MENU_LINK), link);
    }
    Ok(())
}

const START_MENU_LINK: &str = "Tram in PosCRM.url";

fn set_text(key: &str, name: &str, value: &str) -> io::Result<()> {
    let bytes: Vec<u8> = wide(value).iter().flat_map(|c| c.to_le_bytes()).collect();
    set_value(key, name, REG_SZ, &bytes)
}

/// Ghi một giá trị trong HKEY_LOCAL_MACHINE, chưa có nhánh thì tạo.
fn set_value(key: &str, name: &str, kind: u32, value: &[u8]) -> io::Result<()> {
    let (key, name) = (wide(key), wide(name));
    // SAFETY: các chuỗi và dữ liệu còn sống trong lúc gọi, độ dài tính bằng byte.
    let code = unsafe {
        RegSetKeyValueW(
            HKEY_LOCAL_MACHINE,
            key.as_ptr(),
            name.as_ptr(),
            kind,
            value.as_ptr().cast(),
            value.len() as u32,
        )
    };
    match code {
        0 => Ok(()),
        code => Err(io::Error::from_raw_os_error(code as i32)),
    }
}

fn unregister_app() {
    let (run_key, name, uninstall_key) = (wide(RUN_KEY), wide(SERVICE_NAME), wide(UNINSTALL_KEY));
    // SAFETY: các chuỗi còn sống trong lúc gọi.
    unsafe {
        RegDeleteKeyValueW(HKEY_LOCAL_MACHINE, run_key.as_ptr(), name.as_ptr());
        RegDeleteTreeW(HKEY_LOCAL_MACHINE, uninstall_key.as_ptr());
    }
    if let Some(menu) = known_folder(&FOLDERID_CommonPrograms) {
        let _ = fs::remove_file(menu.join(START_MENU_LINK));
    }
}

/// Chép chương trình vào chỗ cài. Bản cũ có thể đang chạy ở khay nên đổi tên nó trước.
fn copy_exe(from: &Path, to: &Path) -> io::Result<()> {
    let tmp = with_suffix(to, ".tam");
    // Đọc rồi ghi thay vì fs::copy, để không chép theo dấu "tải từ internet" của Windows.
    fs::write(&tmp, fs::read(from)?)?;
    if to.exists() {
        set_aside(to).inspect_err(|_| {
            let _ = fs::remove_file(&tmp);
        })?;
    }
    fs::rename(&tmp, to)
}

fn stop_service(m: &ServiceManager) -> Result<(), Failure> {
    let access = ServiceAccess::QUERY_STATUS | ServiceAccess::STOP;
    let Ok(s) = m.open_service(SERVICE_NAME, access) else {
        return Ok(()); // chưa cài
    };
    let mut state = s.query_status()?.current_state;
    if !matches!(state, ServiceState::Stopped | ServiceState::StopPending) {
        state = s.stop()?.current_state;
    }
    let until = Instant::now() + Duration::from_secs(20);
    while state != ServiceState::Stopped {
        if Instant::now() > until {
            return Err("dịch vụ đang chạy không chịu dừng, khởi động lại máy rồi thử lại".into());
        }
        sleep(Duration::from_millis(300));
        state = s.query_status()?.current_state;
    }
    Ok(())
}

fn uninstall() -> Result<(), Failure> {
    let manager = service_manager()?;
    stop_service(&manager)?;
    if let Ok(s) = manager.open_service(SERVICE_NAME, ServiceAccess::DELETE) {
        s.delete()?;
    }
    tray::close();
    unregister_app();
    match fs::remove_dir_all(data_dir()) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e.into()),
        _ => {}
    }
    remove_program()?;
    Ok(())
}

/// Xóa thư mục chương trình. Chương trình đang chạy không tự xóa được mình nên nhờ một lệnh của Windows xóa sau.
fn remove_program() -> io::Result<()> {
    let dir = program_dir();
    if env::current_exe().is_ok_and(|me| same_path(&me, &installed_exe())) {
        return remove_later(&dir);
    }
    match fs::remove_dir_all(dir) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

/// Xóa `dir`, và thư mục cha nếu đã trống. Thử lại tới 10 phút vì hộp thoại báo xong có thể còn đang mở.
fn remove_later(dir: &Path) -> io::Result<()> {
    let system = system_dir()?;
    let parent = dir.parent().unwrap_or(dir).display();
    let dir = dir.display();
    // /d: không chạy lệnh tự động của người dùng bằng quyền quản trị.
    let script = format!(
        r#"/d /c "for /l %i in (1,1,300) do (ping -n 3 127.0.0.1 >nul & rmdir /s /q "{dir}" 2>nul & if not exist "{dir}" (rmdir "{parent}" 2>nul & exit))""#
    );
    Command::new(system.join("cmd.exe"))
        .raw_arg(script)
        .creation_flags(CREATE_NO_WINDOW)
        .current_dir(system)
        .spawn()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Đường dẫn cài có dấu cách ("Program Files"), và tệp chạy còn bị giữ lúc bắt đầu xóa.
    #[test]
    fn xoa_sau_khi_chuong_trinh_dung() {
        let temp = tempfile::tempdir().unwrap();
        let parent = temp.path().join("Program Files").join("PosCRM");
        let dir = parent.join("TramIn");
        fs::create_dir_all(&dir).unwrap();
        // Chương trình đang chạy thì Windows không cho xóa: ping giữ tệp của mình khoảng 5 giây.
        let exe = dir.join("TramIn.exe");
        fs::copy(system_dir().unwrap().join("ping.exe"), &exe).unwrap();
        let mut running = Command::new(&exe)
            .args(["-n", "6", "127.0.0.1"])
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();
        remove_later(&dir).unwrap();
        running.wait().unwrap();
        let until = Instant::now() + Duration::from_secs(20);
        while parent.exists() && Instant::now() < until {
            sleep(Duration::from_millis(100));
        }
        assert!(!parent.exists(), "còn sót thư mục chương trình");
        assert!(
            temp.path().join("Program Files").exists(),
            "xóa lố ra ngoài"
        );
    }

    #[test]
    fn chua_cai_thi_dich_vu_khong_chay() {
        if !installed_exe().exists() {
            assert!(!service_running());
        }
    }
}
