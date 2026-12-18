# Giai đoạn 6: Tám nhóm chức năng mở rộng

Trạng thái: chưa bắt đầu. Điều kiện: Giai đoạn 2 đã nghiệm thu; từng chặng có điều kiện riêng ghi bên dưới.
Tham chiếu: [KE-HOACH.md](../KE-HOACH.md) mục 8 (Giai đoạn 6).

Mỗi chặng độc lập, nghiệm thu riêng. Thứ tự đề xuất: 6A đến 6H, nhưng đổi được theo nhu cầu của quán.

---

## 6A. Tính tiền theo giờ và combo tính giờ

### Công việc

- [ ] 6A.1 Migration: `time_sessions`, `time_session_segments`; bật loại món "tính giờ"
- [ ] 6A.2 Thêm món tính giờ vào đơn thì đồng hồ chạy; dừng, tiếp tục
- [ ] 6A.3 Làm tròn theo khối thời gian cài đặt được
- [ ] 6A.4 Giá theo khung giờ: phiên qua nhiều khung thì tách đoạn theo từng mức giá
- [ ] 6A.5 Combo tính giờ: số giờ miễn phí, giờ vượt tính riêng và in thành dòng riêng
- [ ] 6A.6 Sửa giờ bắt đầu, kết thúc: cần quyền, có lý do, ghi nhật ký
- [ ] 6A.7 Thanh toán khi đồng hồ còn chạy: hỏi "dừng tính và thanh toán"
- [ ] 6A.8 Thu ngân và điện thoại hiện đồng hồ và tiền tạm tính đang chạy

### Kiểm thử

- [ ] T6A.1 Phiên 17:30 đến 19:10 qua hai khung giá ra đúng tiền từng khung
- [ ] T6A.2 Làm tròn khối 15 phút: 61 phút tính 75 phút
- [ ] T6A.3 Dừng rồi tiếp tục: không tính thời gian đã dừng
- [ ] T6A.4 Combo có 2 giờ miễn phí, dùng 2 giờ 40: tính thêm đúng phần vượt
- [ ] T6A.5 Sửa giờ không có quyền bị từ chối; có quyền thì có nhật ký
- [ ] M6A.1 Chạy thử một phòng thật trọn một buổi
- [ ] N6A.1 Bạn xác nhận tiền giờ khớp với cách tính của quán

---

## 6B. Buffet gọi món

### Công việc

- [ ] 6B.1 Migration: `buffet_tickets`, `buffet_rounds`; bật loại món "vé buffet"
- [ ] 6B.2 Khai báo vé: các nhóm món, giới hạn số lượng mỗi lượt
- [ ] 6B.3 Bán vé theo số khách; gọi nhiều lượt trong vé
- [ ] 6B.4 Món ngoài vé tính tiền riêng trên cùng đơn
- [ ] 6B.5 Hóa đơn in tên vé; phiếu bếp in món thành phần
- [ ] 6B.6 Giới hạn thời gian ngồi theo vé; cảnh báo bàn sắp hết giờ
- [ ] 6B.7 Báo cáo lượng món đã ra trên mỗi vé và lãi thật của buffet

### Kiểm thử

- [ ] T6B.1 Bàn 4 vé, 3 lượt gọi, có món ngoài vé: hóa đơn đúng 4 vé cộng món ngoài
- [ ] T6B.2 Gọi vượt giới hạn của lượt bị từ chối
- [ ] T6B.3 Kho trừ theo món đã ra, không trừ theo vé
- [ ] M6B.1 Chạy thử một buổi buffet thật
- [ ] N6B.1 Bạn xác nhận luồng buffet đúng với cách quán bán

---

## 6C. Nhiều ngôn ngữ

### Công việc

- [ ] 6C.1 Migration `translations`; nối vào lớp đọc chữ hiển thị đã có từ GĐ0
- [ ] 6C.2 Trang dịch: tên món, mô tả, nhóm, ghi chú, topping sang Anh, Trung, Hàn, Nhật
- [ ] 6C.3 Gợi ý bản dịch tự động để người quản lý sửa (cần internet)
- [ ] 6C.4 In tạm tính và hóa đơn song ngữ; phiếu bếp vẫn tiếng Việt
- [ ] 6C.5 Thực đơn QR cho khách chọn ngôn ngữ

