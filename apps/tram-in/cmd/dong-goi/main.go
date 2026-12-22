// Đóng gói Trạm in thành một tệp TramIn.exe cho Windows, ký, rồi đặt vào thư mục phat-hanh để trang Quản lý
// cho tải về và các trạm đang chạy tự cập nhật (8B.10). Chạy từ thư mục gốc: pnpm tram-in:dong-goi
package main

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

const (
	resourceFile  = "tai-nguyen_windows_amd64.syso"
	publicKeyFile = "khoa-cong-khai.txt"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "Chưa đóng gói được:", err)
		os.Exit(1)
	}
}

func run() error {
	if _, err := os.Stat("PHIEN-BAN"); err != nil {
		return errors.New("chạy lệnh này trong apps/tram-in, hoặc dùng pnpm tram-in:dong-goi")
	}
	raw, err := os.ReadFile("PHIEN-BAN")
	if err != nil {
		return err
	}
	version := strings.TrimSpace(string(raw))
	if !regexp.MustCompile(`^\d+\.\d+\.\d+$`).MatchString(version) {
		return fmt.Errorf("PHIEN-BAN phải có dạng 1.2.3, đang là %q", version)
	}
	key, err := signingKey()
	if err != nil {
		return err
	}
	public := base64.StdEncoding.EncodeToString(key.Public().(ed25519.PublicKey))

	if err := os.WriteFile("bieu-tuong.png", drawIcon(32), 0o644); err != nil {
		return err
	}
	if err := os.WriteFile(resourceFile, resources([]int{16, 32, 48, 256}), 0o644); err != nil {
		return err
	}
	defer os.Remove(resourceFile)
	out := "phat-hanh"
	if dir := os.Getenv("TRAM_IN_DIR"); dir != "" {
		out = dir
	}
	if err := os.MkdirAll(out, 0o755); err != nil {
		return err
	}
	exe := filepath.Join(out, "TramIn.exe")
	build := exec.Command("go", "build", "-trimpath", "-ldflags",
		"-s -w -H=windowsgui -X main.version="+version+" -X main.publicKey="+public, "-o", exe, ".")
	build.Env = append(os.Environ(), "GOOS=windows", "GOARCH=amd64", "CGO_ENABLED=0")
	build.Stdout, build.Stderr = os.Stdout, os.Stderr
	if err := build.Run(); err != nil {
		return err
	}

	data, err := os.ReadFile(exe)
	if err != nil {
		return err
	}
	sum := sha256.Sum256(data)
	sha, size := hex.EncodeToString(sum[:]), int64(len(data))
	// Phải giống release.message() trong update.go
	message := "PosCRM TramIn\n" + version + "\n" + sha + "\n" + strconv.FormatInt(size, 10)
	info, _ := json.MarshalIndent(map[string]any{
		"version": version, "sha256": sha, "size": size,
		"signature": base64.StdEncoding.EncodeToString(ed25519.Sign(key, []byte(message))),
	}, "", "  ")
	if err := os.WriteFile(filepath.Join(out, "ban.json"), append(info, '\n'), 0o644); err != nil {
		return err
	}
	fmt.Printf("Đã đóng gói Trạm in %s: %s (%.1f MB)\n", version, exe, float64(size)/(1<<20))
	return nil
}

// signingKey đọc khóa ký ở ngoài thư mục mã nguồn, chưa có thì tạo. Mất khóa thì các trạm đang chạy không
// nhận bản mới nữa, phải cài lại bằng tay từng máy.
func signingKey() (ed25519.PrivateKey, error) {
	path := os.Getenv("TRAM_IN_KHOA")
	if path == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return nil, err
		}
		path = filepath.Join(home, ".poscrm", "tram-in.khoa")
	}
	known, _ := os.ReadFile(publicKeyFile)
	raw, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		if len(known) > 0 && os.Getenv("TRAM_IN_KHOA") == "" {
			return nil, fmt.Errorf("không thấy khóa ký ở %s. Chép khóa cũ về đó; nếu đã mất hẳn thì xóa %s rồi chạy lại và cài lại Trạm in ở từng máy", path, publicKeyFile)
		}
		seed := make([]byte, ed25519.SeedSize)
		rand.Read(seed)
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			return nil, err
		}
		raw = []byte(base64.StdEncoding.EncodeToString(seed) + "\n")
		if err := os.WriteFile(path, raw, 0o600); err != nil {
			return nil, err
		}
		fmt.Printf("Đã tạo khóa ký ở %s. Cất thêm một bản ở nơi khác, đừng đưa vào mã nguồn.\n", path)
	} else if err != nil {
		return nil, err
	}
	seed, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(raw)))
	if err != nil || len(seed) != ed25519.SeedSize {
		return nil, fmt.Errorf("khóa ký ở %s bị hỏng", path)
	}
	key := ed25519.NewKeyFromSeed(seed)
	if os.Getenv("TRAM_IN_KHOA") != "" {
		return key, nil // khóa thử, không ghi vào mã nguồn
	}
	public := base64.StdEncoding.EncodeToString(key.Public().(ed25519.PublicKey))
	if old := strings.TrimSpace(string(known)); old != "" && old != public {
		return nil, fmt.Errorf("khóa ký ở %s không phải khóa đã dùng cho các trạm đang chạy (%s)", path, publicKeyFile)
	}
	return key, os.WriteFile(publicKeyFile, []byte(public+"\n"), 0o644)
}
