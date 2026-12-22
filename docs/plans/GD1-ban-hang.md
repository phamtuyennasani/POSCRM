# Giai đoạn 1: Bán hàng cốt lõi

Trạng thái: đang làm (bắt đầu 14/12/2026). Điều kiện: Giai đoạn 0 đã nghiệm thu. Trong lúc chờ nghiệm thu GĐ0 và thông tin máy in, hóa đơn điện tử, làm trước các phần không phụ thuộc hai việc đó.
Tham chiếu: [KE-HOACH.md](../KE-HOACH.md) mục 5.1 đến 5.4, 5.6 đến 5.10, 7.1; [DOI-CHIEU-KIOTVIET.md](../DOI-CHIEU-KIOTVIET.md) nhóm A, E, F, M.

## Kết quả cần đạt

Thu ngân làm được trọn một ngày bán hàng: thiết lập thực đơn và bàn, gọi món, gửi bếp có in phiếu, chuyển, ghép, tách bàn, thu tiền, in hóa đơn, kết ca, xem báo cáo cuối ngày. Chạy thử song song với cách làm hiện tại của quán, chưa dùng chính thức vì chưa có hóa đơn điện tử.

Chia hai chặng, nghiệm thu từng chặng.

## Cần từ bạn

- [ ] C1.1 File thực đơn (Excel hoặc ảnh menu): nhóm, tên món, giá, món nào theo cân, combo nào
- [ ] C1.2 Danh sách khu vực và bàn
- [ ] C1.3 Các khu chế biến và món nào về khu nào
- [ ] C1.4 Giá thực đơn đã gồm thuế chưa; món nào là bia, rượu, thuốc lá; các khoản thu khác (phí dịch vụ...); có làm tròn tiền không
- [ ] C1.5 Giờ đóng cửa; số tài khoản ngân hàng nhận chuyển khoản
- [ ] C1.6 Máy nào làm máy chủ tại quán

---

# Chặng 1A: Thiết lập và gọi món

## Công việc

### 1A.1 Thực đơn

- [x] 1A.1.1 Migration: `categories`, `products`, `product_variants`, `modifier_groups`, `modifiers`, `product_modifier_groups`, `combo_items`, `combo_groups`, `combo_group_items`, `product_images`, `product_tags`, ghi chú mẫu (14/12/2026)
- [x] 1A.1.2 Nhóm món nhiều cấp: thêm, sửa, sắp xếp, ngừng dùng (14/12/2026)
- [x] 1A.1.3 Món thường: tên, mã, giá, đơn vị, thuế suất, khu chế biến, mô tả, ảnh, nhãn (14/12/2026)
- [x] 1A.1.4 Món theo cân: đơn vị kg, giá theo kg (14/12/2026)
- [x] 1A.1.5 Thuộc tính món (cỡ): mỗi cỡ có mã và giá riêng (14/12/2026)
- [x] 1A.1.6 Topping và nhóm lựa chọn: gắn vào món hoặc nhóm món, có cộng tiền hoặc không (14/12/2026)
- [x] 1A.1.7 Ghi chú mẫu theo nhóm (ít cay, không hành...), gán cho món (14/12/2026)
- [x] 1A.1.8 Combo cố định: món thành phần và số lượng (14/12/2026)
- [x] 1A.1.9 Combo tùy chọn: các nhóm món, số món chọn tối thiểu và tối đa mỗi nhóm (14/12/2026)
- [x] 1A.1.10 Ngừng bán, mở bán; món đã xóa vẫn giữ trong lịch sử (14/12/2026)
- [x] 1A.1.11 Danh sách món: tìm, lọc, thao tác hàng loạt (đổi nhóm, đổi thuế, ngừng bán) (14/12/2026)
- [x] 1A.1.12 Nhập thực đơn từ Excel: file mẫu, báo lỗi theo từng dòng, không nhập nửa chừng (14/12/2026)
- [x] 1A.1.13 Xuất thực đơn ra Excel, cùng cấu trúc với file nhập (14/12/2026)
- [x] 1A.1.14 Cột loại món có sẵn giá trị "tính giờ" và "vé buffet" (chưa dùng) (14/12/2026)
- [x] 1A.1.15 Thuế suất của món: chọn "theo cài đặt chung" hoặc 10%, 8%, 5%, 0%, không chịu thuế; sửa nhanh ngay trên danh sách món; danh sách món hiện thuế suất từng món (KE-HOACH mục 5.3) (14/12/2026)

### 1A.2 Khu vực và bàn

