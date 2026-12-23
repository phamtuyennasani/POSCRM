//! Biểu tượng ở thanh menu: bấm vào thấy trạng thái và các việc. Trạm vẫn in khi biểu tượng tắt.

use std::{
    process::{ExitCode, exit},
    time::Duration,
};

use objc2::{
    AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send,
    rc::Retained,
    runtime::{AnyObject, NSObject, NSObjectProtocol, ProtocolObject},
    sel,
};
use objc2_app_kit::{
    NSAlert, NSAlertFirstButtonReturn, NSApplication, NSApplicationActivationPolicy, NSBezierPath,
    NSCellImagePosition, NSColor, NSImage, NSImageSymbolConfiguration, NSMenu, NSMenuDelegate,
    NSMenuItem, NSStatusBar, NSStatusItem, NSVariableStatusItemLength,
};
use objc2_foundation::{NSPoint, NSRect, NSSize, NSString, NSTimer, ns_string};

use super::{
    APP_TITLE,
    install::{Layout, start_removing, tip},
    open_page, trim_memory,
};
use crate::{VERSION, status};

struct Parts {
    layout: Layout,
    icon: Retained<NSStatusItem>,
    ready: Retained<NSImage>,
    waiting: Retained<NSImage>,
    /// Dòng đầu menu nói tình trạng, không bấm được.
    line: Retained<NSMenuItem>,
}

define_class!(
    // SAFETY: NSObject không đòi hỏi gì khi tạo lớp con, và lớp này không tự định nghĩa Drop.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = Parts]
    struct Tray;

    unsafe impl NSObjectProtocol for Tray {}

    unsafe impl NSMenuDelegate for Tray {
        // Sắp mở menu là sắp đọc trạng thái.
        #[unsafe(method(menuNeedsUpdate:))]
        fn menu_needs_update(&self, _menu: &NSMenu) {
            self.refresh();
        }
    }

    impl Tray {
        #[unsafe(method(henGio:))]
        fn tick(&self, _timer: &NSTimer) {
            // Trạm vừa tự cập nhật: thoát như bị lỗi để launchd mở lại biểu tượng bằng bản mới.
            if self.refresh().is_some_and(|s| s.version != VERSION) {
                exit(1);
            }
        }

        #[unsafe(method(moTrang:))]
        fn open(&self, _sender: Option<&AnyObject>) {
            open_page();
        }

        #[unsafe(method(an:))]
        fn hide(&self, _sender: Option<&AnyObject>) {
            exit(0);
        }

        #[unsafe(method(goTram:))]
        fn remove(&self, _sender: Option<&AnyObject>) {
            start_removing(&self.ivars().layout);
        }
    }
);

impl Tray {
    fn refresh(&self) -> Option<status::Status> {
        let status = status::ask(Duration::from_secs(1));
        let label = status::label(status.as_ref());
        let parts = self.ivars();
        let mut chars = label.chars();
        let first = chars.next().map(|c| c.to_uppercase().to_string());
        let line = first.unwrap_or_default() + chars.as_str();
        parts.line.setTitle(&NSString::from_str(&line));
        if let Some(button) = parts.icon.button(self.mtm()) {
            button.setToolTip(Some(&NSString::from_str(&tip(label))));
            let (image, mark) = if label == status::READY {
                (&parts.ready, "")
            } else {
                (&parts.waiting, "!")
            };
            button.setImage(Some(image));
            button.setTitle(&NSString::from_str(mark));
        }
        status
    }
}

/// Máy in trắng trên ô màu. Hình một màu của macOS lẫn vào các biểu tượng khác, người dùng không nhận ra trạm.
#[allow(deprecated)] // cách vẽ mới cần thêm thư viện, mà ở đây chỉ vẽ một lần lúc mở
fn draw_icon([red, green, blue]: [f64; 3]) -> Retained<NSImage> {
    let size = NSSize::new(20.0, 18.0);
    let tile = NSRect::new(NSPoint::new(0.0, 0.0), size);
    let image = NSImage::initWithSize(NSImage::alloc(), size);
    let white =
        NSImageSymbolConfiguration::configurationWithHierarchicalColor(&NSColor::whiteColor());
    let printer = NSImage::imageWithSystemSymbolName_accessibilityDescription(
        ns_string!("printer.fill"),
        None,
    )
    .and_then(|p| p.imageWithSymbolConfiguration(&white));
    image.lockFocus();
    NSColor::colorWithSRGBRed_green_blue_alpha(red, green, blue, 1.0).setFill();
    NSBezierPath::bezierPathWithRoundedRect_xRadius_yRadius(tile, 4.5, 4.5).fill();
    if let Some(printer) = printer {
        let real = printer.size();
        let (width, height) = (14.0, 14.0 * real.height / real.width);
        let corner = NSPoint::new((size.width - width) / 2.0, (size.height - height) / 2.0);
        printer.drawInRect(NSRect::new(corner, NSSize::new(width, height)));
    }
    image.unlockFocus();
    image.setAccessibilityDescription(Some(&NSString::from_str(APP_TITLE)));
    image
}

