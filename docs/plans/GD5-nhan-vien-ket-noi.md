# Giai đoạn 5: Nhân viên và kết nối ra ngoài quán

Trạng thái: chưa bắt đầu. Điều kiện: Giai đoạn 2 đã nghiệm thu. Phần lương tạo phiếu chi cần sổ quỹ của Giai đoạn 4; phần tin nhắn cho khách cần hồ sơ khách của Giai đoạn 3.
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

- [ ] 5.1.1 Migration: `employees`, `work_shifts`, `schedules`, `timesheets`
- [ ] 5.1.2 Hồ sơ nhân viên: chức danh, ngày vào làm, gắn tài khoản đăng nhập, cho nghỉ việc
- [ ] 5.1.3 Ca làm việc: giờ làm, khung giờ được chấm công
- [ ] 5.1.4 Lịch làm việc theo tuần, lặp lại; đổi ca, làm thay ca
- [ ] 5.1.5 Chấm công bằng tay và hàng loạt: đi làm, nghỉ có lương, nghỉ không lương
- [ ] 5.1.6 Chấm công bằng mã QR tại quán (chỉ chấm được trong wifi quán); trước khi có ứng dụng phục vụ (GĐ7) thì chấm tại máy thu ngân bằng PIN, phần quét ở trang Tài khoản của ứng dụng phục vụ làm ở GĐ7
- [ ] 5.1.7 Đi muộn, về sớm, làm thêm giờ; loại vi phạm và tiền phạt

### 5.2 Lương và hoa hồng

- [ ] 5.2.1 Migration: `payrolls`, `payroll_items`, `commissions`
- [ ] 5.2.2 Thiết lập lương từng người: theo ca, giờ, ngày công hoặc cố định; hệ số làm thêm; phụ cấp; giảm trừ
- [ ] 5.2.3 Thưởng theo doanh thu; hoa hồng theo món hoặc nhóm món
- [ ] 5.2.4 Bảng lương theo kỳ: đang tạo, tạm tính, đã chốt; chốt rồi không sửa
- [ ] 5.2.5 Ứng lương; trả lương tạo phiếu chi trong sổ quỹ
- [ ] 5.2.6 Phiếu lương từng người; quyền xem lương tách riêng
- [ ] 5.2.7 Báo cáo nhân viên: doanh số, hoa hồng, chấm công, chi phí lương

### 5.3 Truy cập từ xa

- [ ] 5.3.1 Dựng đường hầm bảo mật từ internet vào máy chủ tại quán, có HTTPS
- [ ] 5.3.2 Tách rõ vùng công khai (trang cho khách) và vùng nội bộ (phải đăng nhập)
- [ ] 5.3.3 Bảo vệ: giới hạn số lần thử đăng nhập, mật khẩu mạnh cho tài khoản dùng từ xa, nhật ký truy cập từ ngoài
- [ ] 5.3.4 Trang Tổng quan và báo cáo dùng tốt từ xa trên máy tính và tablet (không làm bố cục điện thoại, sửa 14/12/2026, KE-HOACH quyết định 19)

### 5.4 Khách tự gọi món bằng mã QR

- [ ] 5.4.1 Migration `qr_order_requests`; mã QR riêng từng bàn, tải về để in
- [ ] 5.4.2 Trang thực đơn cho khách: nhóm, ảnh, cỡ, topping, ghi chú; món hết tự ẩn
- [ ] 5.4.3 Ẩn hiện món riêng cho thực đơn QR; giới hạn theo vị trí quanh quán
- [ ] 5.4.4 Khách gửi yêu cầu: món vào đơn của bàn ở trạng thái "chờ xác nhận" kèm biểu tượng QR, chưa in phiếu bếp, chưa tính vào tạm tính; thu ngân (và phục vụ khi có ứng dụng GĐ7) nhận thông báo, ra bàn hỏi lại, giữ hoặc bỏ từng món (bỏ phải chọn lý do, khách thấy lý do); xác nhận xong thì gửi bếp và tắt biểu tượng; thu ngân xác nhận thay được; cài đặt cho phép tắt bước xác nhận để báo bếp ngay (sửa 14/12/2026, KE-HOACH quyết định 15)
- [ ] 5.4.5 Trả sau, hoặc trả trước bằng mã QR chuyển khoản
- [ ] 5.4.6 Khách xem trạng thái món; nút gọi nhân viên, yêu cầu thanh toán
- [ ] 5.4.7 Chống phá: mã QR có chữ ký, giới hạn số yêu cầu, yêu cầu cũ tự hết hạn
- [ ] 5.4.8 Biểu tượng QR kèm số món chờ trên ô bàn và thẻ đơn ở thu ngân và phục vụ, trong danh sách đơn đang mở; trang Quản lý · Gọi món bằng QR hiện yêu cầu gần đây với trạng thái (chờ phục vụ xác nhận, đã xác nhận tại bàn, bị bỏ kèm lý do)

