// Trạm in PosCRM: chương trình nhỏ trên máy Windows ở mỗi chi nhánh. Tự gọi ra máy chủ của quán qua HTTPS
// để lấy phiếu, gửi tới máy in LAN hoặc máy in đã cài trong Windows, rồi báo kết quả (docs/plans/GD8, 8B).
// Chương trình chỉ chuyển lệnh in: không có mẫu in hay quy tắc bán hàng ở đây.
package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
)

// Hai giá trị do lệnh đóng gói điền vào (cmd/dong-goi).
var (
	version   = "0.0.0"
	publicKey = "" // khóa công khai ed25519 để kiểm tra bản cập nhật; trống thì không tự cập nhật
)

const localAddr = "127.0.0.1:17600"

func main() {
	if len(os.Args) > 1 && os.Args[1] == "chay" {
		os.Exit(runConsole(os.Args[2:]))
	}
	runPlatform(os.Args[1:])
}

// runConsole chạy ngay trong cửa sổ lệnh, dùng để thử trên máy lập trình.
func runConsole(args []string) int {
	fs := flag.NewFlagSet("chay", flag.ExitOnError)
	dir := fs.String("du-lieu", "tram-in-du-lieu", "thư mục giữ cấu hình và nhật ký")
	addr := fs.String("dia-chi", localAddr, "địa chỉ trang trạng thái trên máy này")
	_ = fs.Parse(args)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	if err := runAgent(ctx, *dir, *addr); err != nil {
		fmt.Fprintln(os.Stderr, "Trạm in dừng:", err)
		return 1
	}
	return 0
}

// runAgent chạy trạm tới khi ctx kết thúc: phần lấy phiếu và trang trạng thái trên máy này.
func runAgent(ctx context.Context, dir, addr string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	log := openLog(filepath.Join(dir, "nhat-ky.log"))
	defer log.Close()
	store, err := openStore(filepath.Join(dir, "cau-hinh.json"))
	if err != nil {
		return err
	}
	journal, err := openJournal(filepath.Join(dir, "phieu-da-in.jsonl"))
	if err != nil {
		return err
	}
	defer journal.Close()
	log.Printf("Trạm in %s bắt đầu", version)
	a := newAgent(store, journal, log)
	a.updater = newUpdater(dir)
	go serveLocal(ctx, addr, a, log)
	a.Run(ctx)
	log.Printf("Trạm in dừng")
	return nil
}
