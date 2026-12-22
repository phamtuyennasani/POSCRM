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
const DONE: u32 = JOB_STATUS_PRINTED | JOB_STATUS_COMPLETE;
const REMOVED: u32 = JOB_STATUS_DELETING | JOB_STATUS_DELETED;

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

/// Việc in đã đưa vào hàng của Windows.
struct Sent {
    id: u32,
    /// Windows giữ việc lại trong hàng sau khi in, tới khi trạm xem xong. Nếu không, in xong và bị xóa tay đều
    /// chỉ thấy là biến mất, phiếu bị xóa sẽ báo nhầm là đã in.
    kept: bool,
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

    fn write(&self, data: &[u8]) -> Result<Sent, PrintError> {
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
        let kept = self.control(id, JOB_CONTROL_RETAIN);
        self.write_page(data).map_err(|e| {
            // SAFETY: việc in đang mở trên `handle`.
            unsafe { EndDocPrinter(self.handle) };
            let why = format!("Gửi phiếu tới máy in {} bị lỗi: {e}", self.name);
            // Không xóa được khỏi hàng, ví dụ bộ in của Windows vừa tắt: phiếu có thể đã hoặc sẽ ra giấy.
            let cancelled = self.cancel(id);
            self.control(id, JOB_CONTROL_RELEASE);
            if cancelled {
                PrintError::Failed(why)
            } else {
                PrintError::Unsure(why)
            }
        })?;
        Ok(Sent { id, kept })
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

    fn control(&self, id: u32, command: u32) -> bool {
        // SAFETY: chỉ truyền số.
        unsafe { SetJobW(self.handle, id, 0, null(), command) != 0 }
    }

    /// Xóa việc khỏi hàng của Windows; `false` là không xóa được hoặc đã in mất rồi.
    fn cancel(&self, id: u32) -> bool {
        let deleted = self.control(id, JOB_CONTROL_DELETE);
        // Việc đang được giữ lại thì in xong rồi vẫn "xóa" được.
        deleted && !matches!(self.job(id), Ok(Job::Waiting(status)) if status & DONE != 0)
    }

    fn follow(&self, sent: &Sent, deadline: Instant) -> Result<(), PrintError> {
        let name = self.name;
        let lost = || {
            PrintError::Unsure(format!(
                "Windows không cho biết máy in {name} đã in xong chưa, có thể phiếu đã ra giấy."
            ))
        };
        let mut bad_since: Option<Instant> = None;
        let mut waited = false;
        let mut step = Duration::from_millis(20);
        loop {
            let status = match self.job(sent.id) {
                Err(_) => return Err(lost()),
                Ok(Job::Waiting(status)) => status,
                // Đang báo lỗi rồi biến mất, hoặc nằm chờ trong hàng rồi biến mất dù đã xin giữ lại.
                Ok(Job::Gone) if bad_since.is_some() || (sent.kept && waited) => return Err(lost()),
                // Máy in đặt "in thẳng, không qua hàng chờ" thì gửi xong là Windows bỏ việc ngay.
                Ok(Job::Gone) => return Ok(()),
            };
            if status & DONE != 0 {
                return Ok(());
            }
            // Bị xóa mà chưa có dấu đã in: có người xóa phiếu trong hàng in của Windows.
            if status & REMOVED != 0 {
                return Err(lost());
            }
            waited = true;
            if status & BAD_JOB == 0 {
                bad_since = None;
            } else {
                bad_since.get_or_insert_with(Instant::now);
            }
            let stuck = bad_since.is_some_and(|t| t.elapsed() > Duration::from_secs(8));
            if stuck || Instant::now() > deadline {
                let why = self
                    .trouble()
                    .unwrap_or("không in được phiếu, kiểm tra giấy và dây cắm");
                if !self.cancel(sent.id) {
                    return Err(lost()); // vừa in xong đúng lúc định xóa
                }
                return Err(PrintError::Failed(format!("Máy in {name} {why}")));
            }
            sleep(step);
            step = (step * 2).min(Duration::from_millis(200));
        }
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
    let sent = s.write(data)?;
    let result = s.follow(
        &sent,
        deadline.min(Instant::now() + Duration::from_secs(30)),
    );
    s.control(sent.id, JOB_CONTROL_RELEASE);
    result
}

#[cfg(test)]
mod tests {
    use std::{
        collections::BTreeMap,
        env, fs,
        io::Read,
        net::{TcpListener, TcpStream},
        process::Command,
        sync::{
            Arc,
            atomic::{AtomicBool, Ordering},
            mpsc::{Receiver, channel},
        },
        thread,
    };

    use super::*;

    /// Cổng của máy in mạng thử, phải giống .github/workflows/tram-in.yml
    const NETWORK_PORT: u16 = 19100;

    /// Chỉ chạy được khi có máy in thử, .github/workflows/tram-in.yml tạo sẵn: TRAM_IN_MAY_IN là máy in ghi ra tệp
    /// TRAM_IN_GIAY, TRAM_IN_MAY_IN_THANG cũng ghi ra tệp nhưng không qua hàng chờ, TRAM_IN_MAY_IN_MANG là máy in
    /// mạng ở 127.0.0.1.
    #[test]
    fn in_qua_windows() {
        let (Ok(file), Ok(paper), Ok(direct), Ok(network)) = (
            env::var("TRAM_IN_MAY_IN"),
            env::var("TRAM_IN_GIAY"),
            env::var("TRAM_IN_MAY_IN_THANG"),
            env::var("TRAM_IN_MAY_IN_MANG"),
        ) else {
            // Trên GitHub thì phải có máy in thử, không được lặng lẽ bỏ qua.
            assert!(env::var_os("CI").is_none(), "thiếu máy in thử");
            eprintln!("bỏ qua: chưa khai báo máy in thử");
            return;
        };
        let found = windows_printers();
        for name in [&file, &direct, &network] {
            let known = found.iter().any(|d| d.name == *name);
            assert!(known, "không thấy {name}: {found:?}");
        }
        let mut data = vec![0x1b, 0x40, 0x1d, 0x76, 0x30, 0, 72, 0, 0, 1];
        data.extend([0, 0xff, 0x0a, 0x1b].repeat(5000));
        let soon = || Instant::now() + Duration::from_secs(45);

        send_windows(&file, &data, soon()).unwrap();
        let until = soon();
        while fs::read(&paper).unwrap_or_default().len() < data.len() && Instant::now() < until {
            sleep(Duration::from_millis(20));
        }
        assert!(fs::read(&paper).unwrap() == data, "lệnh in ra tệp bị đổi");

        send_windows(&direct, &data, soon()).unwrap();

        let calls = network_printer();
        let print = |data: &[u8]| {
            let (name, data) = (network.clone(), data.to_vec());
            thread::spawn(move || send_windows(&name, &data, soon()))
        };
        let sent = print(&data);
        let mut got = Vec::new();
        let Ok(mut call) = calls.recv_timeout(Duration::from_secs(40)) else {
            panic!("Windows không nối tới máy in mạng: {:?}", sent.join());
        };
        call.read_to_end(&mut got).unwrap();
        assert_eq!(sent.join().unwrap(), Ok(()));
        assert!(got == data, "lệnh in ra mạng bị đổi");

        // Bị xóa hay biến mất mà chưa có dấu đã in thì `follow` coi là có người xóa tay. In bình thường mà cũng hiện
        // như vậy thì phiếu nào cũng báo không rõ, nên xem thật kỹ các trạng thái Windows đi qua.
        let enough = Arc::new(AtomicBool::new(false));
        let stop = enough.clone();
        let reader = thread::spawn(move || {
            while !stop.load(Ordering::Relaxed) {
                if let Ok(mut c) = calls.recv_timeout(Duration::from_millis(200)) {
                    let _ = c.read_to_end(&mut Vec::new());
                }
            }
            calls
        });
        for name in [&file, &direct, &network] {
            let mut ways = BTreeMap::new();
            for _ in 0..TRIES {
                *ways.entry(statuses(name, &data)).or_insert(0) += 1;
            }
            println!("\n::notice title=Trạng thái khi in ở {name}::{ways:x?}");
            for way in ways.keys() {
                let removed = way.iter().any(|s| s & REMOVED != 0 && s & DONE == 0);
                let done = way.last().is_none_or(|s| s & DONE != 0);
                assert!(done && !removed, "{name}: {ways:x?}");
            }
        }
        enough.store(true, Ordering::Relaxed);
        let calls = reader.join().unwrap();

        // Máy in đang nhận dở một phiếu, phiếu sau nằm chờ, thì có người xóa sạch hàng in của Windows.
        let first = print(&vec![b'x'; 8 << 20]);
        let Ok(half) = calls.recv_timeout(Duration::from_secs(40)) else {
            panic!("Windows không nối tới máy in mạng: {:?}", first.join());
        };
        let second = print(&data);
        let queue = format!("Get-PrintJob -PrinterName '{network}'");
        let until = soon();
        while powershell(&format!("@({queue}).Count")) != "2" {
            assert!(Instant::now() < until, "hàng in không đủ hai phiếu");
        }
        powershell(&format!(
            "{queue} | Sort-Object Id -Descending | Remove-PrintJob"
        ));
        sleep(Duration::from_secs(1));
        drop(half);
        let (first, second) = (first.join().unwrap(), second.join().unwrap());
        println!("\n::notice title=Xóa tay phiếu đang in, phiếu đang chờ::{first:?} {second:?}");
        for sent in [first, second] {
            assert!(matches!(sent, Err(PrintError::Unsure(_))), "{sent:?}");
        }
        for name in [&file, &direct, &network] {
            let left = powershell(&format!("@(Get-PrintJob -PrinterName '{name}').Count"));
            assert_eq!(left, "0", "{name}: còn sót việc trong hàng in");
        }
    }

    fn powershell(script: &str) -> String {
        let out = Command::new("powershell.exe")
            .args(["-NoProfile", "-Command", script])
            .output()
            .unwrap();
        assert!(out.status.success(), "{script}: {out:?}");
        String::from_utf8_lossy(&out.stdout).trim().to_owned()
    }

    const TRIES: usize = 40;

    /// Máy in mạng thử: trả về từng kết nối Windows mở tới.
    fn network_printer() -> Receiver<TcpStream> {
        let listener = TcpListener::bind(("127.0.0.1", NETWORK_PORT)).unwrap();
        let (calls, receiver) = channel();
        thread::spawn(move || {
            for c in listener.incoming() {
                if calls.send(c.unwrap()).is_err() {
                    return;
                }
            }
        });
        receiver
    }

    /// Các trạng thái Windows báo từ lúc nhận phiếu tới lúc in xong hoặc bỏ khỏi hàng.
    fn statuses(name: &str, data: &[u8]) -> Vec<u32> {
        let s = Spool::open(name).unwrap();
        let id = s.write(data).unwrap().id;
        let until = Instant::now() + Duration::from_secs(30);
        let mut seen = Vec::new();
        while let Job::Waiting(status) = s.job(id).unwrap() {
            if seen.last() != Some(&status) {
                seen.push(status);
            }
            if status & DONE != 0 {
                break;
            }
            assert!(Instant::now() < until, "{name} không in xong: {seen:x?}");
        }
        s.control(id, JOB_CONTROL_RELEASE);
        seen
    }
}
