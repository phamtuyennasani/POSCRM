//! In máy in đã thêm vào máy Mac (thường là máy USB) bằng cách gửi thẳng lệnh ESC/POS qua bộ in CUPS của macOS.

use std::{
    ffi::{CStr, CString, c_char, c_int, c_void},
    ptr::{null, null_mut},
    thread::sleep,
    time::{Duration, Instant},
};

use crate::{api::Device, journal::cut, printer::PrintError};

/// Phần của libcups cần dùng, theo cups.h, http.h và ipp.h.
#[repr(C)]
struct Dest {
    name: *mut c_char,
    instance: *mut c_char,
    is_default: c_int,
    num_options: c_int,
    options: *mut c_void,
}

#[link(name = "cups")]
unsafe extern "C" {
    fn cupsServer() -> *const c_char;
    fn cupsEncryption() -> c_int;
    fn cupsUser() -> *const c_char;
    fn ippPort() -> c_int;
    fn httpConnect2(
        host: *const c_char,
        port: c_int,
        addresses: *mut c_void,
        family: c_int,
        encryption: c_int,
        blocking: c_int,
        milliseconds: c_int,
        cancel: *mut c_int,
    ) -> *mut c_void;
    fn httpClose(http: *mut c_void);
    fn httpAssembleURI(
        encoding: c_int,
        uri: *mut c_char,
        len: c_int,
        scheme: *const c_char,
        user: *const c_char,
        host: *const c_char,
        port: c_int,
        resource: *const c_char,
    ) -> c_int;
    fn cupsGetDests2(http: *mut c_void, list: *mut *mut Dest) -> c_int;
    fn cupsFreeDests(count: c_int, list: *mut Dest);
    fn cupsGetOption(name: *const c_char, count: c_int, options: *mut c_void) -> *const c_char;
    fn cupsLastErrorString() -> *const c_char;
    fn cupsDoRequest(
        http: *mut c_void,
        request: *mut c_void,
        resource: *const c_char,
    ) -> *mut c_void;
    fn cupsSendRequest(
        http: *mut c_void,
        request: *mut c_void,
        resource: *const c_char,
        len: usize,
    ) -> c_int;
    fn cupsWriteRequestData(http: *mut c_void, data: *const c_char, len: usize) -> c_int;
    fn cupsGetResponse(http: *mut c_void, resource: *const c_char) -> *mut c_void;
    fn ippNew() -> *mut c_void;
    fn ippDelete(ipp: *mut c_void);
    fn ippSetOperation(ipp: *mut c_void, operation: c_int) -> c_int;
    fn ippSetRequestId(ipp: *mut c_void, id: c_int) -> c_int;
    fn ippGetStatusCode(ipp: *mut c_void) -> c_int;
    fn ippAddString(
        ipp: *mut c_void,
        group: c_int,
        kind: c_int,
        name: *const c_char,
        language: *const c_char,
        value: *const c_char,
    ) -> *mut c_void;
    fn ippAddInteger(
        ipp: *mut c_void,
        group: c_int,
        kind: c_int,
        name: *const c_char,
        value: c_int,
    ) -> *mut c_void;
    fn ippFindAttribute(ipp: *mut c_void, name: *const c_char, kind: c_int) -> *mut c_void;
    fn ippGetCount(attribute: *mut c_void) -> c_int;
    fn ippGetInteger(attribute: *mut c_void, at: c_int) -> c_int;
    fn ippGetString(
        attribute: *mut c_void,
        at: c_int,
        language: *mut *const c_char,
    ) -> *const c_char;
}

// Các mã của chuẩn IPP (RFC 8010, RFC 8011).
const PRINT_JOB: c_int = 0x02;
const CANCEL_JOB: c_int = 0x08;
const GET_JOB: c_int = 0x09;
const GET_PRINTER: c_int = 0x0b;
const OPERATION: c_int = 0x01;
const ANY: c_int = 0x00;
const INTEGER: c_int = 0x21;
const NAME: c_int = 0x42;
const URI: c_int = 0x45;
const CHARSET: c_int = 0x47;
const LANGUAGE: c_int = 0x48;
const MIME_TYPE: c_int = 0x49;
const NOT_FOUND: c_int = 0x0406;
const HTTP_CONTINUE: c_int = 100;

