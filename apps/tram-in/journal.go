package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"os"
	"sort"
	"sync"
	"time"
)

// Các trạng thái của một phiếu trong sổ của trạm.
const (
	printing = "dang-in"
	printed  = "xong"
	failed   = "loi"
	unsure   = "khong-ro" // máy tắt giữa lúc in, hoặc Windows không cho biết phiếu đã ra giấy chưa
)

// unsureError: đã gửi phiếu đi nhưng không biết có ra giấy không. Không tự in lại, để thu ngân quyết định.
type unsureError struct{ reason string }

func (e unsureError) Error() string { return e.reason }

const keepDays = 3

// entry là một phiếu trạm đã nhận. Sổ ghi xuống đĩa trước và sau khi in, nên rớt mạng hay mất điện vẫn biết
// phiếu nào đã ra giấy (8B.4).
type entry struct {
	Key      string `json:"k"`
	State    string `json:"s"`
	Error    string `json:"e,omitempty"`
	Title    string `json:"n,omitempty"`
	Printer  string `json:"m,omitempty"`
	At       int64  `json:"t"`
	Reported bool   `json:"b,omitempty"`
}

type result struct {
	Key    string `json:"key"`
	OK     bool   `json:"ok"`
	Unsure bool   `json:"unsure"`
	Error  string `json:"error"`
}

type journal struct {
	mu      sync.Mutex
	path    string
	f       *os.File
	entries map[string]entry
	lines   int
}

func openJournal(path string) (*journal, error) {
	j := &journal{path: path, entries: map[string]entry{}}
	if f, err := os.Open(path); err == nil {
		sc := bufio.NewScanner(f)
		sc.Buffer(make([]byte, 64<<10), 1<<20)
		for sc.Scan() {
			var e entry
			// Dòng cuối có thể bị cắt khi mất điện, bỏ qua dòng hỏng.
			if json.Unmarshal(sc.Bytes(), &e) == nil && e.Key != "" {
				j.entries[e.Key] = e
			}
		}
		f.Close()
	}
	for k, e := range j.entries {
		if e.State == printing {
			e.State, e.Reported = unsure, false
			j.entries[k] = e
		}
	}
	if err := j.compact(); err != nil {
		return nil, err
	}
	return j, nil
}

// compact viết lại sổ, bỏ phiếu cũ đã báo xong.
func (j *journal) compact() error {
	old := time.Now().AddDate(0, 0, -keepDays).UnixMilli()
	var buf []byte
	j.lines = 0
	for k, e := range j.entries {
		if e.At < old && e.Reported {
			delete(j.entries, k)
			continue
		}
		raw, _ := json.Marshal(e)
		buf = append(append(buf, raw...), '\n')
		j.lines++
	}
	if j.f != nil {
		j.f.Close()
		j.f = nil
	}
	if err := writeFileAtomic(j.path, buf); err != nil {
		return err
	}
	f, err := os.OpenFile(j.path, os.O_APPEND|os.O_WRONLY, 0o600)
	j.f = f
	return err
}

func (j *journal) save(e entry, sync bool) error {
	j.entries[e.Key] = e
	if j.lines > 5000 {
		if err := j.compact(); err != nil {
			return err
		}
		return nil
	}
	if j.f == nil {
		return os.ErrClosed
	}
	raw, _ := json.Marshal(e)
	if _, err := j.f.Write(append(raw, '\n')); err != nil {
		return err
	}
	j.lines++
	if sync {
		return j.f.Sync()
	}
	return nil
}

func (j *journal) Begin(key, title, printer string) error {
	j.mu.Lock()
	defer j.mu.Unlock()
	return j.save(entry{Key: key, State: printing, Title: title, Printer: printer, At: time.Now().UnixMilli()}, true)
}

func (j *journal) Finish(key string, err error) error {
	j.mu.Lock()
	defer j.mu.Unlock()
	e := j.entries[key]
	e.Key, e.State, e.Error, e.At, e.Reported = key, printed, "", time.Now().UnixMilli(), false
	if err != nil {
		e.State, e.Error = failed, err.Error()
		if errors.As(err, &unsureError{}) {
			e.State = unsure
		}
	}
	return j.save(e, true)
}

func (j *journal) State(key string) string {
	j.mu.Lock()
	defer j.mu.Unlock()
	return j.entries[key].State
}

// Again đánh dấu phải báo lại kết quả vì máy chủ vừa giao lại phiếu đã xong.
func (j *journal) Again(key string) {
	j.mu.Lock()
	defer j.mu.Unlock()
	if e, ok := j.entries[key]; ok && e.Reported {
		e.Reported = false
		_ = j.save(e, false)
	}
}

// Pending là các kết quả máy chủ chưa xác nhận.
func (j *journal) Pending() []result {
	j.mu.Lock()
	defer j.mu.Unlock()
	var out []result
	for k, e := range j.entries {
		if e.Reported || e.State == printing {
			continue
		}
		out = append(out, result{Key: k, OK: e.State == printed, Unsure: e.State == unsure, Error: cut(e.Error, 500)})
	}
	sort.Slice(out, func(a, b int) bool { return out[a].Key < out[b].Key })
	if len(out) > 100 {
		out = out[:100]
	}
	return out
}

func (j *journal) Reported(rs []result) {
	j.mu.Lock()
	defer j.mu.Unlock()
	for _, r := range rs {
		e, ok := j.entries[r.Key]
		// Trong lúc gửi, phiếu có thể đã được in lại: chỉ đánh dấu khi kết quả vẫn như lúc gửi.
		if ok && (e.State == printed) == r.OK && (e.State == unsure) == r.Unsure && e.State != printing {
			e.Reported = true
			_ = j.save(e, false)
		}
	}
}

func (j *journal) Recent(n int) []entry {
	j.mu.Lock()
	defer j.mu.Unlock()
	out := make([]entry, 0, len(j.entries))
	for _, e := range j.entries {
		out = append(out, e)
	}
	sort.Slice(out, func(a, b int) bool { return out[a].At > out[b].At })
	return out[:min(n, len(out))]
}

func (j *journal) Close() {
	j.mu.Lock()
	defer j.mu.Unlock()
	if j.f != nil {
		j.f.Close()
		j.f = nil
	}
}

// cut cắt chuỗi theo ký tự, không cắt giữa một chữ có dấu.
func cut(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n])
}
