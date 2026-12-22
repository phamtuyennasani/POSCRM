# Trạm in PosCRM

Chương trình cho Windows 10 và 11 bản 64-bit. Nhận phiếu từ máy chủ của quán qua HTTPS, gửi tới máy in LAN (cổng 9100) hoặc máy in đã cài trong Windows, rồi báo kết quả. Trạm chỉ chuyển lệnh ESC/POS dựng sẵn, không chứa mẫu in hay quy tắc bán hàng.

Cách cài và dùng ở chi nhánh: [VAN-HANH.md mục 7](../../docs/VAN-HANH.md#trạm-in-windows). Kế hoạch: [GD8 · 8B](../../docs/plans/GD8-vps-tram-in.md).

## Lệnh

Chạy ở thư mục gốc của mã nguồn, cần Go 1.27 trở lên:

| Lệnh | Việc |
| --- | --- |
| `pnpm tram-in:test` | Kiểm thử phần chạy được trên mọi máy |
| `pnpm tram-in:dong-goi` | Ra `apps/tram-in/phat-hanh/TramIn.exe` và `ban.json` đã ký |

Lên phiên bản mới: sửa số trong `PHIEN-BAN` rồi đóng gói lại. Trạm chỉ nhận bản có số lớn hơn bản đang chạy.

Chạy thử trên Mac hoặc Linux với máy in giả ở `127.0.0.1`:

```bash
TRAM_IN_THU=1 go -C apps/tram-in run . chay
```

Trang của trạm ở `http://127.0.0.1:17600`.

## Cách hoạt động

| Tệp | Việc |
| --- | --- |
| `agent.go` | Vòng hỏi việc (giữ kết nối 20 giây), chia phiếu cho từng máy in, báo kết quả |
| `journal.go` | Sổ phiếu trên đĩa. Ghi "đang in" trước khi gửi, "xong" sau khi gửi |
| `printer.go`, `spool_windows.go` | Gửi tới máy LAN, hoặc qua bộ in của Windows ở dạng RAW |
| `discover.go` | Dò cổng 9100 trong mạng quán và liệt kê máy in của Windows |
| `localui.go`, `trang.html` | Trang ghép và xem tình trạng, chỉ mở được trên chính máy đó |
| `update.go` | Tự cập nhật: kiểm tra chữ ký, thay tệp, quay về bản cũ nếu bản mới không chạy |
| `service_windows.go`, `install_windows.go`, `tray_windows.go` | Dịch vụ Windows, cài và gỡ, biểu tượng khay |
| `cmd/dong-goi` | Đóng gói và ký |

**Không in hai lần.** Mỗi phiếu có mã `phiếu:lượt`. Mã đã có "xong" trong sổ thì trạm chỉ báo lại kết quả. Trạm tắt giữa lúc in thì phiếu báo "không rõ" và máy chủ hỏi thu ngân. Người bấm in lại thì lượt tăng lên, thành mã mới.

**Khóa.** Khóa của trạm mã hóa bằng DPAPI theo máy, chép thư mục sang máy khác không dùng được. Khóa ký bản cập nhật nằm ở `~/.poscrm/tram-in.khoa` trên máy đóng gói, không đưa vào mã nguồn; `khoa-cong-khai.txt` là nửa công khai.

## Kiểm thử trên Windows

`.github/workflows/tram-in.yml` chạy trên máy Windows của GitHub mỗi khi thư mục này đổi: in qua bộ in của Windows ra tệp rồi so từng byte, cài dịch vụ, tắt ngang để xem có tự bật lại, cài đè, gỡ sạch. Máy in thật và khởi động lại máy vẫn phải thử bằng tay (M8B.1 đến M8B.3).
