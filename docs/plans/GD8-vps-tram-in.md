# Giai đoạn 8: Chạy trên VPS, Trạm in và máy in qua internet

Trạng thái ngày 22/12/2026: đã xong phần in tạm thời (8.0) và phần đăng nhập của ứng dụng phục vụ (8D.1 đến 8D.4). Chặng 8A đã viết đủ code, **chưa chạy trên VPS thật** nên 8A.1, 8A.7, 8A.9 và T8A.2 còn để mở, chờ C8.1. Chặng 8B đã viết xong và chạy đủ trên máy Windows của GitHub: cài, tự cập nhật, in qua bộ in của Windows và máy in mạng, gỡ sạch. Bản cho Mac chip Apple viết xong ngày 23/12/2026, đã chạy trên một máy Mac với máy in giả. **Chưa thử với máy in thật** nên M8B.1 đến M8B.5 còn để mở. Chặng 8C và 8D.5 mới lập kế hoạch.
Tham chiếu: [KE-HOACH.md](../KE-HOACH.md) mục 3 (hướng mới), mục 8 (Giai đoạn 8), quyết định 113 đến 129.

## Kết quả cần đạt

Mỗi quán có một VPS và một tên miền riêng, ví dụ `https://tenquan.vn`. Các chi nhánh của quán dùng chung VPS đó. Ở mỗi chi nhánh, chủ quán khai báo máy in ngay trên trang Quản lý; phiếu bếp tự ra đúng máy của từng khu, hóa đơn ra ở quầy và mở được két, như khi máy chủ còn đặt tại quán.

## Ba cách in

| Cách in | Cần gì ở chi nhánh | Phiếu bếp tự in | Mở két | Dùng khi nào |
|---|---|:-:|:-:|---|
| **Hộp thoại của trình duyệt** (8.0, đã xong) | Máy in đã cài trên máy thu ngân | Không | Không | Tạm thời, tới khi có Trạm in |
| **Trạm in** (8B) | Một máy tính Windows hoặc Mac chip Apple luôn bật trong giờ bán, thường là máy thu ngân | Có | Có | Cách chính. Dùng được máy in LAN và USB phổ thông |
| **Máy in nối thẳng internet** (8C) | Máy in có sẵn chức năng tự lấy lệnh từ máy chủ, cắm mạng là chạy | Có | Có, nếu máy hỗ trợ | Chi nhánh không có máy tính, quầy nhỏ, bếp ở xa |

Ba cách dùng chung danh sách máy in, khu chế biến, mẫu in, hàng đợi và mã chống in lặp đã có. Một chi nhánh trộn được nhiều cách, ví dụ hóa đơn qua Trạm in, quầy bar dùng máy in nối thẳng internet.

**Không làm: mở cổng 9100 của máy in ra internet.** Máy in không hỏi mật khẩu, ai dò được địa chỉ cũng in được. Trong mọi cách ở trên, thiết bị ở quán tự gọi ra VPS nên bộ phát wifi không phải mở cổng nào.

## Cần từ bạn

- [ ] C8.1 VPS và tên miền cho quán đầu tiên (nhà cung cấp, cấu hình, ai giữ tài khoản)
- [ ] C8.2 Danh sách máy in từng chi nhánh: hãng, model, cổng LAN hay USB, đặt ở đâu
- [ ] C8.3 Máy tính sẽ cài Trạm in ở từng chi nhánh: Windows hay Mac, phiên bản nào, có luôn bật trong giờ bán không
- [ ] C8.4 Nơi giữ bản sao lưu ngoài VPS
- [ ] C8.5 Mạng 4G dự phòng cho từng chi nhánh (mất internet là không gọi món và thu tiền trên phần mềm được)
- [ ] C8.6 Có mua máy in nối thẳng internet không, model nào (xem 8C)

---

## 8.0 In tạm thời trong lúc chờ Trạm in

