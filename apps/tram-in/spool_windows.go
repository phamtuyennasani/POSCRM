package main

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// In máy in đã cài trong Windows (thường là máy USB) bằng cách gửi thẳng lệnh ESC/POS qua bộ in của Windows.

var (
	winspool      = windows.NewLazySystemDLL("winspool.drv")
	pEnumPrinters = winspool.NewProc("EnumPrintersW")
	pOpenPrinter  = winspool.NewProc("OpenPrinterW")
	pClosePrinter = winspool.NewProc("ClosePrinter")
	pGetPrinter   = winspool.NewProc("GetPrinterW")
	pStartDoc     = winspool.NewProc("StartDocPrinterW")
	pEndDoc       = winspool.NewProc("EndDocPrinter")
	pStartPage    = winspool.NewProc("StartPagePrinter")
	pEndPage      = winspool.NewProc("EndPagePrinter")
	pWritePrinter = winspool.NewProc("WritePrinter")
	pGetJob       = winspool.NewProc("GetJobW")
	pSetJob       = winspool.NewProc("SetJobW")
	pGetDriver    = winspool.NewProc("GetPrinterDriverW")
)

const (
	enumLocal       = 0x2
	enumConnections = 0x4

	attrWorkOffline = 0x400

	printerPaused   = 0x1
	printerError    = 0x2
	printerPaperJam = 0x8
	printerPaperOut = 0x10
	printerOffline  = 0x80
	printerDoorOpen = 0x400000

	jobPaused       = 0x1
	jobError        = 0x2
	jobOffline      = 0x20
	jobPaperOut     = 0x40
	jobPrinted      = 0x80
	jobDeleted      = 0x100
	jobBlocked      = 0x200
	jobIntervention = 0x400
	jobComplete     = 0x1000

	jobControlDelete = 5

	driverXPS = 0x2
)

type printerInfo2 struct {
	ServerName, PrinterName, ShareName, PortName, DriverName, Comment, Location *uint16
	DevMode                                                                     uintptr
	SepFile, PrintProcessor, Datatype, Parameters                               *uint16
	SecurityDescriptor                                                          uintptr
	Attributes, Priority, DefaultPriority, StartTime, UntilTime, Status         uint32
	Jobs, AveragePPM                                                            uint32
}

type jobInfo1 struct {
	JobID                                                              uint32
	PrinterName, MachineName, UserName, Document, Datatype, StatusText *uint16
	Status, Priority, Position, TotalPages, PagesPrinted               uint32
	Submitted                                                          windows.Systemtime
}

// Phần đầu của DRIVER_INFO_8, tới trường cần dùng.
type driverInfo8 struct {
	Version                                                                      uint32
	Name, Environment, DriverPath, DataFile, ConfigFile, HelpFile                *uint16
	DependentFiles, MonitorName, DefaultDatatype, PreviousNames                  *uint16
	Date                                                                         windows.Filetime
	DriverVersion                                                                uint64
	Maker, URL, HardwareID, Provider, PrintProcessor, Setup, ColorProfiles, Info *uint16
	Attributes                                                                   uint32
}

type docInfo1 struct {
	DocName, OutputFile, Datatype *uint16
}

func windowsPrinters() []device {
	out := []device{}
	var need, count uint32
	pEnumPrinters.Call(enumLocal|enumConnections, 0, 2, 0, 0, uintptr(unsafe.Pointer(&need)), uintptr(unsafe.Pointer(&count)))
	if need == 0 {
		return out
	}
	// Dùng []uint64 để vùng nhớ thẳng hàng với các con trỏ bên trong.
	buf := make([]uint64, need/8+1)
	ok, _, _ := pEnumPrinters.Call(enumLocal|enumConnections, 0, 2, uintptr(unsafe.Pointer(&buf[0])), uintptr(need),
		uintptr(unsafe.Pointer(&need)), uintptr(unsafe.Pointer(&count)))
	if ok == 0 || count == 0 {
		return out
	}
	for _, p := range unsafe.Slice((*printerInfo2)(unsafe.Pointer(&buf[0])), count) {
		port := windows.UTF16PtrToString(p.PortName)
		// Máy in ảo ra PDF, XPS, fax, OneNote không ra giấy.
		if virtualPort(port) {
			continue
		}
		detail := "Đã cài trong Windows · " + port
		if p.Attributes&attrWorkOffline != 0 {
			detail += " · đang tắt"
		}
		out = append(out, device{Kind: "windows", Name: windows.UTF16PtrToString(p.PrinterName), Detail: cut(detail, 255)})
	}
	return out
}

