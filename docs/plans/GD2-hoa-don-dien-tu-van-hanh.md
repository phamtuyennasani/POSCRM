# Giai đoạn 2: Hóa đơn điện tử và vận hành đầy đủ

**Đang làm 2.11.** Đã xong 2.2, 2.3, 2.5, 2.6, 2.7, 2.10, 2.11.1 và 2.11.4. Tiếp theo là buổi tập với dữ liệu thử (2.11.2). Phần 2.1 còn chờ kết nối thật (2.1.1). Mục 2.4 chuyển sang GĐ7, 2.8 và 2.9 đã bỏ.

Điều kiện của giai đoạn này là nghiệm thu Giai đoạn 1. Các mục nghiệm thu Giai đoạn 1 vẫn đang mở.

Tham chiếu: [KE-HOACH.md](../KE-HOACH.md) mục 5.2 ("Quy tắc màn hình bếp", "Quy tắc thông báo từ bếp trên thu ngân"), 5.4 ("Quy tắc hoàn tiền"), 5.5 (cả "Quy tắc phát hành"), 8, 12; [DOI-CHIEU-KIOTVIET.md](../DOI-CHIEU-KIOTVIET.md) nhóm A6, A8, B, C, N.

## Kết quả cần đạt

Quán dùng PosCRM chính thức: mỗi đơn trả đủ có hóa đơn điện tử, bếp làm việc trên màn hình, có hoàn tiền, đơn từ app giao đồ ăn và báo cáo vận hành. Phục vụ gọi món bằng điện thoại chuyển sang GĐ7 (KE-HOACH quyết định 18); ở giai đoạn này thu ngân gọi món thay phục vụ.

## Cần từ bạn

- [ ] C2.1 Tài khoản thật của nhà cung cấp hóa đơn điện tử, mẫu hóa đơn đã đăng ký
- [ ] C2.2 Kế toán xác nhận cách tính thuế và nội dung hóa đơn
- [ ] C2.3 Các kênh bán của quán, bảng giá và % chiết khấu của từng app giao đồ ăn
- [ ] C2.4 Thiết bị cho bếp (tablet, tivi hoặc màn hình); thiết bị cho phục vụ hỏi ở GĐ7

## Công việc

### 2.1 Hóa đơn điện tử

- [ ] 2.1.1 Hoàn thiện bộ kết nối với nhà cung cấp trên môi trường thật ⛔ chờ: tài khoản và mẫu hóa đơn đã đăng ký (C2.1)
- [x] 2.1.2 Ánh xạ dữ liệu đơn sang hóa đơn: người bán, món, đơn giá, số lượng, thu khác, giảm giá (dòng âm theo mức thuế), làm tròn, thuế theo phương pháp của quán; tổng các dòng khớp tổng đơn (15/12/2026)
- [x] 2.1.3 Đơn trả đủ tự phát hành qua hàng đợi; trạng thái chờ gửi, đã phát hành, lỗi; bật bằng cài đặt nhà cung cấp, có nhà cung cấp "Thử nghiệm" (15/12/2026)
- [x] 2.1.4 Tự thử lại khi lỗi mạng (liên tục 7 ngày, có mạng lại thì gửi ngay hóa đơn đang chờ); lỗi dữ liệu thì dừng và báo người xử lý (15/12/2026)
- [x] 2.1.5 In mã tra cứu hoặc mã QR tra cứu lên hóa đơn giấy; chưa phát hành thì in "đang phát hành"; in lại sau khi phát hành (15/12/2026)
- [x] 2.1.6 Cảnh báo hóa đơn sắp quá hạn gửi cơ quan thuế (hạn theo cài đặt, báo ở trang hóa đơn điện tử và đầu trang quản lý) (15/12/2026)
- [x] 2.1.7 Màn theo dõi: lọc theo trạng thái, xem lỗi, phát hành lại từng cái hoặc hàng loạt (15/12/2026)
- [x] 2.1.8 Tra cứu mã số thuế tự điền tên và địa chỉ người mua (khi có internet, qua nhà cung cấp), ở màn thanh toán và màn xử lý lỗi (15/12/2026)
- [x] 2.1.9 Nhật ký thời gian mất kết nối để làm chứng cứ khi gửi trễ (15/12/2026)
- [x] 2.1.10 Hủy, điều chỉnh, thay thế hóa đơn đã phát hành (quyền hoàn tiền, bắt buộc lý do) (15/12/2026)

