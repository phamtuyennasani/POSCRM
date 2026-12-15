# Giai đoạn 0: Nền tảng và thử hai rủi ro lớn

Trạng thái: đang làm (bắt đầu 14/12/2026). Phần code đã xong trừ các mục chờ máy in (C0.2) và hóa đơn điện tử (C0.1); còn kiểm thử thủ công trên thiết bị của quán và nghiệm thu.
Tham chiếu: [KE-HOACH.md](../KE-HOACH.md) mục 3, 4, 5.6, 6 (nhóm Hệ thống), 8.

## Kết quả cần đạt

Một ứng dụng chạy được trên máy chủ, đăng nhập bằng mã PIN từ máy tính và tablet trong cùng wifi, có phân quyền, nhật ký, hàng đợi công việc; in được hóa đơn tiếng Việt ra máy in thật; phát hành được một hóa đơn điện tử mẫu trên môi trường thử nghiệm.

## Cần từ bạn

- [ ] C0.1 Quán là hộ kinh doanh hay công ty; nhà cung cấp hóa đơn điện tử đang dùng; tài khoản thử nghiệm (cần trước mục 0.10)
- [ ] C0.2 Máy in: hãng, model, cổng kết nối, số lượng, vị trí (cần trước mục 0.9)

## Công việc

### 0.1 Khởi tạo dự án

- [x] 0.1.1 Khởi tạo git, `.gitignore`, nhánh `gd0-nen-tang` (14/12/2026)
- [x] 0.1.2 Dựng Next.js (App Router) + TypeScript bằng pnpm; đọc tài liệu đi kèm bản Next.js đã cài trước khi viết code (14/12/2026)
- [x] 0.1.3 Cài Tailwind và shadcn/ui; đặt bộ màu, cỡ chữ, cỡ nút cho màn hình cảm ứng (14/12/2026): dùng Tailwind với bộ thành phần tự viết theo bộ thiết kế Figma (nút, ô nhập, hộp thoại, thông báo, bàn phím PIN) thay cho shadcn/ui; nút và ô bấm cao tối thiểu 42px cho màn cảm ứng
- [x] 0.1.4 Cài ESLint, Prettier, kiểm tra kiểu; lệnh `pnpm lint`, `pnpm typecheck` (14/12/2026)
- [x] 0.1.5 Cài Vitest (kiểm thử đơn vị) và Playwright (kiểm thử luồng); lệnh `pnpm test`, `pnpm test:e2e` (14/12/2026)
- [x] 0.1.6 Tạo cấu trúc thư mục: `src/app` (màn hình và API), `src/modules/<nghiệp vụ>` (quy tắc nghiệp vụ, kiểm thử), `src/lib` (dùng chung), `prisma`, `tests/e2e` (14/12/2026)
- [x] 0.1.7 `.env.example`, kiểm tra biến môi trường khi khởi động; `README.md` hướng dẫn chạy (14/12/2026)

### 0.2 Cơ sở dữ liệu

- [x] 0.2.1 Tạo hai cơ sở dữ liệu MySQL: `poscrm_dev` và `poscrm_test` (14/12/2026)
- [x] 0.2.2 Cài Prisma, kết nối MySQL, lệnh migrate và seed (14/12/2026)
- [x] 0.2.3 Hàm sinh mã ULID; quy ước cột chung: `id`, `branch_id`, `created_at`, `updated_at`, `deleted_at` (14/12/2026)
- [x] 0.2.4 Thư viện tiền: số nguyên VND, cộng trừ nhân, làm tròn, định dạng hiển thị (14/12/2026)
- [x] 0.2.5 Thư viện số lượng: số thập phân 3 chữ số, nhân với đơn giá ra tiền nguyên (14/12/2026)
- [x] 0.2.6 Migration nhóm Hệ thống: `branches`, `users`, `roles`, `role_permissions`, `user_branch_roles`, `sessions`, `settings`, `audit_logs`, `sequences`, `outbox_jobs`, `stations`, `printers` (14/12/2026)
- [x] 0.2.7 Bộ đếm mã chứng từ theo chi nhánh và ngày (`sequences`), an toàn khi hai máy xin mã cùng lúc (14/12/2026)
- [x] 0.2.8 Dữ liệu mẫu: 1 chi nhánh, 5 vai trò mặc định, 5 người dùng mẫu (14/12/2026)
- [x] 0.2.9 Phần mềm tự kết nối lại được MySQL sau khi MySQL hoặc máy chủ khởi động lại (MySQL cùng máy được xin khóa công khai khi đăng nhập lần đầu) (15/12/2026)