- [x] 1A.2.1 Migration: `areas`, `tables` (14/12/2026)
- [x] 1A.2.2 Khu vực: thêm, sửa, sắp xếp, ngừng dùng (14/12/2026)
- [x] 1A.2.3 Bàn: tên, khu vực, số ghế, thứ tự, ngừng dùng; bàn đã có doanh thu không xóa được (14/12/2026)
- [x] 1A.2.4 Thêm bàn hàng loạt theo quy tắc tên và số bắt đầu; nhập, xuất Excel (14/12/2026)
- 1A.2.5 (bỏ khỏi GĐ1 ngày 14/12/2026) Trình sắp xếp sơ đồ mặt bằng kéo thả: chuyển sang nhóm Nâng cấp lần sau, xem KE-HOACH.md mục 13, #14

### 1A.3 Khu chế biến, máy in, mẫu in

- [x] 1A.3.1 Khu chế biến: thêm, sửa; gán nhóm món hoặc từng món về khu (14/12/2026)
- [x] 1A.3.2 Máy in: địa chỉ, khổ giấy, dùng cho việc gì; máy in dự phòng cho mỗi khu (14/12/2026)
- [x] 1A.3.3 Tùy chọn in bếp: số bản, in riêng từng món một phiếu, tách món combo về đúng khu (14/12/2026)
- [x] 1A.3.4 Migration `print_templates`; mẫu in hóa đơn, tạm tính, phiếu bếp, phiếu hủy, phiếu bàn giao ca (14/12/2026)
- [x] 1A.3.5 Trang chỉnh mẫu in: bật tắt từng dòng, logo, lời chào, cỡ chữ; xem trước; in thử (14/12/2026)
- [x] 1A.3.6 Mẫu in hóa đơn và tạm tính: bảng thuế GTGT theo từng thuế suất (giá chưa thuế, tiền thuế), ký hiệu mức thuế cạnh từng món; bật tắt được (14/12/2026)
- [x] 1A.3.7 Dàn lại hóa đơn, tạm tính, phiếu bếp, hủy món và bàn giao ca cho khổ 58 và 80 mm. Ghi “Đã bao gồm thuế GTGT” sát tổng khi có thuế. Tạm tính nêu rõ số còn phải trả sau mỗi lần thu (19/12/2026)

### 1A.4 Lõi đơn hàng

Quy tắc viết thành hàm thuần trong `src/modules/orders`, kiểm thử không cần giao diện.

- [x] 1A.4.1 Migration: `orders`, `order_tables`, `order_items`, `order_item_modifiers`, `kitchen_tickets`, `cancel_reasons`, `default_order_items`, `item_returns` (14/12/2026)
- [x] 1A.4.2 Mở đơn: loại đơn, bàn, số khách, nhân viên phụ trách, ghi chú đơn, mã đơn, ngày bán hàng (14/12/2026)
- [x] 1A.4.3 Thêm, sửa, xóa dòng món ở trạng thái nháp; chụp lại tên, giá, thuế suất vào dòng (14/12/2026)
- [x] 1A.4.4 Cùng món khác lựa chọn thành dòng riêng; cùng món cùng lựa chọn thì cộng số lượng (14/12/2026)
- [x] 1A.4.5 Topping có số lượng, ghi chú, cỡ món trên dòng (14/12/2026)
- [x] 1A.4.6 Combo cố định và combo tùy chọn: dòng cha mang giá, dòng con giá 0 (14/12/2026)
- [x] 1A.4.7 Món theo cân: trạng thái "chờ cân", nhập cân thực tế, tính lại tiền (14/12/2026)
- [x] 1A.4.8 Món tự thêm khi mở đơn (khăn lạnh, trà đá) theo cài đặt (14/12/2026)
- [x] 1A.4.9 Đánh dấu món ưu tiên; thứ tự món mới đầu hoặc cuối (14/12/2026)
- [x] 1A.4.10 Hàm tính tiền duy nhất theo mục 5.3: tiền hàng, giảm giá, thu khác, thuế, làm tròn, tổng (14/12/2026)
- [x] 1A.4.11 Số phiên bản trên đơn: hai máy cùng sửa thì máy sau được báo và tải lại (14/12/2026)
- [x] 1A.4.12 Mã chống trùng cho lệnh tạo đơn và thêm món (14/12/2026)
- [x] 1A.4.13 Gửi bếp: chuyển dòng nháp sang "đã gửi", tạo phiếu bếp theo từng khu (14/12/2026)
- [x] 1A.4.14 Tự gửi bếp khi in tạm tính hoặc thanh toán (theo cài đặt) (14/12/2026)
- [x] 1A.4.15 Hủy món đã gửi bếp: bắt buộc lý do, cần quyền hoặc PIN quản lý, tạo phiếu hủy, ghi nhật ký (14/12/2026)
- [x] 1A.4.16 Danh mục lý do hủy: thêm, sửa, ngừng dùng (14/12/2026)
- [x] 1A.4.17 Hủy đơn chưa thanh toán: lý do, quyền, nhật ký (14/12/2026)
- [x] 1A.4.18 Trả món cho khách: đánh dấu đã ra món theo số lượng (14/12/2026)
- [x] 1A.4.19 Kiểm đồ: nhập số lượng khách trả lại trước thanh toán, tính lại tiền, ghi nhật ký (14/12/2026)
- [x] 1A.4.20 Hết món tạm thời: bật tắt từng món; tự mở lại theo giờ cài đặt mỗi ngày (14/12/2026)
- [x] 1A.4.21 Nhắc bếp món làm lâu (14/12/2026)

