package main

import (
	_ "embed"
	"encoding/json"
	"net/http"
	"os/exec"
	"runtime"
	"sync/atomic"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Biểu tượng ở khay hệ thống: rê chuột thấy trạng thái, bấm là mở trang của trạm. Dịch vụ vẫn in khi biểu
// tượng tắt.

//go:embed bieu-tuong.png
var iconPNG []byte

var (
	user32            = windows.NewLazySystemDLL("user32.dll")
	pRegisterClass    = user32.NewProc("RegisterClassExW")
	pCreateWindow     = user32.NewProc("CreateWindowExW")
	pDestroyWindow    = user32.NewProc("DestroyWindow")
	pDefWindowProc    = user32.NewProc("DefWindowProcW")
	pGetMessage       = user32.NewProc("GetMessageW")
	pDispatchMessage  = user32.NewProc("DispatchMessageW")
	pPostMessage      = user32.NewProc("PostMessageW")
	pPostQuit         = user32.NewProc("PostQuitMessage")
	pFindWindow       = user32.NewProc("FindWindowW")
	pRegisterMessage  = user32.NewProc("RegisterWindowMessageW")
	pCreateIcon       = user32.NewProc("CreateIconFromResourceEx")
	pCreatePopupMenu  = user32.NewProc("CreatePopupMenu")
	pAppendMenu       = user32.NewProc("AppendMenuW")
	pTrackPopupMenu   = user32.NewProc("TrackPopupMenu")
	pDestroyMenu      = user32.NewProc("DestroyMenu")
	pGetCursorPos     = user32.NewProc("GetCursorPos")
	pSetForeground    = user32.NewProc("SetForegroundWindow")
	pNotifyIcon       = windows.NewLazySystemDLL("shell32.dll").NewProc("Shell_NotifyIconW")
	trayTaskbarReborn uint32
	trayHwnd          uintptr
	trayIcon          notifyIconData
)

const (
	trayClass = "PosCRMTramInKhay"

	wmDestroy   = 0x0002
	wmClose     = 0x0010
	wmLButtonUp = 0x0202
	wmRButtonUp = 0x0205
	wmTray      = 0x8001 // WM_APP + 1
	wmRefresh   = 0x8002

	nimAdd, nimModify, nimDelete = 0, 1, 2
	nifMessage, nifIcon, nifTip  = 1, 2, 4

	menuOpen, menuQuit = 1, 2
)

type wndClassEx struct {
	Size, Style                        uint32
	WndProc                            uintptr
	ClsExtra, WndExtra                 int32
	Instance, Icon, Cursor, Background uintptr
	MenuName, ClassName                *uint16
	IconSm                             uintptr
}

type notifyIconData struct {
	Size            uint32
	Hwnd            uintptr
	ID, Flags       uint32
	CallbackMessage uint32
	Icon            uintptr
	Tip             [128]uint16
	State, Mask     uint32
	Info            [256]uint16
	Version         uint32
	InfoTitle       [64]uint16
	InfoFlags       uint32
	GUID            windows.GUID
	BalloonIcon     uintptr
}

type point struct{ X, Y int32 }

type message struct {
	Hwnd           uintptr
	Message        uint32
	WParam, LParam uintptr
	Time           uint32
	Pt             point
	Private        uint32
}

func findTray() uintptr {
	h, _, _ := pFindWindow.Call(uintptr(unsafe.Pointer(utf16(trayClass))), 0)
	return h
}

// closeTray tắt biểu tượng đang chạy để thay hoặc xóa được tệp chương trình.
func closeTray() {
	for i := 0; i < 10; i++ {
		h := findTray()
		if h == 0 {
			return
		}
		pPostMessage.Call(h, wmClose, 0, 0)
		time.Sleep(200 * time.Millisecond)
	}
}

func setTip(text string) {
	u, err := windows.UTF16FromString(text)
	if err != nil {
		return
	}
	trayIcon.Tip = [128]uint16{}
	copy(trayIcon.Tip[:127], u)
}

func notify(action uintptr) { pNotifyIcon.Call(action, uintptr(unsafe.Pointer(&trayIcon))) }

func runTray() {
	if findTray() != 0 {
		return
	}
	runtime.LockOSThread()
	name := utf16(trayClass)
	wc := wndClassEx{WndProc: windows.NewCallback(trayProc), ClassName: name}
	wc.Size = uint32(unsafe.Sizeof(wc))
	if r, _, _ := pRegisterClass.Call(uintptr(unsafe.Pointer(&wc))); r == 0 {
		return
	}
	trayHwnd, _, _ = pCreateWindow.Call(0, uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(utf16(appTitle))), 0, 0, 0, 0, 0, 0, 0, 0, 0)
	if trayHwnd == 0 {
		return
	}
	// Explorer khởi động lại thì khay bị xóa sạch, phải thêm biểu tượng lại.
	r, _, _ := pRegisterMessage.Call(uintptr(unsafe.Pointer(utf16("TaskbarCreated"))))
	trayTaskbarReborn = uint32(r)
	icon, _, _ := pCreateIcon.Call(uintptr(unsafe.Pointer(&iconPNG[0])), uintptr(len(iconPNG)), 1, 0x00030000, 32, 32, 0)
	trayIcon = notifyIconData{Hwnd: trayHwnd, ID: 1, Flags: nifMessage | nifIcon | nifTip, CallbackMessage: wmTray, Icon: icon}
	trayIcon.Size = uint32(unsafe.Sizeof(trayIcon))
	setTip(appTitle)
	notify(nimAdd)
	tips := make(chan string, 1)
	trayTips = tips
	go watchStatus(trayHwnd, tips)
	var m message
	for {
		r, _, _ := pGetMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 {
			break
		}
		pDispatchMessage.Call(uintptr(unsafe.Pointer(&m)))
	}
	if trayReopen.Load() {
		// Bỏ cửa sổ cũ trước, bản mới thấy còn cửa sổ thì tưởng biểu tượng đang chạy.
		pDestroyWindow.Call(trayHwnd)
		_ = exec.Command(installedExe(), "khay").Start()
	}
}

