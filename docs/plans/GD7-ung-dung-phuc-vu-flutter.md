# Giai đoạn 7: Ứng dụng phục vụ (Flutter)

[Ứng dụng Phục vụ 0.3.0](../../apps/phuc-vu/README.md) có APK thử nội bộ cho Android ARM64 và mã nguồn Android, iOS. Chưa chạy trên điện thoại, tablet hoặc máy ảo. Chưa dựng bản iOS.

- **Đơn tại bàn** có ghi chú, đổi món hết có duyệt khi cần, gửi yêu cầu thanh toán và nhận phản hồi của quầy. Phục vụ không có quyền thu tiền.
- **Đặt bàn** hiển thị lịch trong chi nhánh, tiền cọc, món đặt trước, nhận bàn và xếp bàn còn trống cho phiếu chưa có bàn. Món đặt trước vào đơn nháp.
- **Tablet** đặt phòng bàn hoặc thực đơn cạnh đơn và có thanh bên. Số chưa đọc được lưu theo máy chủ, chi nhánh và nhân viên trên thiết bị.
- **Chấm công** sử dụng cờ `POS_QR_ATTENDANCE_ENABLED` của máy chủ. Máy chủ quán đang tắt. Trên máy thử đã kiểm tra duyệt thiết bị mô phỏng, vào và ra ca với hai mã khác nhau cùng ảnh JPEG tổng hợp.
- **Cần thiết bị** để xác nhận cài đặt, giữ sáng, thao tác một tay, camera, khóa bảo mật, in và dùng xuyên suốt ca. Giữ các mục nghiệm thu này ở trạng thái mở.

Tham chiếu: [KE-HOACH.md](../KE-HOACH.md) quyết định 15, 16, 17, 18; mục 7 (dòng Phục vụ); bộ giao diện trang "Phục vụ" (34 màn, mỗi màn có bản điện thoại và bản tablet).

## Kết quả cần đạt

Phục vụ dùng ứng dụng Flutter trên điện thoại hoặc tablet để mở bàn, gọi món, gửi bếp, theo dõi món, mang ra, kiểm đồ, thao tác bàn và gửi yêu cầu thanh toán cho thu ngân. Ứng dụng gọi cùng API JSON với màn thu ngân, không tự viết lại quy tắc tính tiền hay trạng thái đơn.

Giai đoạn này gom các mục phục vụ trước đây nằm ở GĐ2, GĐ3, GĐ5. Mã cũ ghi trong ngoặc để tra.

### Đăng nhập từ ứng dụng

Máy chủ đã tách phiên web và phiên ứng dụng theo vai trò tại từng chi nhánh. Vai trò `WAITER` dùng ứng dụng. Trình duyệt không liệt kê nhân viên có vai trò này trên màn đăng nhập, từ chối đăng nhập web kể cả khi có mã chi nhánh và không nhận mã phiên ứng dụng trong cookie.

1. Ứng dụng hiện dùng tên đăng nhập. Nếu cần danh sách chọn nhanh, gọi `GET /api/auth/users` với tiêu đề `X-Client: app` để lấy danh sách cho ứng dụng tại chi nhánh mặc định.
2. Gọi `POST /api/auth/login` với cùng tiêu đề. Gửi `userId` hoặc `username` cùng `secret` và mã chi nhánh `branchCode` khi cần chọn nơi làm việc. Máy chủ kiểm tra PIN hoặc mật khẩu và quyền tại chi nhánh trước khi cấp phiên.
3. Lưu `token` và `expiresAt` trong vùng lưu trữ an toàn. Dùng `Authorization: Bearer <token>` cho API, kể cả `GET /api/auth/me`, sự kiện và `POST /api/auth/logout`. Ứng dụng không dùng cookie web. Xóa mã đã lưu khi đăng xuất hoặc khi nhận lỗi 401.
4. Dùng `home: /phuc-vu` và `user.roleCode: WAITER` để vào Phòng bàn. Đọc sơ đồ qua `GET /api/pos/floor`. Khi đổi người trên cùng máy, đăng xuất rồi đăng nhập lại.

Đã qua 34 kiểm thử Flutter và Dart, 21 bước với [Dio và máy chủ thử](../../apps/phuc-vu/tool/verify_api.dart) và 4 kịch bản [tích hợp POS](../../tests/e2e/phuc-vu.spec.ts). Đã kiểm tra màn nhỏ 320 px, tablet, gửi món khi mất mạng, phản hồi từ thu ngân, nhận bàn có cọc, hoàn tác đổi món khi món mới không hợp lệ và chấm công với thiết bị mô phỏng. Chưa thử máy in thật. Tiêu đề nhận biết kênh ứng dụng không xác minh nguồn gốc bản cài.

## Cần từ bạn

- [ ] C7.1 Thiết bị cho phục vụ: điện thoại hay tablet, Android hay iPhone, bao nhiêu máy
- [ ] C7.2 Cách cài: cài trực tiếp lên máy của quán, hay đưa lên App Store, Google Play (cần tài khoản nhà phát triển)

Trước khi bắt đầu, Claude rà lại file này với API đã có ở GĐ0 đến GĐ6 và chia nhỏ thêm.

## Công việc

### 7.1 Nền tảng ứng dụng