### 1A.5 Màn hình thu ngân

- [x] 1A.5.1 Bố cục theo mục 7.1: thanh trên, vùng trái (phòng bàn, thực đơn), vùng phải (đơn hiện tại) (14/12/2026)
- [x] 1A.5.2 Thẻ các đơn đang mở ở thanh trên, chuyển qua lại (14/12/2026)
- [x] 1A.5.3 Sơ đồ bàn dạng lưới theo khu vực; lọc khu vực và trạng thái; bộ đếm bàn đang dùng (14/12/2026)
- [x] 1A.5.4 Ô bàn hiện số khách, thời gian ngồi, tạm tính; trạng thái "đã in tạm tính", "đã gộp" (15/12/2026)
- [x] 1A.5.5 Tìm bàn theo tên; tùy chọn chọn bàn xong nhảy sang thực đơn (14/12/2026)
- [x] 1A.5.6 Mở bàn, nhập số khách; bàn "Mang về" (14/12/2026)
- [x] 1A.5.7 Thực đơn: lọc nhóm, món hay bán lên đầu, món hết hiện mờ (14/12/2026)
- [x] 1A.5.8 Tìm món theo tên gõ không dấu hoặc mã; quét mã vạch (14/12/2026)
- [x] 1A.5.9 Vùng đơn: danh sách món, tăng giảm và nhập nhanh số lượng, xóa dòng (14/12/2026)
- [x] 1A.5.10 Hộp chọn cỡ, topping, ghi chú; hộp chọn món cho combo tùy chọn (14/12/2026)
- [x] 1A.5.11 Nhập số cân cho món theo cân; hiện rõ dòng "chờ cân" (14/12/2026)
- [x] 1A.5.12 Tạo món nhanh tại thu ngân (cần quyền) (14/12/2026)
- [x] 1A.5.13 Nút gửi bếp; cảnh báo khi rời đơn còn món chưa gửi (14/12/2026)
- [x] 1A.5.14 Lịch sử gửi bếp của đơn: món, giờ, trạng thái in, nút in lại (14/12/2026)
- [x] 1A.5.15 Bật tắt hết món tạm thời ngay trên thu ngân (14/12/2026)
- [x] 1A.5.16 Đơn tự cập nhật khi thiết bị khác thay đổi; báo khi có xung đột phiên bản (14/12/2026)
- [x] 1A.5.17 Phím tắt: tìm món, tìm bàn, gửi bếp, thanh toán; bảng trợ giúp phím tắt (14/12/2026)
- [x] 1A.5.18 Tùy chọn hiển thị: xếp món, hiện thành phần combo, cỡ ô món (14/12/2026)
- [x] 1A.5.19 Dùng trọn bằng cảm ứng trên tablet: nút đủ to, không cần rê chuột (14/12/2026)
- [x] 1A.5.20 Thanh đơn đang mở hiện tối đa 4 thẻ gần nhất; nút "+N đơn" mở danh sách mọi đơn đang mở, chia tại bàn và mang về, tìm theo bàn, khu; chấm màu cho đơn đã in tạm tính (14/12/2026)
- [x] 1A.5.21 Mọi thao tác bán hàng (mở đơn, gọi món, gửi bếp, thao tác bàn, thanh toán) đi qua API JSON trong `src/app/api`, màn thu ngân chỉ gọi API; ứng dụng phục vụ GĐ7 dùng lại đúng các API này (thêm 14/12/2026, KE-HOACH quyết định 18) (14/12/2026)

