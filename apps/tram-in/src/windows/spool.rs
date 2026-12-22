//! In máy in đã cài trong Windows (thường là máy USB) bằng cách gửi thẳng lệnh ESC/POS qua bộ in của Windows.

use std::{
    io,
    ptr::{null, null_mut},
    thread::sleep,
    time::{Duration, Instant},
};

use windows_sys::Win32::{
    Foundation::{ERROR_INSUFFICIENT_BUFFER, ERROR_INVALID_PARAMETER, ERROR_INVALID_PRINTER_NAME},
    Graphics::Printing::*,
};

use super::{check, wide, wide_string};
use crate::{api::Device, journal::cut, printer::PrintError};

const BAD_JOB: u32 = JOB_STATUS_PAUSED
    | JOB_STATUS_ERROR
    | JOB_STATUS_OFFLINE
    | JOB_STATUS_PAPEROUT
    | JOB_STATUS_BLOCKED_DEVQ
    | JOB_STATUS_USER_INTERVENTION;

/// Vùng nhớ nhận dữ liệu của Windows. Dùng u64 để thẳng hàng với các con trỏ bên trong.
fn buffer(bytes: u32) -> Vec<u64> {
    vec![0; bytes as usize / 8 + 1]
}

pub fn windows_printers() -> Vec<Device> {
    let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
    let (mut need, mut count) = (0, 0);
    // SAFETY: lần gọi đầu chỉ hỏi độ dài; lần sau truyền đúng độ dài vùng nhớ, và `list` đọc trong lúc `buf`
    // còn sống.
    unsafe {
        EnumPrintersW(flags, null(), 2, null_mut(), 0, &mut need, &mut count);
        if need == 0 {
            return Vec::new();
        }
        let mut buf = buffer(need);
        let p = buf.as_mut_ptr();
        if EnumPrintersW(flags, null(), 2, p.cast(), need, &mut need, &mut count) == 0 {
            return Vec::new();
        }
        let list = std::slice::from_raw_parts(p.cast::<PRINTER_INFO_2W>(), count as usize);
        list.iter()
            .filter_map(|p| {
                let port = wide_string(p.pPortName);
                // Máy in ảo ra PDF, XPS, fax, OneNote không ra giấy.
                if virtual_port(&port) {
                    return None;
                }
                let off = if p.Attributes & PRINTER_ATTRIBUTE_WORK_OFFLINE != 0 {
                    " · đang tắt"
                } else {
                    ""
                };
                Some(Device {
                    kind: "windows",
                    name: wide_string(p.pPrinterName),
                    host: String::new(),
                    port: 0,
                    detail: cut(&format!("Đã cài trong Windows · {port}{off}"), 255),
                })
            })
            .collect()
    }
}

fn virtual_port(port: &str) -> bool {
    let port = port.to_uppercase();
    [
        "PORTPROMPT:",
        "XPSPORT:",
        "SHRFAX:",
        "NUL:",
        "ONENOTE",
        "MICROSOFT.OFFICE",
    ]
    .iter()
    .any(|x| port.starts_with(x))
}

struct Spool<'a> {
    handle: PRINTER_HANDLE,
    name: &'a str,
}

impl Drop for Spool<'_> {
    fn drop(&mut self) {
        // SAFETY: `handle` do OpenPrinterW mở và chỉ đóng ở đây.
        unsafe { ClosePrinter(self.handle) };
    }
}

/// Trạng thái một việc in trong hàng của Windows.
enum Job {
    Waiting(u32),
    /// Windows không còn việc này trong hàng.
    Gone,
}

impl<'a> Spool<'a> {
    fn open(name: &'a str) -> Result<Self, String> {
        let mut handle = PRINTER_HANDLE { Value: null_mut() };
        let wide_name = wide(name);
        // SAFETY: tên còn sống trong lúc gọi, `handle` nhận kết quả.
        match check(unsafe { OpenPrinterW(wide_name.as_ptr(), &mut handle, null()) }) {
            Ok(()) => Ok(Self { handle, name }),
            Err(e) if is(&e, ERROR_INVALID_PRINTER_NAME) => {
                Err(format!("Không thấy máy in {name} trong Windows"))
            }
            Err(e) => Err(format!("Không mở được máy in {name}: {e}")),
        }
    }