/// # Safety
/// `p` là con trỏ rỗng hoặc trỏ tới chuỗi kết thúc bằng số 0.
unsafe fn text(p: *const c_char) -> String {
    if p.is_null() {
        return String::new();
    }
    unsafe { CStr::from_ptr(p) }.to_string_lossy().into_owned()
}

fn c_string(s: &str) -> CString {
    CString::new(s.replace('\0', "")).unwrap_or_default()
}

fn last_error() -> String {
    // SAFETY: libcups giữ chuỗi này riêng cho từng luồng.
    unsafe { text(cupsLastErrorString()) }
}

pub fn system_printers() -> Vec<Device> {
    let mut list = null_mut();
    // SAFETY: libcups trả về đúng `count` phần tử, đọc xong thì trả lại; các chuỗi còn sống tới lúc đó.
    unsafe {
        let count = cupsGetDests2(null_mut(), &mut list);
        if count <= 0 || list.is_null() {
            return Vec::new();
        }
        let found = std::slice::from_raw_parts(list, count as usize)
            .iter()
            .filter(|d| d.instance.is_null()) // bộ tùy chọn đặt tên của cùng một máy in
            .filter_map(|d| {
                let option =
                    |name: &CStr| text(cupsGetOption(name.as_ptr(), d.num_options, d.options));
                device(
                    text(d.name),
                    &option(c"printer-info"),
                    &option(c"device-uri"),
                    &option(c"printer-state-reasons"),
                )
            })
            .collect();
        cupsFreeDests(count, list);
        found
    }
}

fn device(name: String, info: &str, uri: &str, reasons: &str) -> Option<Device> {
    let scheme = uri.split(':').next().unwrap_or_default().to_lowercase();
    let through = match scheme.as_str() {
        "file" | "fax" | "cups-pdf" => return None, // không ra giấy
        "usb" => "USB",
        "" => "",
        _ => "mạng",
    };
    // Tên trong hàng in là "XPrinter_XP_80C", tên người dùng thấy là "XPrinter XP-80C".
    let plain = |s: &str| {
        s.chars()
            .filter(|c| c.is_alphanumeric())
            .collect::<String>()
    };
    let shown = if plain(info) == plain(&name) {
        ""
    } else {
        info
    };
    let mut detail = "Đã thêm vào máy Mac".to_owned();
    for part in [shown, through] {
        if !part.is_empty() {
            detail = format!("{detail} · {part}");
        }
    }
    // Trang Quản lý nhận ra máy in đang tắt nhờ phần đuôi này.
    let off = if reasons.contains("offline") {
        " · đang tắt"
    } else {
        ""
    };
    Some(Device {
        kind: "windows", // cách máy chủ gọi máy in đã cài trong hệ điều hành
        name,
        host: String::new(),
        port: 0,
        detail: cut(&detail, 255 - off.chars().count()) + off,
    })
}

/// Một câu hỏi hoặc câu trả lời IPP.
struct Ipp(*mut c_void);

impl Drop for Ipp {
    fn drop(&mut self) {
        // SAFETY: mỗi con trỏ chỉ có một chủ.
        unsafe { ippDelete(self.0) };
    }
}

impl Ipp {
    fn add(&self, kind: c_int, name: &CStr, value: &CStr) {
        // SAFETY: libcups chép lại các chuỗi.
        unsafe {
            ippAddString(
                self.0,
                OPERATION,
                kind,
                name.as_ptr(),
                null(),
                value.as_ptr(),
            )
        };
    }

    fn status(&self) -> c_int {
        // SAFETY: `self.0` còn sống.
        unsafe { ippGetStatusCode(self.0) }
    }

