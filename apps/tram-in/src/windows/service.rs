//! Chạy như dịch vụ của Windows: bật máy là in được, không cần ai đăng nhập (8B.9).

use std::{
    env,
    ffi::OsString,
    io,
    path::Path,
    process::{self, ExitCode},
    ptr::{null, null_mut},
    sync::{Arc, Mutex},
    time::Duration,
};

use tokio::{sync::Notify, time::timeout};
use tokio_util::sync::CancellationToken;
use windows_service::{
    define_windows_service,
    service::{
        PowerEventParam, ServiceControl, ServiceControlAccept, ServiceExitCode, ServiceState,
        ServiceStatus, ServiceType,
    },
    service_control_handler::{self, ServiceControlHandlerResult},
    service_dispatcher,
};
use windows_sys::Win32::{
    Foundation::LocalFree,
    Security::{
        Authorization::{
            ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1, SE_FILE_OBJECT,
            SetNamedSecurityInfoW,
        },
        DACL_SECURITY_INFORMATION, GetSecurityDescriptorDacl, PROTECTED_DACL_SECURITY_INFORMATION,
    },
};

use super::{SERVICE_NAME, check, data_dir, installed_exe, program_dir, same_path, wide};
use crate::{
    LOCAL_ADDR, run_agent, runtime,
    update::{Updater, can_start, check_swap, settle_swap, swap_exe},
};

define_windows_service!(ffi_service_main, service_main);

pub fn run() -> ExitCode {
    match service_dispatcher::start(SERVICE_NAME, ffi_service_main) {
        Ok(()) => ExitCode::SUCCESS,
        Err(_) => ExitCode::FAILURE,
    }
}

fn service_main(_: Vec<OsString>) {
    let stop = CancellationToken::new();
    let wake = Arc::new(Notify::new());
    let (on_stop, on_wake) = (stop.clone(), wake.clone());
    let handler = move |control| match control {
        ServiceControl::Stop | ServiceControl::Shutdown => {
            on_stop.cancel();
            ServiceControlHandlerResult::NoError
        }
        ServiceControl::PowerEvent(event) => {
            if event == PowerEventParam::ResumeAutomatic {
                on_wake.notify_one();
            }
            ServiceControlHandlerResult::NoError
        }
        ServiceControl::Interrogate => ServiceControlHandlerResult::NoError,
        _ => ServiceControlHandlerResult::NotImplemented,
    };
    let Ok(handle) = service_control_handler::register(SERVICE_NAME, handler) else {
        return;
    };
    let report = |state, exit_code, wait| {
        let accepts = if state == ServiceState::Running {
            ServiceControlAccept::STOP
                | ServiceControlAccept::SHUTDOWN
                | ServiceControlAccept::POWER_EVENT
        } else {
            ServiceControlAccept::empty()
        };
        let _ = handle.set_service_status(ServiceStatus {
            service_type: ServiceType::OWN_PROCESS,
            current_state: state,
            controls_accepted: accepts,
            exit_code,
            checkpoint: 0,
            wait_hint: Duration::from_secs(wait),
            process_id: None,
        });
    };
    const FINE: ServiceExitCode = ServiceExitCode::NO_ERROR;
    report(ServiceState::StartPending, FINE, 10);
    let rolled_back = check_swap(&installed_exe(), &bad_file()).unwrap_or(false);
    // Quay về bản cũ thì cũng báo đang chạy rồi dừng vì lỗi, Windows mới tự bật lại, lần này bằng bản cũ.
    report(ServiceState::Running, FINE, 0);
    let fine = !rolled_back && serve(&stop, wake, || report(ServiceState::StopPending, FINE, 15));
    let code = if fine {
        FINE
    } else {
        ServiceExitCode::ServiceSpecific(1)
    };
    report(ServiceState::Stopped, code, 0);
}

/// Chạy trạm tới khi Windows bảo dừng. Trả về `false` khi trạm tự dừng vì lỗi, để Windows khởi động lại.
fn serve(stop: &CancellationToken, wake: Arc<Notify>, stopping: impl Fn()) -> bool {
    let Ok(rt) = runtime() else {
        return false;
    };
    let fine = rt.block_on(async {
        let agent_stop = stop.child_token();
        let mut agent =
            tokio::spawn(async move { run_agent(agent_stop, wake, &data_dir(), LOCAL_ADDR).await });
        tokio::select! {
            _ = &mut agent => stop.is_cancelled(),
            () = stop.cancelled() => {
                stopping();
                let _ = timeout(Duration::from_secs(12), agent).await;
                true
            }
        }
    });
    rt.shutdown_timeout(Duration::from_secs(1));
    fine
}

fn bad_file() -> std::path::PathBuf {
    data_dir().join("ban-loi.txt")
}

/// Quên bản từng chạy lỗi, để cài tay lại chính bản đó thì vẫn được.
pub fn forget_bad_version() {
    let _ = std::fs::remove_file(bad_file());
}

pub fn setup_updater(u: &mut Updater) {
    let exe = installed_exe();
    if !env::current_exe().is_ok_and(|me| same_path(&me, &exe)) {
        return; // chạy thử từ nơi khác thì không tự cập nhật
    }
    u.dir = program_dir();
    let settled = exe.clone();
    u.settle = Mutex::new(Some(Box::new(move || settle_swap(&settled))));
    u.apply = Some(Box::new(move |new_exe, r| {
        can_start(new_exe, &r.version).inspect_err(|_| {
            let _ = std::fs::remove_file(new_exe);
        })?;
        swap_exe(&exe, new_exe, &r.version)?;
        // Thoát như bị lỗi để Windows tự bật lại dịch vụ, lần này bằng bản mới.
        process::exit(1);
    }));
}

/// Chỉ cho Windows và quản trị viên mở thư mục giữ khóa của trạm.
pub fn protect_data(dir: &Path) -> io::Result<()> {
    let rule = wide("D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)");
    let dir = wide(dir);
    let mut sd = null_mut();
    // SAFETY: `dacl` nằm trong `sd`, nên chỉ trả lại `sd` sau khi đã đặt quyền xong.
    unsafe {
        check(ConvertStringSecurityDescriptorToSecurityDescriptorW(
            rule.as_ptr(),
            SDDL_REVISION_1,
            &mut sd,
            null_mut(),
        ))?;
        let (mut present, mut defaulted, mut dacl) = (0, 0, null_mut());
        let result = check(GetSecurityDescriptorDacl(
            sd,
            &mut present,
            &mut dacl,
            &mut defaulted,
        ))
        .and_then(|()| {
            // Không có danh sách quyền nghĩa là ai cũng mở được, không được đặt như vậy.
            if present == 0 || dacl.is_null() {
                return Err(io::ErrorKind::InvalidData.into());
            }
            match SetNamedSecurityInfoW(
                dir.as_ptr(),
                SE_FILE_OBJECT,
                DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION,
                null_mut(),
                null_mut(),
                dacl,
                null(),
            ) {
                0 => Ok(()),
                code => Err(io::Error::from_raw_os_error(code as i32)),
            }
        });
        LocalFree(sd);
        result
    }
}
