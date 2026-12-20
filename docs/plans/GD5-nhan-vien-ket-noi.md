# Giai đoạn 5: Nhân viên và kết nối ra ngoài quán

**19/12/2026 · Đang thực hiện.** Đã triển khai 36/38 mục phần mềm và đạt 14/14 mục kiểm thử tự động trên máy thử. Còn đường hầm HTTPS và thử dịch vụ báo có thật. Chưa đưa vào vận hành. Điều kiện nghiệm thu GĐ2 và các mục C, M, N vẫn còn. Dùng sổ quỹ GĐ4 và hồ sơ khách GĐ3. Xem [hướng dẫn vận hành](../VAN-HANH.md#19-nhân-viên-và-kết-nối).

Tham chiếu: [KE-HOACH.md](../KE-HOACH.md) mục 3, 8, 12; [DOI-CHIEU-KIOTVIET.md](../DOI-CHIEU-KIOTVIET.md) nhóm C, D, I, J.

## Kết quả cần đạt

Quản lý được ca làm, chấm công, lương, hoa hồng. Chủ quán xem số liệu từ xa. Khách tự gọi món bằng mã QR, tự đặt bàn, nhận tin nhắn từ quán.

## Cần từ bạn

- [ ] C5.1 Cách tính lương hiện tại: theo ca, giờ, ngày hay cố định; phụ cấp, phạt, thưởng
- [ ] C5.2 Các ca làm việc của quán
- [ ] C5.3 Tài khoản Zalo chính thức của quán; nhà cung cấp tin nhắn SMS (nếu muốn gửi tin)
- [ ] C5.4 Đồng ý mở đường truy cập từ internet vào máy chủ tại quán, và chọn dịch vụ đường hầm
- [ ] C5.5 Đồng ý dùng một dịch vụ báo biến động số dư để tự xác nhận tiền về (có phí)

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

- [ ] 5.6.1 Thử dịch vụ báo biến động số dư với tài khoản của quán; ghi kết quả vào cuối file · ⛔ chờ C5.5 duyệt nhà cung cấp và tài khoản thử
- [x] 5.6.2 Khớp tiền về với đơn theo nội dung chuyển khoản và số tiền (19/12/2026)
- [x] 5.6.3 Khớp được thì báo trên thu ngân, tùy chọn tự hoàn tất đơn và in hóa đơn (19/12/2026)
- [x] 5.6.4 Đọc số tiền qua loa máy thu ngân (19/12/2026)
- [x] 5.6.5 Không khớp được thì thu ngân xác nhận tay như cũ; danh sách khoản tiền chưa khớp (19/12/2026)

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

**19/12/2026 · Phạm vi đã thử.** 36 mục tính theo phần mềm đã lập trình. Kết nối ngoài dùng cổng mô phỏng. Các ô M và N giữ nguyên cho thiết bị của quán và người nghiệm thu.

- **Nhân viên và lương** · Đã thử ca đêm, chấm hộ, ngoài khung giờ, nghỉ, làm thêm, bán rồi hoàn, tạm ứng, khóa kỳ và hai thao tác trả đồng thời. Bốn hồ sơ giả theo ca, giờ, ngày, cố định có tổng thực nhận 1.213.750đ. Một tài khoản liên kết chỉ xem được phiếu 303.750đ của mình và bị từ chối khi truy cập bảng chung. Quy đổi làm thêm 8 giờ/ngày, 26 ngày/kỳ cố định, hệ số mặc định 1,5. Còn chờ C5.1–C5.2 để so với lương của quán.
- **Chấm công và báo cáo** · [Quét QR tại quầy, xác thực thiết bị và chụp ảnh](../VAN-HANH.md#chấm-công-bằng-điện-thoại-tại-quầy) qua HTTPS nội bộ. Cần tách Wi-Fi của khách khỏi mạng nhân viên. Chưa kiểm tra sóng và thiết bị tại quán. Dùng máy chủ thử trên 127.0.0.1 để kiểm tra trang công khai và phiên báo cáo, thấy Tổng quan và Báo cáo, bị chặn ở bảng lương, thu ngân và chấm công. Trên Chrome ở 1.024 px, cổng HTTPS cục bộ đã tải Tổng quan, cuối ngày, theo ca, bán hàng, hủy giảm hoàn và bất thường. Sáu lượt đọc báo cáo thành công, không gọi kênh sự kiện nội bộ. Đăng xuất thu hồi phiên và quay về trang đăng nhập. Chưa dựng đường hầm hoặc thử 4G.
- **QR và hóa đơn** · Chrome 390 px gửi món, thu ngân thấy lượt chờ, duyệt tại quầy, khách theo dõi món đã gửi bếp. Đã thử cả hai người duyệt đồng thời, gửi lại, tự báo bếp, bỏ món có lý do và hết hạn. Món chờ lưu riêng, tạm tính giữ nguyên đến khi duyệt. Kiểm tra mã nhập thông tin hóa đơn dùng một lần và duyệt yêu cầu đặt bàn. Giao diện phục vụ trên Flutter theo GĐ7.
- **Tiền về** · Cổng thử từ chối yêu cầu thiếu chữ ký. Báo có gửi lặp chỉ có một bản ghi. Đúng nội dung và số tiền thì thanh toán một lần trong thử nghiệm tự thu. Sai giữ lại chờ đối chiếu. Chưa kết nối dịch vụ thật, chưa đo thời gian nhận tiền hay thử loa ở quầy. 5.6.1 chờ C5.5.
- **Tin nhắn** · T5.12–T5.13 mô phỏng mất kết nối gửi tin, vẫn ghi được dữ liệu nội bộ, thử lại với cùng mã và chống gửi trùng. Có mẫu Zalo, SMS, email, báo cáo cuối ngày và cảnh báo qua cổng chuyển tiếp chung. Chưa cài thông tin nhà cung cấp hay gửi tin thật. Còn C5.3, M5.6 và thử ngắt Internet tại quán M5.7.
- **Dữ liệu** · Đã kiểm tra bản sao lưu trước khi áp dụng migration thứ 18 vào poscrm_dev trên cổng 3307. Dữ liệu mẫu chỉ ở máy chủ tạm cổng 34565. Đã kiểm tra cơ sở dữ liệu phát triển chưa có hồ sơ nhân viên, kỳ lương, chính sách QR hoặc tin đã gửi.