### Kiểm thử

- [ ] T6C.1 Món chưa dịch hiện tên tiếng Việt, không để trống
- [ ] T6C.2 Hóa đơn song ngữ đúng tên từng món, tổng tiền không đổi
- [ ] M6C.1 In hóa đơn có chữ Trung, Hàn, Nhật ra máy in thật, không lỗi chữ
- [ ] N6C.1 Bạn duyệt bản dịch thực đơn

---

## 6D. Thanh toán nhiều loại tiền tệ

### Công việc

- [ ] 6D.1 Migration: `currencies`, `exchange_rates`; dùng các cột loại tiền đã có trên `payments`
- [ ] 6D.2 Khai báo ngoại tệ được nhận; sửa tỷ giá theo ngày, lưu lịch sử
- [ ] 6D.3 Màn thanh toán nhập tiền theo từng loại; tiền thừa trả bằng đồng Việt Nam
- [ ] 6D.4 Kết ca đếm riêng từng loại tiền
- [ ] 6D.5 Báo cáo quy đổi về đồng Việt Nam theo tỷ giá lúc thu

### Kiểm thử

- [ ] T6D.1 Đơn 1.200.000đ trả 30 đô la và tiền mặt: ra đúng tiền thừa
- [ ] T6D.2 Đổi tỷ giá hôm sau không làm đổi hóa đơn hôm trước
- [ ] T6D.3 Kết ca: mỗi loại tiền một dòng lý thuyết và thực đếm
- [ ] N6D.1 Bạn xác nhận cách làm tròn khi quy đổi

---

## 6E. Cân điện tử và tem mã vạch

Cần từ bạn: model cân và máy in tem.

### Công việc

- [ ] 6E.1 Migration: `barcode_formats`, `label_templates`
- [ ] 6E.2 Khai báo cấu trúc mã vạch của cân (vị trí mã món, vị trí khối lượng)
- [ ] 6E.3 Quét tem cân tại thu ngân: thêm món với đúng số cân, bỏ qua bước "chờ cân"
- [ ] 6E.4 Kết nối trực tiếp với cân để lấy số cân tức thời (theo model của quán)
- [ ] 6E.5 In tem mã vạch cho món và hàng đóng gói: khổ tem, kèm tên và giá

### Kiểm thử

- [ ] T6E.1 Giải mã tem cân mẫu ra đúng mã món và 1,350 kg
- [ ] T6E.2 Mã vạch sai cấu trúc bị từ chối, không thêm món sai
- [ ] M6E.1 Cân thật, in tem, quét tại thu ngân: đúng món, đúng tiền
- [ ] M6E.2 Tem in ra quét lại được bằng máy quét của quán
- [ ] N6E.1 Bếp và thu ngân dùng được cân trong giờ bán

---

## 6F. Website đặt món riêng

Điều kiện: đã xong 5.3 (truy cập từ xa). Cần từ bạn: tên miền của quán.

### Công việc

- [ ] 6F.1 Migration `online_orders`
- [ ] 6F.2 Trang công khai: giới thiệu quán, thực đơn, giỏ hàng; món hết tự ẩn
- [ ] 6F.3 Đặt giao hàng hoặc đến lấy; chọn giờ nhận; tra cứu đơn theo số điện thoại; không quản lý người giao, phí ship không tính vào đơn (KE-HOACH quyết định 85)
- [ ] 6F.4 Trả trước bằng mã QR chuyển khoản, hoặc trả khi nhận
- [ ] 6F.5 Thu ngân: mục "Đơn online" có chuông; xác nhận hoặc từ chối kèm lý do; các trạng thái tiếp theo
- [ ] 6F.6 Chống đơn rác: xác nhận số điện thoại, giới hạn số đơn
- [ ] 6F.7 Tắt nhận đơn online theo giờ hoặc khi quán quá tải

### Kiểm thử