### 1A.6 In bếp

- [x] 1A.6.1 Phiếu chế biến theo khu: bàn, giờ, món, số lượng, topping, ghi chú, dấu ưu tiên (14/12/2026)
- [x] 1A.6.2 Phiếu hủy món; phiếu nhắc bếp (14/12/2026)
- [x] 1A.6.3 In qua hàng đợi, có mã chống trùng để không in lặp (14/12/2026)
- [x] 1A.6.4 Máy in lỗi: báo trên thu ngân, tự chuyển máy dự phòng nếu có, cho in lại (14/12/2026)

## Kiểm thử chặng 1A

### Tự động

- [x] T1A.1 Tính tiền: món thường, có topping, có giảm giá món, số lượng lẻ theo cân (14/12/2026)
- [x] T1A.2 Tính tiền: combo cố định và combo tùy chọn (dòng con giá 0, tổng bằng giá combo) (14/12/2026)
- [x] T1A.3 Combo tùy chọn: chọn thiếu hoặc thừa so với giới hạn thì bị từ chối (14/12/2026)
- [x] T1A.4 Đổi giá thực đơn sau khi gọi món không làm đổi tiền của đơn đang mở (14/12/2026)
- [x] T1A.5 Món chờ cân: chưa nhập cân thì đơn không ở trạng thái thanh toán được (14/12/2026)
- [x] T1A.6 Gửi bếp: mỗi lần gửi tạo đúng một phiếu cho mỗi khu có món; món đã gửi không gửi lại (14/12/2026)
- [x] T1A.7 Combo: món con đi về đúng khu chế biến của nó (14/12/2026)
- [x] T1A.8 Hủy món đã gửi: thiếu lý do hoặc thiếu quyền thì bị từ chối; hủy xong có phiếu hủy và nhật ký (14/12/2026)
- [x] T1A.9 Kiểm đồ: trả lại 2 trong 5 thì tiền tính trên 3, nhật ký ghi 2 (14/12/2026)
- [x] T1A.10 Phiên bản: hai lệnh sửa cùng phiên bản thì lệnh sau bị từ chối, không mất món (14/12/2026)
- [x] T1A.11 Chống trùng: gửi lại cùng lệnh thêm món không tạo dòng thứ hai (14/12/2026)
- [x] T1A.12 Hết món tạm thời: món hết không thêm được vào đơn; qua giờ cài đặt thì tự mở lại (14/12/2026)
- [x] T1A.13 Nhập Excel: file có dòng lỗi thì không nhập dòng nào và báo đúng dòng lỗi (14/12/2026)
- [x] T1A.14 Tìm món: gõ "pho bo" ra "Phở bò" (14/12/2026)
- [x] T1A.15 Luồng: mở bàn, gọi 3 món, gửi bếp, gọi thêm 2 món, gửi bếp lần hai (14/12/2026)
- [x] T1A.16 Luồng: hai trình duyệt cùng mở một bàn, thêm món ở máy này thấy ở máy kia (14/12/2026)
- [x] T1A.17 Xem trước năm mẫu đúng tỷ lệ ở cả hai khổ giấy. Kiểm tra ghi chú thuế khi ẩn bảng chi tiết, trường hợp không phát sinh thuế và mã QR theo số còn phải trả (19/12/2026)

### Thủ công trên thiết bị thật

- [ ] M1A.1 Nhập thực đơn thật của quán từ Excel, kiểm tra giá và nhóm
- [ ] M1A.2 Nhập khu vực và bàn thật của quán, sơ đồ dạng lưới khớp với quán
- [ ] M1A.3 Gọi món trên tablet chỉ bằng cảm ứng, không vướng thao tác nào
- [ ] M1A.4 Gọi món trên máy tính chỉ bằng bàn phím
- [ ] M1A.5 Gửi bếp: phiếu ra đúng máy in của từng khu, đúng dấu tiếng Việt
- [ ] M1A.6 Tắt máy in bếp, gửi món, bật lại: phiếu ra đủ, không lặp
- [ ] M1A.7 Gọi 30 món liên tục giờ cao điểm giả lập: không trễ, không mất món

## Nghiệm thu chặng 1A với bạn

- [ ] N1A.1 Thực đơn và sơ đồ bàn trên phần mềm khớp với quán
- [ ] N1A.2 Bạn hoặc thu ngân tự gọi một bàn có món theo cân, combo, topping mà không cần hướng dẫn lại
- [ ] N1A.3 Bếp xác nhận phiếu in dễ đọc và đủ thông tin