### 2.2 Hoàn tiền

- [x] 2.2.1 Migration: `refunds`, `refund_items` (15/12/2026)
- [x] 2.2.2 Hoàn theo hóa đơn: toàn bộ hoặc một số món (món theo cân hoàn số lẻ); hoàn cả khoản thu khác; hoàn nhiều lần tới khi hết; số tiền do phần mềm tính theo tiền thực trả của từng món (15/12/2026)
- [x] 2.2.3 Chọn hình thức hoàn (mặc định hình thức đã thu); ghi vào ca đang mở, tiền mặt trừ vào két; cần quyền hoàn tiền (thu ngân: PIN quản lý); bắt buộc lý do; hóa đơn gốc giữ nguyên; phiếu không hủy được (15/12/2026)
- [x] 2.2.4 Kéo theo xử lý hóa đơn điện tử tương ứng: hoàn toàn bộ ngay phiếu đầu thì hủy, còn lại điều chỉnh giảm; chờ hóa đơn gốc phát hành xong (15/12/2026)
- [x] 2.2.5 In phiếu hoàn, in lại; danh sách phiếu hoàn (lọc kỳ, tìm, tỷ lệ trên doanh thu, xuất Excel); báo cáo ngày, ca có "Hoàn tiền" và "Doanh thu thuần" (15/12/2026)

### 2.3 Màn hình bếp

- [x] 2.3.1 Hai cột: chờ chế biến, đã xong chờ mang ra (món có khu chế biến gửi trong ngày bán hàng; đơn đã trả vẫn hiện tới khi làm xong, quyết định 57) (15/12/2026)
- [x] 2.3.2 Ba cách xem: theo thứ tự ưu tiên, gộp theo món, theo bàn (15/12/2026)
- [x] 2.3.3 Hoàn thành một suất hoặc tất cả; đánh dấu đã mang ra; bấm lại để sửa nhầm; thu ngân thấy "xong 1/2" (quyết định 58) (15/12/2026)
- [x] 2.3.4 Đồng hồ chờ từng món, đổi màu khi quá ngưỡng cài đặt (mặc định 10 và 20 phút, cài riêng từng màn, quyết định 60) (15/12/2026)
- [x] 2.3.5 Hiện yêu cầu hủy món kèm người hủy, người duyệt và giờ, tới khi bếp bấm "Đã xem"; báo chuyển, ghép bàn và nhắc món (quyết định 61) (15/12/2026)
- [x] 2.3.6 Báo hết món, ngừng nhận gọi thêm: tự khóa món ở thu ngân (và ở ứng dụng phục vụ khi có GĐ7); tự mở lại đầu ngày hoặc giữ tới khi mở lại (quyết định 62) (15/12/2026)
- [x] 2.3.7 Nhập số cân cho món theo cân ngay tại bếp; chưa cân thì chưa báo xong (quyết định 59) (15/12/2026)
- [x] 2.3.8 Lọc theo khu chế biến, nhóm món, bàn; tìm món; ẩn một số món khỏi bếp (cần quyền sửa thực đơn hoặc PIN quản lý, quyết định 63) (15/12/2026)
- [x] 2.3.9 Chuông báo món mới và báo hủy; chạy được trên tablet ngang, tivi, máy tính (không làm bố cục riêng cho điện thoại, KE-HOACH quyết định 17); cài đặt riêng từng màn (quyết định 60, 64) (15/12/2026)

### 2.4 Phục vụ trên điện thoại (chuyển sang GĐ7 ngày 14/12/2026)