- [x] 8.0.1 Cài đặt "In hóa đơn, tạm tính bằng": hộp thoại của trình duyệt (mặc định) hoặc máy in mạng; khổ giấy 80mm, 58mm (22/12/2026)
- [x] 8.0.2 Hóa đơn, tạm tính, phiếu thu chi, phiếu hoàn, phiếu bàn giao ca, báo cáo khổ cuộn và in lại đều đi theo cài đặt này; đúng mẫu in, đúng số liên (22/12/2026)
- [x] 8.0.3 Bật tắt in phiếu bếp và chọn cách in hóa đơn ngay ở trang Khu chế biến, máy in; có nút in thử (22/12/2026)
- [x] 8.0.4 Khi in bằng trình duyệt: ẩn nút mở két, không báo lỗi máy in không dùng tới; ứng dụng phục vụ báo nhờ thu ngân in (22/12/2026)
- [x] T8.0.1 Máy chủ trả phiếu cho trang, không gửi lệnh ra máy in mạng; gửi lại cùng lệnh thu tiền vẫn có phiếu và chỉ thu một lần (22/12/2026)
- [x] T8.0.2 Trên Chrome: in thử, tạm tính, hóa đơn, in lại mở đúng một phiếu đúng khổ giấy (22/12/2026)
- [ ] M8.0.1 In thử trên máy in thật ở quầy: đúng khổ, đủ dấu, không thừa giấy
- [ ] N8.0.1 Bạn xác nhận dùng tạm được trong lúc chờ Trạm in

## 8A. Đưa hệ thống lên VPS

- [ ] 8A.1 Tên miền và HTTPS: cổng vào tự gia hạn chứng chỉ, phần mềm và MySQL chỉ nghe nội bộ trên VPS; cookie chỉ gửi qua HTTPS; chỉ tin địa chỉ máy khách do cổng vào ghi ⛔ chờ: C8.1
  - Đã viết code. Đã thử trên Chrome qua HTTPS với cổng vào giả lập và tên miền thử. Chưa thử Caddy, chứng chỉ và tên miền thật.
- [x] 8A.2 Mở khu vực nhân viên trên tên miền của quán (`POS_STAFF_HOST`); tên miền lạ hoặc đi vòng qua cổng vào thì bị từ chối (22/12/2026)
- [x] 8A.3 Duyệt thiết bị: máy mới phải được quản lý chi nhánh hoặc chủ quán duyệt một lần mới đăng nhập được bằng PIN; duyệt ngay ở màn thu ngân hoặc trang Quản lý; chủ quán đăng nhập bằng mật khẩu mạnh; xem và thu hồi từng máy (22/12/2026)
- [x] 8A.4 Không đưa danh sách tên nhân viên cho máy chưa duyệt; giới hạn số lần đăng nhập theo địa chỉ máy khách (22/12/2026)
- [x] 8A.5 Trang "Kết nối, thiết bị" đưa mã QR theo tên miền; bỏ cảnh báo địa chỉ IP nội bộ khi chạy trên VPS; sửa các câu "kiểm tra wifi quán" (22/12/2026)
- [x] 8A.6 Sao lưu mã hóa rồi chép ra ngoài VPS; cảnh báo khi quá 30 giờ chưa có bản ngoài; khôi phục từ bản ngoài (22/12/2026)
  - Đã thử với nơi giữ giả lập. Gửi thật lên nơi giữ của quán chờ C8.4.
- [ ] 8A.7 Bộ cài cho VPS Linux: cài mới, cập nhật, quay lại bản trước; tường lửa chỉ mở HTTPS và SSH; đúng múi giờ ⛔ chờ: C8.1
  - Đã viết [poscrm-vps.sh](../../scripts/vps/poscrm-vps.sh). Đã diễn tập cập nhật, tự quay về khi bản mới hỏng và quay lại bằng tay với lệnh hệ thống giả lập. Đã chép ra thư mục mới, cài và chạy thật trên máy lập trình. Chưa chạy trên Ubuntu thật.