---

# Chặng 1B: Thao tác bàn và thu tiền

## Công việc

### 1B.1 Chuyển, ghép, tách

- [x] 1B.1.1 Chuyển bàn sang bàn trống; bàn đích có khách thì hỏi ghép (15/12/2026)
- [x] 1B.1.2 Đổi loại đơn giữa tại bàn và mang về (15/12/2026)
- [x] 1B.1.3 Ghép đơn: nhiều đơn nguồn vào một đơn đích; đơn nguồn đóng với trạng thái "đã ghép" (15/12/2026)
- [x] 1B.1.4 Một đơn nhiều bàn; bỏ một bàn khỏi đơn gộp (15/12/2026)
- [x] 1B.1.5 Tách bàn: chọn món và số lượng sang bàn khác (bàn trống tạo đơn mới, bàn có khách nhập vào đơn đó) (15/12/2026)
- [x] 1B.1.6 Tách hóa đơn cùng bàn; lối tắt "thanh toán trước một số món" (15/12/2026)
- [x] 1B.1.7 Quy tắc tách: tách một phần số lượng, combo và món theo cân tách nguyên dòng, giảm giá theo mục 5.7 (15/12/2026)
- [x] 1B.1.8 Chặn chuyển, tách, ghép nguồn với đơn đã thu một phần tiền (15/12/2026)
- [x] 1B.1.9 Phiếu thông báo chuyển bàn cho bếp (theo cài đặt); nhật ký cho mọi thao tác (15/12/2026)
- [x] 1B.1.10 Giao diện: hộp thoại chuyển và ghép, hộp thoại tách có chọn số lượng (15/12/2026)

### 1B.2 Giảm giá, thu khác, thuế

- [x] 1B.2.1 Migration: `order_discounts`, `surcharges`, `order_surcharges` (15/12/2026)
- [x] 1B.2.2 Giảm giá từng món (% tự tính lại khi số lượng đổi, hoặc số tiền) và sửa giá (giữ giá gốc), theo quyền, hạn mức của thu ngân hoặc PIN quản lý, có lý do (15/12/2026)
- [x] 1B.2.3 Giảm giá cả đơn theo % hoặc số tiền, có lý do và người duyệt; hạn mức của thu ngân cài được (15/12/2026)
- [x] 1B.2.4 Thu khác: khai báo nhiều khoản, theo % hoặc số tiền, tự áp dụng theo loại đơn và khu vực bàn (ví dụ phí phục vụ không áp cho mang về), thuế suất riêng; thu ngân bật tắt từng khoản trên đơn (15/12/2026)
- [x] 1B.2.5 Thuế: cài đặt phương pháp trực tiếp hoặc khấu trừ; thuế suất theo món; giá đã gồm thuế hoặc cộng thêm (15/12/2026)
- [x] 1B.2.6 Làm tròn theo cài đặt, lưu riêng số tiền làm tròn (15/12/2026)
- [x] 1B.2.7 Thuế suất chung của quán kèm ngày tự đổi (8% đến hết 31/12/2026, 10% từ 01/01/2027); bia, rượu, thuốc lá luôn 10%; trang cài đặt thuế: phương pháp, giá đã gồm thuế, thuế suất theo nhóm món và số món mỗi nhóm (15/12/2026)
- [x] 1B.2.8 Màn thanh toán hiện khối thuế GTGT tách theo từng thuế suất: "đã gồm trong giá" khi giá đã gồm thuế, dòng cộng thêm khi giá chưa gồm thuế (15/12/2026)

### 1B.3 Thanh toán

