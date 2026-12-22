//! In máy in đã cài trong Windows (thường là máy USB) bằng cách gửi thẳng lệnh ESC/POS qua bộ in của Windows.

use std::{
    io,
    ptr::{null, null_mut},
    thread::sleep,
    time::{Duration, Instant},
};

use windows_sys::Win32::{
    Foundation::{
        ERROR_INSUFFICIENT_BUFFER, ERROR_INVALID_PARAMETER, ERROR_INVALID_PRINTER_NAME, HANDLE,
        INVALID_HANDLE_VALUE, WAIT_OBJECT_0,
    },
    Graphics::Printing::*,
    System::Threading::WaitForSingleObject,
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

    fn write(&self, data: &[u8], trail: &mut Trail) -> Result<u32, PrintError> {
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
            // Xóa trước rồi mới đóng: đóng trước thì Windows đem in luôn phần đã nhận.
            let cancelled = self.cancel(id);
            // SAFETY: việc in đang mở trên `handle`.
            unsafe { EndDocPrinter(self.handle) };
            let why = format!("Gửi phiếu tới máy in {} bị lỗi: {e}", self.name);
            // Không xóa được khỏi hàng, ví dụ bộ in của Windows vừa tắt: phiếu có thể đã hoặc sẽ ra giấy.
            if cancelled && !trail.maybe_printed(id) {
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

    /// Nhờ Windows báo mọi trạng thái các việc in đi qua. Gọi trước khi gửi phiếu để không sót.
    fn trail(&self) -> Trail {
        let mut field = JOB_NOTIFY_FIELD_STATUS as u16;
        let mut kind = PRINTER_NOTIFY_OPTIONS_TYPE {
            Type: JOB_NOTIFY_TYPE as u16,
            Count: 1,
            pFields: &mut field,
            ..Default::default()
        };
        let options = PRINTER_NOTIFY_OPTIONS {
            Version: 2,
            Flags: 0,
            Count: 1,
            pTypes: &mut kind,
        };
        // SAFETY: `options` và phần nó trỏ tới còn sống trong lúc gọi.
        let events = unsafe {
            FindFirstPrinterChangeNotification(self.handle, 0, 0, (&raw const options).cast())
        };
        Trail {
            events: (events != INVALID_HANDLE_VALUE && !events.is_null()).then_some(events),
            heard: false,
            started: false,
            done: false,
            removed: false,
        }
    }

    fn follow(&self, id: u32, mut trail: Trail, deadline: Instant) -> Result<(), PrintError> {
        let name = self.name;
        let lost = || {
            PrintError::Unsure(format!(
                "Windows không cho biết máy in {name} đã in xong chưa, có thể phiếu đã ra giấy."
            ))
        };
        let mut bad_since: Option<Instant> = None;
        loop {
            let status = match self.job(id) {
                Err(_) => return Err(lost()),
                Ok(Job::Waiting(status)) => Some(status),
                Ok(Job::Gone) => None,
            };
            if let Some(status) = status {
                trail.note(status);
            } else {
                // Việc biến mất rồi mà lời báo của Windows có thể tới sau một chút.
                let until = Instant::now() + Duration::from_secs(2);
                while trail.unclear() && trail.events.is_some() && Instant::now() < until {
                    trail.wait(id, Duration::from_millis(100));
                }
            }
            if trail.removed {
                return Err(lost());
            }
            if trail.done {
                return Ok(());
            }
            let Some(status) = status else {
                // Không thấy dấu đã in. Windows không báo lại gì thì đành coi việc biến mất êm là in xong.
                return if trail.heard || bad_since.is_some() {
                    Err(lost())
                } else {
                    Ok(())
                };
            };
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
                // Vừa in xong đúng lúc định xóa, hoặc máy in đang nhận dở.
                if !self.cancel(id) || trail.maybe_printed(id) {
                    return Err(lost());
                }
                return Err(PrintError::Failed(format!("Máy in {name} {why}")));
            }
            trail.wait(id, Duration::from_millis(200));
        }
    }
}

/// Dấu vết của một việc in. Dấu "đã in" chỉ hiện trong chớp mắt trước khi Windows bỏ việc khỏi hàng, hỏi theo nhịp
/// thì hay lỡ. Lỡ dấu này là không phân biệt được phiếu đã in với phiếu bị người ta xóa tay.
struct Trail {
    events: Option<HANDLE>,
    /// Windows có báo về việc này. Máy in chia sẻ từ máy khác có thể không bao giờ báo.
    heard: bool,
    /// Windows đã bắt đầu gửi việc này tới máy in. Gửi được bao nhiêu thì Windows không cho biết: số đếm của nó
    /// tăng cả khi máy in đang tắt.
    started: bool,
    done: bool,
    /// Bị xóa khi chưa in xong.
    removed: bool,
}

impl Trail {
    fn unclear(&self) -> bool {
        !self.done && !self.removed
    }

    fn note(&mut self, status: u32) {
        self.started |= status & JOB_STATUS_PRINTING != 0;
        if status & DONE != 0 {
            self.done = true;
        } else if status & REMOVED != 0 {
            self.removed = true;
        }
    }

    /// Việc trạm vừa xóa có thể đã ra giấy không. Nghe tới khi Windows báo hết rồi mới trả lời.
    fn maybe_printed(&mut self, id: u32) -> bool {
        let until = Instant::now() + Duration::from_secs(2);
        while !self.started && !self.done && Instant::now() < until {
            if !self.wait(id, Duration::from_millis(300)) {
                break;
            }
        }
        self.started || self.done
    }

    /// Chờ tới khi hàng in có thay đổi rồi ghi nhận phần của việc này. `false` là hết giờ mà không có gì.
    fn wait(&mut self, id: u32, time: Duration) -> bool {
        let Some(events) = self.events else {
            sleep(time);
            return false;
        };
        // SAFETY: `events` còn mở tới khi `self` bị bỏ.
        if unsafe { WaitForSingleObject(events, time.as_millis() as u32) } != WAIT_OBJECT_0 {
            return false;
        }
        for (job, status) in read_events(events) {
            if job == id {
                self.heard = true;
                self.note(status);
            }
        }
        true
    }
}

impl Drop for Trail {
    fn drop(&mut self) {
        if let Some(events) = self.events {
            // SAFETY: do FindFirstPrinterChangeNotification mở và chỉ đóng ở đây.
            unsafe { FindClosePrinterChangeNotification(events) };
        }
    }
}

/// Các lần đổi trạng thái chưa đọc: mã việc in và trạng thái mới.
fn read_events(events: HANDLE) -> Vec<(u32, u32)> {
    let (mut change, mut raw) = (0, null_mut());
    // SAFETY: Windows cấp vùng nhớ cho `raw` kèm số phần tử của nó, đọc xong thì trả lại.
    unsafe {
        if FindNextPrinterChangeNotification(events, &mut change, null(), &mut raw) == 0
            || raw.is_null()
        {
            return Vec::new();
        }
        let info: *const PRINTER_NOTIFY_INFO = raw.cast();
        let first = (&raw const (*info).aData).cast::<PRINTER_NOTIFY_INFO_DATA>();
        let list = std::slice::from_raw_parts(first, (*info).Count as usize)
            .iter()
            .filter(|d| {
                u32::from(d.Type) == JOB_NOTIFY_TYPE
                    && u32::from(d.Field) == JOB_NOTIFY_FIELD_STATUS
            })
            .map(|d| (d.Id, d.NotifyData.adwData[0]))
            .collect();
        FreePrinterNotifyInfo(info);
        list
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
    let mut trail = s.trail();
    let id = s.write(data, &mut trail)?;
    s.follow(
        id,
        trail,
        deadline.min(Instant::now() + Duration::from_secs(30)),
    )
}

#[cfg(test)]
mod tests {
    use std::{
        collections::BTreeMap,
        env, fs,
        io::Read,
        net::{TcpListener, TcpStream},
        panic::{AssertUnwindSafe, catch_unwind, resume_unwind},
        process::Command,
        sync::{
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

        for (name, paper) in [(&file, paper.clone()), (&direct, format!("{paper}.thang"))] {
            assert_eq!(send_windows(name, &data, soon()), Ok(()), "{name}");
            let until = soon();
            while fs::read(&paper).unwrap_or_default().len() < data.len() && Instant::now() < until
            {
                sleep(Duration::from_millis(20));
            }
            assert!(fs::read(&paper).unwrap() == data, "{name}: lệnh in bị đổi");
        }

        // Máy in mạng đang tắt mà Windows không biết. Với Windows, lúc này giống hệt máy in đã nhận đủ mà chưa đóng
        // kết nối ở dưới, nên cũng phải báo không rõ.
        let started = Instant::now();
        let off = send_windows(&network, &data, soon());
        println!(
            "\n::notice title=Máy in mạng đang tắt::{off:?} sau {:?}",
            started.elapsed()
        );
        assert!(matches!(off, Err(PrintError::Unsure(_))), "{off:?}");

        // Bật máy in lên: việc đã xóa có thể vẫn được gửi nốt. Chờ hàng in trống rồi mới thử tiếp.
        let calls = network_printer();
        let late = settle(&network, &calls);
        println!(
            "\n::notice title=Máy in bật lại sau khi phiếu bị xóa::nhận {} trong {} byte",
            late,
            data.len()
        );

        let print = |data: &[u8]| {
            let (name, data) = (network.clone(), data.to_vec());
            thread::spawn(move || send_windows(&name, &data, soon()))
        };
        let (calls, got) = while_printer_reads(calls, || {
            assert_eq!(send_windows(&network, &data, soon()), Ok(()));
        });
        let sizes: Vec<_> = got.iter().map(Vec::len).collect();
        println!("\n::notice title=Các kết nối của một phiếu in qua mạng::{sizes:?} byte");
        assert!(got.concat() == data, "lệnh in ra mạng bị đổi: {sizes:?}");

        // Biến mất mà không thấy dấu đã in thì `follow` coi là có người xóa tay. In bình thường mà sót dấu này thì
        // phiếu nào cũng báo không rõ, nên thử nhiều lần ở từng kiểu máy in.
        let (calls, _) = while_printer_reads(calls, || {
            for name in [&file, &direct, &network] {
                let mut ways = BTreeMap::new();
                for _ in 0..TRIES {
                    *ways.entry(statuses(name, &data)).or_insert(0) += 1;
                }
                println!("\n::notice title=Trạng thái khi in ở {name}::{ways:x?}");
                for _ in 0..TRIES {
                    assert_eq!(
                        send_windows(name, &data, soon()),
                        Ok(()),
                        "{name}: {ways:x?}"
                    );
                }
            }
        });

        // Máy in nhận đủ mà không đóng kết nối thì Windows coi là chưa in xong. Quá hạn không được báo là chưa in,
        // vì máy chủ sẽ cho in lại.
        let started = Instant::now();
        let sent = print(&data);
        let Ok(mut held) = calls.recv_timeout(Duration::from_secs(40)) else {
            panic!("Windows không nối tới máy in mạng: {:?}", sent.join());
        };
        held.read_exact(&mut vec![0; data.len()]).unwrap();
        let sent = sent.join().unwrap();
        println!(
            "\n::notice title=Máy in nhận đủ mà không đóng kết nối::{sent:?} sau {:?}",
            started.elapsed()
        );
        assert!(matches!(sent, Err(PrintError::Unsure(_))), "{sent:?}");
        drop(held);
        settle(&network, &calls);

        // Máy in đang nhận dở một phiếu, phiếu sau nằm chờ, thì có người xóa sạch hàng in của Windows.
        let first = print(&vec![b'x'; 8 << 20]);
        let Ok(half) = calls.recv_timeout(Duration::from_secs(40)) else {
            panic!("Windows không nối tới máy in mạng: {:?}", first.join());
        };
        let second = print(&data);
        let until = soon();
        while jobs(&network) != 2 {
            assert!(Instant::now() < until, "hàng in không đủ hai phiếu");
        }
        powershell(&format!(
            "Get-PrintJob -PrinterName '{network}' | Sort-Object Id -Descending | Remove-PrintJob"
        ));
        sleep(Duration::from_secs(1));
        drop(half);
        let (first, second) = (first.join().unwrap(), second.join().unwrap());
        println!("\n::notice title=Xóa tay phiếu đang in, phiếu đang chờ::{first:?} {second:?}");
        for sent in [first, second] {
            assert!(matches!(sent, Err(PrintError::Unsure(_))), "{sent:?}");
        }
        for name in [&file, &direct, &network] {
            assert_eq!(jobs(name), 0, "{name}: còn sót việc trong hàng in");
        }
    }

    /// Máy in mạng nhận mọi thứ gửi tới trong lúc làm `work`. Trả về nội dung từng kết nối.
    fn while_printer_reads(
        calls: Receiver<TcpStream>,
        work: impl FnOnce(),
    ) -> (Receiver<TcpStream>, Vec<Vec<u8>>) {
        let stop = AtomicBool::new(false);
        thread::scope(|scope| {
            let reader = scope.spawn(|| {
                let mut pages = Vec::new();
                while !stop.load(Ordering::Relaxed) {
                    if let Ok(mut call) = calls.recv_timeout(Duration::from_millis(200)) {
                        let mut page = Vec::new();
                        let _ = call.read_to_end(&mut page);
                        pages.push(page);
                    }
                }
                (calls, pages)
            });
            // `work` không đạt thì vẫn phải bảo máy in thôi nhận, nếu không bài thử treo mãi.
            let result = catch_unwind(AssertUnwindSafe(work));
            stop.store(true, Ordering::Relaxed);
            let read = reader.join().unwrap();
            result.unwrap_or_else(|e| resume_unwind(e));
            read
        })
    }

    /// Đóng vai máy in đang bật tới khi hàng in trống. Trả về số byte nhận được.
    fn settle(name: &str, calls: &Receiver<TcpStream>) -> usize {
        let until = Instant::now() + Duration::from_secs(150);
        let mut got = Vec::new();
        loop {
            if let Ok(mut call) = calls.recv_timeout(Duration::from_secs(1)) {
                let _ = call.read_to_end(&mut got);
            } else if jobs(name) == 0 {
                return got.len();
            }
            assert!(Instant::now() < until, "hàng in của {name} không trống");
        }
    }

    /// Số việc đang nằm trong hàng in.
    fn jobs(name: &str) -> usize {
        let count = powershell(&format!("@(Get-PrintJob -PrinterName '{name}').Count"));
        count.parse().unwrap()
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

    /// Các trạng thái Windows báo từ lúc nhận phiếu tới lúc bỏ khỏi hàng.
    fn statuses(name: &str, data: &[u8]) -> Vec<u32> {
        let s = Spool::open(name).unwrap();
        let mut trail = s.trail();
        let events = trail.events.expect("Windows không báo thay đổi");
        let id = s.write(data, &mut trail).unwrap();
        let until = Instant::now() + Duration::from_secs(30);
        let mut seen = Vec::new();
        loop {
            let gone = matches!(s.job(id).unwrap(), Job::Gone);
            // SAFETY: `events` còn mở tới khi `trail` bị bỏ.
            let new = unsafe { WaitForSingleObject(events, 200) } == WAIT_OBJECT_0;
            if new {
                let of_job = read_events(events).into_iter().filter(|e| e.0 == id);
                seen.extend(of_job.map(|e| e.1));
            } else if gone && seen.iter().any(|s| s & DONE != 0) {
                seen.dedup();
                return seen;
            }
            assert!(Instant::now() < until, "{name} không in xong: {seen:x?}");
        }
    }
}