    /// Cho biết máy in có đang ở trạng thái không in được không.
    fn trouble(&self) -> Option<&'static str> {
        let mut need = 0;
        // SAFETY: như `windows_printers`.
        let (attributes, status) = unsafe {
            GetPrinterW(self.handle, 2, null_mut(), 0, &mut need);
            if need == 0 {
                return None;
            }
            let mut buf = buffer(need);
            let p = buf.as_mut_ptr();
            if GetPrinterW(self.handle, 2, p.cast(), need, &mut need) == 0 {
                return None;
            }
            let info = &*p.cast::<PRINTER_INFO_2W>();
            (info.Attributes, info.Status)
        };
        if attributes & PRINTER_ATTRIBUTE_WORK_OFFLINE != 0 {
            return Some("đang tắt hoặc chưa cắm dây");
        }
        [
            (PRINTER_STATUS_OFFLINE, "đang tắt hoặc chưa cắm dây"),
            (PRINTER_STATUS_PAPER_OUT, "hết giấy"),
            (PRINTER_STATUS_PAPER_JAM, "bị kẹt giấy"),
            (PRINTER_STATUS_DOOR_OPEN, "đang mở nắp"),
            (PRINTER_STATUS_PAUSED, "đang bị tạm dừng trong Windows"),
            (PRINTER_STATUS_ERROR, "đang báo lỗi"),
        ]
        .into_iter()
        .find_map(|(bit, text)| (status & bit != 0).then_some(text))
    }

    /// Xem trạng thái việc in. Lỗi khác "không còn việc này", ví dụ bộ in của Windows bị khởi động lại, thì trả
    /// lỗi vì không biết phiếu đã ra giấy chưa.
    fn job(&self, id: u32) -> io::Result<Job> {
        let mut need = 1024;
        for _ in 0..5 {
            let mut buf = buffer(need);
            let (p, size) = (buf.as_mut_ptr(), buf.len() as u32 * 8);
            // SAFETY: truyền đúng độ dài vùng nhớ, đọc kết quả trong lúc `buf` còn sống.
            unsafe {
                match check(GetJobW(self.handle, id, 1, p.cast(), size, &mut need)) {
                    Ok(()) => return Ok(Job::Waiting((*p.cast::<JOB_INFO_1W>()).Status)),
                    Err(e) if is(&e, ERROR_INVALID_PARAMETER) => return Ok(Job::Gone),
                    Err(e) if is(&e, ERROR_INSUFFICIENT_BUFFER) => {}
                    Err(e) => return Err(e),
                }
            }
        }
        Err(io::Error::from_raw_os_error(
            ERROR_INSUFFICIENT_BUFFER as i32,
        ))
    }

    /// Kiểu dữ liệu để lệnh in đi thẳng tới máy in. Driver kiểu mới của Windows (XPS) phải dùng XPS_PASS, gửi
    /// RAW thì driver xử lý lại và in ra chữ rác.
    fn datatype(&self) -> &'static str {
        let mut need = 0;
        // SAFETY: như `windows_printers`.
        unsafe {
            GetPrinterDriverW(self.handle, null(), 8, null_mut(), 0, &mut need);
            if (need as usize) < size_of::<DRIVER_INFO_8W>() {
                return "RAW";
            }
            let mut buf = buffer(need);
            let p = buf.as_mut_ptr();
            let ok = GetPrinterDriverW(self.handle, null(), 8, p.cast(), need, &mut need);
            let xps = ok != 0
                && (*p.cast::<DRIVER_INFO_8W>()).dwPrinterDriverAttributes & PRINTER_DRIVER_XPS
                    != 0;
            if xps { "XPS_PASS" } else { "RAW" }
        }
    }

    fn write(&self, data: &[u8]) -> Result<u32, PrintError> {
        let (mut title, mut datatype) = (wide("PosCRM"), wide(self.datatype()));
        let doc = DOC_INFO_1W {
            pDocName: title.as_mut_ptr(),
            pOutputFile: null_mut(),
            pDatatype: datatype.as_mut_ptr(),
        };
        // SAFETY: `doc` và các chuỗi của nó còn sống trong lúc gọi.
        let id = unsafe { StartDocPrinterW(self.handle, 1, &doc) };
        if id == 0 {
            let e = io::Error::last_os_error();
            return Err(PrintError::Failed(format!(
                "Máy in {} không nhận phiếu: {e}",
                self.name
            )));
        }
        self.write_page(data).map_err(|e| {
            // SAFETY: việc in đang mở trên `handle`.
            unsafe { EndDocPrinter(self.handle) };
            let why = format!("Gửi phiếu tới máy in {} bị lỗi: {e}", self.name);
            // Không xóa được khỏi hàng, ví dụ bộ in của Windows vừa tắt: phiếu có thể đã hoặc sẽ ra giấy.
            if self.cancel(id) {
                PrintError::Failed(why)
            } else {
                PrintError::Unsure(why)
            }
        })?;
        Ok(id)
    }

    fn write_page(&self, mut data: &[u8]) -> io::Result<()> {
        // SAFETY: con trỏ và độ dài lấy từ cùng một lát cắt.
        unsafe {
            check(StartPagePrinter(self.handle))?;
            while !data.is_empty() {
                let part = &data[..data.len().min(64 << 10)];
                let mut wrote = 0;
                check(WritePrinter(
                    self.handle,
                    part.as_ptr().cast(),
                    part.len() as u32,
                    &mut wrote,
                ))?;
                if wrote == 0 {
                    return Err(io::ErrorKind::WriteZero.into());
                }
                data = &data[wrote as usize..];
            }
            EndPagePrinter(self.handle);
            check(EndDocPrinter(self.handle))
        }
    }

    /// Xóa việc khỏi hàng của Windows; `false` là việc không còn ở đó để xóa.
    fn cancel(&self, id: u32) -> bool {
        // SAFETY: chỉ truyền số.
        unsafe { SetJobW(self.handle, id, 0, null(), JOB_CONTROL_DELETE) != 0 }
    }
}