- [x] 8A.8 Chấm công bằng QR và trang đặt món online chạy trên tên miền (22/12/2026)
- [ ] 8A.9 Chuyển dữ liệu từ máy đang dùng lên VPS, đối chiếu số đơn và số tiền trước, sau ⛔ chờ: C8.1
  - Đã có lệnh `pnpm doi-chieu` và `sudo poscrm khoi-phuc`, xem [VAN-HANH mục 21.5](../VAN-HANH.md#215-chuyển-dữ-liệu-từ-máy-đang-dùng). Chưa chuyển dữ liệu thật.
- [x] 8A.10 Bỏ khung địa chỉ máy chủ, mã QR và cách thêm biểu tượng ở trang "Kết nối, thiết bị"; bỏ cảnh báo đổi địa chỉ máy chủ (quyết định 120, thay phần mã QR ở 8A.5) (22/12/2026)
- [x] T8A.1 Từ tên miền: máy chưa duyệt không đăng nhập được bằng PIN, không lấy được tên nhân viên (22/12/2026)
- [ ] T8A.2 Không gọi thẳng được vào cổng ứng dụng và MySQL từ ngoài VPS; giả địa chỉ máy khách không vượt được giới hạn đăng nhập ⛔ chờ: C8.1
  - Đã đạt phần giả địa chỉ và phần gọi vòng qua cổng vào. Còn dò cổng từ ngoài vào một VPS thật.
- [x] T8A.3 Khôi phục bản sao lưu ngoài sang cơ sở dữ liệu khác ra đúng số đơn, số tiền (22/12/2026)
- [ ] M8A.1 Chạy thử một ngày bán trên VPS, đo thời gian bấm gọi món và thu tiền
- [ ] M8A.2 Rút internet của quán trong giờ thử: màn thu ngân và ứng dụng báo rõ, có mạng lại thì tiếp tục đúng đơn
- [ ] N8A.1 Bạn xác nhận đưa quán đầu tiên lên VPS

## 8B. Trạm in Windows và Mac

### Cách hoạt động

1. Phần mềm trên VPS dựng phiếu và lệnh in như hiện nay, xếp vào hàng đợi của chi nhánh.
2. Trạm in tự gọi ra VPS qua HTTPS và giữ kết nối để nhận phiếu ngay khi có.
3. Trạm in gửi tới máy in LAN (cổng 9100) hoặc máy in USB đã cài trong Windows hay máy Mac, rồi báo kết quả.
4. Trạm in chỉ chuyển lệnh, không chứa mẫu in hay quy tắc bán hàng. Đổi mẫu in trên trang Quản lý thì không phải cập nhật máy ở quán.

Cấu hình một lần ở mỗi chi nhánh: trang Quản lý bấm **Thêm trạm in** → hiện mã ghép dùng một lần, hết hạn sau 10 phút → cài Trạm in, nhập địa chỉ quán và mã → trạm gửi về danh sách máy in tìm thấy → chọn khổ giấy, việc cần in (hóa đơn, bếp nóng, quầy bar…) và in thử.

### Công việc

- [x] 8B.1 Migration: bảng trạm in (chi nhánh, tên, khóa đã băm, phiên bản, lần liên lạc cuối); máy in có cách nối `máy chủ` hoặc `trạm in` và trạm phụ trách. Cách `internet` thêm cùng 8C
- [x] 8B.2 Ghép trạm bằng mã một lần; khóa riêng từng trạm, chỉ nhận được phiếu của chi nhánh mình; thu hồi được
- [x] 8B.3 Giao phiếu: trạm nhận, giữ chỗ 60 giây, báo đã in hoặc lỗi; quá hạn thì giao lại
- [x] 8B.4 Chống in lặp khi rớt mạng: trạm nhớ mã phiếu đã in, nhận lại phiếu cũ thì chỉ báo lại kết quả
- [x] 8B.5 Phiếu chờ quá lâu (10 phút, chỉnh được) không tự in khi trạm bật lại, hỏi thu ngân trước; hóa đơn khách đã thu cũng hỏi
- [x] 8B.6 Máy in dự phòng dùng được cả khi nằm ở trạm khác; mở két qua máy in của trạm
- [x] 8B.7 Trang Quản lý: danh sách trạm theo chi nhánh, đang nối hay mất kết nối, máy in tìm thấy, in thử, đổi tên, thu hồi
- [x] 8B.8 Màn thu ngân báo khi trạm mất kết nối quá 30 giây hoặc phiếu bị kẹt
- [x] 8B.9 Chương trình Windows: chạy nền cùng máy (không cần đăng nhập), biểu tượng ở khay hệ thống, tìm máy in LAN và USB, khóa lưu mã hóa theo máy, nhật ký
- [x] 8B.10 Bộ cài một tệp, tự cập nhật có kiểm tra chữ ký, gỡ sạch
- [x] 8B.11 Khi trạm đã chạy, chuyển hóa đơn từ hộp thoại trình duyệt sang máy in của trạm bằng cùng cài đặt ở 8.0.1
- [x] 8B.12 Bản cho Mac chip Apple: chạy nền từ lúc bật máy, biểu tượng ở thanh menu, in máy LAN và máy USB qua bộ in của macOS, bộ cài riêng, tự cập nhật và gỡ sạch; trang Quản lý có nút tải cho từng loại máy (23/12/2026)
- [x] 8B.13 Chọn chi nhánh khi thêm trạm; danh sách trạm gồm mọi chi nhánh chủ quán quản lý, ghi rõ trạm của nơi nào (23/12/2026)
- [x] T8B.1 Mã ghép dùng lần hai hoặc quá hạn bị từ chối; trạm chi nhánh A không lấy được phiếu chi nhánh B; trạm bị thu hồi thì ngừng nhận ngay
- [x] T8B.2 Rớt mạng đúng lúc vừa in xong: nối lại không in lần hai, trạng thái thành "đã in"
- [x] T8B.3 Trạm tắt 15 phút rồi bật: phiếu bếp cũ chờ xác nhận, phiếu mới in ngay
- [x] T8B.4 Hai trạm cùng chi nhánh: mỗi phiếu chỉ một trạm in
- [x] T8B.5 Trên máy Mac: cài, bị tắt ngang thì tự bật lại, tự cập nhật, in qua mạng đúng từng byte, gỡ sạch; máy Mac và máy Windows không nhận nhầm bản cập nhật của nhau (23/12/2026)
  - Cài thử bằng quyền người dùng vào thư mục riêng, máy in là máy giả. Phần in qua bộ in của macOS thử với bộ in giả. Cài bằng mật khẩu và in qua bộ in thật nằm trong bài thử trên GitHub, chưa chạy.
- [x] T8B.6 Chủ quán thêm và quản lý trạm của chi nhánh khác, mã ghép đưa trạm về đúng chi nhánh đã chọn, nhật ký ghi đúng nơi; người không phải chủ quán ở đó thì bị từ chối (23/12/2026)
- [ ] M8B.1 Windows thật với một máy in LAN và một máy in USB: đúng dấu, đúng khổ, cắt giấy, mở két
- [ ] M8B.2 Gửi bếp từ điện thoại qua 4G tới lúc giấy ra trong vòng 3 giây
- [ ] M8B.3 Khởi động lại máy tính, không đăng nhập Windows: trạm tự nối lại
- [ ] M8B.4 Máy Mac thật: cài từ trang Quản lý, một máy in LAN và một máy in USB in đúng dấu, đúng khổ, cắt giấy, mở két
- [ ] M8B.5 Khởi động lại máy Mac, không đăng nhập: trạm tự nối lại; cho máy ngủ rồi thức dậy thì in tiếp
- [ ] N8B.1 Bạn dùng Trạm in trọn một ca ở một chi nhánh

**Công nghệ** (chốt 22/12/2026, quyết định 127, thay Go ở quyết định 123): Rust, đóng gói một tệp `TramIn.exe` cho Windows 10 và 11 bản 64-bit. In máy USB, chạy như dịch vụ và khay hệ thống gọi thẳng hàm có sẵn của Windows. Bản Mac (23/12/2026, quyết định 128) dùng chung mã nguồn, đóng gói thành `TramIn.app`, gọi thẳng launchd, CUPS và AppKit có sẵn của macOS. Mã nguồn ở `apps/tram-in`.

## 8C. Máy in nối thẳng internet

Máy in tự hỏi VPS xem có phiếu không rồi in, không cần máy tính ở quán. Chỉ một số dòng máy có chức năng này:

| Chuẩn | Theo tài liệu của hãng |
|---|---|
| [Star CloudPRNT](https://star-m.jp/products/s_print/sdk/StarCloudPRNT/manual/en/protocol-guide.html) | Máy in định kỳ gọi máy chủ, có phiếu thì tải về, in xong báo lại. Chạy trên HTTPS, có tên và mật khẩu, nhận diện bằng địa chỉ MAC. Có thêm bản MQTT để nhận ngay, không phải hỏi định kỳ. Các dòng mC-Print2, mC-Print3, TSP100IV và một số dòng cũ hơn |
| [Epson Server Direct Print](https://www.epson.pt/pt_PT/faq/KA-01044/contents?loc=en-us) | Máy in định kỳ gọi máy chủ và nhận dữ liệu in trong câu trả lời, dùng được HTTPS. Các dòng TM-T88VI, TM-T88VI-iHub, TM-T88V-i, TM-T70-i |
| Sunmi, Xprinter và các hãng khác | **Chưa xác nhận.** Chưa tìm được tài liệu cho phép nối thẳng về máy chủ của mình. Hỏi nơi bán trước khi mua |

Các máy Xprinter bản USB + LAN đang bán phổ biến chỉ nối trong mạng quán, dùng qua Trạm in (8B).

- [ ] 8C.1 Cổng nhận máy in trên VPS dùng chung hàng đợi, giữ chỗ và chống in lặp của 8B; mỗi chuẩn một phần chuyển đổi riêng
- [ ] 8C.2 Khai báo máy in internet trên trang Quản lý: chọn chuẩn, nhập mã máy, nhận địa chỉ và mật khẩu để điền vào máy in
- [ ] 8C.3 Làm chuẩn đầu tiên theo model bạn chọn ở C8.6; dựng phiếu đúng định dạng máy đó nhận
- [ ] 8C.4 Trạng thái máy in theo lần gọi gần nhất; báo hết giấy, mở nắp nếu máy có gửi
- [ ] 8C.5 Mở két qua máy in nếu model hỗ trợ
- [ ] T8C.1 Mô phỏng máy in: nhận đúng phiếu của mình, mất phản hồi không in hai lần, sai mật khẩu bị từ chối
- [ ] M8C.1 Máy in thật cắm mạng 4G, không có máy tính: phiếu ra đúng dấu, đo thời gian chờ
- [ ] N8C.1 Bạn xác nhận dùng được ở chi nhánh không có máy tính

## 8D. Ứng dụng phục vụ khi máy chủ ở VPS

- [x] 8D.1 Màn đăng nhập chỉ có tên đăng nhập và PIN. Tài khoản thuộc chi nhánh nào thì vào chi nhánh đó, không hỏi thêm (22/12/2026)
- [x] 8D.2 Bỏ hẳn ô nhập địa chỉ máy chủ. Mất kết nối thì báo "Chưa kết nối được máy chủ quán" kèm nút Thử lại (22/12/2026)
- [x] 8D.3 Địa chỉ quán gắn sẵn lúc đóng gói bản cài. Bản cũ từng lưu địa chỉ IP thì tự bỏ, không giữ lại (22/12/2026)
- [x] 8D.4 Máy chưa duyệt: hiện mã 6 số và chờ, được duyệt thì tự mở lại ô PIN (8A.3) (22/12/2026)
- [ ] 8D.5 Phục vụ bấm in tạm tính là ra giấy khi chi nhánh có Trạm in hoặc máy in internet (hiện ứng dụng báo nhờ thu ngân in)
- [x] T8D.1 Tắt máy chủ, mở ứng dụng: thấy báo mất kết nối, bật lại thì vào được mà không nhập lại địa chỉ (22/12/2026)
- [ ] N8D.1 Bạn thử trên điện thoại dùng 4G

---

## Thứ tự làm

1. **8A** trước, vì chưa có HTTPS và duyệt thiết bị thì không nên mở phần mềm ra internet.
2. **8B** ngay sau đó. Trước khi có Trạm in, quán trên VPS in hóa đơn bằng trình duyệt và để bếp dùng màn hình bếp.
3. **8D** làm song song với 8A.3.
4. **8C** khi bạn chọn được model máy in ở C8.6.
