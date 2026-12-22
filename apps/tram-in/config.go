package main

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/netip"
	"net/url"
	"os"
	"strings"
	"sync"
)

// Config là thông tin ghép với máy chủ của quán.
type Config struct {
	Server string `json:"server"`
	Agent  string `json:"tram"`
	Branch string `json:"chiNhanh"`
	Key    string `json:"-"`
}

// Tệp trên đĩa giữ khóa đã mã hóa theo máy (Windows: DPAPI), chép tệp sang máy khác thì không dùng được.
type configFile struct {
	Config
	Sealed string `json:"khoa"`
}

type store struct {
	mu   sync.Mutex
	path string
	cfg  Config
}

func openStore(path string) (*store, error) {
	s := &store{path: path}
	raw, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return s, nil
	}
	if err != nil {
		return nil, err
	}
	var f configFile
	// Tệp hỏng hoặc chép từ máy khác: coi như chưa ghép, người dùng nhập mã mới.
	if json.Unmarshal(raw, &f) != nil {
		return s, nil
	}
	sealed, err := base64.StdEncoding.DecodeString(f.Sealed)
	if err != nil || len(sealed) == 0 {
		return s, nil
	}
	key, err := unseal(sealed)
	if err != nil {
		return s, nil
	}
	s.cfg = f.Config
	s.cfg.Key = string(key)
	return s, nil
}

func (s *store) Get() Config {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.cfg
}

func (s *store) Set(c Config) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	f := configFile{Config: c}
	if c.Key != "" {
		sealed, err := seal([]byte(c.Key))
		if err != nil {
			return err
		}
		f.Sealed = base64.StdEncoding.EncodeToString(sealed)
	}
	raw, err := json.MarshalIndent(f, "", "  ")
	if err != nil {
		return err
	}
	if err := writeFileAtomic(s.path, raw); err != nil {
		return err
	}
	s.cfg = c
	return nil
}

// writeFileAtomic ghi ra tệp tạm rồi đổi tên, mất điện giữa chừng thì tệp cũ còn nguyên.
func writeFileAtomic(path string, data []byte) error {
	tmp := path + ".tam"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	_, err = f.Write(data)
	if err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, path)
}

// cleanServer nhận địa chỉ người dùng gõ ("tenquan.vn", "https://tenquan.vn/dang-nhap") và trả về phần gốc.
// Ngoài mạng nội bộ thì bắt buộc HTTPS, vì khóa của trạm đi kèm mỗi lần gọi.
func cleanServer(input string) (string, error) {
	s := strings.TrimSpace(input)
	if s == "" {
		return "", errors.New("Chưa nhập địa chỉ của quán")
	}
	if !strings.Contains(s, "://") {
		s = "https://" + s
	}
	u, err := url.Parse(s)
	if err != nil || u.Hostname() == "" || u.User != nil || (u.Scheme != "https" && u.Scheme != "http") {
		return "", errors.New("Địa chỉ của quán chưa đúng, ví dụ tenquan.vn")
	}
	if u.Scheme == "http" && !localHost(u.Hostname()) {
		return "", errors.New("Địa chỉ trên internet phải bắt đầu bằng https://")
	}
	return u.Scheme + "://" + strings.ToLower(u.Host), nil
}

func localHost(host string) bool {
	if host == "localhost" {
		return true
	}
	ip, err := netip.ParseAddr(host)
	return err == nil && (ip.IsLoopback() || ip.IsPrivate())
}