    fn find(&self, name: &CStr) -> Option<*mut c_void> {
        // SAFETY: như trên. Kết quả chỉ dùng khi `self` còn sống.
        let found = unsafe { ippFindAttribute(self.0, name.as_ptr(), ANY) };
        (!found.is_null()).then_some(found)
    }

    fn number(&self, name: &CStr) -> Option<c_int> {
        // SAFETY: như trên.
        self.find(name).map(|a| unsafe { ippGetInteger(a, 0) })
    }

    fn words(&self, name: &CStr) -> Vec<String> {
        let Some(a) = self.find(name) else {
            return Vec::new();
        };
        // SAFETY: chỉ hỏi trong số phần tử libcups cho biết.
        unsafe {
            (0..ippGetCount(a))
                .map(|i| text(ippGetString(a, i, null_mut())))
                .collect()
        }
    }
}

struct Queue<'a> {
    http: *mut c_void,
    uri: CString,
    name: &'a str,
}

impl Drop for Queue<'_> {
    fn drop(&mut self) {
        // SAFETY: do httpConnect2 mở và chỉ đóng ở đây.
        unsafe { httpClose(self.http) };
    }
}

/// Tình trạng một việc in và máy in đang giữ nó.
#[derive(Default)]
struct Job {
    state: c_int,
    /// Lý do máy in chưa in được, theo tên của CUPS.
    reasons: Vec<String>,
    /// Câu mới nhất bộ in nói về máy in.
    message: String,
}

impl Job {
    /// Chưa nối được với máy in, nên chắc chắn chưa gửi byte nào.
    fn unreached(&self) -> bool {
        // Máy USB: dấu này đặt khi bắt đầu tìm máy in và bỏ đi khi đã mở được.
        // Máy mạng: macOS bỏ dấu này sớm, phải xem câu nói. Đã nối được thì câu đổi thành "Connected to printer."
        const SAYING: [&str; 7] = [
            "Connecting to printer",
            "Unable to locate printer",
            "The printer is in use",
            "The printer is not responding",
            "The printer is unreachable",
            "The printer may not exist",
            "Waiting for printer to become available",
        ];
        self.reasons
            .iter()
            .any(|r| r.contains("connecting-to-device"))
            || SAYING.iter().any(|s| self.message.starts_with(s))
    }
}

// Trạng thái việc in: 3 chờ, 4 giữ lại, 5 đang gửi, 6 bị dừng, 7 bị hủy, 8 bỏ vì lỗi, 9 xong.
const HELD: c_int = 4;
const PROCESSING: c_int = 5;
const STOPPED: c_int = 6;
const CANCELED: c_int = 7;
const ABORTED: c_int = 8;
const COMPLETED: c_int = 9;

impl<'a> Queue<'a> {
    fn open(name: &'a str) -> Result<Self, String> {
        let mut uri = [0 as c_char; 1024];
        let resource = c_string(&format!("/printers/{name}"));
        // SAFETY: truyền đúng độ dài vùng nhớ, các chuỗi còn sống trong lúc gọi.
        let (made, http) = unsafe {
            let made = httpAssembleURI(
                0xf, // mã hóa ký tự lạ trong tên
                uri.as_mut_ptr(),
                uri.len() as c_int,
                c"ipp".as_ptr(),
                null(),
                c"localhost".as_ptr(),
                0,
                resource.as_ptr(),
            );
            let http = httpConnect2(
                cupsServer(),
                ippPort(),
                null_mut(),
                libc::AF_UNSPEC,
                cupsEncryption(),
                1,
                10_000,
                null_mut(),
            );
            (made, http)
        };
        if http.is_null() {
            return Err(format!("Bộ in của máy Mac không trả lời: {}", last_error()));
        }
        let queue = Self {
            http,
            // SAFETY: httpAssembleURI luôn kết thúc chuỗi bằng số 0.
            uri: unsafe { CStr::from_ptr(uri.as_ptr()) }.to_owned(),
            name,
        };
        if made != 0 {
            return Err(format!("Không thấy máy in {name} trong máy Mac"));
        }
        queue.ready()?;
        Ok(queue)
    }