### 0.3 Đăng nhập và phân quyền

- [x] 0.3.1 Băm mã PIN và mật khẩu; không lưu dạng đọc được (14/12/2026)
- [x] 0.3.2 Đăng nhập bằng tên + PIN (nhân viên) và tên + mật khẩu (chủ quán); phiên lưu trong MySQL, cookie chỉ máy chủ đọc được (14/12/2026)
- [x] 0.3.3 Đăng xuất; khóa màn hình; đổi người dùng nhanh bằng PIN (14/12/2026)
- [x] 0.3.4 Khóa tạm thời sau nhiều lần nhập sai PIN (14/12/2026)
- [x] 0.3.5 Danh mục khả năng (quyền) khai báo một chỗ trong code, theo bảng ở mục 5.6 (14/12/2026)
- [x] 0.3.6 Hàm kiểm tra quyền phía máy chủ, dùng cho mọi thao tác; giao diện ẩn nút theo quyền (14/12/2026)
- [x] 0.3.7 Hộp thoại "nhập PIN quản lý để duyệt" dùng chung cho thao tác nhạy cảm (14/12/2026)
- [x] 0.3.8 Trang quản lý người dùng: thêm, sửa, ngừng, đổi PIN (14/12/2026)
- [x] 0.3.9 Trang quản lý vai trò: tạo, sửa, tích chọn từng quyền (14/12/2026)
- [x] 0.3.10 Mã phiên dùng được cả qua cookie (trình duyệt) và qua tiêu đề `Authorization: Bearer` (ứng dụng phục vụ GĐ7); API trả lỗi dạng JSON thống nhất (thêm 14/12/2026, KE-HOACH quyết định 18) (14/12/2026)
- [x] 0.3.11 Mã PIN đúng 4 chữ số: bàn phím chỉ nhận 4 số, đủ 4 số tự đăng nhập hoặc tự duyệt; trang người dùng chỉ cho đặt PIN 4 số (thêm 14/12/2026 theo yêu cầu, KE-HOACH mục 10 #17) (14/12/2026)

### 0.4 Nhật ký thao tác

- [x] 0.4.1 Hàm ghi nhật ký: ai, lúc nào, thiết bị, đối tượng, trước, sau, lý do (14/12/2026)
- [x] 0.4.2 Ghi nhật ký cho đăng nhập, đổi quyền, đổi cài đặt (14/12/2026)
- [x] 0.4.3 Trang xem nhật ký: lọc theo người, thời gian, loại thao tác; xuất file (14/12/2026)

### 0.5 Cài đặt

- [x] 0.5.1 Dịch vụ cài đặt: khóa có kiểu dữ liệu, giá trị mặc định, theo chi nhánh (14/12/2026)
- [x] 0.5.2 Trang thông tin cửa hàng: tên, địa chỉ, điện thoại, mã số thuế, logo (14/12/2026)
- [x] 0.5.3 Cài đặt giờ cắt "ngày bán hàng"; hàm tính ngày bán hàng từ một thời điểm (14/12/2026)

### 0.6 Hàng đợi công việc

- [x] 0.6.1 Bộ xử lý `outbox_jobs` chạy trong máy chủ: chờ, đang chạy, xong, lỗi (14/12/2026)
- [x] 0.6.2 Tự thử lại với khoảng chờ tăng dần; giới hạn số lần; lưu thông báo lỗi (14/12/2026)
- [x] 0.6.3 Mã chống trùng: cùng một việc gửi hai lần chỉ chạy một lần (14/12/2026)
- [x] 0.6.4 Khởi động lại máy chủ không mất việc đang chờ; việc đang chạy dở được chạy lại (14/12/2026)
- [x] 0.6.5 Trang theo dõi hàng đợi: lọc theo loại và trạng thái, bấm chạy lại (14/12/2026)

### 0.7 Cập nhật tức thời

- [x] 0.7.1 Bộ phát sự kiện trong máy chủ và đường truyền SSE tới trình duyệt (14/12/2026)
- [x] 0.7.2 Hàm phía trình duyệt: nhận sự kiện, tự nối lại khi rớt mạng (14/12/2026)
- [x] 0.7.3 Trang thử: bấm ở máy này, máy kia thấy ngay (14/12/2026)

### 0.8 Khung giao diện

- [x] 0.8.1 Bố cục chung, thanh điều hướng theo vai trò, trang chủ theo vai trò (14/12/2026)
- [x] 0.8.2 Định dạng tiền, ngày giờ, số lượng theo kiểu Việt Nam (14/12/2026)
- [x] 0.8.3 Kiểu thông báo lỗi và thông báo thành công dùng chung (14/12/2026)
- [x] 0.8.4 Chạy tốt trên máy tính và tablet (ngang, dọc); không làm bố cục cho điện thoại (sửa 14/12/2026, KE-HOACH quyết định 19) (14/12/2026)
- [x] 0.8.5 Lớp đọc chữ hiển thị cho khách (tên món, mô tả), mặc định tiếng Việt (14/12/2026)

### 0.9 Thử rủi ro 1: in ra máy in thật

- [x] 0.9.1 Gửi lệnh ESC/POS tới máy in qua mạng (cổng 9100); báo lỗi rõ khi không kết nối được (14/12/2026)
- [x] 0.9.2 Dựng một hóa đơn mẫu thành ảnh rồi in, để chữ tiếng Việt không lỗi dấu (14/12/2026)
- [x] 0.9.3 Hỗ trợ khổ 80mm và 58mm; lệnh cắt giấy; lệnh mở két tiền (14/12/2026)
- [x] 0.9.4 Việc in đi qua hàng đợi; trang "In thử" trong phần quản lý (14/12/2026)
- [ ] 0.9.5 Ghi lại kết quả thử với máy in của quán vào cuối file này ⛔ chờ: C0.2 thông tin máy in của quán

### 0.10 Thử rủi ro 2: hóa đơn điện tử

- [x] 0.10.1 Định nghĩa lớp kết nối chung: phát hành, tra trạng thái, hủy, điều chỉnh (14/12/2026)
- [x] 0.10.2 Bộ kết nối giả để kiểm thử (trả về thành công, lỗi, chậm) (14/12/2026)
- [ ] 0.10.3 Bộ kết nối thật với môi trường thử nghiệm của nhà cung cấp quán đang dùng ⛔ chờ: C0.1 nhà cung cấp hóa đơn điện tử và tài khoản thử nghiệm
- [ ] 0.10.4 Phát hành một hóa đơn mẫu, lưu mã tra cứu trả về ⛔ chờ: C0.1 nhà cung cấp hóa đơn điện tử và tài khoản thử nghiệm
- [ ] 0.10.5 Ghi lại yêu cầu của nhà cung cấp (trường bắt buộc, giới hạn, thời hạn gửi bù) vào cuối file này ⛔ chờ: C0.1 nhà cung cấp hóa đơn điện tử và tài khoản thử nghiệm

### 0.11 Vận hành cơ bản

- [x] 0.11.1 Lệnh sao lưu cơ sở dữ liệu ra file, lệnh khôi phục từ file (14/12/2026)
- [x] 0.11.2 Đường kiểm tra sức khỏe: máy chủ, cơ sở dữ liệu, hàng đợi (14/12/2026)
- [x] 0.11.3 Hướng dẫn mở ứng dụng từ thiết bị khác trong wifi, cố định địa chỉ máy chủ (14/12/2026)

## Kiểm thử

### Tự động (phải qua trước khi đánh dấu mục tương ứng)

- [x] T0.1 Tiền: cộng, trừ, nhân số lượng lẻ, làm tròn; không bao giờ ra số lẻ đồng (14/12/2026)
- [x] T0.2 ULID: không trùng khi sinh 100.000 mã; sắp xếp được theo thời gian (14/12/2026)
- [x] T0.3 Bộ đếm mã chứng từ: 50 yêu cầu cùng lúc không trùng số (14/12/2026)
- [x] T0.4 Đăng nhập: đúng PIN vào được; sai PIN bị từ chối; sai nhiều lần bị khóa tạm (14/12/2026)
- [x] T0.5 Quyền: người thiếu quyền gọi thẳng API vẫn bị chặn (14/12/2026)
- [x] T0.6 Duyệt bằng PIN quản lý: PIN của người không có quyền duyệt bị từ chối (14/12/2026)
- [x] T0.7 Nhật ký: thao tác nhạy cảm tạo đúng một dòng có trước và sau (14/12/2026)
- [x] T0.8 Hàng đợi: việc lỗi được thử lại; quá số lần thì dừng ở trạng thái lỗi (14/12/2026)
- [x] T0.9 Hàng đợi: cùng mã chống trùng chỉ chạy một lần (14/12/2026)
- [x] T0.10 Ngày bán hàng: 01:30 sáng thuộc ngày hôm trước khi giờ cắt là 04:00 (14/12/2026)
- [x] T0.11 In: hóa đơn mẫu dựng ra ảnh đúng chiều rộng khổ giấy (14/12/2026)
- [x] T0.12 Hóa đơn điện tử: bộ kết nối giả trả lỗi thì việc được xếp lại hàng đợi (14/12/2026)
- [x] T0.13 Luồng: đăng nhập thu ngân thấy đúng menu; đăng nhập bếp không vào được trang quản lý (14/12/2026)
- [x] T0.14 Kết nối MySQL: cùng máy thì cho xin khóa công khai, MySQL ở máy khác thì không (15/12/2026)

### Thủ công trên thiết bị thật

- [ ] M0.1 Mở ứng dụng từ tablet trong cùng wifi, đăng nhập bằng PIN
- [ ] M0.2 Bấm ở máy tính, tablet thấy cập nhật trong vòng 2 giây
- [ ] M0.3 In hóa đơn mẫu ra máy in của quán: đúng dấu tiếng Việt, đúng khổ, cắt giấy
- [ ] M0.4 Rút dây mạng máy in, bấm in, cắm lại: phiếu được in ra, không in hai lần
- [ ] M0.5 Tắt và bật lại máy chủ khi còn việc trong hàng đợi: việc vẫn được xử lý
- [ ] M0.6 Phát hành hóa đơn mẫu trên môi trường thử nghiệm, tra cứu được
- [ ] M0.7 Sao lưu rồi khôi phục sang cơ sở dữ liệu trống, dữ liệu đủ

## Nghiệm thu với bạn

- [ ] N0.1 Bạn đăng nhập được trên máy tính và tablet
- [ ] N0.2 Bạn cầm tờ hóa đơn in thử, xác nhận đọc được và đúng dấu
- [ ] N0.3 Bạn xem nhật ký và thấy các thao tác vừa làm
- [ ] N0.4 Đã rõ cách kết nối hóa đơn điện tử, hoặc đã rõ nhà cung cấp cần thêm gì

## Ghi chú kết quả thử

Máy in: chưa thử.

Hóa đơn điện tử: chưa thử.