- [x] 1B.3.1 Migration: `payment_methods`, `payments` (có cột loại tiền, số tiền gốc, tỷ giá), `customers` tối giản (15/12/2026)
- [x] 1B.3.2 In tạm tính; kèm mã QR chuyển khoản; đánh dấu bàn "đã in tạm tính"; đếm số lần in (15/12/2026)
- [x] 1B.3.3 Màn thanh toán: tổng, các khoản, ô khách trả, gợi ý mệnh giá, tiền thừa (15/12/2026)
- [x] 1B.3.4 Nhiều hình thức trong một lần trả: tiền mặt, chuyển khoản, thẻ; mỗi lần thu lưu ngay, thu một phần không cho tổng xuống dưới số đã thu, hủy khoản đã thu cần quyền hoàn tiền; chỉ tiền mặt có tiền thừa (15/12/2026)
- [x] 1B.3.5 Sinh mã VietQR theo số tài khoản của quán và đúng số tiền, nội dung là mã đơn; hiện to trên màn hình; thu ngân xác nhận khi thấy tiền về (15/12/2026)
- [x] 1B.3.6 Mặc định số tiền khách trả và hình thức thanh toán theo cài đặt (15/12/2026)
- [x] 1B.3.7 Chia đều theo đầu người: hiện số tiền mỗi người, thu từng phần (15/12/2026)
- [x] 1B.3.8 Gắn khách: tìm theo số điện thoại, thêm khách mới tại chỗ (15/12/2026)
- [x] 1B.3.9 Nhập thông tin xuất hóa đơn công ty (tùy chọn); tra cứu theo mã số thuế làm ở GĐ2 cùng nhà cung cấp hóa đơn (15/12/2026)
- [x] 1B.3.10 Mã chống trùng cho lệnh thu tiền; chặn thu khi chưa mở ca (15/12/2026)
- [x] 1B.3.11 Trả đủ: đơn hoàn tất, bàn trống, đơn không sửa được nữa (cả khi khách tại bàn trả trước) (15/12/2026)
- [x] 1B.3.12 Tạo bản ghi hóa đơn điện tử ở trạng thái "chờ gửi" (việc gửi làm ở GĐ2) (15/12/2026)
- [x] 1B.3.13 In hóa đơn tự động, số liên, in lại, mở két tiền (15/12/2026)
- [x] 1B.3.14 Bán nhanh trả trước cho mang về: chọn món, thu tiền, tự gửi bếp, in hóa đơn có số thứ tự (15/12/2026)
- [x] 1B.3.15 Thanh toán thẻ: ghi số tiền, máy POS, loại thẻ, mã chuẩn chi, 4 số cuối (không bắt buộc), không nhập số thẻ đầy đủ; thẻ bị từ chối thì đơn còn phải thu, cho thử lại hoặc đổi hình thức; kết ca đối chiếu tổng tiền thẻ theo từng máy POS (15/12/2026)
- [x] 1B.3.16 Chốt số tiền và cách tính khi thu đủ. Đối chiếu trước khi phát hành hóa đơn điện tử và kiểm tra đúng người, đúng nội dung khi gửi lại lệnh thu (19/12/2026)

### 1B.4 Ca và thu chi

- [x] 1B.4.1 Migration: `shifts`, `cash_transactions` (15/12/2026)
- [x] 1B.4.2 Mở ca: nhập tiền đầu ca; mỗi khoản thu gắn với ca; một ca đang mở cho cả quán; chưa mở ca vẫn gọi món, chỉ chặn thu tiền (15/12/2026)
- [x] 1B.4.3 Phiếu thu, phiếu chi nhanh trong ca, có loại và lý do; in phiếu, mở két; hủy phiếu lập nhầm cần quyền hoàn tiền (15/12/2026)
- [x] 1B.4.4 Kết ca: tính tiền mặt lý thuyết, đếm tiền theo mệnh giá, ghi chênh lệch và lý do; đối chiếu tiền thẻ theo từng máy POS (15/12/2026)
- [x] 1B.4.5 In phiếu bàn giao ca; danh sách ca, xem lại, in lại (15/12/2026)

### 1B.5 Hóa đơn và báo cáo

- [x] 1B.5.1 Danh sách hóa đơn: lọc theo ngày, ca, bàn, nhân viên, hình thức; xem chi tiết; in lại; xuất Excel; hóa đơn thuộc ngày bán hàng lúc thu đủ tiền; thu ngân chỉ thấy hóa đơn ca của mình (15/12/2026)
- [x] 1B.5.2 Báo cáo ca: số liệu ca, hàng hóa, hủy món trong giờ ca; ca đang mở xem và in số liệu tới lúc đó (15/12/2026)
- [x] 1B.5.3 Báo cáo cuối ngày: tổng hợp, theo hình thức (khớp doanh thu), theo ca, thu chi, hàng hóa, hủy món theo lý do; in khổ giấy cuộn và A4; xuất Excel (15/12/2026)
- [x] 1B.5.4 Trang Tổng quan: doanh thu trong ngày (so với cùng giờ tuần trước), bàn đang dùng, số khách, món bán chạy, hủy món theo lý do, doanh thu 14 ngày (15/12/2026)

### 1B.6 Quản trị