func virtualPort(port string) bool {
	p := strings.ToUpper(port)
	for _, x := range []string{"PORTPROMPT:", "XPSPORT:", "SHRFAX:", "NUL:", "ONENOTE", "MICROSOFT.OFFICE"} {
		if strings.HasPrefix(p, x) {
			return true
		}
	}
	return false
}

type spool struct {
	handle uintptr
	name   string
}

func openSpool(name string) (*spool, error) {
	s := &spool{name: name}
	ok, _, err := pOpenPrinter.Call(uintptr(unsafe.Pointer(utf16(name))), uintptr(unsafe.Pointer(&s.handle)), 0)
	if ok == 0 {
		if errors.Is(err, windows.ERROR_INVALID_PRINTER_NAME) {
			return nil, fmt.Errorf("Không thấy máy in %s trong Windows", name)
		}
		return nil, fmt.Errorf("Không mở được máy in %s: %v", name, err)
	}
	return s, nil
}

func (s *spool) close() { pClosePrinter.Call(s.handle) }

// trouble cho biết máy in có đang ở trạng thái không in được không.
func (s *spool) trouble() string {
	var need uint32
	pGetPrinter.Call(s.handle, 2, 0, 0, uintptr(unsafe.Pointer(&need)))
	if need == 0 {
		return ""
	}
	buf := make([]uint64, need/8+1)
	ok, _, _ := pGetPrinter.Call(s.handle, 2, uintptr(unsafe.Pointer(&buf[0])), uintptr(need), uintptr(unsafe.Pointer(&need)))
	if ok == 0 {
		return ""
	}
	p := (*printerInfo2)(unsafe.Pointer(&buf[0]))
	switch {
	case p.Attributes&attrWorkOffline != 0 || p.Status&printerOffline != 0:
		return "đang tắt hoặc chưa cắm dây"
	case p.Status&printerPaperOut != 0:
		return "hết giấy"
	case p.Status&printerPaperJam != 0:
		return "bị kẹt giấy"
	case p.Status&printerDoorOpen != 0:
		return "đang mở nắp"
	case p.Status&printerPaused != 0:
		return "đang bị tạm dừng trong Windows"
	case p.Status&printerError != 0:
		return "đang báo lỗi"
	}
	return ""
}

// jobStatus trả về trạng thái việc in; gone = true khi Windows không còn việc này trong hàng. Lỗi khác, ví dụ
// bộ in của Windows bị khởi động lại, thì trả lỗi vì không biết phiếu đã ra giấy chưa.
func (s *spool) jobStatus(id uint32) (status uint32, gone bool, err error) {
	need := uint32(1024)
	for range 5 {
		buf := make([]uint64, need/8+1)
		size := uint32(len(buf) * 8)
		ok, _, err := pGetJob.Call(s.handle, uintptr(id), 1, uintptr(unsafe.Pointer(&buf[0])), uintptr(size), uintptr(unsafe.Pointer(&need)))
		switch {
		case ok != 0:
			return (*jobInfo1)(unsafe.Pointer(&buf[0])).Status, false, nil
		case errors.Is(err, windows.ERROR_INVALID_PARAMETER):
			return 0, true, nil
		case !errors.Is(err, windows.ERROR_INSUFFICIENT_BUFFER):
			return 0, false, err
		}
	}
	return 0, false, windows.ERROR_INSUFFICIENT_BUFFER
}

