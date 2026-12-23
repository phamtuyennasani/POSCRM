# Giai đoạn 5: Nhân viên và kết nối ra ngoài quán

**23/12/2026 · Đang thực hiện.** Đã triển khai 41/43 mục phần mềm và đạt 24/24 mục kiểm thử tự động trên máy thử. Đã viết xong phần báo tiền về qua Pay2S và SePay. Còn đường hầm HTTPS và thử với tài khoản Pay2S hoặc SePay thật. Chưa đưa vào vận hành. Điều kiện nghiệm thu GĐ2 và các mục C, M, N vẫn còn. Dùng sổ quỹ GĐ4 và hồ sơ khách GĐ3. Xem [hướng dẫn vận hành](../VAN-HANH.md#19-nhân-viên-và-kết-nối).

Tham chiếu: [KE-HOACH.md](../KE-HOACH.md) mục 3, 8, 12; [DOI-CHIEU-KIOTVIET.md](../DOI-CHIEU-KIOTVIET.md) nhóm C, D, I, J.

## Kết quả cần đạt

Quản lý được ca làm, chấm công, lương, hoa hồng. Chủ quán xem số liệu từ xa. Khách tự gọi món bằng mã QR, tự đặt bàn, nhận tin nhắn từ quán.

## Cần từ bạn

- [ ] C5.1 Cách tính lương hiện tại: theo ca, giờ, ngày hay cố định; phụ cấp, phạt, thưởng
- [ ] C5.2 Các ca làm việc của quán
- [ ] C5.3 Tài khoản Zalo chính thức của quán; nhà cung cấp tin nhắn SMS (nếu muốn gửi tin)
- [ ] C5.4 Đồng ý mở đường truy cập từ internet vào máy chủ tại quán, và chọn dịch vụ đường hầm
- [ ] C5.5 Đồng ý dùng một dịch vụ báo biến động số dư để tự xác nhận tiền về (có phí) · đã chọn Pay2S và SePay ngày 23/12/2026 (KE-HOACH quyết định 130, 135), còn chờ tài khoản của quán trên ít nhất một cổng

## Công việc

### 5.1 Nhân viên và chấm công

- [x] 5.1.1 Migration: `employees`, `work_shifts`, `schedules`, `timesheets` (19/12/2026)
- [x] 5.1.2 Hồ sơ nhân viên: chức danh, ngày vào làm, gắn tài khoản đăng nhập, cho nghỉ việc (19/12/2026)
- [x] 5.1.3 Ca làm việc: giờ làm, khung giờ được chấm công (19/12/2026)
- [x] 5.1.4 Lịch làm việc theo tuần, lặp lại; đổi ca, làm thay ca (19/12/2026)
- [x] 5.1.5 Chấm công bằng tay và hàng loạt: đi làm, nghỉ có lương, nghỉ không lương (19/12/2026)
- [x] 5.1.6 Chấm công tùy chọn (mặc định tắt, bật khi triển khai bằng `POS_QR_ATTENDANCE_ENABLED=true`). Nhân viên chấm tại quán qua trình duyệt điện thoại bằng QR đổi mỗi 30 giây, PIN cá nhân, thiết bị được duyệt và ảnh vào, ra ca. Người có toàn quyền hệ thống đối chiếu ảnh trong 30 ngày và thu hồi máy khi cần. Phần quét ngay trong ứng dụng phục vụ theo 7.5.3.
- [x] 5.1.7 Đi muộn, về sớm, làm thêm giờ; loại vi phạm và tiền phạt (19/12/2026)

### 5.2 Lương và hoa hồng

- [x] 5.2.1 Migration: `payrolls`, `payroll_items`, `commissions` (19/12/2026)
- [x] 5.2.2 Thiết lập lương từng người: theo ca, giờ, ngày công hoặc cố định; hệ số làm thêm; phụ cấp; giảm trừ (19/12/2026)
- [x] 5.2.3 Thưởng theo doanh thu; hoa hồng theo món hoặc nhóm món (19/12/2026)
- [x] 5.2.4 Bảng lương theo kỳ: đang tạo, tạm tính, đã chốt; chốt rồi không sửa (19/12/2026)
- [x] 5.2.5 Ứng lương; trả lương tạo phiếu chi trong sổ quỹ (19/12/2026)
- [x] 5.2.6 Phiếu lương từng người; quyền xem lương tách riêng (19/12/2026)
- [x] 5.2.7 Báo cáo nhân viên: doanh số, hoa hồng, chấm công, chi phí lương (19/12/2026)

### 5.3 Truy cập từ xa

- [ ] 5.3.1 Dựng đường hầm bảo mật từ internet vào máy chủ tại quán, có HTTPS · ⛔ chờ C5.4 duyệt mở truy cập và chọn dịch vụ
- [x] 5.3.2 Tách rõ vùng công khai (trang cho khách) và vùng nội bộ (phải đăng nhập) (19/12/2026)
- [x] 5.3.3 Bảo vệ: giới hạn số lần thử đăng nhập, mật khẩu mạnh cho tài khoản dùng từ xa, nhật ký truy cập từ ngoài (19/12/2026)
- [x] 5.3.4 Trang Tổng quan và báo cáo dùng tốt từ xa trên máy tính và tablet (không làm bố cục điện thoại, sửa 14/12/2026, KE-HOACH quyết định 19) (19/12/2026)

### 5.4 Khách tự gọi món bằng mã QR

- [x] 5.4.1 Migration `qr_order_requests`; mã QR riêng từng bàn, tải về để in (19/12/2026)
- [x] 5.4.2 Trang thực đơn cho khách: nhóm, ảnh, cỡ, topping, ghi chú; món hết tự ẩn (19/12/2026)
- [x] 5.4.3 Ẩn hiện món riêng cho thực đơn QR; giới hạn theo vị trí quanh quán (19/12/2026)
- [x] 5.4.4 Khách gửi yêu cầu: món vào đơn của bàn ở trạng thái "chờ xác nhận" kèm biểu tượng QR, chưa in phiếu bếp, chưa tính vào tạm tính; thu ngân (và phục vụ khi có ứng dụng GĐ7) nhận thông báo, ra bàn hỏi lại, giữ hoặc bỏ từng món (bỏ phải chọn lý do, khách thấy lý do); xác nhận xong thì gửi bếp và tắt biểu tượng; thu ngân xác nhận thay được; cài đặt cho phép tắt bước xác nhận để báo bếp ngay (sửa 14/12/2026, KE-HOACH quyết định 15) (19/12/2026)
- [x] 5.4.5 Trả sau, hoặc trả trước bằng mã QR chuyển khoản (19/12/2026)
- [x] 5.4.6 Khách xem trạng thái món; nút gọi nhân viên, yêu cầu thanh toán (19/12/2026)
- [x] 5.4.7 Chống phá: mã QR có chữ ký, giới hạn số yêu cầu, yêu cầu cũ tự hết hạn (19/12/2026)
- [x] 5.4.8 Biểu tượng QR kèm số món chờ trên ô bàn và thẻ đơn ở thu ngân và phục vụ, trong danh sách đơn đang mở; trang Quản lý · Gọi món bằng QR hiện yêu cầu gần đây với trạng thái (chờ phục vụ xác nhận, đã xác nhận tại bàn, bị bỏ kèm lý do) (19/12/2026)

### 5.5 Khách tự phục vụ khác

- [x] 5.5.1 Khách tự nhập thông tin xuất hóa đơn qua mã QR in trên tạm tính; mã dùng một lần, có hạn (19/12/2026)
- [x] 5.5.2 Khách tự đặt bàn online: chọn giờ, số người; lễ tân xác nhận; nối vào lịch đặt bàn (19/12/2026)

### 5.6 Tự xác nhận tiền về

- [ ] 5.6.1 Thử dịch vụ báo biến động số dư với tài khoản của quán; ghi kết quả vào cuối file · ⛔ chờ C5.5 và máy chủ có tên miền HTTPS
- [x] 5.6.2 Khớp tiền về với đơn theo nội dung chuyển khoản và số tiền (19/12/2026)
- [x] 5.6.3 Khớp được thì báo trên thu ngân, tùy chọn tự hoàn tất đơn và in hóa đơn (19/12/2026)
- [x] 5.6.4 Đọc số tiền qua loa máy thu ngân (19/12/2026)
- [x] 5.6.5 Không khớp được thì thu ngân xác nhận tay như cũ; danh sách khoản tiền chưa khớp (19/12/2026)
- [x] 5.6.6 Nối Pay2S: migration `pay2s_links`, mã QR có mã chi nhánh và mã đơn, nhận webhook giao dịch `POST /api/pay2s`, kiểm tra mã bí mật, ghi mỗi giao dịch một lần (23/12/2026)
- [x] 5.6.7 Cài Pay2S theo từng chi nhánh ở Cài đặt chung · Thanh toán: bật tắt, tài khoản, địa chỉ webhook để chép, mã bí mật không hiện lại (23/12/2026)
- [x] 5.6.8 Màn thu ngân: đơn đang mở tự báo khi tiền về đủ; ghi khoản thiếu, thừa; đối chiếu khoản đã thu tay; đóng khoản không thuộc đơn nào kèm lý do (23/12/2026)
- [x] 5.6.9 Nối SePay: migration `sepay` đổi `pay2s_links` thành `gateway_links`, nhận webhook `POST /api/sepay`, kiểm tra chữ ký HMAC-SHA256 và giờ gửi, nhận cả tài khoản ảo, tự thêm chữ SEVQR cho VietinBank (23/12/2026)
- [x] 5.6.10 Bật tắt riêng Pay2S và SePay ở Cài đặt chung · Thanh toán; bật cả hai thì chọn tài khoản trên mã QR và mỗi lần khách chuyển vẫn chỉ ghi một khoản (23/12/2026)

### 5.7 Tin nhắn và thông báo

- [x] 5.7.1 Migration: `message_templates`, `message_logs` (19/12/2026)
- [x] 5.7.2 Tin Zalo tự gửi theo sự kiện: thanh toán, đặt bàn, nhận bàn, hủy đặt (19/12/2026)
- [x] 5.7.3 SMS và email cho khách đã chọn hoặc theo nhóm; mẫu tin; lịch sử gửi (19/12/2026)
- [x] 5.7.4 Báo cáo cuối ngày tự gửi cho chủ quán (19/12/2026)
- [x] 5.7.5 Cảnh báo cho chủ quán: hủy hóa đơn, hoàn tiền, tồn kho thấp, sao lưu lỗi, hóa đơn điện tử lỗi (19/12/2026)

## Kiểm thử

### Tự động

- [x] T5.1 Chấm công: tính đúng giờ làm, đi muộn, làm thêm theo ca (19/12/2026)
- [x] T5.2 Lương: mỗi hình thức tính lương đúng với dữ liệu chấm công mẫu (19/12/2026)
- [x] T5.3 Hoa hồng tính đúng theo món đã bán; hoàn tiền thì trừ lại (19/12/2026)
- [x] T5.4 Bảng lương đã chốt không sửa được; trả lương tạo đúng một phiếu chi (19/12/2026)
- [x] T5.5 Người không có quyền xem lương không lấy được dữ liệu lương qua API (19/12/2026)
- [x] T5.6 Trang công khai không lộ dữ liệu nội bộ; mọi đường nội bộ đòi đăng nhập (19/12/2026)
- [x] T5.7 Mã QR bàn bị sửa chữ ký thì bị từ chối; gửi quá giới hạn bị chặn (19/12/2026)
- [x] T5.8 Món QR chưa xác nhận không in phiếu bếp và không tính vào tạm tính; xác nhận thì thành dòng món như đơn do phục vụ gọi, gửi bếp đúng một lần; món bị bỏ có lý do hiện cho khách (19/12/2026)
- [x] T5.9 Món hết thì không đặt được qua QR (19/12/2026)
- [x] T5.10 Khớp tiền về: đúng nội dung và số tiền thì khớp; sai số tiền thì không tự hoàn tất (19/12/2026)
- [x] T5.11 Cùng một báo có nhận hai lần chỉ ghi một khoản thu (19/12/2026)
- [x] T5.12 Tin nhắn: lỗi gửi được xếp lại hàng đợi; không gửi trùng (19/12/2026)
- [x] T5.13 Mất internet: mọi chức năng trong quán vẫn chạy, việc cần internet nằm chờ (19/12/2026)
- [x] T5.14 Phục vụ và thu ngân cùng xác nhận một lượt QR: chỉ gửi bếp một lần; lượt quá hạn chưa xác nhận thì tự hủy và khách được báo (19/12/2026)
- [x] T5.15 Mã QR đúng số còn phải thu ở màn thu ngân và phiếu tạm tính, nội dung đọc lại ra đúng chi nhánh và đơn; tắt Pay2S thì mã trở lại như cũ (23/12/2026)
- [x] T5.16 Webhook Pay2S: sai mã, thiếu mã, sai chi nhánh bị từ chối; đủ tiền thì tự ghi thu; gói gửi trùng, gửi lại, gửi cùng lúc chỉ ghi một khoản (23/12/2026)
- [x] T5.17 Thiếu, thừa, sai nội dung, đơn đã thu hoặc đã hủy không tự đóng đơn; thu ngân ghi, đối chiếu hoặc đóng lại đúng số tiền (23/12/2026)
- [x] T5.18 Hai chi nhánh trùng mã đơn: tiền vào đúng chi nhánh; mã của chi nhánh khác tài khoản không ghi nhầm (23/12/2026)
- [x] T5.19 Mã bí mật không có trong câu trả lời của máy chủ, nhật ký, cài đặt chung; chỉ người có quyền cài đặt mới sửa được (23/12/2026)
- [x] T5.20 Trọn luồng trên Chrome: bật Pay2S, tiền về đủ thì màn đang mở tự báo, chuyển thiếu rồi chuyển nốt, đóng khoản sai nội dung, tắt lại (23/12/2026)
- [x] T5.21 Webhook SePay: sai khóa, quá 5 phút, gói bị sửa, thiếu chữ ký, sai chi nhánh bị từ chối; đủ tiền thì tự ghi thu; gửi lại, gửi cùng lúc chỉ ghi một khoản; tin gửi thử không ghi tiền (23/12/2026)
- [x] T5.22 Bật tắt hai cổng: mã QR không tự đổi tài khoản; hai cổng cùng báo một lần chuyển chỉ ghi một khoản, kể cả khi khách chuyển thiếu; hai người chuyển bằng nhau vẫn ra hai khoản (23/12/2026)
- [x] T5.23 Khóa SePay không có trong câu trả lời, nhật ký; trong cơ sở dữ liệu chỉ có bản mã hóa, chép sang chi nhánh khác không dùng được (23/12/2026)
- [x] T5.24 Trọn luồng trên Chrome: gạt nút bật SePay, tiền về thì màn đang mở tự báo, bật cả hai cổng, tắt cả hai (23/12/2026)

### Thủ công trên thiết bị thật

- [ ] M5.1 Chấm công bằng QR cho cả nhóm nhân viên trong một tuần
- [ ] M5.2 Bảng lương một tháng so với cách tính tay hiện tại
- [ ] M5.3 Xem báo cáo từ tablet hoặc máy tính dùng mạng ngoài quán (4G)
- [ ] M5.4 Khách quét QR bằng mạng 4G, gọi món; phục vụ ra bàn xác nhận; bếp nhận phiếu
- [ ] M5.5 Chuyển khoản thật một số tiền nhỏ, đo thời gian đến khi thu ngân được báo
- [ ] M5.6 Nhận tin Zalo thật sau khi thanh toán
- [ ] M5.7 Rút internet: quán vẫn bán, thực đơn QR báo tạm ngưng rõ ràng

## Nghiệm thu với bạn

- [ ] N5.1 Bảng lương một tháng khớp với bảng chấm công
- [ ] N5.2 Bạn xem được doanh thu khi không ở quán
- [ ] N5.3 Khách gọi món bằng QR, phục vụ xác nhận tại bàn, bếp nhận như đơn do phục vụ gọi
- [ ] N5.4 Tiền chuyển khoản được xác nhận tự động đủ nhanh để dùng thật, hoặc bạn quyết định giữ cách xác nhận tay
- [ ] N5.5 Bạn nhận được báo cáo cuối ngày tự gửi

## Ghi chú kết quả thử

**23/12/2026 · Thêm SePay, bật tắt hai cổng.** Đọc tài liệu tại developer.sepay.vn ngày 23/12/2026 rồi mới viết. Mọi bài thử dùng gói tin giả theo bảng "Payload" của SePay, ký bằng khóa giả, không gọi tới SePay hay Pay2S.

- **Xác thực** · Chữ ký tính trên giờ gửi và nguyên văn gói tin. Sai khóa, sửa một chữ, quá 5 phút, thiếu chữ ký, sai chi nhánh hoặc SePay đang tắt đều trả 401 và không ghi gì. Đã thử trên bản dựng thật sau hai tên miền giả lập: đúng chữ ký thì 200, sai thì 401, tên miền lạ thì 404.
- **Hai cổng cùng báo** · Bỏ thử phần ghép hai cổng thì sáu bài kiểm thử hỏng, trong đó có bài khách chuyển thiếu một nửa: tin của cổng kia bị tính thành nửa còn lại và đơn tự đóng. Có phần ghép thì cả sáu bài đạt.
- **Địa chỉ máy của SePay** · SePay có công bố danh sách địa chỉ IP nhưng báo trước là có thể đổi. Phần mềm không chặn theo danh sách này vì chữ ký đã đủ chắc, chặn theo danh sách cũ thì có ngày mất tin.
- **Chưa thử được** · Webhook thật và nút Gửi thử thật của SePay, chuyển khoản thật, hai cổng thật cùng báo một khoản (cần xem hai bên có ghi cùng mã đơn trong nội dung như phần mềm chờ đợi không). Để mở 5.6.1, M5.5, N5.4.

**23/12/2026 · Báo tiền về qua Pay2S.** Đọc tài liệu tại developer.pay2s.vn ngày 23/12/2026 rồi mới viết. Mọi bài thử dùng gói webhook giả theo mẫu trong tài liệu kỹ thuật và mã bí mật giả, không gọi tới Pay2S.

- **Xác thực** · Webhook giao dịch của Pay2S gửi mã bí mật ở tiêu đề `Authorization: Bearer`, không có chữ ký trên nội dung. Phần mềm so mã trước khi đọc gói; sai mã, thiếu mã, sai chi nhánh hoặc Pay2S đang tắt đều trả 401 và không ghi gì.
- **Tài liệu của Pay2S có hai chỗ khác nhau** · Trang "Tạo Hook" vẽ gói tin phẳng, trang "Tài liệu kỹ thuật Webhook" để giao dịch trong danh sách `transactions`. Phần mềm làm theo trang kỹ thuật. Lần nối thật đầu tiên (5.6.1) cần xem lịch sử webhook để chắc gói tin đúng dạng này.
- **Chống ghi trùng** · Theo mã giao dịch của Pay2S, thêm một lớp theo số tài khoản, mã giao dịch ngân hàng, số tiền và nội dung. Đã thử sáu lượt gửi cùng lúc, chỉ có một khoản thu.
- **Trọn luồng trên Chrome** · Bật Pay2S ở trang Quản lý, mở đơn, gửi gói bằng `curl`: đủ tiền thì màn đang mở tự hiện "Đã thu đủ"; thiếu, thừa, món chưa gửi bếp, đang nhập hóa đơn công ty thì hiện số tiền đã về và chờ bấm.
- **Chưa thử được** · Webhook thật từ Pay2S, chuyển khoản thật, thời gian từ lúc khách chuyển tới lúc màn thu ngân báo, chạy sau tên miền của VPS. Để mở 5.6.1, M5.5, N5.4.

**19/12/2026 · Phạm vi đã thử.** 36 mục tính theo phần mềm đã lập trình. Kết nối ngoài dùng cổng mô phỏng. Các ô M và N giữ nguyên cho thiết bị của quán và người nghiệm thu.

- **Nhân viên và lương** · Đã thử ca đêm, chấm hộ, ngoài khung giờ, nghỉ, làm thêm, bán rồi hoàn, tạm ứng, khóa kỳ và hai thao tác trả đồng thời. Bốn hồ sơ giả theo ca, giờ, ngày, cố định có tổng thực nhận 1.213.750đ. Một tài khoản liên kết chỉ xem được phiếu 303.750đ của mình và bị từ chối khi truy cập bảng chung. Quy đổi làm thêm 8 giờ/ngày, 26 ngày/kỳ cố định, hệ số mặc định 1,5. Còn chờ C5.1–C5.2 để so với lương của quán.
- **Chấm công và báo cáo** · [Quét QR tại quầy, xác thực thiết bị và chụp ảnh](../VAN-HANH.md#chấm-công-bằng-điện-thoại-tại-quầy) qua HTTPS nội bộ. Cần tách Wi-Fi của khách khỏi mạng nhân viên. Chưa kiểm tra sóng và thiết bị tại quán. Dùng máy chủ thử trên 127.0.0.1 để kiểm tra trang công khai và phiên báo cáo, thấy Tổng quan và Báo cáo, bị chặn ở bảng lương, thu ngân và chấm công. Trên Chrome ở 1.024 px, cổng HTTPS cục bộ đã tải Tổng quan, cuối ngày, theo ca, bán hàng, hủy giảm hoàn và bất thường. Sáu lượt đọc báo cáo thành công, không gọi kênh sự kiện nội bộ. Đăng xuất thu hồi phiên và quay về trang đăng nhập. Chưa dựng đường hầm hoặc thử 4G.
- **QR và hóa đơn** · Chrome 390 px gửi món, thu ngân thấy lượt chờ, duyệt tại quầy, khách theo dõi món đã gửi bếp. Đã thử cả hai người duyệt đồng thời, gửi lại, tự báo bếp, bỏ món có lý do và hết hạn. Món chờ lưu riêng, tạm tính giữ nguyên đến khi duyệt. Kiểm tra mã nhập thông tin hóa đơn dùng một lần và duyệt yêu cầu đặt bàn. Giao diện phục vụ trên Flutter theo GĐ7.
- **Tiền về** · Cổng thử từ chối yêu cầu thiếu chữ ký. Báo có gửi lặp chỉ có một bản ghi. Đúng nội dung và số tiền thì thanh toán một lần trong thử nghiệm tự thu. Sai giữ lại chờ đối chiếu. Chưa kết nối dịch vụ thật, chưa đo thời gian nhận tiền hay thử loa ở quầy. 5.6.1 chờ C5.5.
- **Tin nhắn** · T5.12–T5.13 mô phỏng mất kết nối gửi tin, vẫn ghi được dữ liệu nội bộ, thử lại với cùng mã và chống gửi trùng. Có mẫu Zalo, SMS, email, báo cáo cuối ngày và cảnh báo qua cổng chuyển tiếp chung. Chưa cài thông tin nhà cung cấp hay gửi tin thật. Còn C5.3, M5.6 và thử ngắt Internet tại quán M5.7.
- **Dữ liệu** · Đã kiểm tra bản sao lưu trước khi áp dụng migration thứ 18 vào poscrm_dev trên cổng 3307. Dữ liệu mẫu chỉ ở máy chủ tạm cổng 34565. Đã kiểm tra cơ sở dữ liệu phát triển chưa có hồ sơ nhân viên, kỳ lương, chính sách QR hoặc tin đã gửi.