pub fn run(layout: Layout) -> ExitCode {
    let Some(mtm) = MainThreadMarker::new() else {
        return ExitCode::FAILURE;
    };
    let app = NSApplication::sharedApplication(mtm);
    app.setActivationPolicy(NSApplicationActivationPolicy::Accessory);

    let icon = NSStatusBar::systemStatusBar().statusItemWithLength(NSVariableStatusItemLength);
    if let Some(button) = icon.button(mtm) {
        button.setImagePosition(NSCellImagePosition::ImageLeading);
    }
    let menu = NSMenu::new(mtm);
    menu.setAutoenablesItems(false);
    let item = |title: &str, action| {
        // SAFETY: các việc đều do `Tray` nhận, đặt đích ở dưới.
        let item = unsafe {
            NSMenuItem::initWithTitle_action_keyEquivalent(
                NSMenuItem::alloc(mtm),
                &NSString::from_str(title),
                action,
                ns_string!(""),
            )
        };
        menu.addItem(&item);
        item
    };
    let line = item("", None);
    line.setEnabled(false);
    menu.addItem(&NSMenuItem::separatorItem(mtm));
    let open = item("Mở Trạm in", Some(sel!(moTrang:)));
    let hide = item("Ẩn biểu tượng (vẫn in bình thường)", Some(sel!(an:)));
    menu.addItem(&NSMenuItem::separatorItem(mtm));
    let remove = item("Gỡ Trạm in khỏi máy này…", Some(sel!(goTram:)));

    let parts = Parts {
        layout,
        icon: icon.clone(),
        ready: draw_icon([0.16, 0.62, 0.44]),   // xanh: in được
        waiting: draw_icon([0.90, 0.49, 0.13]), // cam: chưa in được
        line,
    };
    let tray = Tray::alloc(mtm).set_ivars(parts);
    // SAFETY: `init` của NSObject trả về chính đối tượng vừa cấp.
    let tray: Retained<Tray> = unsafe { msg_send![super(tray), init] };
    for item in [open, hide, remove] {
        // SAFETY: `tray` sống tới khi chương trình thoát và có đủ ba việc này.
        unsafe { item.setTarget(Some(&tray)) };
    }
    menu.setDelegate(Some(ProtocolObject::from_ref(&*tray)));
    icon.setMenu(Some(&menu));
    tray.refresh();

    // Hỏi thưa cho nhẹ máy, mở menu thì hỏi ngay.
    // SAFETY: như trên, `tray` có việc `henGio:`.
    let timer = unsafe {
        NSTimer::scheduledTimerWithTimeInterval_target_selector_userInfo_repeats(
            30.0,
            &tray,
            sel!(henGio:),
            None,
            true,
        )
    };
    timer.setTolerance(5.0);
    trim_memory(); // khởi động xong, từ đây chỉ còn chờ
    app.run();
    ExitCode::SUCCESS
}

/// Hiện hộp thoại, trả về số thứ tự của nút được bấm.
pub fn alert(title: &str, detail: &str, buttons: &[&str]) -> isize {
    let Some(mtm) = MainThreadMarker::new() else {
        return -1;
    };
    let app = NSApplication::sharedApplication(mtm);
    app.setActivationPolicy(NSApplicationActivationPolicy::Accessory);
    let alert = NSAlert::new(mtm);
    alert.setMessageText(&NSString::from_str(title));
    alert.setInformativeText(&NSString::from_str(detail));
    for button in buttons {
        alert.addButtonWithTitle(&NSString::from_str(button));
    }
    #[allow(deprecated)] // cách mới chỉ có từ macOS 14
    app.activateIgnoringOtherApps(true);
    alert.runModal() - NSAlertFirstButtonReturn
}