Các mục 2.4.1 đến 2.4.9 chuyển sang [GD7-ung-dung-phuc-vu-flutter.md](GD7-ung-dung-phuc-vu-flutter.md) mục 7.2 đến 7.4, theo KE-HOACH quyết định 18. Nội dung cũ giữ dưới đây để tra cứu, không đánh dấu ở file này.

- 2.4.1 (chuyển sang GĐ7) Danh sách bàn, mở bàn, gọi món (cỡ, topping, ghi chú, combo tự chọn, món theo cân nhập số kg ước tính), gửi bếp
- 2.4.2 (chuyển sang GĐ7) Xem trạng thái từng món; nhận thông báo món xong và món hết
- 2.4.3 (chuyển sang GĐ7) Chuyển bàn, ghép, tách theo quyền
- 2.4.4 (chuyển sang GĐ7) Xem và in tạm tính; gửi yêu cầu thanh toán cho thu ngân kèm hình thức khách muốn trả và việc cần hóa đơn công ty; hủy yêu cầu; phục vụ không thu tiền (KE-HOACH quyết định 16)
- 2.4.5 (chuyển sang GĐ7) Giữ màn hình sáng; dùng được một tay
- 2.4.6 (chuyển sang GĐ7) Bố cục tablet hai cột (sơ đồ bàn hoặc thực đơn bên trái, đơn bên phải), đủ chức năng như điện thoại; thông báo và tài khoản ở thanh bên
- 2.4.7 (chuyển sang GĐ7) "Bàn của tôi": lọc bàn mình phụ trách; thông báo chia nhóm khách gọi, món xong, món hết, có số chưa đọc trên biểu tượng chuông
- 2.4.8 (chuyển sang GĐ7) Mang món ra theo số lượng (mang ra 1 hoặc hết); món bếp báo hết thì đổi món ngay trên đơn; kiểm đồ trả lại và ghi chú cả bàn (dùng chung quy tắc 1A.4.19, 1A.4.2)
- 2.4.9 (chuyển sang GĐ7) Mất wifi: hiện cảnh báo, giữ món nháp trên máy, gửi bếp khi có mạng lại; máy khác vừa sửa cùng bàn thì báo và cập nhật mà không mất món đang ghi

### 2.5 Thông báo trên thu ngân

- 2.5.1 (chuyển sang GĐ7) Migration `payment_requests`; thu ngân nhận yêu cầu thanh toán có chuông, bàn đổi trạng thái
- [x] 2.5.2 Migration `notifications`; thông báo từ bếp trên thu ngân: chuông trên thanh trên cùng, món xong (tự cập nhật trạng thái, bấm "Đã mang ra" ngay trên thông báo), món hết và mở bán lại, dòng nhắc và tiếng chuông (KE-HOACH 5.2 "Quy tắc thông báo từ bếp trên thu ngân", quyết định 65–69) (18/12/2026)
- 2.5.3 (chuyển sang GĐ7) Yêu cầu thanh toán trên thu ngân: bàn "Gọi thanh toán" màu đỏ trên sơ đồ và thẻ đơn, băng thông báo trên sơ đồ bàn (để sau, mở thanh toán), danh sách ở chuông; mở thẳng màn thanh toán đã điền hình thức và hóa đơn công ty; phục vụ nhận báo "thu ngân đã nhận" và "đã thu xong"

### 2.6 Kênh bán và bảng giá

