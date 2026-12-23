# Trạm in PosCRM

Chương trình cho Windows 10 và 11 bản 64-bit, và cho Mac chip Apple từ macOS 13, viết bằng Rust. Nhận phiếu từ máy chủ của quán qua HTTPS, gửi tới máy in LAN (cổng 9100) hoặc máy in đã cài trong máy, rồi báo kết quả. Trạm chỉ chuyển lệnh ESC/POS dựng sẵn, không chứa mẫu in hay quy tắc bán hàng.

Cách cài và dùng ở chi nhánh: VAN-HANH.md mục 7, bản [Windows](../../docs/VAN-HANH.md#trạm-in-windows) và bản [Mac](../../docs/VAN-HANH.md#trạm-in-trên-mac). Kế hoạch: [GD8 · 8B](../../docs/plans/GD8-vps-tram-in.md).

## Cần cài trước

Chỉ máy đóng gói mới cần, máy ở quán không phải cài gì.

- [Rust](https://rustup.rs) 1.99 trở lên. Đã có thì chạy `rustup update`.
- Windows: Visual Studio Build Tools với phần "Desktop development with C++".
- Mac: đóng gói bản Mac cần Xcode Command Line Tools. Muốn đóng gói cả bản Windows thì `brew install mingw-w64` rồi `rustup target add x86_64-pc-windows-gnu`.

## Lệnh

Chạy ở thư mục gốc của mã nguồn:

| Lệnh | Việc |
| --- | --- |
| `pnpm tram-in:test` | Kiểm thử. Trên Windows và Mac chạy thêm phần riêng của máy đó |
| `pnpm tram-in:dong-goi` | Ra `apps/tram-in/phat-hanh/TramIn.exe` và `ban.json` đã ký |
| `pnpm tram-in:dong-goi-mac` | Ra `apps/tram-in/phat-hanh/TramIn-Mac.zip` và `ban-mac.json` đã ký. Chỉ chạy trên Mac |

Lên phiên bản mới: sửa số trong `PHIEN-BAN` rồi đóng gói lại cả hai bản. Trạm chỉ nhận bản có số lớn hơn bản đang chạy.

Chạy thử với máy in giả ở `127.0.0.1`:

```bash
TRAM_IN_THU=1 cargo run --manifest-path apps/tram-in/Cargo.toml -- chay
```

Trang của trạm ở `http://127.0.0.1:17600`.

Thử trọn bản Mac (cài, tự cập nhật, in, gỡ) mà không đụng tới máy: đóng gói hai bản khác số bằng khóa thử (`TRAM_IN_KHOA`, `TRAM_IN_DIR`) rồi chạy `node kiem-thu/mac.mjs <bản cài> <bản mới>`. Bài này cài vào một thư mục tạm bằng lệnh `cai -goc <thư mục>`, dùng cổng 17600 và cổng 9100 của máy.

## Cách hoạt động

| Tệp | Việc |
| --- | --- |
| `src/agent.rs` | Vòng hỏi việc (giữ kết nối 20 giây), chia phiếu cho từng máy in, báo kết quả |
| `src/api.rs`, `src/config.rs` | Gọi máy chủ của quán, giữ thông tin ghép |
| `src/journal.rs` | Sổ phiếu trên đĩa. Ghi "đang in" trước khi gửi, "xong" sau khi gửi |
| `src/printer.rs` | Gửi tới máy LAN |
| `src/windows/spool.rs`, `src/macos/cups.rs` | Gửi qua bộ in của Windows ở dạng RAW, hoặc qua CUPS của macOS |
| `src/discover.rs` | Dò cổng 9100 trong mạng quán và liệt kê máy in đã cài trong máy |
| `src/local_ui.rs`, `src/trang.html` | Trang ghép và xem tình trạng, chỉ mở được trên chính máy đó. Màu và kiểu theo `src/app/globals.css` của PosCRM |
| `src/chu/` | Phông Be Vietnam Pro của PosCRM (giấy phép OFL), gắn vào tệp chạy để trang hiện đúng khi máy không có mạng |
| `src/update.rs` | Tự cập nhật: kiểm tra chữ ký, mở thử, thay tệp, quay về bản cũ nếu bản mới không chạy |
| `src/windows/` | Dịch vụ Windows, cài và gỡ, biểu tượng khay |
| `src/macos/` | Chạy nền bằng launchd, cài và gỡ, biểu tượng ở thanh menu, nghe máy thức dậy |
| `src/status.rs` | Biểu tượng và bộ cài hỏi trạm đang chạy ra sao |
| `src/other.rs` | Phần thay thế để chạy thử trên Linux |
| `bieu-tuong.rs`, `build.rs` | Vẽ biểu tượng, gắn vào tệp chạy của Windows |
| `dong-goi/` | Đóng gói và ký |

**Không in hai lần.** Mỗi phiếu có mã `phiếu:lượt`. Mã đã có "xong" trong sổ thì trạm chỉ báo lại kết quả. Trạm tắt giữa lúc in, hoặc máy in LAN ngừng nhận giữa chừng, thì phiếu báo "không rõ" và máy chủ hỏi thu ngân. Người bấm in lại thì lượt tăng lên, thành mã mới.

**Khóa.** Khóa của trạm mã hóa theo máy, chép thư mục sang máy khác không dùng được: Windows dùng DPAPI, Mac dùng khóa lấy từ mã phần cứng và chỉ root đọc được thư mục dữ liệu. Khóa ký bản cập nhật nằm ở `~/.poscrm/tram-in.khoa` trên máy đóng gói, không đưa vào mã nguồn; `khoa-cong-khai.txt` là nửa công khai. Bản Mac ký kèm chữ "mac" nên trạm không nhận nhầm bản của máy khác.

**In qua Windows.** In xong là Windows bỏ việc khỏi hàng ngay, dấu "đã in" chỉ hiện trong chớp mắt. Trạm nhờ Windows báo từng lần đổi trạng thái để không lỡ dấu này. Việc biến mất mà không có dấu là có người xóa tay trong hàng in, báo "không rõ". Việc kẹt quá lâu thì trạm xóa: chưa tới lượt in thì báo lỗi để in lại hoặc sang máy dự phòng, Windows đã bắt đầu gửi thì cũng "không rõ".

**In qua máy Mac.** Trạm giao phiếu cho CUPS rồi hỏi lại tới khi xong. CUPS chưa nối được với máy in thì chắc chắn chưa gửi gì, trạm xóa việc in và báo lỗi để in lại hoặc sang máy dự phòng. Đã nối rồi mà kẹt, hoặc có người xóa tay, thì báo "không rõ".

**Máy in LAN trên Mac.** macOS xóa số đếm khi kết nối đứt ngang, nên trạm chờ máy in xác nhận đủ từng byte rồi mới báo hết dữ liệu. Máy in ngắt ngang trước lúc đó thì báo "không rõ".

**Chạy nền trên Mac.** Chương trình chạy bằng quyền root nằm ở `/Library/PosCRM/TramIn`, chỗ chỉ root ghi được. `TramIn` trong thư mục Ứng dụng chỉ để mở lại trang của trạm. Chạy nền kiểu này thì macOS không bắt xin quyền dò mạng nội bộ; chạy theo từng người dùng thì phải xin.

**Nhẹ máy.** Trạm mở suốt ngày trên máy thu ngân, nên lúc chờ phiếu phải gần như không tốn gì. Đo lúc chờ phiếu: dịch vụ dùng 1,5 đến 2,6 MB bộ nhớ, biểu tượng khay khoảng 1,3 MB, cả hai 0 ms CPU. Trên Mac: trạm khoảng 9 MB, biểu tượng 35 đến 45 MB vì phải nạp phần giao diện của macOS, cả hai 0 ms CPU. Muốn giữ được vậy thì:

- Dịch vụ chạy một luồng. Việc phải đứng chờ, như gọi bộ in của Windows, đưa vào `spawn_blocking`; làm thẳng trong hàm `async` là các máy in khác chờ theo.
- Biểu tượng khay không dùng tokio hay reqwest.
- Không hỏi theo nhịp ngắn. Có việc thì máy chủ trả lời ngay ở kết nối đang giữ.

## Kiểm thử trên Windows

`.github/workflows/tram-in.yml` chạy trên máy Windows của GitHub mỗi khi thư mục này đổi: in qua bộ in của Windows ra tệp và ra máy in mạng rồi so từng byte, xóa tay các phiếu trong hàng in, cài dịch vụ, tắt ngang để xem có tự bật lại, cài đè, gỡ sạch. `kiem-thu/ghep-in-cap-nhat.mjs` chạy trên trạm đã cài: ghép, tự cập nhật, in, khởi động lại bộ in của Windows rồi in tiếp, đo bộ nhớ và CPU (số đo hiện ở trang kết quả). Một máy Linux đóng gói thử để chắc rằng máy không phải Windows cũng ra được tệp chạy. Máy in thật và khởi động lại máy vẫn phải thử bằng tay (M8B.1 đến M8B.3).
