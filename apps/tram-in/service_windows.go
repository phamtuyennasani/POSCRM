package main

import (
	"context"
	"os"
	"path/filepath"
	"time"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
)

// Chạy như dịch vụ của Windows: bật máy là in được, không cần ai đăng nhập (8B.9).

type service struct{}

func (service) Execute(_ []string, requests <-chan svc.ChangeRequest, changes chan<- svc.Status) (bool, uint32) {
	const accepts = svc.AcceptStop | svc.AcceptShutdown
	changes <- svc.Status{State: svc.StartPending}
	u := &updater{badFile: badFilePath()}
	if rolledBack, _ := u.checkSwap(installedExe()); rolledBack {
		// Báo đang chạy rồi dừng vì lỗi thì Windows mới tự bật lại, lần này bằng bản cũ.
		changes <- svc.Status{State: svc.Running, Accepts: accepts}
		return true, 1
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- runAgent(ctx, dataDir(), localAddr) }()
	changes <- svc.Status{State: svc.Running, Accepts: accepts}
	for {
		select {
		case <-done:
			// Không tự dừng bao giờ: tới đây là lỗi, để Windows khởi động lại.
			return true, 1
		case r := <-requests:
			switch r.Cmd {
			case svc.Interrogate:
				changes <- r.CurrentStatus
			case svc.Stop, svc.Shutdown:
				changes <- svc.Status{State: svc.StopPending, WaitHint: 15000}
				cancel()
				select {
				case <-done:
				case <-time.After(12 * time.Second):
				}
				return false, 0
			}
		}
	}
}

func runService() {
	if err := svc.Run(serviceName, service{}); err != nil {
		os.Exit(1)
	}
}

func badFilePath() string { return filepath.Join(dataDir(), "ban-loi.txt") }

func setupUpdater(u *updater) {
	exe := installedExe()
	self, err := os.Executable()
	if err != nil || !samePath(self, exe) {
		return // chạy thử từ nơi khác thì không tự cập nhật
	}
	u.dir = programDir()
	u.settle = func() { settleSwap(exe) }
	u.apply = func(newExe string, r release) error {
		if err := swapExe(exe, newExe, r); err != nil {
			return err
		}
		// Thoát như bị lỗi để Windows tự bật lại dịch vụ, lần này bằng bản mới.
		os.Exit(1)
		return nil
	}
}

func samePath(a, b string) bool {
	x, err1 := os.Stat(a)
	y, err2 := os.Stat(b)
	return err1 == nil && err2 == nil && os.SameFile(x, y)
}

// protectData chỉ cho Windows và quản trị viên mở thư mục giữ khóa của trạm.
func protectData(dir string) error {
	sd, err := windows.SecurityDescriptorFromString("D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)")
	if err != nil {
		return err
	}
	dacl, _, err := sd.DACL()
	if err != nil {
		return err
	}
	return windows.SetNamedSecurityInfo(dir, windows.SE_FILE_OBJECT,
		windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, dacl, nil)
}