    fn request(&self, operation: c_int) -> Ipp {
        // SAFETY: tạo mới, chỉ dùng qua `Ipp`.
        let ipp = Ipp(unsafe { ippNew() });
        // SAFETY: như trên.
        let user = unsafe {
            ippSetOperation(ipp.0, operation);
            ippSetRequestId(ipp.0, 1);
            c_string(&text(cupsUser()))
        };
        ipp.add(CHARSET, c"attributes-charset", c"utf-8");
        ipp.add(LANGUAGE, c"attributes-natural-language", c"en");
        ipp.add(URI, c"printer-uri", &self.uri);
        ipp.add(NAME, c"requesting-user-name", &user);
        ipp
    }

    fn ask(&self, request: Ipp) -> Result<Ipp, String> {
        // SAFETY: cupsDoRequest tự trả lại câu hỏi, nên bỏ quyền giữ nó trước.
        let reply = unsafe {
            let raw = request.0;
            std::mem::forget(request);
            cupsDoRequest(self.http, raw, c"/".as_ptr())
        };
        if reply.is_null() {
            return Err(last_error());
        }
        Ok(Ipp(reply))
    }

    /// Có máy in này không, và có đang nhận phiếu không.
    fn ready(&self) -> Result<(), String> {
        let name = self.name;
        let failed = |why| format!("Không hỏi được máy in {name}: {why}");
        let reply = self.ask(self.request(GET_PRINTER)).map_err(failed)?;
        match reply.status() {
            NOT_FOUND => return Err(format!("Không thấy máy in {name} trong máy Mac")),
            s if s >= 0x100 => return Err(failed(last_error())),
            _ => {}
        }
        const PAUSED: c_int = 5;
        if reply.number(c"printer-state") == Some(PAUSED) {
            return Err(format!("Máy in {name} đang bị tạm dừng trên máy Mac"));
        }
        Ok(())
    }

    fn submit(&self, data: &[u8]) -> Result<c_int, PrintError> {
        let request = self.request(PRINT_JOB);
        request.add(NAME, c"job-name", c"PosCRM");
        // Đi thẳng tới máy in, bỏ qua driver.
        request.add(MIME_TYPE, c"document-format", c"application/vnd.cups-raw");
        let resource = c_string(&format!("/printers/{}", self.name));
        let refused = || {
            PrintError::Failed(format!(
                "Máy in {} không nhận phiếu: {}",
                self.name,
                last_error()
            ))
        };
        // SAFETY: con trỏ và độ dài lấy từ cùng một lát cắt, `request` còn sống tới khi có câu trả lời.
        let reply = unsafe {
            // Độ dài 0 là gửi thành từng khúc. Thiếu khúc cuối thì CUPS bỏ cả phiếu, không in phần dở.
            if cupsSendRequest(self.http, request.0, resource.as_ptr(), 0) != HTTP_CONTINUE
                || cupsWriteRequestData(self.http, data.as_ptr().cast(), data.len())
                    != HTTP_CONTINUE
            {
                return Err(refused());
            }
            cupsGetResponse(self.http, resource.as_ptr())
        };
        if reply.is_null() {
            return Err(PrintError::Unsure(format!(
                "Gửi phiếu tới máy in {} mà bộ in của máy Mac không trả lời: {}",
                self.name,
                last_error()
            )));
        }
        let reply = Ipp(reply);
        match reply.number(c"job-id") {
            Some(id) if reply.status() < 0x100 => Ok(id),
            _ => Err(refused()),
        }
    }

    fn about(&self, operation: c_int, id: c_int) -> Ipp {
        let request = self.request(operation);
        // SAFETY: libcups chép lại tên.
        unsafe { ippAddInteger(request.0, OPERATION, INTEGER, c"job-id".as_ptr(), id) };
        request
    }

