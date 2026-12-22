package main

import (
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"hash"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

// release là bản cài đang có trên máy chủ của quán. Máy chủ chỉ chuyển tệp: chữ ký do máy đóng gói ký, nên
// máy chủ có bị chiếm cũng không đưa được chương trình lạ vào máy ở quán (8B.10).
type release struct {
	Version   string `json:"version"`
	Sha256    string `json:"sha256"`
	Size      int64  `json:"size"`
	Signature string `json:"signature"`
}

func (r release) message() []byte {
	return []byte("PosCRM TramIn\n" + r.Version + "\n" + r.Sha256 + "\n" + strconv.FormatInt(r.Size, 10))
}

func (r release) signedBy(key string) bool {
	pub, err := base64.StdEncoding.DecodeString(key)
	sig, err2 := base64.StdEncoding.DecodeString(r.Signature)
	return err == nil && err2 == nil && len(pub) == ed25519.PublicKeySize && ed25519.Verify(pub, r.message(), sig)
}

func newer(a, b string) bool {
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := range 3 {
		var m, n int
		if i < len(x) {
			m, _ = strconv.Atoi(x[i])
		}
		if i < len(y) {
			n, _ = strconv.Atoi(y[i])
		}
		if m != n {
			return m > n
		}
	}
	return false
}

type updater struct {
	mu      sync.Mutex
	badFile string // phiên bản từng cài mà không chạy được
	next    time.Time
	running bool
	apply   func(newExe string, r release) error // nil: máy này không tự cập nhật
	settle  func()                               // dọn bản cũ khi bản mới đã chạy ổn
	dir     string
}

func newUpdater(dataDir string) *updater {
	u := &updater{badFile: filepath.Join(dataDir, "ban-loi.txt")}
	setupUpdater(u)
	return u
}

// healthy gọi khi trạm đã nối tốt được một lúc.
func (u *updater) healthy() {
	if u == nil || u.settle == nil {
		return
	}
	u.settle()
	u.settle = nil
}

// consider xem có nên cập nhật không: bản mới hơn, đúng chữ ký, và quán đang rảnh.
func (u *updater) consider(ctx context.Context, a *agent, cfg Config, r *release) {
	if u == nil || u.apply == nil || r == nil || publicKey == "" || !newer(r.Version, version) || !a.idle() {
		return
	}
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.running || time.Now().Before(u.next) {
		return
	}
	if bad, _ := os.ReadFile(u.badFile); strings.TrimSpace(string(bad)) == r.Version {
		return
	}
	u.next = time.Now().Add(30 * time.Minute)
	if !r.signedBy(publicKey) {
		a.log.Printf("Bản %s trên máy chủ không đúng chữ ký, bỏ qua", r.Version)
		return
	}
	u.running = true
	go func() {
		a.log.Printf("Đang tải bản %s", r.Version)
		path, err := u.download(ctx, cfg, *r)
		if err == nil {
			a.log.Printf("Cập nhật từ %s lên %s", version, r.Version)
			err = u.apply(path, *r)
		}
		if err != nil {
			a.log.Printf("Chưa cập nhật được: %v", err)
		}
		u.mu.Lock()
		u.running = false
		u.mu.Unlock()
	}()
}

func (u *updater) download(ctx context.Context, cfg Config, r release) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()
	path := filepath.Join(u.dir, "TramIn.moi")
	f, err := os.OpenFile(path, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o700)
	if err != nil {
		return "", err
	}
	w := &hashWriter{f: f, hash: sha256.New(), left: r.Size}
	err = call(ctx, cfg, http.MethodGet, "/api/tram-in/bo-cai", nil, w)
	if e := f.Sync(); err == nil {
		err = e
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err == nil && (w.left != 0 || hex.EncodeToString(w.hash.Sum(nil)) != r.Sha256) {
		err = errors.New("tệp tải về không khớp")
	}
	if err != nil {
		os.Remove(path)
		return "", err
	}
	return path, nil
}

// swapMarker ghi lại lần cập nhật đang thử, để bản mới không chạy được thì quay về bản cũ.
type swapMarker struct {
	To    string `json:"to"`
	Tries int    `json:"tries"`
}

func oldExe(exe string) string    { return exe + ".cu" }
func markerOf(exe string) string  { return exe + ".cap-nhat.json" }
func brokenExe(exe string) string { return exe + ".loi" }

// swapExe đặt bản mới vào chỗ bản đang chạy. Windows không cho ghi đè chương trình đang chạy nhưng cho đổi tên.
func swapExe(exe, newExe string, r release) error {
	os.Remove(oldExe(exe))
	raw, _ := json.Marshal(swapMarker{To: r.Version})
	if err := writeFileAtomic(markerOf(exe), raw); err != nil {
		return err
	}
	if err := os.Rename(exe, oldExe(exe)); err != nil {
		os.Remove(markerOf(exe))
		return err
	}
	if err := os.Rename(newExe, exe); err != nil {
		os.Remove(markerOf(exe))
		return errors.Join(err, os.Rename(oldExe(exe), exe))
	}
	return nil
}

// checkSwap chạy lúc khởi động. Bản mới khởi động quá ba lần mà chưa lần nào chạy ổn thì trả bản cũ về chỗ
// và báo cho nơi gọi khởi động lại.
func (u *updater) checkSwap(exe string) (rolledBack bool, err error) {
	raw, err := os.ReadFile(markerOf(exe))
	if err != nil {
		return false, nil
	}
	var m swapMarker
	if json.Unmarshal(raw, &m) != nil || m.To != version {
		os.Remove(markerOf(exe))
		return false, nil
	}
	m.Tries++
	if m.Tries <= 3 {
		raw, _ = json.Marshal(m)
		return false, writeFileAtomic(markerOf(exe), raw)
	}
	if _, err := os.Stat(oldExe(exe)); err != nil {
		os.Remove(markerOf(exe))
		return false, nil
	}
	os.Remove(brokenExe(exe))
	if err := os.Rename(exe, brokenExe(exe)); err != nil {
		return false, err
	}
	if err := os.Rename(oldExe(exe), exe); err != nil {
		return false, errors.Join(err, os.Rename(brokenExe(exe), exe))
	}
	os.Remove(markerOf(exe))
	return true, os.WriteFile(u.badFile, []byte(version), 0o600)
}

// settleSwap gọi khi bản mới đã chạy ổn: dọn bản cũ.
func settleSwap(exe string) {
	os.Remove(markerOf(exe))
	os.Remove(oldExe(exe))
	os.Remove(brokenExe(exe))
}

// hashWriter ghi ra tệp, vừa ghi vừa băm, và dừng ngay khi tệp dài hơn thông báo.
type hashWriter struct {
	f    *os.File
	hash hash.Hash
	left int64
}

func (w *hashWriter) Write(p []byte) (int, error) {
	w.left -= int64(len(p))
	if w.left < 0 {
		return 0, errors.New("tệp tải về dài hơn thông báo")
	}
	w.hash.Write(p)
	return w.f.Write(p)
}
