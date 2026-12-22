package main

import (
	"fmt"
	"os"
	"strings"
	"sync"
	"time"
)

const maxLog = 2 << 20

// logFile là nhật ký ghi ra tệp, đầy 2 MB thì giữ một tệp cũ rồi ghi tệp mới. Trang trạng thái xem được
// các dòng gần nhất.
type logFile struct {
	mu    sync.Mutex
	path  string
	f     *os.File
	size  int64
	lines []string
}

func openLog(path string) *logFile {
	l := &logFile{path: path}
	l.open()
	return l
}

func (l *logFile) open() {
	f, err := os.OpenFile(l.path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return // không ghi được nhật ký thì vẫn phải in được
	}
	l.f = f
	if s, err := f.Stat(); err == nil {
		l.size = s.Size()
	}
}

func (l *logFile) Printf(format string, args ...any) {
	line := time.Now().Format("02/01 15:04:05") + "  " + strings.ReplaceAll(fmt.Sprintf(format, args...), "\n", " ")
	l.mu.Lock()
	defer l.mu.Unlock()
	l.lines = append(l.lines, line)
	if len(l.lines) > 200 {
		l.lines = l.lines[len(l.lines)-200:]
	}
	if l.f == nil {
		return
	}
	if l.size > maxLog {
		l.f.Close()
		l.f = nil
		os.Remove(l.path + ".cu")
		os.Rename(l.path, l.path+".cu")
		l.open()
		if l.f == nil {
			return
		}
	}
	n, _ := l.f.WriteString(line + "\r\n")
	l.size += int64(n)
}

func (l *logFile) Recent(n int) []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	from := max(0, len(l.lines)-n)
	return append([]string{}, l.lines[from:]...)
}

func (l *logFile) Close() {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.f != nil {
		l.f.Close()
		l.f = nil
	}
}