fn is(e: &io::Error, code: u32) -> bool {
    e.raw_os_error() == Some(code as i32)
}

/// Gửi phiếu rồi theo dõi tới khi ra giấy. Windows nhận phiếu cả khi máy in đang tắt và sẽ in dồn lúc máy bật
/// lại, nên phiếu kẹt thì phải xóa khỏi hàng của Windows và báo lỗi để máy chủ xử lý.
pub fn send_windows(name: &str, data: &[u8], deadline: Instant) -> Result<(), PrintError> {
    let s = Spool::open(name).map_err(PrintError::Failed)?;
    if let Some(why) = s.trouble() {
        return Err(PrintError::Failed(format!("Máy in {name} {why}")));
    }
    let id = s.write(data)?;
    let lost = || {
        PrintError::Unsure(format!(
            "Windows không cho biết máy in {name} đã in xong chưa, có thể phiếu đã ra giấy."
        ))
    };
    let deadline = deadline.min(Instant::now() + Duration::from_secs(30));
    let mut bad_since: Option<Instant> = None;
    loop {
        let status = match s.job(id) {
            Err(_) => return Err(lost()),
            Ok(Job::Waiting(status)) => status,
            Ok(Job::Gone) => JOB_STATUS_DELETED,
        };
        if status & (JOB_STATUS_PRINTED | JOB_STATUS_COMPLETE) != 0 {
            return Ok(());
        }
        if status & JOB_STATUS_DELETED != 0 {
            // Không báo lỗi mà biến mất thì coi là in xong. Có người xóa tay đúng lúc này thì Windows cũng trả lời
            // như vậy, không phân biệt được.
            // Đang báo lỗi rồi biến mất: có thể in xong sau khi thay giấy, cũng có thể có người xóa trong Windows.
            return if bad_since.is_some() {
                Err(lost())
            } else {
                Ok(())
            };
        }
        if status & BAD_JOB == 0 {
            bad_since = None;
        } else {
            bad_since.get_or_insert_with(Instant::now);
        }
        let stuck = bad_since.is_some_and(|t| t.elapsed() > Duration::from_secs(8));
        if stuck || Instant::now() > deadline {
            let why = s
                .trouble()
                .unwrap_or("không in được phiếu, kiểm tra giấy và dây cắm");
            if !s.cancel(id) {
                return Err(lost()); // vừa in xong đúng lúc định xóa
            }
            return Err(PrintError::Failed(format!("Máy in {name} {why}")));
        }
        sleep(Duration::from_millis(200));
    }
}
