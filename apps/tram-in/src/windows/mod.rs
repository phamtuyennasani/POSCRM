//! Phần chỉ có trên Windows: dịch vụ, cài và gỡ, bộ in, biểu tượng ở khay.

mod install;
mod service;
mod spool;
mod tray;

use std::{
    io,
    os::windows::{ffi::OsStringExt, io::AsRawSocket},
    path::{Path, PathBuf},
    ptr::{null, null_mut},
};

use windows_sys::{
    Win32::{
        Foundation::{LocalFree, SYSTEMTIME},
        Networking::WinSock::{
            SIO_TCP_INFO, TCP_INFO_v0, TCPSTATE_FIN_WAIT_2, TCPSTATE_TIME_WAIT, WSAIoctl,
        },
        Security::Cryptography::{
            CRYPT_INTEGER_BLOB, CRYPTPROTECT_LOCAL_MACHINE, CRYPTPROTECT_UI_FORBIDDEN,
            CryptProtectData, CryptUnprotectData,
        },
        System::{
            Com::CoTaskMemFree,
            SystemInformation::{
                ComputerNamePhysicalDnsHostname, GetComputerNameExW, GetLocalTime,
                GetSystemDirectoryW,
            },
            Threading::{GetCurrentProcess, SetProcessWorkingSetSize},
        },
        UI::{
            Shell::{FOLDERID_ProgramFiles, SHGetKnownFolderPath, ShellExecuteW},
            WindowsAndMessaging::{MB_SETFOREGROUND, MessageBoxW, SW_SHOWNORMAL},
        },
    },
    core::{BOOL, GUID, PCWSTR},
};

pub use install::run;
pub use service::setup_updater;
pub use spool::{send_system, system_printers};

use crate::{Failure, LOCAL_ADDR, printer::Delivery};

/// Tên hệ điều hành báo cho máy chủ, để nhận đúng bản cập nhật.
pub const NAME: &str = "windows";

const APP_TITLE: &str = "Trạm in PosCRM";
const SERVICE_NAME: &str = "PosCRMTramIn";
const EXE_NAME: &str = "TramIn.exe";

fn page_url() -> String {
    format!("http://{LOCAL_ADDR}/")
}

fn program_dir() -> PathBuf {
    known_folder(&FOLDERID_ProgramFiles)
        .unwrap_or_else(|| r"C:\Program Files".into())
        .join(r"PosCRM\TramIn")
}

fn installed_exe() -> PathBuf {
    program_dir().join(EXE_NAME)
}

/// Giữ cấu hình, sổ phiếu, nhật ký; chỉ Windows và quản trị viên đọc được. Nằm trong Program Files chứ không ở
/// ProgramData, vì ProgramData cho người dùng thường tạo sẵn thư mục trùng tên trước khi cài.
fn data_dir() -> PathBuf {
    program_dir().join("du-lieu")
}

fn known_folder(id: &GUID) -> Option<PathBuf> {
    let mut raw = null_mut();
    // SAFETY: Windows cấp vùng nhớ cho `raw`, đọc xong thì trả lại bằng CoTaskMemFree.
    unsafe {
        let ok = SHGetKnownFolderPath(id, 0, null_mut(), &mut raw) >= 0;
        let path = ok.then(|| wide_os(raw));
        CoTaskMemFree(raw.cast());
        path
    }
}

fn system_dir() -> io::Result<PathBuf> {
    let mut buf = [0u16; 260];
    // SAFETY: độ dài truyền vào đúng bằng độ dài vùng nhớ.
    let n = unsafe { GetSystemDirectoryW(buf.as_mut_ptr(), buf.len() as u32) } as usize;
    if n == 0 || n > buf.len() {
        return Err(io::Error::last_os_error());
    }
    Ok(std::ffi::OsString::from_wide(&buf[..n]).into())
}

/// Giờ trên máy, dạng 22/12 21:05:09.
pub fn clock() -> String {
    let mut t = SYSTEMTIME::default();
    // SAFETY: Windows chỉ ghi vào `t`.
    unsafe { GetLocalTime(&mut t) };
    format!(
        "{:02}/{:02} {:02}:{:02}:{:02}",
        t.wDay, t.wMonth, t.wHour, t.wMinute, t.wSecond
    )
}

/// Trả lại cho Windows phần bộ nhớ chỉ dùng lúc khởi động. Gọi khi đã rảnh; phần nào cần lại thì Windows tự nạp.
pub fn trim_memory() {
    // SAFETY: hai số -1 là cách Windows quy định để thu gọn bộ nhớ của chính tiến trình này.
    unsafe { SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX) };
}

pub fn computer_name() -> String {
    let mut buf = [0u16; 256];
    let mut n = buf.len() as u32;
    // SAFETY: `n` là độ dài vùng nhớ, Windows ghi lại số ký tự đã dùng.
    let ok =
        unsafe { GetComputerNameExW(ComputerNamePhysicalDnsHostname, buf.as_mut_ptr(), &mut n) };
    if ok == 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..n as usize])
}

/// Chuỗi UTF-16 có số 0 ở cuối để đưa cho Windows. Phải giữ biến này tới khi gọi xong.
fn wide(s: impl AsRef<std::ffi::OsStr>) -> Vec<u16> {
    use std::os::windows::ffi::OsStrExt;
    s.as_ref()
        .encode_wide()
        .filter(|c| *c != 0)
        .chain([0])
        .collect()
}