    fn job(&self, id: c_int) -> Option<Job> {
        // Lỡ một nhịp, ví dụ bộ in vừa khởi động lại, thì hỏi lại trước khi chịu là không biết.
        for _ in 0..3 {
            if let Ok(reply) = self.ask(self.about(GET_JOB, id))
                && let Some(state) = reply.number(c"job-state")
            {
                let mut job = Job {
                    state,
                    ..Job::default()
                };
                // Hỏi máy in chứ không hỏi việc in: việc in chỉ giữ câu nặng nhất, không phải câu mới nhất.
                if state <= STOPPED
                    && let Ok(printer) = self.ask(self.request(GET_PRINTER))
                {
                    job.reasons = printer.words(c"printer-state-reasons");
                    job.message = printer.words(c"printer-state-message").concat();
                }
                return Some(job);
            }
            sleep(Duration::from_millis(500));
        }
        None
    }

    /// Theo dõi tới khi biết phiếu ra sao. Máy in báo hỏng liền `stall` thì xóa việc in, không để nó tự ra giấy
    /// lúc không ai chờ nữa.
    fn follow(&self, id: c_int, deadline: Instant, stall: Duration) -> Result<(), PrintError> {
        let name = self.name;
        let unsure = |what: &str| {
            Err(PrintError::Unsure(format!(
                "{what}, có thể phiếu đã ra giấy ở máy in {name}"
            )))
        };
        let lost = "Bộ in của máy Mac không cho biết phiếu đã in xong chưa";
        let mut bad_since: Option<Instant> = None;
        loop {
            let Some(job) = self.job(id) else {
                return unsure(lost);
            };
            match job.state {
                COMPLETED => return Ok(()),
                CANCELED => return unsure("Phiếu bị xóa khỏi hàng in của máy Mac"),
                ABORTED => return unsure("Bộ in của máy Mac bỏ dở phiếu"),
                _ => {}
            }
            let trouble = trouble(&job);
            if trouble.is_none() {
                bad_since = None;
            } else {
                bad_since.get_or_insert_with(Instant::now);
            }
            let stuck = bad_since.is_some_and(|t| t.elapsed() > stall);
            if stuck || Instant::now() > deadline {
                let unsent = job.state != PROCESSING || job.unreached();
                let _ = self.ask(self.about(CANCEL_JOB, id));
                // Vừa in xong đúng lúc định xóa.
                return match self.job(id).map(|j| j.state) {
                    Some(COMPLETED) => Ok(()),
                    Some(CANCELED) if unsent => Err(PrintError::Failed(format!(
                        "Máy in {name} {}",
                        trouble.unwrap_or("không in được phiếu, kiểm tra giấy và dây cắm")
                    ))),
                    Some(CANCELED) => Err(PrintError::Unsure(format!(
                        "Máy in {name} {}, có thể phiếu đã ra một phần",
                        trouble.unwrap_or("ngừng nhận giữa chừng")
                    ))),
                    _ => unsure(lost),
                };
            }
            sleep(Duration::from_millis(200));
        }
    }
}

/// Lý do việc in đang đứng yên, nếu có.
fn trouble(job: &Job) -> Option<&'static str> {
    let has = |word: &str| job.reasons.iter().any(|r| r.contains(word));
    if job.unreached() {
        return Some("đang tắt hoặc chưa cắm dây");
    }
    let known = [
        ("offline", "đang tắt hoặc chưa cắm dây"),
        ("media-empty", "hết giấy"),
        ("media-needed", "hết giấy"),
        ("media-jam", "bị kẹt giấy"),
        ("cover-open", "đang mở nắp"),
        ("door-open", "đang mở nắp"),
        ("paused", "đang bị tạm dừng trên máy Mac"),
    ];
    known
        .into_iter()
        .find_map(|(word, why)| has(word).then_some(why))
        .or_else(|| matches!(job.state, HELD | STOPPED).then_some("đang báo lỗi"))
}