- [x] 2.6.1 Migration: `sales_channels`, `price_lists`, `price_list_items`; kênh "Tại quán", "Mang về" có sẵn, quán thêm kênh app kèm % chiết khấu và phí mỗi đơn (quyết định 70) (18/12/2026)
- [x] 2.6.2 Bảng giá: thời gian hiệu lực, thứ, khung giờ, phạm vi theo khu vực bàn, kênh; giá riêng từng món, từng cỡ (KE-HOACH 5.3 "Quy tắc kênh bán, bảng giá", quyết định 71). Phạm vi theo nhóm khách chuyển sang 3.1.4 (quyết định 76) (18/12/2026)
- [x] 2.6.3 Nhập giá theo công thức (tăng, giảm theo % hoặc số tiền, làm tròn), sửa tay từng món; so sánh các bảng giá, báo trước hai bảng có lúc cùng khớp (quyết định 74) (18/12/2026)
- [x] 2.6.4 Tự áp bảng giá khi chỉ có một bảng khớp, giá chốt lúc gọi món; đổi bảng giá cho đơn tại thu ngân, chọn bảng không khớp cần quyền sửa giá hoặc PIN quản lý (quyết định 72, 73) (18/12/2026)
- [x] 2.6.5 Sửa giá niêm yết từ thu ngân (cần quyền sửa thực đơn hoặc PIN quản lý, ghi nhật ký; quyết định 75) (18/12/2026)

### 2.7 Đơn từ app giao đồ ăn (nhập tay)

- [x] 2.7.1 Tạo đơn theo kênh: chọn app, nhập mã đơn (chặn trùng trong ngày), giá theo bảng giá kênh; tên app và mã đơn hiện ở thu ngân, bếp, phiếu in, hóa đơn; sửa app, mã đơn khi chưa thu; không ghép, tách, đổi loại, không tự áp thu khác, không làm tròn (KE-HOACH 5.4 "Quy tắc đơn từ app giao đồ ăn", quyết định 77–79) (18/12/2026)
- [x] 2.7.2 Hình thức thanh toán "app đối soát": không tính vào tiền trong két, tự có và chỉ dùng cho đơn app (quyết định 80) (18/12/2026)
- [x] 2.7.3 Ghi % chiết khấu và phí của app theo kênh: chụp vào đơn, tính số phải nhận của từng đơn, trừ khi hoàn tiền; migration `app_receivables`, `app_receipts` (quyết định 81, 82) (18/12/2026)
- [x] 2.7.4 Màn đối soát: tổng phải nhận từ từng app theo kỳ, từng đơn, đánh dấu đã nhận, hủy lần nhận, xuất Excel (quyết định 83, 84) (18/12/2026)

### 2.8 Giao đi do quán tự giao (bỏ ngày 18/12/2026)

Quán tự giao thì nhập như bán mang về, không có loại "giao đi" riêng; phí ship không tính vào đơn hàng (KE-HOACH quyết định 85). Nội dung cũ giữ dưới đây để tra cứu.

- 2.8.1 (bỏ) Migration: `delivery_partners`, `deliveries`
- 2.8.2 (bỏ) Đơn giao đi: địa chỉ, người giao, phí giao, tiền thu hộ
- 2.8.3 (bỏ) Trạng thái: mới, đang chuẩn bị, đang giao, hoàn thành, hủy chuyến
- 2.8.4 (bỏ) Đối soát với người giao: thu hộ và phí giao

### 2.9 Màn hình phụ, tem ly, tiền tip (bỏ ngày 18/12/2026)

Quán không cần (KE-HOACH quyết định 86). Nội dung cũ giữ dưới đây để tra cứu.

- 2.9.1 (bỏ) Trang màn hình phụ cho khách: đơn đang ghi, tổng tiền, mã QR, ảnh quảng cáo khi chờ
- 2.9.2 (bỏ) In tem dán ly (chỉ làm nếu quán có máy in tem)
- 2.9.3 (bỏ) Migration `tips`; ghi nhận tiền tip tách khỏi doanh thu

### 2.10 Báo cáo vận hành

Quy tắc ở KE-HOACH mục 5.8 "Báo cáo vận hành" (quyết định 87 đến 93).

