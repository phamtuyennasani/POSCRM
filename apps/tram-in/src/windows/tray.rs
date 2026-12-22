//! Biểu tượng ở khay hệ thống: rê chuột thấy trạng thái, bấm là mở trang của trạm. Dịch vụ vẫn in khi biểu
//! tượng tắt.

use std::{
    cell::RefCell,
    io::{Read, Write},
    mem::zeroed,
    net::TcpStream,
    process::Command,
    ptr::{null, null_mut},
    sync::atomic::{AtomicBool, Ordering},
    sync::mpsc::{Receiver, Sender, SyncSender, channel, sync_channel},
    thread,
    time::Duration,
};

use serde::Deserialize;
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM},
    System::LibraryLoader::GetModuleHandleW,
    UI::{
        Shell::{
            NIF_ICON, NIF_MESSAGE, NIF_TIP, NIM_ADD, NIM_DELETE, NIM_MODIFY, NOTIFYICONDATAW,
            Shell_NotifyIconW,
        },
        WindowsAndMessaging::*,
    },
};

use super::{APP_TITLE, installed_exe, open_page, trim_memory, wide};
use crate::{LOCAL_ADDR, VERSION};

const CLASS: &str = "PosCRMTramInKhay";
const WM_TRAY: u32 = WM_APP + 1;
const WM_REFRESH: u32 = WM_APP + 2;
const MENU_OPEN: usize = 1;
const MENU_HIDE: usize = 2;

/// Biểu tượng do build.rs vẽ.
static ICON: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/bieu-tuong.png"));

/// Dịch vụ vừa tự cập nhật: đóng biểu tượng xong thì mở lại bằng bản mới.
static REOPEN: AtomicBool = AtomicBool::new(false);

struct Tray {
    icon: NOTIFYICONDATAW,
    /// Explorer gửi tin này khi khởi động lại.
    taskbar_created: u32,
    tips: Receiver<String>,
    /// Nhắc luồng hỏi trạng thái hỏi lại ngay.
    ask: SyncSender<()>,
}

thread_local! {
    // Cửa sổ và biểu tượng chỉ dùng trên luồng của khay. Không giữ mượn lúc đang mở menu, vì menu gọi lại
    // window_proc.
    static TRAY: RefCell<Option<Tray>> = const { RefCell::new(None) };
}

impl Tray {
    fn notify(&self, action: u32) {
        // SAFETY: `icon` đã điền đủ cbSize, hWnd và uID.
        unsafe { Shell_NotifyIconW(action, &self.icon) };
    }

    fn set_tip(&mut self, text: &str) {
        let mut tip = [0; 128];
        let text = wide(text);
        let n = text.len().min(tip.len() - 1);
        tip[..n].copy_from_slice(&text[..n]);
        self.icon.szTip = tip;
    }
}

fn find() -> HWND {
    let class = wide(CLASS);
    // SAFETY: tên lớp còn sống trong lúc gọi.
    unsafe { FindWindowW(class.as_ptr(), null()) }
}

/// Mở biểu tượng bằng chương trình đã cài.
pub fn start() {
    let _ = Command::new(installed_exe()).arg("khay").spawn();
}

/// Tắt biểu tượng đang chạy để thay hoặc xóa được tệp chương trình.
pub fn close() {
    for _ in 0..10 {
        let window = find();
        if window.is_null() {
            return;
        }
        // SAFETY: cửa sổ đã đóng thì Windows chỉ báo lỗi.
        unsafe { PostMessageW(window, WM_CLOSE, 0, 0) };
        thread::sleep(Duration::from_millis(200));
    }
}

pub fn run() {
    if !find().is_null() {
        return;
    }
    let (class, title, reborn) = (wide(CLASS), wide(APP_TITLE), wide("TaskbarCreated"));
    // SAFETY: các chuỗi và `wc` còn sống trong lúc gọi; mọi việc với cửa sổ đều ở luồng này.
    unsafe {
        let instance = GetModuleHandleW(null());
        let wc = WNDCLASSEXW {
            cbSize: size_of::<WNDCLASSEXW>() as u32,
            lpfnWndProc: Some(window_proc),
            hInstance: instance,
            lpszClassName: class.as_ptr(),
            ..Default::default()
        };
        if RegisterClassExW(&wc) == 0 {
            return;
        }
        let window = CreateWindowExW(
            0,
            class.as_ptr(),
            title.as_ptr(),
            0,
            0,
            0,
            0,
            0,
            null_mut(),
            null_mut(),
            instance,
            null(),
        );
        if window.is_null() {
            return;
        }
        let (tips, receiver) = channel();
        let (ask, asked) = sync_channel(1);
        let mut tray = Tray {
            icon: NOTIFYICONDATAW {
                cbSize: size_of::<NOTIFYICONDATAW>() as u32,
                hWnd: window,
                uID: 1,
                uFlags: NIF_MESSAGE | NIF_ICON | NIF_TIP,
                uCallbackMessage: WM_TRAY,
                hIcon: CreateIconFromResourceEx(
                    ICON.as_ptr(),
                    ICON.len() as u32,
                    1,
                    0x0003_0000,
                    32,
                    32,
                    LR_DEFAULTCOLOR,
                ),
                ..Default::default()
            },
            // Explorer khởi động lại thì khay bị xóa sạch, phải thêm biểu tượng lại.
            taskbar_created: RegisterWindowMessageW(reborn.as_ptr()),
            tips: receiver,
            ask,
        };
        tray.set_tip(APP_TITLE);
        tray.notify(NIM_ADD);
        TRAY.set(Some(tray));

        let address = window as usize;
        thread::spawn(move || watch_status(address, &tips, &asked));
        let mut message: MSG = zeroed();
        while GetMessageW(&mut message, null_mut(), 0, 0) > 0 {
            DispatchMessageW(&message);
        }
        if REOPEN.load(Ordering::Relaxed) {
            // Bỏ cửa sổ cũ trước, bản mới thấy còn cửa sổ thì tưởng biểu tượng đang chạy.
            DestroyWindow(window);
            start();
        }
    }
}