/// # Safety
/// `p` là con trỏ rỗng hoặc trỏ tới chuỗi UTF-16 kết thúc bằng số 0.
unsafe fn wide_slice<'a>(p: PCWSTR) -> &'a [u16] {
    if p.is_null() {
        return &[];
    }
    unsafe {
        let len = (0..).take_while(|i| *p.add(*i) != 0).count();
        std::slice::from_raw_parts(p, len)
    }
}

/// # Safety
/// Như [`wide_slice`].
unsafe fn wide_string(p: PCWSTR) -> String {
    String::from_utf16_lossy(unsafe { wide_slice(p) })
}

/// # Safety
/// Như [`wide_slice`].
unsafe fn wide_os(p: PCWSTR) -> PathBuf {
    std::ffi::OsString::from_wide(unsafe { wide_slice(p) }).into()
}

/// Đổi kết quả đúng/sai của Windows thành lỗi có lý do.
fn check(ok: BOOL) -> io::Result<()> {
    if ok == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

/// Windows giữ số đếm cả khi kết nối đã đứt, nên báo hết dữ liệu trước cũng được.
pub const COUNT_FIRST: bool = false;

/// Hỏi Windows máy in đã xác nhận nhận được bao nhiêu byte. Windows nhận cả phiếu vào bộ nhớ của mình ngay khi
/// gửi, nên gửi không lỗi chưa có nghĩa là máy in đã nhận. Windows 10 trước bản 1703 không trả lời được.
pub fn delivery(conn: &tokio::net::TcpStream, len: usize) -> Option<Delivery> {
    let (version, mut info, mut size) = (0u32, TCP_INFO_v0::default(), 0);
    // SAFETY: truyền đúng độ dài của hai vùng nhớ, và gọi kiểu chờ xong mới trả về.
    let result = unsafe {
        WSAIoctl(
            conn.as_raw_socket() as usize,
            SIO_TCP_INFO,
            (&raw const version).cast(),
            size_of::<u32>() as u32,
            (&raw mut info).cast(),
            size_of::<TCP_INFO_v0>() as u32,
            &mut size,
            null_mut(),
            None,
        )
    };
    if result != 0 {
        return None;
    }
    let bytes = info.BytesOut.saturating_sub(info.BytesInFlight.into());
    // Máy in xác nhận cả lời báo "hết dữ liệu" của trạm thì chắc chắn đã nhận đủ phần trước đó. Kết nối đã đóng
    // thì chỉ còn cách đếm, trừ đi phần phải gửi lại để không đếm dư.
    let all = matches!(info.State, TCPSTATE_FIN_WAIT_2 | TCPSTATE_TIME_WAIT)
        || bytes.saturating_sub(info.BytesRetrans.into()) >= len as u64;
    Some(Delivery { bytes, all })
}

fn message_box(text: &str, style: u32) -> i32 {
    let (text, title) = (wide(text), wide(APP_TITLE));
    // SAFETY: hai chuỗi còn sống tới khi hộp thoại đóng.
    unsafe {
        MessageBoxW(
            null_mut(),
            text.as_ptr(),
            title.as_ptr(),
            style | MB_SETFOREGROUND,
        )
    }
}

fn open_page() {
    let (verb, url) = (wide("open"), wide(page_url()));
    // SAFETY: hai chuỗi còn sống trong lúc gọi.
    unsafe {
        ShellExecuteW(
            null_mut(),
            verb.as_ptr(),
            url.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        );
    }
}

fn same_path(a: &Path, b: &Path) -> bool {
    matches!((a.canonicalize(), b.canonicalize()), (Ok(a), Ok(b)) if a == b)
}

// ── Mã hóa khóa của trạm theo máy (DPAPI) ──

const ENTROPY: &[u8] = b"PosCRM TramIn";

fn blob(b: &[u8]) -> CRYPT_INTEGER_BLOB {
    CRYPT_INTEGER_BLOB {
        cbData: b.len() as u32,
        pbData: b.as_ptr().cast_mut(),
    }
}

/// # Safety
/// `b` là kết quả của CryptProtectData hoặc CryptUnprotectData.
unsafe fn take_blob(b: CRYPT_INTEGER_BLOB) -> Vec<u8> {
    unsafe {
        let out = std::slice::from_raw_parts(b.pbData, b.cbData as usize).to_vec();
        LocalFree(b.pbData.cast());
        out
    }
}

pub fn seal(b: &[u8]) -> Result<Vec<u8>, Failure> {
    let mut out = blob(&[]);
    // SAFETY: Windows chỉ đọc hai vùng dữ liệu vào, và cấp vùng nhớ mới cho `out`.
    unsafe {
        check(CryptProtectData(
            &blob(b),
            null(),
            &blob(ENTROPY),
            null(),
            null(),
            CRYPTPROTECT_UI_FORBIDDEN | CRYPTPROTECT_LOCAL_MACHINE,
            &mut out,
        ))?;
        Ok(take_blob(out))
    }
}

pub fn unseal(b: &[u8]) -> Result<Vec<u8>, Failure> {
    let mut out = blob(&[]);
    // SAFETY: như `seal`.
    unsafe {
        check(CryptUnprotectData(
            &blob(b),
            null_mut(),
            &blob(ENTROPY),
            null(),
            null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut out,
        ))?;
        Ok(take_blob(out))
    }
}
