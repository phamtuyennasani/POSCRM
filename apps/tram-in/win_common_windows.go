package main

import (
	"errors"
	"path/filepath"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	appTitle    = "Trạm in PosCRM"
	serviceName = "PosCRMTramIn"
	exeName     = "TramIn.exe"
	pageURL     = "http://" + localAddr + "/"
)

func programDir() string {
	dir, err := windows.KnownFolderPath(windows.FOLDERID_ProgramFiles, 0)
	if err != nil {
		dir = `C:\Program Files`
	}
	return filepath.Join(dir, "PosCRM", "TramIn")
}

func installedExe() string { return filepath.Join(programDir(), exeName) }

// dataDir giữ cấu hình, sổ phiếu, nhật ký; chỉ Windows và quản trị viên đọc được. Nằm trong Program Files chứ
// không ở ProgramData, vì ProgramData cho người dùng thường tạo sẵn thư mục trùng tên trước khi cài.
func dataDir() string { return filepath.Join(programDir(), "du-lieu") }

func utf16(s string) *uint16 {
	p, err := windows.UTF16PtrFromString(s)
	if err != nil {
		p, _ = windows.UTF16PtrFromString("")
	}
	return p
}

func messageBox(text string, icon uint32) {
	_, _ = windows.MessageBox(0, utf16(text), utf16(appTitle), icon|windows.MB_SETFOREGROUND)
}

func openPage() {
	_ = windows.ShellExecute(0, utf16("open"), utf16(pageURL), nil, nil, windows.SW_SHOWNORMAL)
}

// ── Mã hóa khóa của trạm theo máy (DPAPI) ──

var entropy = []byte("PosCRM TramIn")

func blob(b []byte) *windows.DataBlob {
	if len(b) == 0 {
		return &windows.DataBlob{}
	}
	return &windows.DataBlob{Size: uint32(len(b)), Data: &b[0]}
}

func takeBlob(b windows.DataBlob) []byte {
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(b.Data)))
	return append([]byte{}, unsafe.Slice(b.Data, b.Size)...)
}

func seal(b []byte) ([]byte, error) {
	var out windows.DataBlob
	flags := uint32(windows.CRYPTPROTECT_UI_FORBIDDEN | windows.CRYPTPROTECT_LOCAL_MACHINE)
	if err := windows.CryptProtectData(blob(b), nil, blob(entropy), 0, nil, flags, &out); err != nil {
		return nil, err
	}
	return takeBlob(out), nil
}

func unseal(b []byte) ([]byte, error) {
	var out windows.DataBlob
	if err := windows.CryptUnprotectData(blob(b), nil, blob(entropy), 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &out); err != nil {
		return nil, err
	}
	return takeBlob(out), nil
}

// ── Lỗi mạng ──

func isRefused(err error) bool { return errors.Is(err, windows.WSAECONNREFUSED) }
func isUnreachable(err error) bool {
	for _, e := range []syscall.Errno{windows.WSAEHOSTUNREACH, windows.WSAENETUNREACH, windows.WSAEHOSTDOWN} {
		if errors.Is(err, e) {
			return true
		}
	}
	return false
}
