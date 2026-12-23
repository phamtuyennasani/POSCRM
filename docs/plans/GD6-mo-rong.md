# Giai đoạn 6: Tám nhóm chức năng mở rộng

**19/12/2026 · Đang thực hiện.** Đã triển khai 49/52 mục phần mềm, đạt 27/28 mục kiểm thử tự động trong phạm vi cục bộ. Còn 7 mục thử thủ công và 8 mục nghiệm thu tại quán. Việc vận hành chính thức vẫn phụ thuộc nghiệm thu GĐ2. Xem [hướng dẫn vận hành](../VAN-HANH.md#20-dịch-vụ-mở-rộng-tại-quán).
Tham chiếu: [KE-HOACH.md](../KE-HOACH.md) mục 8 (Giai đoạn 6).

Mỗi chặng độc lập, nghiệm thu riêng. Xem mục 10 trong kế hoạch, quyết định 110–112 về phạm vi thử tại máy.

---

## Kiểm tra trên máy ngày 19/12/2026

- Toàn dự án đạt 452/452 bài Vitest trong 56 tệp và 27/27 bài Chrome chạy ẩn. Bản tem cuối được kiểm tra lại qua cả 3 bài Chrome GĐ6. Đóng gói Next.js và ESLint đạt, không có cảnh báo lint.
- Các tình huống 6H dùng hai chi nhánh chung một máy chủ. T6H.3 mô phỏng giữ gói trong hàng đợi và đặt mốc tạo gói lùi một giờ, sau đó nhận bù. Chưa kiểm thử mất mạng vật lý giữa hai máy chủ.
- Kiểm thử dùng MySQL tách riêng. Đã sao lưu và kiểm tra trước khi cập nhật máy cục bộ. Prisma xác nhận 21 migration đã áp dụng và cấu trúc trùng với mã nguồn.

## 6A. Tính tiền theo giờ và combo tính giờ

### Công việc

- [x] 6A.1 Migration: `time_sessions`, `time_session_segments`; bật loại món "tính giờ" (19/12/2026)
- [x] 6A.2 Thêm món tính giờ vào đơn thì đồng hồ chạy; dừng, tiếp tục (19/12/2026)
- [x] 6A.3 Làm tròn theo khối thời gian cài đặt được (19/12/2026)
- [x] 6A.4 Giá theo khung giờ: phiên qua nhiều khung thì tách đoạn theo từng mức giá (19/12/2026)
- [x] 6A.5 Combo tính giờ: số giờ miễn phí, giờ vượt tính riêng và in thành dòng riêng (19/12/2026)
- [x] 6A.6 Sửa giờ bắt đầu, kết thúc: cần quyền, có lý do, ghi nhật ký (19/12/2026)
- [x] 6A.7 Thanh toán khi đồng hồ còn chạy: hỏi "dừng tính và thanh toán" (19/12/2026)
- [x] 6A.8 Thu ngân và điện thoại hiện đồng hồ và tiền tạm tính đang chạy (19/12/2026)

### Kiểm thử

- [x] T6A.1 Phiên 17:30 đến 19:10 qua hai khung giá ra đúng tiền từng khung (19/12/2026)
- [x] T6A.2 Làm tròn khối 15 phút: 61 phút tính 75 phút (19/12/2026)
- [x] T6A.3 Dừng rồi tiếp tục: không tính thời gian đã dừng (19/12/2026)
- [x] T6A.4 Combo có 2 giờ miễn phí, dùng 2 giờ 40: tính thêm đúng phần vượt (19/12/2026)
- [x] T6A.5 Sửa giờ không có quyền bị từ chối; có quyền thì có nhật ký (19/12/2026)
- [ ] M6A.1 Chạy thử một phòng thật trọn một buổi
- [ ] N6A.1 Bạn xác nhận tiền giờ khớp với cách tính của quán

---

## 6B. Buffet gọi món

### Công việc

- [x] 6B.1 Migration: `buffet_tickets`, `buffet_rounds`; bật loại món "vé buffet" (19/12/2026)
- [x] 6B.2 Khai báo vé: các nhóm món, giới hạn số lượng mỗi lượt (19/12/2026)
- [x] 6B.3 Bán vé theo số khách; gọi nhiều lượt trong vé (19/12/2026)
- [x] 6B.4 Món ngoài vé tính tiền riêng trên cùng đơn (19/12/2026)
- [x] 6B.5 Hóa đơn in tên vé; phiếu bếp in món thành phần (19/12/2026)
- [x] 6B.6 Giới hạn thời gian ngồi theo vé; cảnh báo bàn sắp hết giờ (19/12/2026)
- [x] 6B.7 Báo cáo lượng món đã ra trên mỗi vé và lãi thật của buffet (19/12/2026)

### Kiểm thử

- [x] T6B.1 Bàn 4 vé, 3 lượt gọi, có món ngoài vé: hóa đơn đúng 4 vé cộng món ngoài (19/12/2026)
- [x] T6B.2 Gọi vượt giới hạn của lượt bị từ chối (19/12/2026)
- [x] T6B.3 Kho trừ theo món đã ra, không trừ theo vé (19/12/2026)
- [ ] M6B.1 Chạy thử một buổi buffet thật
- [ ] N6B.1 Bạn xác nhận luồng buffet đúng với cách quán bán

---

## 6C. Nhiều ngôn ngữ

### Công việc

- [x] 6C.1 Migration `translations`; nối vào lớp đọc chữ hiển thị đã có từ GĐ0 (19/12/2026)
- [x] 6C.2 Trang dịch: tên món, mô tả, nhóm, ghi chú, topping sang Anh, Trung, Hàn, Nhật (19/12/2026)
- [ ] 6C.3 Gợi ý bản dịch tự động để người quản lý sửa (cần internet) · ⛔ Có gợi ý bằng từ điển tại máy và tên đã duyệt. Chưa dùng dịch tự động qua Internet theo phạm vi quán chọn.
- [x] 6C.4 In tạm tính và hóa đơn song ngữ; phiếu bếp vẫn tiếng Việt (19/12/2026)
- [x] 6C.5 Thực đơn QR cho khách chọn ngôn ngữ (19/12/2026)

### Kiểm thử

- [x] T6C.1 Món chưa dịch hiện tên tiếng Việt, không để trống (19/12/2026)
- [x] T6C.2 Hóa đơn song ngữ đúng tên từng món, tổng tiền không đổi (19/12/2026)
- [ ] M6C.1 In hóa đơn có chữ Trung, Hàn, Nhật ra máy in thật, không lỗi chữ
- [ ] N6C.1 Bạn duyệt bản dịch thực đơn

---

## 6D. Thanh toán nhiều loại tiền tệ

### Công việc

- [x] 6D.1 Migration: `currencies`, `exchange_rates`; dùng các cột loại tiền đã có trên `payments` (19/12/2026)
- [x] 6D.2 Khai báo ngoại tệ được nhận; sửa tỷ giá theo ngày, lưu lịch sử (19/12/2026)
- [x] 6D.3 Màn thanh toán nhập tiền theo từng loại; tiền thừa trả bằng đồng Việt Nam (19/12/2026)
- [x] 6D.4 Kết ca đếm riêng từng loại tiền (19/12/2026)
- [x] 6D.5 Báo cáo quy đổi về đồng Việt Nam theo tỷ giá lúc thu (19/12/2026)

### Kiểm thử

- [x] T6D.1 Đơn 1.200.000đ trả 30 đô la và tiền mặt: ra đúng tiền thừa (19/12/2026)
- [x] T6D.2 Đổi tỷ giá hôm sau không làm đổi hóa đơn hôm trước (19/12/2026)
- [x] T6D.3 Kết ca: mỗi loại tiền một dòng lý thuyết và thực đếm (19/12/2026)
- [ ] N6D.1 Bạn xác nhận cách làm tròn khi quy đổi

---

## 6E. Cân điện tử và tem mã vạch

Quán chưa có cân và máy in tem. Dùng tem mẫu trong đợt này.

### Công việc

- [x] 6E.1 Migration: `barcode_formats`, `label_templates` (19/12/2026)
- [x] 6E.2 Khai báo cấu trúc mã vạch của cân (vị trí mã món, vị trí khối lượng) (19/12/2026)
- [x] 6E.3 Quét tem cân tại thu ngân: thêm món với đúng số cân, bỏ qua bước "chờ cân" (19/12/2026)
- [ ] 6E.4 Kết nối trực tiếp với cân để lấy số cân tức thời (theo model của quán) · ⛔ Quán chưa có model cân và giao thức kết nối. Đã kiểm tra đường đọc tem mẫu.
- [x] 6E.5 In tem mã vạch cho món và hàng đóng gói: khổ tem, kèm tên và giá (19/12/2026)

### Kiểm thử

- [x] T6E.1 Giải mã tem cân mẫu ra đúng mã món và 1,350 kg (19/12/2026)
- [x] T6E.2 Mã vạch sai cấu trúc bị từ chối, không thêm món sai (19/12/2026)
- [ ] M6E.1 Cân thật, in tem, quét tại thu ngân: đúng món, đúng tiền
- [ ] M6E.2 Tem in ra quét lại được bằng máy quét của quán
- [ ] N6E.1 Bếp và thu ngân dùng được cân trong giờ bán

---

## 6F. Website đặt món riêng

Đã làm trong mạng quán. Khi mở Internet cần hoàn tất 5.3 và xác định tên miền.

### Công việc

- [x] 6F.1 Migration `online_orders` (19/12/2026)
- [x] 6F.2 Trang công khai: giới thiệu quán, thực đơn, giỏ hàng; món hết tự ẩn (19/12/2026)
- [x] 6F.3 Đặt giao hàng hoặc đến lấy; chọn giờ nhận; tra cứu đơn theo số điện thoại; không quản lý người giao, phí ship không tính vào đơn (KE-HOACH quyết định 85) (19/12/2026)
- [x] 6F.4 Trả trước bằng mã QR chuyển khoản, hoặc trả khi nhận (19/12/2026)
- [x] 6F.5 Thu ngân: mục "Đơn online" có chuông; xác nhận hoặc từ chối kèm lý do; các trạng thái tiếp theo (19/12/2026)
- [x] 6F.6 Chống đơn rác: xác nhận số điện thoại, giới hạn số đơn (19/12/2026)
- [x] 6F.7 Tắt nhận đơn online theo giờ hoặc khi quán quá tải (19/12/2026)

### Kiểm thử

- [x] T6F.1 Đơn online được xác nhận thành đơn bán hàng, vào bếp như đơn thường (19/12/2026)
- [x] T6F.2 Từ chối đơn: khách tra cứu thấy lý do (19/12/2026)
- [x] T6F.3 Trang công khai không gọi được API nội bộ (19/12/2026)
- [ ] M6F.1 Đặt một đơn từ điện thoại ngoài quán, thu ngân nhận trong vòng 5 giây
- [ ] N6F.1 Bạn duyệt nội dung và hình ảnh website

---

## 6G. Trợ lý hỏi số liệu bằng tiếng Việt

Dùng báo cáo GĐ2 và GĐ4. Phiên bản tại máy nhận diện từ khóa, không gửi câu hỏi hay dữ liệu ra ngoài.

### Công việc

- [x] 6G.1 Migration `assistant_conversations` (19/12/2026)
- [x] 6G.2 Bộ công cụ chỉ đọc cho trợ lý: doanh thu, món, khách, kho, theo khoảng thời gian (19/12/2026)
- [x] 6G.3 Khung hỏi đáp cho tài khoản chủ quán; trả lời kèm bảng số và biểu đồ (19/12/2026)
- [x] 6G.4 Không gửi tên, số điện thoại khách ra ngoài; chỉ gửi số liệu tổng hợp (19/12/2026)
- [x] 6G.5 Báo cáo định kỳ theo lịch (19/12/2026)
- [x] 6G.6 Hạn mức chi phí hằng tháng, báo khi sắp chạm (19/12/2026)

### Kiểm thử

- [x] T6G.1 Trợ lý không có đường nào để tạo hoặc sửa dữ liệu (19/12/2026)
- [x] T6G.2 Dữ liệu gửi ra ngoài không chứa thông tin cá nhân của khách (19/12/2026)
- [x] T6G.3 20 câu hỏi mẫu trả về số khớp với báo cáo trong phần mềm (19/12/2026)
- [x] T6G.4 Tài khoản không phải chủ quán không dùng được (19/12/2026)
- [ ] N6G.1 Bạn hỏi 10 câu thật và thấy câu trả lời dùng được

---

## 6H. Nhiều chi nhánh

Mô hình hiện tại dùng nhiều chi nhánh chung một máy chủ tại quán. Chưa triển khai máy chủ trên đám mây.

### Công việc

- [x] 6H.1 Quản lý chi nhánh; người dùng có vai trò riêng ở từng chi nhánh; đổi chi nhánh làm việc (19/12/2026)
- [x] 6H.2 Thực đơn, bảng giá, khuyến mại, thu khác áp dụng theo chi nhánh (19/12/2026)
- [ ] 6H.3 Máy chủ trung tâm: nhận dữ liệu từ máy chủ từng quán · ⛔ Đã có trung tâm cục bộ chung cơ sở dữ liệu. Chưa nối máy chủ độc lập ở từng quán.
- [x] 6H.4 Đồng bộ lên: đơn, thanh toán, kho, quỹ; chạy qua hàng đợi, mất mạng thì gửi bù; migration `sync_logs` (19/12/2026)
- [x] 6H.5 Đồng bộ xuống: thực đơn, bảng giá, khuyến mại do trung tâm quản lý (19/12/2026)
- [x] 6H.6 Khách hàng, điểm, thẻ trả trước dùng chung; quy tắc khi hai quán cùng sửa (19/12/2026)
- [x] 6H.7 Migration: `stock_transfers`, `stock_transfer_items`; chuyển hàng giữa chi nhánh, chi nhánh nhận sửa số thực nhận (19/12/2026)
- [x] 6H.8 Báo cáo gộp và theo từng chi nhánh (19/12/2026)
- [x] 6H.9 Hóa đơn điện tử ghi đúng địa điểm kinh doanh của từng chi nhánh (19/12/2026)
- [x] 6H.10 Mỗi chi nhánh một vai trò Phục vụ: không cho sao chép vai trò này (KE-HOACH quyết định 121) (22/12/2026)
- [x] 6H.11 Tên chi nhánh luôn hiện ở thanh dưới của màn thu ngân, thay dòng nhắc phím tắt (KE-HOACH quyết định 122) (22/12/2026)
- [x] 6H.12 Danh sách chi nhánh ở **Quán → Chi nhánh**: thêm, sửa, bật, tắt; báo rõ việc còn dở khi chưa tắt được (KE-HOACH quyết định 141) (23/12/2026)
- [x] 6H.13 Bỏ lối sang thu ngân, bếp khỏi trang Quản lý (KE-HOACH quyết định 139). Phần chọn chi nhánh đang quản lý ở thanh trên cùng đã thay bằng 6H.16 (23/12/2026)
- [x] 6H.14 Khách hàng ghi rõ chi nhánh, lọc một hoặc mọi chi nhánh, có trong file Excel; bảng doanh thu từng chi nhánh ở Tổng quan đã bỏ ở 6H.17 (KE-HOACH quyết định 142) (23/12/2026)
- [x] 6H.15 Trang Quản lý dùng hết chiều ngang, nút và bộ lọc một cỡ, ô ngày giờ dùng chung một thư viện (KE-HOACH quyết định 143, 144) (23/12/2026)
- [x] 6H.16 Trang Quản lý xem tất cả chi nhánh, lọc từng nơi bằng hàng lọc dưới tiêu đề trang; lệnh lưu luôn ghi rõ chi nhánh; vai trò khác chỉ làm việc ở chi nhánh đăng nhập (KE-HOACH quyết định 146 đến 149) (23/12/2026)
- [x] 6H.17 Chi nhánh chính tích trong danh sách, trang nào mở ra xem nơi nào; báo cáo xem tất cả là một con số cộng lại, không liệt kê từng chi nhánh, thử với 100 chi nhánh (KE-HOACH quyết định 151, 152) (23/12/2026)

### Kiểm thử

- [ ] T6H.1 Hai máy chủ tạo dữ liệu cùng lúc, gộp về trung tâm không trùng mã · ⛔ Đã thử hai nguồn đồng thời trên cùng máy chủ, chưa thử hai máy chủ độc lập.
- [x] T6H.2 Gửi lại cùng một gói đồng bộ không tạo dữ liệu trùng (19/12/2026)
- [x] T6H.3 Mất mạng một quán 1 giờ rồi có lại: dữ liệu về trung tâm đủ (19/12/2026)
- [x] T6H.4 Điểm của khách dùng ở quán A, quán B thấy số dư đúng sau khi đồng bộ; không âm điểm (19/12/2026)
- [x] T6H.5 Chuyển hàng: kho gửi trừ, kho nhận cộng đúng số thực nhận, chênh lệch được ghi lại (19/12/2026)
- [x] T6H.6 Người dùng chỉ thấy dữ liệu chi nhánh mình được phân (19/12/2026)
- [x] T6H.7 Lưu ở trang Quản lý vào đúng chi nhánh gửi kèm; người không phải chủ quán, chi nhánh đã tắt đều bị chặn (23/12/2026)
- [x] T6H.8 Tắt chi nhánh: chặn khi còn việc dở, đăng xuất người ở đó, người tắt không bị đăng xuất, bật lại dùng tiếp (23/12/2026)
- [x] T6H.9 Xem tất cả: số cộng bằng tổng các chi nhánh, không lẫn chi nhánh không có quyền; lệnh ghi thiếu chi nhánh hoặc gửi "tất cả" bị từ chối; sửa một dòng trong danh sách gộp thì ghi vào chi nhánh của dòng đó (23/12/2026)
- [x] T6H.10 Lúc nào cũng có đúng một chi nhánh chính, kể cả khi hai người cùng đổi; không tắt được nơi đang là chính; báo cáo mở ra là tất cả, trang khác là chi nhánh chính. Với 100 chi nhánh trên dữ liệu thử, không trang báo cáo nào liệt kê chi nhánh, trang Tổng quan mở trong khoảng 1 đến 2 giây (23/12/2026)
- [ ] M6H.1 Hai quán bán thật cùng lúc trong một ngày
- [ ] N6H.1 Báo cáo gộp khớp tổng hai quán