- [ ] 7.1.1 Dựng dự án Flutter trong thư mục `apps/phuc-vu`; chạy được trên Android và iPhone
- [x] 7.1.2 Nhập địa chỉ máy chủ tại quán lần đầu (hoặc quét mã QR trên trang Quản lý); kiểm tra kết nối
  - Từ 22/12/2026 bỏ hẳn bước này: ứng dụng chỉ hỏi tên và PIN, địa chỉ quán gắn sẵn trong bản cài (KE-HOACH quyết định 117, đã làm ở [8D.1 đến 8D.4](GD8-vps-tram-in.md#8d-ứng-dụng-phục-vụ-khi-máy-chủ-ở-vps)).
- [x] 7.1.3 Đăng nhập bằng tên và PIN; lưu mã phiên an toàn trên máy; đổi người dùng nhanh
- [x] 7.1.4 Nhận sự kiện tức thời từ máy chủ (SSE), tự nối lại khi rớt mạng
- [x] 7.1.5 Hai bố cục: một cột cho điện thoại, hai cột cho tablet (KE-HOACH quyết định 17)
- [ ] 7.1.6 Giữ màn hình sáng; dùng được một tay (từ 2.4.5)

### 7.2 Bàn và gọi món

- [x] 7.2.1 Danh sách bàn, mở bàn, gọi món (cỡ, topping, ghi chú, combo tự chọn, món theo cân nhập số kg ước tính), gửi bếp (từ 2.4.1)
- [x] 7.2.2 Xem trạng thái từng món; nhận thông báo món xong và món hết (từ 2.4.2; dùng chung bảng `notifications` và API thông báo của 2.5.2)
- [x] 7.2.3 "Bàn của tôi": lọc bàn mình phụ trách; thông báo chia nhóm khách gọi, món xong, món hết, có số chưa đọc trên biểu tượng chuông (từ 2.4.7)
- [x] 7.2.4 Mang món ra theo số lượng; món bếp báo hết thì đổi món ngay trên đơn; kiểm đồ trả lại và ghi chú cả bàn (từ 2.4.8)
- [x] 7.2.5 Mất wifi: hiện cảnh báo, giữ món nháp trên máy, gửi bếp khi có mạng lại; máy khác vừa sửa cùng bàn thì báo và cập nhật mà không mất món đang ghi (từ 2.4.9)

### 7.3 Thao tác bàn và tablet

- [x] 7.3.1 Chuyển bàn, ghép, tách theo quyền (từ 2.4.3)
- [x] 7.3.2 Bố cục tablet hai cột (sơ đồ bàn hoặc thực đơn bên trái, đơn bên phải), đủ chức năng như điện thoại; thông báo và tài khoản ở thanh bên (từ 2.4.6)

### 7.4 Tạm tính và yêu cầu thanh toán

- [x] 7.4.1 Migration `payment_requests`; thu ngân nhận yêu cầu thanh toán có chuông, bàn đổi trạng thái (từ 2.5.1)
- [x] 7.4.2 Xem và in tạm tính; gửi yêu cầu thanh toán cho thu ngân kèm hình thức khách muốn trả và việc cần hóa đơn công ty; hủy yêu cầu; phục vụ không thu tiền (từ 2.4.4, KE-HOACH quyết định 16)
- [x] 7.4.3 Trên thu ngân: bàn "Gọi thanh toán" màu đỏ trên sơ đồ và thẻ đơn, băng thông báo trên sơ đồ bàn (để sau, mở thanh toán), danh sách ở chuông; mở thẳng màn thanh toán đã điền hình thức và hóa đơn công ty; phục vụ nhận báo "thu ngân đã nhận" và "đã thu xong" (từ 2.5.3)

### 7.5 Các mục phục vụ của giai đoạn khác

- [x] 7.5.1 Nhận bàn đặt trước: xem khách, giờ, tiền cọc, ghi chú, món đặt trước; khách tới thì nhận bàn, món đặt trước vào đơn ở trạng thái nháp để hỏi lại khách trước khi gửi bếp (từ 3.5.9)
- [x] 7.5.2 Xác nhận món khách gọi qua mã QR tại bàn: giữ hoặc bỏ từng món kèm lý do, xác nhận xong thì gửi bếp (phần phục vụ của 5.4.4, KE-HOACH quyết định 15)
- [x] 7.5.3 Chấm công bằng mã QR ở trang Tài khoản (phần phục vụ của 5.1.6)

## Kiểm thử

### Tự động

- [x] T7.1 Yêu cầu thanh toán: bàn đổi trạng thái "Gọi thanh toán", màn thanh toán mở đúng hình thức khách chọn, phục vụ nhận lại xác nhận; thu xong thì bàn trống và yêu cầu đóng (từ T2.14)
- [x] T7.2 Điện thoại phục vụ mất kết nối rồi có lại: món nháp không mất, gửi bếp đúng một lần (từ T2.15)
- [x] T7.3 Phục vụ và thu ngân cùng xác nhận một lượt QR. Số lượng trên đơn chỉ tăng đúng một lần.
- [x] T7.4 Ứng dụng dùng mã phiên hết hạn hoặc bị khóa thì bị đưa về màn đăng nhập, không mất món nháp

### Thủ công trên thiết bị thật

- [ ] M7.1 Phục vụ gọi món trên điện thoại, màn hình bếp hiện trong vòng 2 giây (từ M2.3)
- [ ] M7.2 Phục vụ dùng tablet trọn một ca: gọi món, mang ra, kiểm đồ, gửi yêu cầu thanh toán (từ M2.8)
- [ ] M7.3 Tắt wifi giữa lúc gọi món rồi bật lại: món không mất, không gửi bếp hai lần

## Nghiệm thu với bạn

- [ ] N7.1 Phục vụ làm việc trọn một ca bằng ứng dụng, không cần giấy gọi món
- [ ] N7.2 Thu ngân nhận yêu cầu thanh toán đúng bàn, đúng hình thức khách chọn