- [x] 1B.6.1 Sao chép vai trò; giới hạn giờ được đăng nhập theo người dùng (cả khi mở khóa, duyệt bằng PIN; hết giờ thì phiên kết thúc) (15/12/2026)
- [x] 1B.6.2 Tùy chọn "chỉ xem giao dịch và báo cáo của chính mình": hóa đơn, ca, báo cáo chỉ của ca mình mở hoặc kết (15/12/2026)
- [x] 1B.6.3 Xuất toàn bộ dữ liệu ra Excel: danh mục và giao dịch (toàn bộ hoặc theo khoảng ngày), không có mã PIN, mật khẩu (15/12/2026)

### 1B.7 Sao lưu và cài đặt tại quán

- [x] 1B.7.1 Sao lưu tự động mỗi đêm và mỗi lần kết ca ra ổ cứng ngoài (lưu trên máy chủ trước, kiểm tra trọn vẹn rồi chép ra ổ ngoài); giữ nhiều bản; báo khi sao lưu lỗi (15/12/2026)
- [x] 1B.7.2 Hướng dẫn khôi phục từng bước, trang in điền sẵn đường dẫn của quán; lệnh khôi phục tự kiểm tra file, tự sao lưu dữ liệu đang có (15/12/2026)
- [x] 1B.7.3 Cài máy chủ tại quán: tự khởi động cùng máy, tự chạy lại khi lỗi (tập lệnh cho macOS, Windows, Linux), địa chỉ cố định (báo khi địa chỉ đổi) (15/12/2026)
  - 22/12/2026: bỏ phần báo khi địa chỉ đổi (KE-HOACH quyết định 120).
- [x] 1B.7.4 Cài biểu tượng mở nhanh trên các thiết bị của quán: tên, biểu tượng riêng; mã QR địa chỉ máy chủ và cách thêm biểu tượng (15/12/2026)
  - 22/12/2026: bỏ mã QR và cách thêm biểu tượng trên trang quản lý, giữ tên và biểu tượng riêng (KE-HOACH quyết định 120).

## Kiểm thử chặng 1B

### Tự động

- [x] T1B.1 Chuyển, ghép, tách: tổng tiền của tất cả đơn trước và sau bằng nhau (thử với nhiều tổ hợp ngẫu nhiên) (15/12/2026)
- [x] T1B.2 Tách 2 trong 5: dòng gốc còn 3, dòng mới 2, trạng thái bếp giữ nguyên (15/12/2026)
- [x] T1B.3 Combo và món theo cân không tách lẻ được (15/12/2026)
- [x] T1B.4 Đơn đã thu một phần không chuyển, tách, ghép nguồn được (15/12/2026)
- [x] T1B.5 Ghép: đơn nguồn đóng "đã ghép", bàn nguồn trống hoặc gắn vào đơn đích theo lựa chọn (15/12/2026)
- [x] T1B.6 Tính tiền đủ các bước: giảm giá món, giảm giá đơn, hai khoản thu khác, thuế, làm tròn (15/12/2026)
- [x] T1B.7 Thuế: phương pháp trực tiếp không tách dòng thuế; khấu trừ tách đúng theo từng thuế suất (15/12/2026)
- [x] T1B.8 Giảm giá vượt quyền bị từ chối nếu không có PIN quản lý (15/12/2026)
- [x] T1B.9 Thu tiền: tổng các hình thức bằng tổng phải trả; trả thừa tiền mặt ra đúng tiền thừa (15/12/2026)
- [x] T1B.10 Bấm thu tiền hai lần liên tiếp chỉ tạo một khoản thu (15/12/2026)
- [x] T1B.11 Chưa mở ca thì không thu tiền được (15/12/2026)
- [x] T1B.12 Đơn đã trả đủ: mọi lệnh sửa đều bị từ chối (15/12/2026)
- [x] T1B.13 Mã VietQR sinh ra đúng số tài khoản và số tiền (giải mã lại để so) (15/12/2026)
- [x] T1B.14 Kết ca: tiền mặt lý thuyết = đầu ca + thu tiền mặt + phiếu thu − phiếu chi (15/12/2026)
- [x] T1B.15 Báo cáo cuối ngày khớp tổng các hóa đơn; đơn lúc 01:00 thuộc ngày bán hàng hôm trước (15/12/2026)
- [x] T1B.16 Luồng: một bữa tại bàn trọn vẹn, trả nửa tiền mặt nửa chuyển khoản (15/12/2026)
- [x] T1B.17 Luồng: đơn mang về trả trước, bếp nhận phiếu sau khi thu tiền (15/12/2026)
- [x] T1B.18 Luồng: chia một bàn thành hai hóa đơn, trả riêng từng cái (15/12/2026)
- [x] T1B.19 Thuế suất chung đổi theo ngày: đơn lập trước ngày đổi giữ 8%, đơn sau ngày đổi tính 10%; món bia luôn 10%; in lại hóa đơn cũ vẫn đúng thuế suất cũ (15/12/2026)
- [x] T1B.20 Bảng thuế theo mức trên màn thanh toán và bản in khớp hàm tính tiền: tổng tiền thuế các mức bằng tiền thuế của đơn (15/12/2026)
- [x] T1B.21 Ca: mỗi lúc một ca đang mở; khoản tiền mặt của ca trước bị hủy trong ca sau trừ vào ca sau; ca đã kết không thu, không lập phiếu được (15/12/2026)
- [x] T1B.22 Giờ được đăng nhập: ngoài giờ không đăng nhập, không duyệt bằng PIN; phiên đang mở bị dừng khi hết giờ; khoảng giờ qua nửa đêm; chủ quán không bị giới hạn (15/12/2026)
- [x] T1B.23 Quản lý bật "chỉ xem của chính mình" chỉ thấy hóa đơn, ca của mình; không xem báo cáo cả ngày, Tổng quan (15/12/2026)
- [x] T1B.24 Xuất toàn bộ dữ liệu: đủ các trang, khớp số đơn và tiền theo khoảng ngày, không có mã PIN, mật khẩu (15/12/2026)
- [x] T1B.25 Sao lưu: lưu trên máy chủ, kiểm tra trọn vẹn, chép ra ổ ngoài, giữ đúng số bản; ổ ngoài không có thì báo lỗi; cảnh báo hết khi lần sau thành công; kết ca thì có việc sao lưu (15/12/2026)
- [x] T1B.26 Sao lưu rồi khôi phục vào cơ sở dữ liệu trống: đủ dữ liệu; file thiếu phần cuối bị từ chối (15/12/2026)
- [x] T1B.27 Đổi thuế và làm tròn sau khi thu đủ vẫn giữ số tiền đã chốt khi in lại, hoàn và phát hành sau. Chặn phát hành nếu tổng khoản thu sai (19/12/2026)
- [x] T1B.28 Dùng lại mã chống trùng cho đơn, số tiền, người thu hoặc thao tác khác bị từ chối. Gửi lại đúng giao dịch chỉ ghi nhận một lần (19/12/2026)

