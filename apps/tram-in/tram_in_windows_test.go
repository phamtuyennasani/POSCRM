package main

import (
	"bytes"
	"context"
	"os"
	"strings"
	"testing"
	"time"
)

// Các bài chỉ chạy được trên Windows thật. TRAM_IN_MAY_IN là tên máy in thử đã cài, TRAM_IN_GIAY là tệp mà
// máy in đó ghi ra (.github/workflows/tram-in.yml tạo sẵn).

func TestKhoaMaHoaTheoMay(t *testing.T) {
	sealed, err := seal([]byte("khoa-cua-tram"))
	check(t, err)
	if bytes.Contains(sealed, []byte("khoa-cua-tram")) {
		t.Fatal("khóa còn nguyên trong tệp")
	}
	plain, err := unseal(sealed)
	check(t, err)
	if string(plain) != "khoa-cua-tram" {
		t.Fatalf("mở ra %q", plain)
	}
	sealed[len(sealed)/2] ^= 1
	if _, err := unseal(sealed); err == nil {
		t.Fatal("tệp bị sửa mà vẫn mở được")
	}
}

func TestInQuaWindows(t *testing.T) {
	name, paper := os.Getenv("TRAM_IN_MAY_IN"), os.Getenv("TRAM_IN_GIAY")
	if name == "" || paper == "" {
		t.Skip("chưa khai báo máy in thử")
	}
	found := false
	for _, d := range windowsPrinters() {
		t.Logf("thấy %+v", d)
		found = found || d.Name == name
	}
	if !found {
		t.Fatalf("không thấy máy in %s", name)
	}
	data := append([]byte{0x1b, 0x40, 0x1d, 0x76, 0x30, 0, 72, 0, 0, 1}, bytes.Repeat([]byte{0, 0xff, 0x0a, 0x1b}, 5000)...)
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	check(t, sendWindows(ctx, name, data))
	var got []byte
	eventually(t, "giấy ra đủ", func() bool { got, _ = os.ReadFile(paper); return len(got) >= len(data) })
	if !bytes.Equal(got, data) {
		t.Fatalf("lệnh in bị đổi: gửi %d byte, ra %d byte", len(data), len(got))
	}
}

func TestMayInKhongCo(t *testing.T) {
	err := sendWindows(context.Background(), "May in khong co that", []byte("x"))
	if err == nil || !strings.Contains(err.Error(), "Không thấy máy in") {
		t.Fatalf("phải báo rõ: %v", err)
	}
}
