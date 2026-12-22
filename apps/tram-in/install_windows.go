package main

import (
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
)

const (
	runKey       = `SOFTWARE\Microsoft\Windows\CurrentVersion\Run`
	uninstallKey = `SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\` + serviceName
)

// Bấm đúp vào TramIn.exe là cài (hoặc cập nhật), rồi mở trang ghép với quán. Các lệnh khác:
//
//	cai     cài, cần quyền quản trị        go      gỡ sạch
//	dich-vu Windows gọi khi bật máy         khay    biểu tượng ở khay hệ thống
//
// Thêm -im-lang để không hiện hộp thoại.
func runPlatform(args []string) {
	cmd := ""
	if len(args) > 0 {
		cmd = args[0]
	}
	quiet := slices.Contains(args, "-im-lang")
	switch cmd {
	case "dich-vu":
		runService()
	case "khay":
		runTray()
	case "cai":
		finish(install(), "", quiet)
	case "go":
		if !quiet && !confirm("Gỡ Trạm in khỏi máy này? Máy sẽ ngừng in phiếu cho quán.") {
			return
		}
		if !elevated() {
			finish(runElevated("go", "-im-lang"), "Đã gỡ Trạm in.", quiet)
			return
		}
		finish(uninstall(), "Đã gỡ Trạm in.", quiet)
	default:
		doubleClick()
	}
}

func finish(err error, done string, quiet bool) {
	if err != nil {
		if !quiet {
			messageBox("Không làm được: "+err.Error(), windows.MB_ICONERROR)
		}
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	if done != "" && !quiet {
		messageBox(done, windows.MB_ICONINFORMATION)
	}
}

func confirm(text string) bool {
	r, _ := windows.MessageBox(0, utf16(text), utf16(appTitle), windows.MB_YESNO|windows.MB_ICONQUESTION|windows.MB_SETFOREGROUND)
	return r == 6 // IDYES
}

func doubleClick() {
	self, _ := os.Executable()
	if !samePath(self, installedExe()) || !serviceRunning() {
		if err := runElevated("cai", "-im-lang"); err != nil {
			messageBox("Chưa cài được Trạm in: "+err.Error(), windows.MB_ICONERROR)
			return
		}
	}
	// Biểu tượng ở khay chạy bằng người đang dùng máy, không chạy bằng quyền quản trị.
	_ = exec.Command(installedExe(), "khay").Start()
	for range 40 { // dịch vụ vừa bật, chờ trang mở được
		if c, err := net.DialTimeout("tcp", localAddr, time.Second); err == nil {
			c.Close()
			break
		}
		time.Sleep(250 * time.Millisecond)
	}
	openPage()
}

func elevated() bool { return windows.GetCurrentProcessToken().IsElevated() }

type shellExecuteInfo struct {
	Size       uint32
	Mask       uint32
	Hwnd       uintptr
	Verb       *uint16
	File       *uint16
	Parameters *uint16
	Directory  *uint16
	Show       int32
	InstApp    uintptr
	IDList     uintptr
	Class      *uint16
	KeyClass   uintptr
	HotKey     uint32
	Icon       uintptr
	Process    windows.Handle
}

var pShellExecuteEx = windows.NewLazySystemDLL("shell32.dll").NewProc("ShellExecuteExW")

// runElevated chạy lại chính chương trình này với quyền quản trị và chờ xong.
func runElevated(cmd, flag string) error {
	self, err := os.Executable()
	if err != nil {
		return err
	}
	info := shellExecuteInfo{
		Mask: 0x40, // SEE_MASK_NOCLOSEPROCESS
		Verb: utf16("runas"), File: utf16(self), Parameters: utf16(cmd + " " + flag), Show: windows.SW_HIDE,
	}
	info.Size = uint32(unsafe.Sizeof(info))
	if ok, _, err := pShellExecuteEx.Call(uintptr(unsafe.Pointer(&info))); ok == 0 {
		if errors.Is(err, windows.ERROR_CANCELLED) {
			return errors.New("cần bấm Yes để cho phép cài đặt")
		}
		return err
	}
	defer windows.CloseHandle(info.Process)
	if _, err := windows.WaitForSingleObject(info.Process, windows.INFINITE); err != nil {
		return err
	}
	var code uint32
	if err := windows.GetExitCodeProcess(info.Process, &code); err != nil {
		return err
	}
	if code != 0 {
		return fmt.Errorf("Windows báo lỗi khi cài đặt (mã %d)", code)
	}
	return nil
}

func serviceRunning() bool {
	// Hỏi bằng quyền thường, không mở quyền điều khiển dịch vụ.
	h, err := windows.OpenSCManager(nil, nil, windows.SC_MANAGER_CONNECT)
	if err != nil {
		return false
	}
	defer windows.CloseServiceHandle(h)
	s, err := windows.OpenService(h, utf16(serviceName), windows.SERVICE_QUERY_STATUS)
	if err != nil {
		return false
	}
	defer windows.CloseServiceHandle(s)
	var st windows.SERVICE_STATUS
	if windows.QueryServiceStatus(s, &st) != nil {
		return false
	}
	return st.CurrentState == windows.SERVICE_RUNNING || st.CurrentState == windows.SERVICE_START_PENDING
}

func install() error {
	if !elevated() {
		return errors.New("cần quyền quản trị")
	}
	self, err := os.Executable()
	if err != nil {
		return err
	}
	m, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer m.Disconnect()
	if err := stopService(m); err != nil {
		return err
	}
	closeTray()

	dir, exe := programDir(), installedExe()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	if !samePath(self, exe) {
		if err := copyExe(self, exe); err != nil {
			return fmt.Errorf("không chép được chương trình: %w", err)
		}
	}
	settleSwap(exe)
	if err := os.MkdirAll(dataDir(), 0o700); err != nil {
		return err
	}
	if err := protectData(dataDir()); err != nil {
		return fmt.Errorf("không khóa được thư mục dữ liệu: %w", err)
	}
	os.Remove(badFilePath())

	s, err := registerService(m, exe)
	if err != nil {
		return fmt.Errorf("không tạo được dịch vụ: %w", err)
	}
	defer s.Close()
	if err := registerApp(exe); err != nil {
		return err
	}
	return s.Start()
}

func registerService(m *mgr.Mgr, exe string) (*mgr.Service, error) {
	// Không khai báo phụ thuộc Print Spooler: ai đó khởi động lại bộ in của Windows thì trạm bị dừng theo và
	// không được bật lại. Bộ in chưa sẵn sàng thì phiếu báo lỗi rồi thử lại như thường.
	cfg := mgr.Config{
		StartType:    mgr.StartAutomatic,
		ErrorControl: mgr.ErrorNormal,
		DisplayName:  appTitle,
		Description:  "Nhận phiếu in từ máy chủ của quán và gửi tới máy in tại chi nhánh.",
	}
	s, err := m.OpenService(serviceName)
	if err == nil {
		old, e := s.Config()
		if e == nil {
			old.BinaryPathName = syscall.EscapeArg(exe) + " dich-vu"
			old.StartType, old.DisplayName, old.Description = cfg.StartType, cfg.DisplayName, cfg.Description
			e = s.UpdateConfig(old)
		}
		if e != nil {
			s.Close()
			return nil, e
		}
	} else if s, err = m.CreateService(serviceName, exe, cfg, "dich-vu"); err != nil {
		return nil, err
	}
	// Dừng vì lỗi, hoặc vừa thay bản mới, thì Windows tự bật lại.
	actions := []mgr.RecoveryAction{
		{Type: mgr.ServiceRestart, Delay: 3 * time.Second},
		{Type: mgr.ServiceRestart, Delay: 5 * time.Second},
		{Type: mgr.ServiceRestart, Delay: 30 * time.Second},
	}
	if err := s.SetRecoveryActions(actions, 24*3600); err != nil {
		s.Close()
		return nil, err
	}
	if err := s.SetRecoveryActionsOnNonCrashFailures(true); err != nil {
		s.Close()
		return nil, err
	}
	return s, nil
}

func registerApp(exe string) error {
	quoted := syscall.EscapeArg(exe)
	k, _, err := registry.CreateKey(registry.LOCAL_MACHINE, runKey, registry.SET_VALUE)
	if err != nil {
		return err
	}
	err = k.SetStringValue(serviceName, quoted+" khay")
	k.Close()
	if err != nil {
		return err
	}
	k, _, err = registry.CreateKey(registry.LOCAL_MACHINE, uninstallKey, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	for name, value := range map[string]string{
		"DisplayName": appTitle, "DisplayVersion": version, "Publisher": "PosCRM",
		"DisplayIcon": exe, "UninstallString": quoted + " go", "QuietUninstallString": quoted + " go -im-lang",
	} {
		if err := k.SetStringValue(name, value); err != nil {
			return err
		}
	}
	for _, name := range []string{"NoModify", "NoRepair"} {
		if err := k.SetDWordValue(name, 1); err != nil {
			return err
		}
	}
	// Lối tắt trong menu Start mở trang của trạm.
	_ = os.WriteFile(startMenuLink(), []byte("[InternetShortcut]\r\nURL="+pageURL+"\r\nIconFile="+exe+"\r\nIconIndex=0\r\n"), 0o644)
	return nil
}

func startMenuLink() string {
	dir, err := windows.KnownFolderPath(windows.FOLDERID_CommonPrograms, 0)
	if err != nil {
		return os.DevNull
	}
	return filepath.Join(dir, "Tram in PosCRM.url")
}

// copyExe chép chương trình vào chỗ cài. Bản cũ có thể đang chạy ở khay nên đổi tên nó trước.
func copyExe(from, to string) error {
	data, err := os.ReadFile(from)
	if err != nil {
		return err
	}
	tmp := to + ".tam"
	if err := os.WriteFile(tmp, data, 0o755); err != nil {
		return err
	}
	if _, err := os.Stat(to); err == nil {
		os.Remove(oldExe(to))
		if err := os.Rename(to, oldExe(to)); err != nil {
			os.Remove(tmp)
			return err
		}
	}
	return os.Rename(tmp, to)
}

func stopService(m *mgr.Mgr) error {
	s, err := m.OpenService(serviceName)
	if err != nil {
		return nil // chưa cài
	}
	defer s.Close()
	st, err := s.Query()
	if err != nil {
		return err
	}
	if st.State != svc.Stopped && st.State != svc.StopPending {
		if st, err = s.Control(svc.Stop); err != nil {
			return err
		}
	}
	for until := time.Now().Add(20 * time.Second); st.State != svc.Stopped; {
		if time.Now().After(until) {
			return errors.New("dịch vụ đang chạy không chịu dừng, khởi động lại máy rồi thử lại")
		}
		time.Sleep(300 * time.Millisecond)
		if st, err = s.Query(); err != nil {
			return err
		}
	}
	return nil
}

func uninstall() error {
	if !elevated() {
		return errors.New("cần quyền quản trị")
	}
	m, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer m.Disconnect()
	if err := stopService(m); err != nil {
		return err
	}
	if s, err := m.OpenService(serviceName); err == nil {
		err = s.Delete()
		s.Close()
		if err != nil {
			return err
		}
	}
	closeTray()
	if k, err := registry.OpenKey(registry.LOCAL_MACHINE, runKey, registry.SET_VALUE); err == nil {
		_ = k.DeleteValue(serviceName)
		k.Close()
	}
	_ = registry.DeleteKey(registry.LOCAL_MACHINE, uninstallKey)
	os.Remove(startMenuLink())
	if err := os.RemoveAll(dataDir()); err != nil {
		return err
	}
	return removeProgram()
}

// removeProgram xóa thư mục chương trình. Chương trình đang chạy không tự xóa được mình nên nhờ một lệnh của
// Windows xóa sau, thử lại tới 10 phút vì hộp thoại báo xong có thể còn đang mở.
func removeProgram() error {
	dir := programDir()
	self, _ := os.Executable()
	if !samePath(self, installedExe()) {
		return os.RemoveAll(dir)
	}
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return err
	}
	cmd := exec.Command(filepath.Join(system, "cmd.exe"))
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: windows.CREATE_NO_WINDOW,
		// Phải có tên chương trình ở đầu, kẻo cmd nuốt mất /d và chạy lệnh tự động của người dùng bằng quyền quản trị.
		CmdLine: `cmd.exe /d /c "for /l %i in (1,1,300) do (ping -n 3 127.0.0.1 >nul & rmdir /s /q "` + dir +
			`" 2>nul & if not exist "` + dir + `" (rmdir "` + filepath.Dir(dir) + `" 2>nul & exit))"`,
	}
	cmd.Dir = system
	return cmd.Start()
}