### Thủ công trên thiết bị thật

- [ ] M1B.1 Quét mã VietQR bằng ứng dụng ngân hàng thật: đúng người nhận, đúng số tiền
- [ ] M1B.2 In hóa đơn và tạm tính: đúng mẫu, đúng dấu; két tiền mở khi thanh toán tiền mặt
- [ ] M1B.3 Rút dây internet: vẫn gọi món, in, thu tiền, kết ca bình thường
- [ ] M1B.4 Tắt wifi quán: máy chủ kiêm thu ngân vẫn bán được
- [ ] M1B.5 Khôi phục bản sao lưu sang một máy khác, mở được và đủ dữ liệu
- [ ] M1B.6 Khởi động lại máy chủ giữa giờ bán: các đơn đang mở còn nguyên
- [ ] M1B.7 Chạy song song một buổi bán thật, so tổng tiền với cách làm hiện tại của quán
- [ ] M1B.8 Rút ổ cứng ngoài rồi kết ca: trang quản lý báo lỗi sao lưu; cắm lại ổ, bấm Chạy lại thì chép được
- [ ] M1B.9 Thêm biểu tượng PosCRM lên màn hình chính iPad, tablet Android, máy tính thu ngân; bấm vào mở đúng địa chỉ máy chủ

## Nghiệm thu chặng 1B với bạn

- [ ] N1B.1 Bán trọn một bữa tại bàn: 3 đợt món, có món theo cân và combo, tạm tính, trả hai hình thức
- [ ] N1B.2 Chuyển Bàn 3 sang Bàn 7, ghép Bàn 7 vào Bàn 9, tách 2 trong 5 chai bia: tiền khớp, bếp không nhận lại phiếu làm món
- [ ] N1B.3 Chia một bàn thành 2 hóa đơn và thanh toán riêng
- [ ] N1B.4 Thu ngân không có quyền thì không hủy được món đã gửi bếp, không giảm giá được
- [ ] N1B.5 Kết ca ra đúng tiền mặt; báo cáo cuối ngày khớp
- [ ] N1B.6 Bạn xác nhận phần mềm đủ để chạy song song hằng ngày