### 5.5 Khách tự phục vụ khác

- [ ] 5.5.1 Khách tự nhập thông tin xuất hóa đơn qua mã QR in trên tạm tính; mã dùng một lần, có hạn
- [ ] 5.5.2 Khách tự đặt bàn online: chọn giờ, số người; lễ tân xác nhận; nối vào lịch đặt bàn

### 5.6 Tự xác nhận tiền về

- [ ] 5.6.1 Thử dịch vụ báo biến động số dư với tài khoản của quán; ghi kết quả vào cuối file
- [ ] 5.6.2 Khớp tiền về với đơn theo nội dung chuyển khoản và số tiền
- [ ] 5.6.3 Khớp được thì báo trên thu ngân, tùy chọn tự hoàn tất đơn và in hóa đơn
- [ ] 5.6.4 Đọc số tiền qua loa máy thu ngân
- [ ] 5.6.5 Không khớp được thì thu ngân xác nhận tay như cũ; danh sách khoản tiền chưa khớp

### 5.7 Tin nhắn và thông báo

- [ ] 5.7.1 Migration: `message_templates`, `message_logs`
- [ ] 5.7.2 Tin Zalo tự gửi theo sự kiện: thanh toán, đặt bàn, nhận bàn, hủy đặt
- [ ] 5.7.3 SMS và email cho khách đã chọn hoặc theo nhóm; mẫu tin; lịch sử gửi
- [ ] 5.7.4 Báo cáo cuối ngày tự gửi cho chủ quán
- [ ] 5.7.5 Cảnh báo cho chủ quán: hủy hóa đơn, hoàn tiền, tồn kho thấp, sao lưu lỗi, hóa đơn điện tử lỗi

## Kiểm thử

### Tự động

- [ ] T5.1 Chấm công: tính đúng giờ làm, đi muộn, làm thêm theo ca
- [ ] T5.2 Lương: mỗi hình thức tính lương đúng với dữ liệu chấm công mẫu
- [ ] T5.3 Hoa hồng tính đúng theo món đã bán; hoàn tiền thì trừ lại
- [ ] T5.4 Bảng lương đã chốt không sửa được; trả lương tạo đúng một phiếu chi
- [ ] T5.5 Người không có quyền xem lương không lấy được dữ liệu lương qua API
- [ ] T5.6 Trang công khai không lộ dữ liệu nội bộ; mọi đường nội bộ đòi đăng nhập
- [ ] T5.7 Mã QR bàn bị sửa chữ ký thì bị từ chối; gửi quá giới hạn bị chặn
- [ ] T5.8 Món QR chưa xác nhận không in phiếu bếp và không tính vào tạm tính; xác nhận thì thành dòng món như đơn do phục vụ gọi, gửi bếp đúng một lần; món bị bỏ có lý do hiện cho khách
- [ ] T5.9 Món hết thì không đặt được qua QR
- [ ] T5.10 Khớp tiền về: đúng nội dung và số tiền thì khớp; sai số tiền thì không tự hoàn tất
- [ ] T5.11 Cùng một báo có nhận hai lần chỉ ghi một khoản thu
- [ ] T5.12 Tin nhắn: lỗi gửi được xếp lại hàng đợi; không gửi trùng
- [ ] T5.13 Mất internet: mọi chức năng trong quán vẫn chạy, việc cần internet nằm chờ
- [ ] T5.14 Phục vụ và thu ngân cùng xác nhận một lượt QR: chỉ gửi bếp một lần; lượt quá hạn chưa xác nhận thì tự hủy và khách được báo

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

Dịch vụ báo biến động số dư: chưa thử.