/// Dùng khay nếu nó đang mở và không ai khác đang giữ.
fn with_tray(f: impl FnOnce(&mut Tray)) {
    TRAY.with(|t| {
        if let Ok(mut t) = t.try_borrow_mut()
            && let Some(t) = t.as_mut()
        {
            f(t);
        }
    });
}

unsafe extern "system" fn window_proc(
    window: HWND,
    message: u32,
    wp: WPARAM,
    lp: LPARAM,
) -> LRESULT {
    match message {
        WM_TRAY => match lp as u32 & 0xffff {
            WM_LBUTTONUP => open_page(),
            WM_RBUTTONUP => menu(window),
            // Rê chuột vào là sắp đọc trạng thái.
            WM_MOUSEMOVE => with_tray(|t| {
                let _ = t.ask.try_send(());
            }),
            _ => {}
        },
        WM_REFRESH => with_tray(|t| {
            if let Some(tip) = t.tips.try_iter().last() {
                t.set_tip(&tip);
                t.notify(NIM_MODIFY);
            }
        }),
        WM_CLOSE | WM_DESTROY => {
            with_tray(|t| t.notify(NIM_DELETE));
            // SAFETY: gọi trên luồng của cửa sổ.
            unsafe { PostQuitMessage(0) };
        }
        _ => {
            let mut reborn = false;
            with_tray(|t| {
                reborn = t.taskbar_created != 0 && message == t.taskbar_created;
                if reborn {
                    t.notify(NIM_ADD);
                }
            });
            if !reborn {
                // SAFETY: chuyển nguyên tham số Windows vừa đưa.
                return unsafe { DefWindowProcW(window, message, wp, lp) };
            }
        }
    }
    0
}

fn menu(window: HWND) {
    let (open, hide) = (
        wide("Mở Trạm in"),
        wide("Ẩn biểu tượng (vẫn in bình thường)"),
    );
    // SAFETY: gọi trên luồng của cửa sổ, các chuỗi còn sống tới khi menu đóng.
    unsafe {
        let menu = CreatePopupMenu();
        AppendMenuW(menu, MF_STRING, MENU_OPEN, open.as_ptr());
        AppendMenuW(menu, MF_STRING, MENU_HIDE, hide.as_ptr());
        let mut at: POINT = zeroed();
        GetCursorPos(&mut at);
        SetForegroundWindow(window); // thiếu dòng này thì bấm ra ngoài menu không đóng
        let picked = TrackPopupMenu(menu, TPM_RETURNCMD, at.x, at.y, 0, window, null());
        DestroyMenu(menu);
        match picked as usize {
            MENU_OPEN => open_page(),
            MENU_HIDE => {
                PostMessageW(window, WM_CLOSE, 0, 0);
            }
            _ => {}
        }
    }
}

/// Chỉ lấy phần cần dùng, và để dạng chữ: dịch vụ có thể đang chạy bản khác với biểu tượng.
#[derive(Default, Deserialize)]
#[serde(default)]
struct Status {
    version: String,
    state: String,
}

/// Hỏi thẳng bằng một kết nối thường: biểu tượng mở suốt ngày, không đáng nạp cả phần gọi HTTPS cho một câu hỏi.
fn ask_status() -> Option<Status> {
    const LIMIT: Duration = Duration::from_secs(5);
    let mut conn = TcpStream::connect_timeout(&LOCAL_ADDR.parse().ok()?, LIMIT).ok()?;
    conn.set_read_timeout(Some(LIMIT)).ok()?;
    let request =
        format!("GET /api/trang-thai HTTP/1.1\r\nHost: {LOCAL_ADDR}\r\nConnection: close\r\n\r\n");
    conn.write_all(request.as_bytes()).ok()?;
    let mut raw = Vec::new();
    conn.take(1 << 20).read_to_end(&mut raw).ok()?;
    let body = raw.windows(4).position(|w| w == b"\r\n\r\n")? + 4;
    serde_json::from_slice(&raw[body..]).ok()
}

fn watch_status(window: usize, tips: &Sender<String>, asked: &Receiver<()>) {
    let post = |message| {
        // SAFETY: cửa sổ đã đóng thì Windows chỉ báo lỗi.
        unsafe { PostMessageW(window as HWND, message, 0, 0) };
    };
    let mut last = String::new();
    loop {
        let status = ask_status();
        let tip = match &status {
            None => "chưa chạy",
            Some(s) => match s.state.as_str() {
                "chua-ghep" => "chưa ghép với quán",
                "dang-noi" => "đang nối",
                "dang-noi-tot" => "sẵn sàng in",
                "mat-ket-noi" => "mất kết nối",
                "da-go" => "đã bị gỡ",
                _ => "",
            },
        };
        if status.is_some_and(|s| !s.version.is_empty() && s.version != VERSION) {
            REOPEN.store(true, Ordering::Relaxed);
            post(WM_CLOSE);
            return;
        }
        if tip != last {
            if last.is_empty() {
                trim_memory(); // khởi động xong, từ đây chỉ còn chờ
            }
            last = tip.into();
            let _ = tips.send(format!("{APP_TITLE}: {tip}"));
            post(WM_REFRESH);
        }
        // Hỏi thưa cho nhẹ máy, rê chuột vào biểu tượng thì hỏi ngay, nhưng không dày hơn 2 giây một lần.
        thread::sleep(Duration::from_secs(2));
        let _ = asked.recv_timeout(Duration::from_secs(28));
    }
}