- [x] 2.10.1 Trang Bán hàng theo kỳ: theo thời gian (ngày, giờ, thứ, tháng), nhân viên, món và nhóm món, phòng bàn, kênh bán; tổng mỗi cách xem khớp doanh thu; xuất Excel (18/12/2026)
- [x] 2.10.2 Trang Hủy món, giảm giá, hoàn tiền: theo lý do, theo người làm, từng lần kèm người duyệt; sửa giá món liệt kê riêng; xuất Excel (18/12/2026)
- [x] 2.10.3 Trang Dấu hiệu bất thường: hủy món sau khi in tạm tính, in tạm tính nhiều lần, tỷ lệ hủy và giảm giá theo nhân viên, đơn mở quá lâu, mở két không có giao dịch; ngưỡng đổi được trong Cài đặt; nút "Mở két" có lý do cho thu ngân (18/12/2026)
- [x] 2.10.4 Tiền còn lại theo kênh sau khi trừ tiền hoàn, chiết khấu và phí app (phần giá vốn bổ sung ở GĐ4) (18/12/2026)

### 2.11 Đưa vào dùng chính thức

- [x] 2.11.1 Tài liệu hướng dẫn một trang cho thu ngân, phục vụ, bếp · [PDF in A4](../../output/pdf/huong-dan-ca.pdf) · [Bản HTML](../HUONG-DAN-CA.html) (19/12/2026)
- [ ] 2.11.2 Buổi tập cho nhân viên với dữ liệu thử
- [ ] 2.11.3 Xóa dữ liệu thử, đặt lại bộ đếm mã chứng từ
- [x] 2.11.4 [Kế hoạch dự phòng nếu phần mềm lỗi trong giờ bán](../VAN-HANH.md#18-dự-phòng-khi-gặp-sự-cố-trong-giờ-bán) · mẫu ghi tạm và đối chiếu khi hoạt động lại (19/12/2026)

## Kiểm thử

### Tự động

- [x] T2.1 Hóa đơn điện tử: dữ liệu gửi đi khớp từng dòng và tổng tiền của đơn (15/12/2026)
- [x] T2.2 Mất kết nối 10 lần liên tiếp rồi có lại: mỗi đơn đúng một hóa đơn, không trùng, không sót (15/12/2026)
- [x] T2.3 Lỗi dữ liệu từ nhà cung cấp: dừng thử lại, hiện trong danh sách lỗi (15/12/2026)
- [x] T2.4 Cảnh báo quá hạn bật đúng theo thời hạn cài đặt (15/12/2026)
- [x] T2.5 Hoàn tiền một phần: tiền hoàn đúng, ca ghi nhận đúng, đơn gốc không bị sửa (15/12/2026)
- [x] T2.6 Hoàn tiền kéo theo đúng một yêu cầu điều chỉnh hóa đơn điện tử (15/12/2026)
- [x] T2.7 Bếp hoàn thành một suất: thu ngân thấy đúng trạng thái (15/12/2026)
- [x] T2.8 Bếp báo hết món: món bị khóa ở mọi nơi; mở lại thì gọi được (15/12/2026)
- [x] T2.9 Bảng giá: đúng bảng theo khung giờ, khu vực, kênh; hai bảng cùng khớp thì không tự áp (18/12/2026)
- [x] T2.10 Đơn app: tiền không vào két; báo cáo kênh ra đúng số phải nhận sau chiết khấu (18/12/2026)
- T2.11 (bỏ) Giao đi: tiền thu hộ và phí giao đối soát đúng
- [x] T2.12 Báo cáo bất thường: dựng dữ liệu mẫu có đủ các loại dấu hiệu, báo cáo bắt đủ; đơn bình thường không bị liệt kê (18/12/2026)
- [x] T2.13 Luồng thu ngân gọi món, bếp hoàn thành, thu ngân thanh toán, hóa đơn điện tử phát hành một lần qua nhà cung cấp mô phỏng trong tests/db/hoa-don-dien-tu.test.ts (19/12/2026)
- T2.14 (chuyển sang GĐ7) Yêu cầu thanh toán: bàn đổi trạng thái "Gọi thanh toán", màn thanh toán mở đúng hình thức khách chọn, phục vụ nhận lại xác nhận; thu xong thì bàn trống và yêu cầu đóng
- T2.15 (chuyển sang GĐ7) Điện thoại phục vụ mất kết nối rồi có lại: món nháp không mất, gửi bếp đúng một lần
- [x] T2.16 Thay thế, điều chỉnh, hủy hóa đơn đã phát hành: cần quyền và lý do, gửi nhà cung cấp đúng một lần, hóa đơn gốc đổi trạng thái (15/12/2026)
- [x] T2.17 Hoàn nhiều lần tới hết: tổng các phiếu bằng đúng số khách đã trả; không hoàn quá số còn lại; báo cáo ngày lập phiếu có "Hoàn tiền" và "Doanh thu thuần" (15/12/2026)
- [x] T2.18 Bếp đổi trạng thái món của đơn mang về đã trả trước được; không đổi phiên bản đơn ở thu ngân; món theo cân chưa cân không báo xong; báo hủy và ẩn món đúng màn (15/12/2026)
- [x] T2.19 Thông báo từ bếp: bếp báo xong tạo đúng một thông báo cho mỗi đơn, đơn tại bàn đã trả thì không; trạng thái thông báo đổi theo mang ra, sửa nhầm, hủy món; mang ra từ thông báo được cả đơn mang về đã trả, không đổi phiên bản đơn; báo hết và mở bán lại có thông báo kèm phần đang chờ (18/12/2026)
- [x] T2.20 Giá chốt lúc gọi món: hết khung giờ, chuyển bàn, tách, ghép không đổi giá món đã gọi; chọn bảng giá không khớp phải có PIN quản lý; sửa giá niêm yết từ thu ngân cần quyền, ghi nhật ký, món đã gọi giữ giá cũ (18/12/2026)
- [x] T2.21 Đơn app: trùng mã trong ngày bị chặn, kể cả hai máy nhập cùng lúc; không ghép, tách, đổi bàn; hoàn tiền trừ đúng số phải nhận; đánh dấu đã nhận rồi hủy thì số còn lại trở về như cũ (18/12/2026)
- [x] T2.22 Báo cáo theo kỳ: tổng theo thời gian, nhân viên, bàn, kênh đều bằng doanh thu; còn lại theo kênh khớp trang Đối soát app; người "chỉ ca của mình" không xem được (18/12/2026)

### Thủ công trên thiết bị thật

- [ ] M2.1 Phát hành hóa đơn thật, tra cứu được trên cổng của nhà cung cấp
- [ ] M2.2 Rút internet 30 phút trong lúc bán rồi cắm lại: hóa đơn chờ tự gửi hết
- [ ] M2.3 Thu ngân gửi bếp, màn hình bếp hiện trong vòng 2 giây
- [ ] M2.4 Màn hình bếp chạy cả ca trên thiết bị của bếp, không tắt màn hình, không treo
- [ ] M2.5 Hoàn tiền một hóa đơn thật trên môi trường thử, kiểm tra hóa đơn điều chỉnh
- M2.6 (bỏ) Màn hình phụ hiện đúng đơn và mã QR
- [ ] M2.7 Một buổi bán thật có đủ thu ngân và bếp cùng dùng
- M2.8 (chuyển sang GĐ7) Phục vụ dùng tablet trọn một ca: gọi món, mang ra, kiểm đồ, gửi yêu cầu thanh toán

## Nghiệm thu với bạn

- [ ] N2.1 Mỗi đơn trả đủ có hóa đơn điện tử, hoặc nằm trong danh sách chờ với lý do rõ
- [ ] N2.2 Kế toán của quán xác nhận hóa đơn đúng yêu cầu
- [ ] N2.3 Bếp làm việc được không cần giấy gọi món
- [ ] N2.4 Bạn đọc báo cáo bất thường và thấy hữu ích
- [ ] N2.5 Chạy trọn một ngày bán thật không phải quay về cách cũ
- [ ] N2.6 Bạn quyết định ngày dùng chính thức