var (
	trayTips   <-chan string
	trayReopen atomic.Bool
)

func trayProc(hwnd, msg, wp, lp uintptr) uintptr {
	switch uint32(msg) {
	case wmTray:
		switch uint32(lp) & 0xffff {
		case wmLButtonUp:
			openPage()
		case wmRButtonUp:
			trayMenu(hwnd)
		}
		return 0
	case wmRefresh:
		select {
		case tip := <-trayTips:
			setTip(tip)
			notify(nimModify)
		default:
		}
		return 0
	case wmClose, wmDestroy:
		notify(nimDelete)
		pPostQuit.Call(0)
		return 0
	}
	if trayTaskbarReborn != 0 && uint32(msg) == trayTaskbarReborn {
		notify(nimAdd)
		return 0
	}
	r, _, _ := pDefWindowProc.Call(hwnd, msg, wp, lp)
	return r
}

func trayMenu(hwnd uintptr) {
	menu, _, _ := pCreatePopupMenu.Call()
	defer pDestroyMenu.Call(menu)
	pAppendMenu.Call(menu, 0, menuOpen, uintptr(unsafe.Pointer(utf16("Mở Trạm in"))))
	pAppendMenu.Call(menu, 0, menuQuit, uintptr(unsafe.Pointer(utf16("Ẩn biểu tượng (vẫn in bình thường)"))))
	var p point
	pGetCursorPos.Call(uintptr(unsafe.Pointer(&p)))
	pSetForeground.Call(hwnd)                                                               // thiếu dòng này thì bấm ra ngoài menu không đóng
	cmd, _, _ := pTrackPopupMenu.Call(menu, 0x0100, uintptr(p.X), uintptr(p.Y), 0, hwnd, 0) // TPM_RETURNCMD
	switch cmd {
	case menuOpen:
		openPage()
	case menuQuit:
		pPostMessage.Call(hwnd, wmClose, 0, 0)
	}
}

func watchStatus(hwnd uintptr, tips chan string) {
	c := &http.Client{Timeout: 5 * time.Second}
	last := ""
	for {
		tip := "Trạm in PosCRM: chưa chạy"
		var s status
		if res, err := c.Get(pageURL + "api/trang-thai"); err == nil {
			if json.NewDecoder(res.Body).Decode(&s) == nil {
				tip = "Trạm in PosCRM: " + map[string]string{
					stUnpaired: "chưa ghép với quán", stTrying: "đang nối", stOnline: "sẵn sàng in",
					stOffline: "mất kết nối", stRevoked: "đã bị gỡ",
				}[s.State]
			}
			res.Body.Close()
		}
		// Dịch vụ vừa tự cập nhật: đóng rồi mở lại biểu tượng bằng bản mới.
		if s.Version != "" && s.Version != version {
			trayReopen.Store(true)
			pPostMessage.Call(hwnd, wmClose, 0, 0)
			return
		}
		if tip != last {
			select {
			case tips <- tip:
				last = tip
				pPostMessage.Call(hwnd, wmRefresh, 0, 0)
			default:
			}
		}
		time.Sleep(5 * time.Second)
	}
}