- [ ] T6F.1 Đơn online được xác nhận thành đơn bán hàng, vào bếp như đơn thường
- [ ] T6F.2 Từ chối đơn: khách tra cứu thấy lý do
- [ ] T6F.3 Trang công khai không gọi được API nội bộ
- [ ] M6F.1 Đặt một đơn từ điện thoại ngoài quán, thu ngân nhận trong vòng 5 giây
- [ ] N6F.1 Bạn duyệt nội dung và hình ảnh website

---

## 6G. Trợ lý hỏi số liệu bằng tiếng Việt

Điều kiện: đã có báo cáo của GĐ2 (tốt hơn nếu có GĐ4). Cần internet và tài khoản dịch vụ AI có phí theo lượng dùng.

### Công việc

- [ ] 6G.1 Migration `assistant_conversations`
- [ ] 6G.2 Bộ công cụ chỉ đọc cho trợ lý: doanh thu, món, khách, kho, theo khoảng thời gian
- [ ] 6G.3 Khung hỏi đáp cho tài khoản chủ quán; trả lời kèm bảng số và biểu đồ
- [ ] 6G.4 Không gửi tên, số điện thoại khách ra ngoài; chỉ gửi số liệu tổng hợp
- [ ] 6G.5 Báo cáo định kỳ theo lịch
- [ ] 6G.6 Hạn mức chi phí hằng tháng, báo khi sắp chạm

### Kiểm thử

- [ ] T6G.1 Trợ lý không có đường nào để tạo hoặc sửa dữ liệu
- [ ] T6G.2 Dữ liệu gửi ra ngoài không chứa thông tin cá nhân của khách
- [ ] T6G.3 20 câu hỏi mẫu trả về số khớp với báo cáo trong phần mềm
- [ ] T6G.4 Tài khoản không phải chủ quán không dùng được
- [ ] N6G.1 Bạn hỏi 10 câu thật và thấy câu trả lời dùng được

---

## 6H. Nhiều chi nhánh

Làm khi chuẩn bị mở quán thứ hai. Cần quyết định trước: thuê một máy chủ trung tâm trên cloud.

### Công việc

- [ ] 6H.1 Quản lý chi nhánh; người dùng có vai trò riêng ở từng chi nhánh; đổi chi nhánh làm việc
- [ ] 6H.2 Thực đơn, bảng giá, khuyến mại, thu khác áp dụng theo chi nhánh
- [ ] 6H.3 Máy chủ trung tâm: nhận dữ liệu từ máy chủ từng quán
- [ ] 6H.4 Đồng bộ lên: đơn, thanh toán, kho, quỹ; chạy qua hàng đợi, mất mạng thì gửi bù; migration `sync_logs`
- [ ] 6H.5 Đồng bộ xuống: thực đơn, bảng giá, khuyến mại do trung tâm quản lý
- [ ] 6H.6 Khách hàng, điểm, thẻ trả trước dùng chung; quy tắc khi hai quán cùng sửa
- [ ] 6H.7 Migration: `stock_transfers`, `stock_transfer_items`; chuyển hàng giữa chi nhánh, chi nhánh nhận sửa số thực nhận
- [ ] 6H.8 Báo cáo gộp và theo từng chi nhánh
- [ ] 6H.9 Hóa đơn điện tử ghi đúng địa điểm kinh doanh của từng chi nhánh

### Kiểm thử

- [ ] T6H.1 Hai máy chủ tạo dữ liệu cùng lúc, gộp về trung tâm không trùng mã
- [ ] T6H.2 Gửi lại cùng một gói đồng bộ không tạo dữ liệu trùng
- [ ] T6H.3 Mất mạng một quán 1 giờ rồi có lại: dữ liệu về trung tâm đủ
- [ ] T6H.4 Điểm của khách dùng ở quán A, quán B thấy số dư đúng sau khi đồng bộ; không âm điểm
- [ ] T6H.5 Chuyển hàng: kho gửi trừ, kho nhận cộng đúng số thực nhận, chênh lệch được ghi lại
- [ ] T6H.6 Người dùng chỉ thấy dữ liệu chi nhánh mình được phân
- [ ] M6H.1 Hai quán bán thật cùng lúc trong một ngày
- [ ] N6H.1 Báo cáo gộp khớp tổng hai quán