pub fn send_system(name: &str, data: &[u8], deadline: Instant) -> Result<(), PrintError> {
    let queue = Queue::open(name).map_err(PrintError::Failed)?;
    let id = queue.submit(data)?;
    queue.follow(id, deadline, Duration::from_secs(8))
}

#[cfg(test)]
mod tests {
    use std::{
        convert::Infallible,
        sync::{Arc, Mutex},
    };

    use http_body_util::{BodyExt, Full};
    use hyper::{Response, body::Bytes};
    use tokio::net::TcpListener;
    use tokio_util::sync::CancellationToken;

    use super::*;
    use crate::local_ui;

    /// Bộ in giả nói chuyện đúng chuẩn IPP: trả lời lần lượt các tình trạng trong `steps`, bước cuối giữ mãi.
    #[derive(Default)]
    struct Fake {
        printer_state: c_int,
        steps: Vec<Step>,
        now: Step,
        /// Tình trạng sau khi trạm xóa việc in.
        after_cancel: c_int,
        paper: Vec<u8>,
        canceled: bool,
    }

    /// Trạng thái việc in, lý do và câu nói của máy in.
    type Step = (c_int, &'static str, &'static str);

    const ENUM: u8 = 0x23;

    impl Fake {
        fn answer(&mut self, raw: &[u8]) -> Vec<u8> {
            let operation = c_int::from(raw[3]);
            let has = |word: &str| raw.windows(word.len()).any(|w| w == word.as_bytes());
            let known =
                has("ipp://localhost/printers/XP%2080") || has("ipp://localhost/printers/XP 80");
            if !known {
                return reply(NOT_FOUND, &[]);
            }
            match operation {
                GET_PRINTER => {
                    let state = self.printer_state.to_be_bytes();
                    let (_, reason, message) = self.now;
                    let printer: [(u8, u8, &str, &[u8]); 3] = [
                        (0x04, ENUM, "printer-state", &state),
                        (0x04, KEYWORD, "printer-state-reasons", reason.as_bytes()),
                        (0x04, 0x41, "printer-state-message", message.as_bytes()),
                    ];
                    reply(0, &printer)
                }
                PRINT_JOB => {
                    assert!(has("application/vnd.cups-raw"), "phải bỏ qua driver");
                    let mark = b"\x1b@"; // phiếu luôn mở đầu bằng lệnh này
                    let at = raw.windows(2).position(|w| w == mark).unwrap();
                    self.paper = raw[at..].to_vec();
                    reply(0, &[(0x02, INTEGER as u8, "job-id", &7i32.to_be_bytes())])
                }
                CANCEL_JOB => {
                    self.canceled = true;
                    self.steps = vec![(self.after_cancel, "none", "")];
                    reply(0, &[])
                }
                _ => {
                    self.now = self.steps[0];
                    if self.steps.len() > 1 {
                        self.steps.remove(0);
                    }
                    let state = self.now.0.to_be_bytes();
                    reply(0, &[(0x02, ENUM, "job-state", &state)])
                }
            }
        }
    }

    const KEYWORD: u8 = 0x44;

    /// Đóng gói câu trả lời theo RFC 8010.
    fn reply(status: c_int, attributes: &[(u8, u8, &str, &[u8])]) -> Vec<u8> {
        let mut out = vec![1, 1];
        out.extend((status as u16).to_be_bytes());
        out.extend(1u32.to_be_bytes());
        let mut group = OPERATION as u8;
        out.push(group);
        let first: [(u8, u8, &str, &[u8]); 2] = [
            (group, CHARSET as u8, "attributes-charset", b"utf-8"),
            (group, LANGUAGE as u8, "attributes-natural-language", b"en"),
        ];
        for (at, kind, name, value) in first.iter().chain(attributes) {
            if *at != group {
                group = *at;
                out.push(group);
            }
            out.push(*kind);
            for part in [name.as_bytes(), value] {
                out.extend((part.len() as u16).to_be_bytes());
                out.extend(part);
            }
        }
        out.push(0x03);
        out
    }

