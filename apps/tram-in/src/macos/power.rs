//! Nghe macOS báo máy vừa thức dậy, để trạm nối lại ngay thay vì chờ kết nối cũ hết giờ.

use std::{
    ffi::c_void,
    ptr::null_mut,
    sync::{
        Arc,
        atomic::{AtomicU32, Ordering},
    },
};

use tokio::sync::Notify;

const CAN_SLEEP: u32 = 0xe000_0270;
const WILL_SLEEP: u32 = 0xe000_0280;
const POWERED_ON: u32 = 0xe000_0300;

type Callback = extern "C" fn(*mut c_void, u32, u32, *mut c_void);

#[link(name = "IOKit", kind = "framework")]
unsafe extern "C" {
    fn IORegisterForSystemPower(
        context: *mut c_void,
        port: *mut *mut c_void,
        callback: Callback,
        notifier: *mut u32,
    ) -> u32;
    fn IONotificationPortSetDispatchQueue(port: *mut c_void, queue: *mut c_void);
    fn IOAllowPowerChange(root: u32, id: isize) -> i32;
}

unsafe extern "C" {
    fn dispatch_get_global_queue(class: isize, flags: usize) -> *mut c_void;
}

struct Watch {
    /// Đường trả lời macOS, có sau khi đăng ký xong.
    root: AtomicU32,
    wake: Arc<Notify>,
}

/// Đăng ký một lần cho cả đời tiến trình. Không đăng ký được thì trạm vẫn chạy, chỉ nối lại chậm hơn.
pub fn watch(wake: Arc<Notify>) {
    let watch = Box::leak(Box::new(Watch {
        root: AtomicU32::new(0),
        wake,
    }));
    let (mut port, mut notifier) = (null_mut(), 0);
    // SAFETY: `watch` không bao giờ bị trả lại, nên hàm báo dùng lúc nào cũng được.
    unsafe {
        let context = std::ptr::from_ref::<Watch>(watch).cast_mut().cast();
        let root = IORegisterForSystemPower(context, &mut port, on_power, &mut notifier);
        if root == 0 {
            return;
        }
        watch.root.store(root, Ordering::Release);
        // Tới dòng này macOS mới bắt đầu báo.
        IONotificationPortSetDispatchQueue(port, dispatch_get_global_queue(0, 0));
    }
}

extern "C" fn on_power(context: *mut c_void, _: u32, message: u32, id: *mut c_void) {
    // SAFETY: `context` là `Watch` đã đăng ký ở trên.
    let watch = unsafe { &*context.cast::<Watch>() };
    match message {
        // Không trả lời thì macOS chờ trạm 30 giây rồi mới cho máy ngủ.
        CAN_SLEEP | WILL_SLEEP => {
            // SAFETY: `root` do IORegisterForSystemPower trả về, `id` là mã của đúng lần báo này.
            unsafe { IOAllowPowerChange(watch.root.load(Ordering::Acquire), id as isize) };
        }
        POWERED_ON => watch.wake.notify_one(),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn thuc_day_thi_bao() {
        let wake = Arc::new(Notify::new());
        watch(wake.clone()); // đăng ký thật với macOS, không được sập
        let mine = Watch {
            root: AtomicU32::new(0),
            wake: wake.clone(),
        };
        let context = std::ptr::from_ref(&mine).cast_mut().cast();
        on_power(context, 0, 0xe000_0320, null_mut()); // sắp thức, chưa có mạng
        on_power(context, 0, POWERED_ON, null_mut());
        tokio::time::timeout(std::time::Duration::from_secs(1), wake.notified())
            .await
            .expect("thức dậy mà không báo");
    }
}