// datatype là kiểu dữ liệu để lệnh in đi thẳng tới máy in. Driver kiểu mới của Windows (XPS) phải dùng
// XPS_PASS, gửi RAW thì driver xử lý lại và in ra chữ rác.
func (s *spool) datatype() string {
	var need uint32
	pGetDriver.Call(s.handle, 0, 8, 0, 0, uintptr(unsafe.Pointer(&need)))
	if uintptr(need) < unsafe.Sizeof(driverInfo8{}) {
		return "RAW"
	}
	buf := make([]uint64, need/8+1)
	ok, _, _ := pGetDriver.Call(s.handle, 0, 8, uintptr(unsafe.Pointer(&buf[0])), uintptr(need), uintptr(unsafe.Pointer(&need)))
	if ok != 0 && (*driverInfo8)(unsafe.Pointer(&buf[0])).Attributes&driverXPS != 0 {
		return "XPS_PASS"
	}
	return "RAW"
}

func (s *spool) write(data []byte) (uint32, error) {
	doc := docInfo1{DocName: utf16("PosCRM"), Datatype: utf16(s.datatype())}
	id, _, err := pStartDoc.Call(s.handle, 1, uintptr(unsafe.Pointer(&doc)))
	if id == 0 {
		return 0, fmt.Errorf("Máy in %s không nhận phiếu: %v", s.name, err)
	}
	fail := func(err error) (uint32, error) {
		pEndDoc.Call(s.handle)
		s.cancel(uint32(id))
		return 0, fmt.Errorf("Gửi phiếu tới máy in %s bị lỗi: %v", s.name, err)
	}
	if ok, _, err := pStartPage.Call(s.handle); ok == 0 {
		return fail(err)
	}
	for len(data) > 0 {
		part := data[:min(len(data), 64<<10)]
		var wrote uint32
		ok, _, err := pWritePrinter.Call(s.handle, uintptr(unsafe.Pointer(&part[0])), uintptr(len(part)), uintptr(unsafe.Pointer(&wrote)))
		if ok == 0 || wrote == 0 {
			return fail(err)
		}
		data = data[wrote:]
	}
	pEndPage.Call(s.handle)
	if ok, _, err := pEndDoc.Call(s.handle); ok == 0 {
		return fail(err)
	}
	return uint32(id), nil
}

// cancel xóa việc khỏi hàng của Windows; false là việc không còn ở đó để xóa.
func (s *spool) cancel(id uint32) bool {
	ok, _, _ := pSetJob.Call(s.handle, uintptr(id), 0, 0, jobControlDelete)
	return ok != 0
}

// sendWindows gửi phiếu rồi theo dõi tới khi ra giấy. Windows nhận phiếu cả khi máy in đang tắt và sẽ in dồn
// lúc máy bật lại, nên phiếu kẹt thì phải xóa khỏi hàng của Windows và báo lỗi để máy chủ xử lý.
func sendWindows(ctx context.Context, name string, data []byte) error {
	s, err := openSpool(name)
	if err != nil {
		return err
	}
	defer s.close()
	if t := s.trouble(); t != "" {
		return fmt.Errorf("Máy in %s %s", name, t)
	}
	id, err := s.write(data)
	if err != nil {
		return err
	}
	const bad = jobPaused | jobError | jobOffline | jobPaperOut | jobBlocked | jobIntervention
	lost := unsureError{fmt.Sprintf("Windows không cho biết máy in %s đã in xong chưa, có thể phiếu đã ra giấy.", name)}
	started := time.Now()
	var badSince time.Time
	for {
		status, gone, err := s.jobStatus(id)
		if err != nil {
			return lost
		}
		if status&(jobPrinted|jobComplete) != 0 {
			return nil
		}
		if gone || status&jobDeleted != 0 {
			// Đang báo lỗi rồi biến mất: có thể in xong sau khi thay giấy, cũng có thể có người xóa trong Windows.
			if !badSince.IsZero() {
				return lost
			}
			return nil
		}
		if status&bad == 0 {
			badSince = time.Time{}
		} else if badSince.IsZero() {
			badSince = time.Now()
		}
		stuck := !badSince.IsZero() && time.Since(badSince) > 8*time.Second
		if stuck || time.Since(started) > 30*time.Second || ctx.Err() != nil {
			why := s.trouble()
			if why == "" {
				why = "không in được phiếu, kiểm tra giấy và dây cắm"
			}
			if !s.cancel(id) {
				return lost // vừa in xong đúng lúc định xóa
			}
			return fmt.Errorf("Máy in %s %s", name, why)
		}
		time.Sleep(200 * time.Millisecond)
	}
}