    unsafe extern "C" {
        fn cupsSetServer(server: *const c_char);
    }

    /// In một phiếu qua bộ in giả, trả về kết quả và những gì bộ in nhận được.
    async fn print(
        name: &'static str,
        fake: Fake,
        data: Vec<u8>,
    ) -> (Result<(), PrintError>, Fake) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let server = c_string(&listener.local_addr().unwrap().to_string());
        let (stop, fake) = (CancellationToken::new(), Arc::new(Mutex::new(fake)));
        let state = fake.clone();
        tokio::spawn(local_ui::accept(listener, stop.clone(), move |req| {
            let state = state.clone();
            async move {
                let raw = req.into_body().collect().await.unwrap().to_bytes();
                let mut r = Response::new(Full::<Bytes>::from(state.lock().unwrap().answer(&raw)));
                r.headers_mut()
                    .insert("content-type", "application/ipp".parse().unwrap());
                Ok::<_, Infallible>(r)
            }
        }));
        let result = tokio::task::spawn_blocking(move || {
            // SAFETY: chỉ đổi địa chỉ cho luồng này.
            unsafe { cupsSetServer(server.as_ptr()) };
            let queue = Queue::open(name).map_err(PrintError::Failed)?;
            let id = queue.submit(&data)?;
            let deadline = Instant::now() + Duration::from_secs(5);
            queue.follow(id, deadline, Duration::from_millis(500))
        })
        .await
        .unwrap();
        stop.cancel();
        let fake = std::mem::take(&mut *fake.lock().unwrap());
        (result, fake)
    }

    const IDLE: c_int = 3;
    const PENDING: c_int = 3;

    #[tokio::test]
    async fn in_xong_thi_dung_tung_byte() {
        let data = [b"\x1b@\0\xff".as_slice(), &b"PosCRM".repeat(40_000)].concat();
        let fake = Fake {
            printer_state: IDLE,
            steps: vec![
                (PENDING, "none", ""),
                (PROCESSING, "connecting-to-device", ""),
                (PROCESSING, "none", "Connected to printer."),
                (COMPLETED, "none", ""),
            ],
            ..Fake::default()
        };
        let (result, fake) = print("XP 80", fake, data.clone()).await;
        assert_eq!(result, Ok(()));
        assert!(fake.paper == data, "giấy ra khác phiếu");
        assert!(!fake.canceled);
    }

    /// Chưa gửi được byte nào thì in lại được; đã bắt đầu gửi, hoặc có người đụng vào hàng in, thì phải hỏi.
    #[tokio::test]
    async fn in_khong_xong_thi_bao_dung() {
        // Các câu và dấu này lấy từ /usr/libexec/cups/backend/usb và socket của macOS 26.
        const USB_OFF: Step = (
            PROCESSING,
            "connecting-to-device",
            "The printer is offline.",
        );
        const LAN_OFF: Step = (PROCESSING, "none", "The printer is not responding.");
        const EMPTY: Step = (PROCESSING, "media-empty-error", "");
        const PAUSED: Step = (STOPPED, "paused", "");
        let cases = [
            ("máy USB tắt", USB_OFF, CANCELED, false, "chưa cắm dây"),
            ("máy mạng tắt", LAN_OFF, CANCELED, false, "chưa cắm dây"),
            ("hàng in bị dừng", PAUSED, CANCELED, false, "tạm dừng"),
            ("hết giấy giữa chừng", EMPTY, CANCELED, true, "hết giấy"),
            ("người khác xóa", (CANCELED, "none", ""), 0, true, "bị xóa"),
            ("bộ in bỏ dở", (ABORTED, "none", ""), 0, true, "bỏ dở"),
        ];
        for (what, step, after_cancel, unsure, why) in cases {
            let fake = Fake {
                printer_state: IDLE,
                steps: vec![step],
                after_cancel,
                ..Fake::default()
            };
            let (result, fake) = print("XP 80", fake, b"\x1b@x".to_vec()).await;
            let e = result.expect_err(what);
            assert_eq!(matches!(e, PrintError::Unsure(_)), unsure, "{what}: {e:?}");
            assert!(e.to_string().contains(why), "{what}: {e}");
            assert_eq!(fake.canceled, after_cancel != 0, "{what}");
        }
        // Vừa in xong đúng lúc trạm định xóa.
        let fake = Fake {
            printer_state: IDLE,
            steps: vec![EMPTY],
            after_cancel: COMPLETED,
            ..Fake::default()
        };
        let (result, _) = print("XP 80", fake, b"\x1b@x".to_vec()).await;
        assert_eq!(result, Ok(()));
    }

    #[tokio::test]
    async fn may_in_khong_dung_duoc_thi_khong_gui() {
        for (name, printer_state, why) in [
            ("XP 80", 5, "tạm dừng"),
            ("Khong co", IDLE, "Không thấy máy in"),
        ] {
            let fake = Fake {
                printer_state,
                ..Fake::default()
            };
            let (result, fake) = print(name, fake, b"\x1b@x".to_vec()).await;
            match result {
                Err(PrintError::Failed(e)) if e.contains(why) => {}
                other => panic!("phải báo {why:?}: {other:?}"),
            }
            assert!(fake.paper.is_empty());
        }
    }

    #[test]
    fn mo_ta_may_in() {
        let detail = |name: &str, info, uri, reasons| {
            device(name.into(), info, uri, reasons).map(|d| d.detail)
        };
        let usb = "usb://Xprinter/XP-80C?serial=1";
        assert_eq!(
            detail("XPrinter_XP_80C", "XPrinter XP-80C", usb, "none").as_deref(),
            Some("Đã thêm vào máy Mac · USB")
        );
        assert_eq!(
            detail("quay", "Máy in quầy", "socket://10.0.0.9", "offline-report").as_deref(),
            Some("Đã thêm vào máy Mac · Máy in quầy · mạng · đang tắt")
        );
        assert_eq!(detail("pdf", "", "file:///dev/null", ""), None);
        let long = device("a".into(), &"b".repeat(400), usb, "offline-report").unwrap();
        assert_eq!(long.detail.chars().count(), 255);
        assert!(long.detail.ends_with(" · đang tắt"));
    }

    /// Bộ in thật của máy đang chạy bài thử. Trên GitHub có thêm máy in thử (.github/workflows/tram-in.yml).
    #[test]
    fn in_qua_bo_in_that() {
        let soon = || Instant::now() + Duration::from_secs(20);
        let e = send_system("May in khong co that", b"x", soon()).unwrap_err();
        assert!(e.to_string().contains("Không thấy máy in"), "{e}");
        let Ok(name) = std::env::var("TRAM_IN_MAY_IN") else {
            assert!(
                std::env::var_os("GITHUB_ACTIONS").is_none(),
                "thiếu máy in thử"
            );
            return;
        };
        let found = system_printers();
        assert!(found.iter().any(|d| d.name == name), "{found:?}");
        // Máy in thử nối tới 127.0.0.1:19100; chưa có gì nghe ở đó là máy in đang tắt.
        match send_system(&name, b"tat", soon()) {
            Err(PrintError::Failed(e)) if e.contains("chưa cắm dây") => {}
            other => panic!("máy in tắt phải báo rõ: {other:?}"),
        }
        let printer = std::net::TcpListener::bind("127.0.0.1:19100").unwrap();
        let paper = std::thread::spawn(move || {
            let mut got = Vec::new();
            let (mut c, _) = printer.accept().unwrap();
            std::io::Read::read_to_end(&mut c, &mut got).unwrap();
            got
        });
        let data = [b"\x1b@\0\xff".as_slice(), &b"PosCRM\n".repeat(20_000)].concat();
        assert_eq!(send_system(&name, &data, soon()), Ok(()));
        assert!(paper.join().unwrap() == data, "giấy ra khác phiếu");
    }
}
