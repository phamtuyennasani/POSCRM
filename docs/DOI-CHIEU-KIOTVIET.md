# Đối chiếu chức năng với KiotViet nhà hàng

Cập nhật: 14/12/2026 (ứng dụng phục vụ Flutter ở GĐ7; phần mềm web không làm giao diện điện thoại, KE-HOACH quyết định 18, 19). Đi kèm [KE-HOACH.md](KE-HOACH.md).

## Cách đọc

Cột "Ta" cho biết tình trạng của chức năng trong kế hoạch PosCRM:

| Ký hiệu | Nghĩa |
|:-:|---|
| ✓ | Đã có trong kế hoạch từ trước khi đối chiếu |
| ＋ | Mới bổ sung sau lần đối chiếu này |
| ◐ | Có, nhưng làm theo cách khác KiotViet (ghi lý do) |
| ⏭ | Nâng cấp lần sau: chưa nằm trong lộ trình GĐ0 đến GĐ6, làm ở đợt nâng cấp kế tiếp. Điều kiện để làm ghi ở mục 13 của kế hoạch |
| ✗ | Bỏ theo quyết định của bạn: quán không cần |

Cột "GĐ" là giai đoạn sẽ làm. Các dòng ghi GĐ 6 thuộc tám nhóm mở rộng mà bạn quyết định đưa vào kế hoạch ngày 11/12/2026.

## Nguồn và giới hạn của lần rà soát

- Đọc khoảng 170 trang tài liệu công khai của KiotViet: trung tâm hướng dẫn sử dụng nhánh nhà hàng, trang bảng giá, trang ứng dụng trên App Store và Google Play.
- Không đăng nhập và không dùng thử phần mềm KiotViet. Những gì chỉ thấy được khi thao tác thật (bố cục chính xác, các nút nhỏ) có thể còn sót.
- Phần lớn trang được đọc qua công cụ tóm tắt, tên nút có thể lệch vài chữ so với phần mềm.
- Chưa đọc khoảng 1.900 bản ghi cập nhật phiên bản của KiotViet, nên tính năng ra rất gần đây có thể chưa có trong bảng.
- Danh sách đầy đủ các quyền của KiotViet chỉ nằm trong ảnh chụp màn hình, không đọc được.

Nếu bạn đang dùng KiotViet và thấy một chức năng không có trong bảng, hãy báo để bổ sung.

---

## A. Màn hình thu ngân

### A1. Phòng, bàn

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Danh sách bàn theo khu vực; lọc tất cả, đang dùng, còn trống; bộ đếm số bàn đang dùng | ✓ | 1 | |
| Tìm bàn theo tên | ＋ | 1 | |
| Trạng thái bàn: đã in tạm tính, đã gộp | ＋ | 1 | |
| Trạng thái bàn: có yêu cầu thanh toán | ＋ | 2 | |
| Trạng thái bàn: sắp đến giờ khách đặt | ✓ | 3 | |
| Bàn "Mang về" | ✓ | 1 | |
| Mục "Giao đi" | ◐ | 2 | Đơn từ app có nút riêng; quán tự giao thì nhập như bán mang về (KE-HOACH quyết định 85) |
| Nhiều đơn trên một bàn (KiotViet tối đa 20) | ✓ | 1 | |
| Tùy chọn chọn bàn xong nhảy thẳng sang thực đơn | ＋ | 1 | |
| Thiết lập khu vực, bàn, số ghế, thứ tự, ngừng dùng | ✓ | 1 | |
| Thêm bàn hàng loạt theo quy tắc tên; nhập, xuất Excel | ＋ | 1 | |

### A2. Gọi món

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Thực đơn theo nhóm nhiều cấp; món hay bán xếp lên đầu | ＋ | 1 | |
| Tìm món theo tên hoặc mã | ✓ | 1 | |
| Quét mã vạch; chế độ nhập nhanh | ＋ | 1 | |
| Kết nối cân điện tử | ＋ | 6 | Trước mắt nhập số cân bằng tay |
| Tạo món mới ngay tại thu ngân (cần quyền) | ＋ | 1 | |
| Số lượng; topping có số lượng; ghi chú mẫu theo nhóm | ✓ | 1 | |
| Cùng một món nhưng khác lựa chọn thì thành dòng riêng | ＋ | 1 | |
| Chọn khách, thêm khách mới | ✓ | 1 | Xem điểm của khách ở GĐ 3 |
| Số khách | ✓ | 1 | |
| Ghi chú cho cả đơn; nhân viên phụ trách đơn | ＋ | 1 | |
| Kênh bán của đơn | ✓ | 2 | |
| Đổi bảng giá cho đơn | ✓ | 2 | |
| Sửa giá, giảm giá từng món theo quyền | ✓ | 1 | |
| Sửa giá niêm yết ngay từ thu ngân | ＋ | 2 | Cần quyền quản lý |
| Món có sẵn trong đơn (tự thêm khi mở bàn, ví dụ khăn lạnh, trà đá) | ＋ | 1 | |
| Đánh dấu món ưu tiên chế biến | ＋ | 1 | |
| Thứ tự món mới nằm đầu hay cuối đơn | ＋ | 1 | |
| Combo cố định | ✓ | 1 | |
| Combo tùy chọn (khách chọn món theo từng nhóm, có giới hạn) | ＋ | 1 | |
| Thuộc tính món (ví dụ cỡ nhỏ, vừa, lớn) | ＋ | 1 | |
| Hàng tính giờ, combo tính giờ | ＋ | 6 | |
| Buffet gọi món | ＋ | 6 | |
| Hết món tạm thời: bật tắt từng món tại thu ngân, tự mở lại mỗi ngày | ＋ | 1 | |
| Cảnh báo hết tồn kho khi gọi món | ＋ | 4 | |

### A3. Cập nhật đơn

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Chuyển bàn | ✓ | 1 | |
| Đổi loại đơn (tại bàn, mang về, giao đi) | ◐ | 1 | Ta đổi giữa tại bàn và mang về; không có loại giao đi riêng |
| Gộp bàn, một đơn nhiều bàn, bỏ bàn gộp nhầm | ✓ | 1 | |
| Ghép đơn, tách đơn | ✓ | 1 | |
| Thanh toán trước một số món | ✓ | 1 | Làm qua tách hóa đơn, có lối tắt riêng |
| Hủy món có lý do; phiếu hủy gửi xuống bếp | ✓ | 1 | |
| Danh mục lý do hủy món tự tạo | ＋ | 1 | |
| Hủy đơn | ✓ | 1 | |
| Trả món cho khách (đánh dấu đã ra món khi không dùng màn hình bếp) | ＋ | 1 | |
| Kiểm đồ (khách trả lại đồ chưa dùng trước khi thanh toán, ví dụ bia, nước ngọt) | ＋ | 1 | |

### A4. Báo bếp

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Nút gửi bếp, đồng bộ sang thiết bị khác | ✓ | 1 | |
| Cảnh báo còn món chưa gửi bếp | ＋ | 1 | |
| Lịch sử gửi bếp, trạng thái in, in lại khi lỗi | ＋ | 1 | |
| Tự gửi bếp khi in tạm tính hoặc khi thanh toán | ＋ | 1 | |
| Nhận thông báo từ bếp: món xong, hết món | ✓ | 2 | |

### A5. Tạm tính và thanh toán

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| In tạm tính | ✓ | 1 | |
| Tạm tính in kèm mã QR chuyển khoản; chọn số liên | ＋ | 1 | |
| In song ngữ | ＋ | 6 | |
| Phục vụ gửi yêu cầu thanh toán, thu ngân nhận thông báo | ＋ | 2 | |
| Chỉnh lại thời điểm thanh toán | ⏭ | sau | Hóa đơn điện tử phải đúng thời điểm lập; cho sửa giờ là kẽ hở thất thoát |
| Giảm giá hóa đơn theo % hoặc số tiền | ✓ | 1 | |
| Thu khác: nhiều khoản (phí dịch vụ, phụ thu), theo % hoặc số tiền, có thuế, tự áp dụng | ＋ | 1 | Mở rộng từ "phí dịch vụ" trong kế hoạch cũ |
| Khuyến mại tự áp dụng; xem, chọn, bỏ khuyến mại | ＋ | 3 | |
| Bốn hình thức khuyến mại: giảm giá đơn; tặng hoặc giảm theo giá trị đơn; mua món tặng món; đồng giá | ＋ | 3 | |
| Mã khuyến mại | ✓ | 3 | |
| Thanh toán bằng điểm | ✓ | 3 | |
| Tiền mặt, chuyển khoản, thẻ, ví; trả kết hợp; tính tiền thừa | ✓ | 1 | |
| Mã QR chuyển khoản đúng số tiền | ✓ | 1 | |
| Tự xác nhận khi tiền về, tự hoàn tất đơn | ◐ | 5 | KiotViet nối thẳng với ngân hàng. Ta dùng dịch vụ trung gian báo biến động số dư, cần internet, phải thử trước khi cam kết |
| Loa đọc số tiền khi tiền về | ◐ | 5 | Đọc qua loa của máy thu ngân, không cần mua loa riêng |
| Mặc định số tiền khách trả và hình thức thanh toán | ＋ | 1 | |
| Thanh toán nhiều loại tiền tệ | ＋ | 6 | |
| Trừ tiền cọc đặt bàn khi thanh toán | ＋ | 3 | |
| Tự phát hành hóa đơn điện tử sau thanh toán | ✓ | 2 | |
| Tự in hóa đơn, số liên, chọn mẫu | ✓ | 1 | |

### A6. Mang về, giao đi, đơn online

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Bán mang về | ✓ | 1 | |
| Giao đi do quán tự giao: người giao, phí giao, thu hộ, đối soát | ✗ | | Bỏ ngày 18/12/2026; phí ship không tính vào đơn (KE-HOACH quyết định 85) |
| Đặt xe qua hãng (Ahamove, Xanh SM): so phí, theo dõi hành trình | ⏭ | sau | Cần hợp đồng tích hợp với từng hãng |
| GrabFood, ShopeeFood: tự nhận đơn, đồng bộ thực đơn | ◐ | 2 | Các sàn chỉ mở kết nối cho công ty phần mềm đối tác. Ta nhập tay nhanh theo bảng giá riêng và đối soát |
| Đơn từ website đặt món riêng | ＋ | 6 | |

### A7. Đặt bàn

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Lịch đặt bàn theo bàn và khung giờ; xem dạng danh sách | ＋ | 3 | |
| Tạo phiếu đặt: khách, giờ đến, số khách, thời lượng, bàn | ✓ | 3 | |
| Chờ xếp bàn, kéo thả để xếp | ＋ | 3 | |
| Đặt cọc; món đặt trước; in phiếu đặt | ＋ | 3 | |
| Nhận bàn rồi mở đơn; hủy và hoàn hoặc giữ cọc | ＋ | 3 | |
| Nhắc khách sắp đến, quá giờ; hiện trên sơ đồ bàn | ✓ | 3 | |

### A8. Trả hàng, ca, thu chi

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Trả hàng theo hóa đơn; hoàn cả khoản thu khác; cộng lại tồn kho | ✓ | 2 | |
| Trả nhanh không cần hóa đơn | ⏭ | sau | Hoàn tiền phải gắn với một hóa đơn gốc để xử lý hóa đơn điện tử và chống thất thoát |
| Mở ca, đóng ca, phiếu bàn giao ca, danh sách ca | ✓ | 1 | |
| Báo cáo cuối ngày, in khổ giấy bếp hoặc A4 | ✓ | 1 | |
| Lập phiếu thu công nợ khách tại thu ngân | ＋ | 3 | |
| Lịch sử đơn đã thanh toán, in lại | ✓ | 1 | |

### A9. Mất mạng và tiện ích

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Bán được khi mất internet | ✓ | 1 | Toàn bộ chức năng chạy qua mạng nội bộ |
| Từng máy bán độc lập khi mất cả mạng nội bộ, đồng bộ sau | ◐ | 1 | Ta không có chế độ này. Cách xử lý: máy chủ chính là máy thu ngân, nên thu ngân vẫn bán được khi wifi hỏng |
| Phím tắt | ✓ | 1 | |
| Tùy chọn hiển thị (xếp món, hiện thành phần combo...) | ＋ | 1 | |
| Màn hình phụ cho khách: hiện đơn, mã QR, ảnh quảng cáo | ✗ | | Bỏ ngày 18/12/2026 (KE-HOACH quyết định 86) |

## B. Màn hình bếp, quầy bar

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Hai cột: chờ chế biến, đã xong chờ mang ra | ＋ | 2 | |
| Ba cách xem: theo thứ tự ưu tiên, gộp theo món, theo bàn | ＋ | 2 | |
| Hoàn thành một suất hoặc tất cả; đánh dấu đã mang ra | ＋ | 2 | |
| Hiện yêu cầu hủy món kèm người hủy | ✓ | 2 | |
| Báo hết món; ngừng nhận gọi thêm một món | ✓ | 2 | |
| Lọc theo khu chế biến, nhóm món, bàn; tìm món | ＋ | 2 | |
| Chuông báo có món mới | ＋ | 2 | |
| Ẩn một số món khỏi màn hình bếp | ＋ | 2 | |

## C. Ứng dụng di động

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Ứng dụng nhân viên: gọi món, gửi bếp, chuyển, gộp, tách, tạm tính, yêu cầu thanh toán | ◐ | 7 | Ứng dụng Flutter cho điện thoại và tablet, cài trực tiếp lên máy của quán; trước GĐ7 thu ngân làm thay |
| Ứng dụng cho máy bán hàng Android | ◐ | 1 | Trang web mở trên tablet |
| Ứng dụng quản lý: doanh thu tức thời, số bàn đang dùng, biểu đồ, báo cáo hủy món | ◐ | 1 | Trang Tổng quan, xem trong quán từ GĐ 1, xem từ xa ở GĐ 5 |
| Thông báo đẩy cho chủ quán (hủy hóa đơn, trả hàng, tồn kho thấp...) | ◐ | 5 | Gửi qua Zalo, Telegram hoặc email |
| In từ điện thoại qua Bluetooth | ⏭ | sau | Không cần, máy chủ lo việc in |

## D. Khách tự gọi món

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Mã QR theo từng bàn; khách xem thực đơn và gọi món | ✓ | 5 | Cần mở truy cập từ internet vào máy chủ tại quán |
| Giới hạn theo vị trí; ẩn hiện món riêng cho thực đơn QR | ＋ | 5 | |
| Trả trước bằng QR hoặc trả sau; tự xác nhận và báo bếp | ＋ | 5 | Mặc định món chờ phục vụ xác nhận tại bàn rồi mới báo bếp (KE-HOACH quyết định 15); tắt được để báo bếp ngay |
| Khách xem trạng thái món; nút gọi nhân viên | ＋ | 5 | |
| Thực đơn nhiều ngôn ngữ | ＋ | 6 | |
| Thực đơn qua Zalo Mini App | ⏭ | sau | Phải đăng ký và được Zalo duyệt một Mini App riêng. Trang web qua mã QR thay thế được |

## E. In ấn

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Mẫu in: tạm tính, bếp, hóa đơn, trả hàng, thu chi, bàn giao ca | ✓ | 1, 2 | |
| Khổ giấy 80mm, 58mm, A4 | ＋ | 1 | Kế hoạch cũ chỉ có 80mm |
| Trình sửa mẫu in tự do | ◐ | 1 | Ta cho bật tắt từng dòng, đổi logo, lời chào, cỡ chữ. Sửa tự do làm sau nếu cần |
| Máy in theo nhóm món hoặc theo khu chế biến | ✓ | 1 | |
| Số bản in; in riêng từng món một phiếu; tách món combo về đúng máy in | ＋ | 1 | |
| Phiếu hủy món, phiếu chuyển bàn | ✓ | 1 | |
| Báo lỗi máy in (kẹt giấy, mất kết nối), in lại | ＋ | 1 | |
| In từ điện thoại cần máy tính hoặc máy bán hàng làm trung gian | ✓ | 1, 8 | Bản đặt tại quán: mọi thiết bị gửi lệnh, máy chủ in. Bản VPS: Trạm in Windows hoặc máy in nối thẳng internet (KE-HOACH quyết định 115, 116) |
| In tem dán ly | ✗ | | Bỏ ngày 18/12/2026 (KE-HOACH quyết định 86) |
| Mở két tiền khi thanh toán | ＋ | 1 | |

## F. Thực đơn và kho

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Loại món: thường, chế biến, topping, combo cố định | ✓ | 1 | |
| Loại món: combo tùy chọn | ＋ | 1 | |
| Loại món: món sản xuất (bán thành phẩm nấu sẵn), phiếu sản xuất | ＋ | 4 | |
| Loại món: dịch vụ tính giờ, combo tính giờ, buffet | ＋ | 6 | |
| Nhóm món nhiều cấp, nhãn món, ảnh, mô tả | ＋ | 1 | |
| Thuộc tính món | ＋ | 1 | |
| Đơn vị tính quy đổi | ✓ | 4 | |
| Nhóm ghi chú gán cho món | ✓ | 1 | |
| Thực đơn nhiều ngôn ngữ | ＋ | 6 | |
| Định lượng nguyên liệu, giá vốn tính từ thành phần | ✓ | 4 | |
| Công thức hai cấp (món chế biến làm thành phần của món khác) | ＋ | 4 | |
| Nguyên liệu, công cụ dụng cụ, định mức tồn nhỏ nhất và lớn nhất | ＋ | 4 | |
| Giá vốn trung bình hoặc cố định | ＋ | 4 | |
| Bảng giá theo thời gian hiệu lực và khung giờ | ✓ | 2 | |
| Phạm vi bảng giá: khu vực bàn, kênh bán, nhóm khách, nhân viên | ＋ | 2 | |
| Nhập giá theo công thức; so sánh các bảng giá | ＋ | 2 | |
| Kiểm kho, xuất hủy | ✓ | 4 | |
| Xuất dùng nội bộ | ＋ | 4 | |
| Chuyển hàng giữa chi nhánh | ＋ | 6 | Đi cùng chức năng nhiều chi nhánh |
| Nhập thực đơn từ Excel | ✓ | 1 | |
| Xuất thực đơn ra Excel; thao tác hàng loạt | ＋ | 1 | |
| In tem mã vạch | ＋ | 6 | |
| Ngừng bán, mở bán món; món đã xóa vẫn giữ trong lịch sử | ✓ | 1 | |

## G. Giao dịch

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Danh sách hóa đơn, bộ lọc, in, xuất Excel | ✓ | 1 | |
| Sửa hóa đơn đã thanh toán (thời gian, người nhận), sao chép, hủy | ◐ | 2 | Sau thanh toán chỉ sửa được ghi chú và nhân viên phụ trách. Hủy phải qua chứng từ |
| Nhập hàng, công nợ nhà cung cấp | ✓ | 4 | |
| Trả hàng nhập; chi phí nhập hàng phân bổ vào giá vốn | ＋ | 4 | |
| Đồng bộ hóa đơn đầu vào từ cơ quan thuế | ⏭ | sau | Cần kết nối cổng thuế. Ta nhập phiếu nhập bằng tay hoặc từ Excel |
| Khóa sổ (chặn sửa giao dịch trước một ngày) | ＋ | 4 | |

## H. Đối tác

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Khách hàng: hồ sơ, nhóm, lịch sử mua | ✓ | 3 | Tên và số điện thoại có từ GĐ 1 |
| Bộ lọc khách (sinh nhật, lần mua cuối, tổng mua, nợ, điểm); nhập, xuất Excel | ＋ | 3 | |
| Thông tin xuất hóa đơn của khách | ✓ | 1 | |
| Tra cứu mã số thuế tự điền tên, địa chỉ | ＋ | 2 | Cần internet |
| Công nợ khách: ghi nợ, thu nợ, điều chỉnh | ＋ | 3 | |
| Lịch sử điểm, điều chỉnh điểm | ✓ | 3 | |
| Nhóm khách tự động theo điều kiện | ＋ | 3 | |
| Nhà cung cấp: hồ sơ, công nợ, lịch sử nhập | ✓ | 4 | |
| Đối tác giao hàng | ✗ | | Bỏ ngày 18/12/2026 (KE-HOACH quyết định 85) |

## I. Khuyến mại và chăm sóc khách

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Điều kiện khuyến mại: thời gian, khung giờ, thứ, sinh nhật khách, món, nhóm khách | ＋ | 3 | |
| Giới hạn: ngân sách tối đa, số lần mỗi khách; cho phép gộp chương trình | ＋ | 3 | |
| Phát hành mã khuyến mại hàng loạt, theo dõi trạng thái từng mã | ＋ | 3 | |
| Tích điểm: tỷ lệ quy đổi, điều kiện dùng điểm, phạm vi áp dụng | ✓ | 3 | |
| Tin Zalo tự gửi theo sự kiện (thanh toán, đặt bàn, nhận bàn...) | ＋ | 5 | Cần tài khoản Zalo chính thức của quán |
| Tin nhắn SMS, email cho khách | ＋ | 5 | Cần đăng ký với nhà cung cấp tin nhắn |

## J. Nhân viên

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Danh sách nhân viên, chức danh, gắn tài khoản | ＋ | 5 | Tài khoản đăng nhập có từ GĐ 0 |
| Ca làm việc, lịch làm việc lặp hàng tuần | ＋ | 5 | |
| Chấm công bằng tay; chấm bằng mã QR tại quán | ＋ | 5 | |
| Chấm công bằng máy vân tay | ⏭ | sau | Mỗi hãng máy một cách kết nối riêng. Làm khi quán có máy cụ thể |
| Đi muộn, về sớm, làm thêm giờ, phạt vi phạm | ＋ | 5 | |
| Lương theo ca, giờ, ngày hoặc cố định; phụ cấp, giảm trừ, thưởng doanh thu | ＋ | 5 | |
| Bảng lương, ứng lương, trả lương tạo phiếu chi | ＋ | 5 | |
| Hoa hồng theo món hoặc nhóm món | ＋ | 5 | |
| Bảo hiểm, thuế thu nhập cá nhân | ⏭ | sau | Việc của kế toán |

## K. Sổ quỹ

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Phiếu thu, phiếu chi, loại thu chi | ✓ | 1, 4 | Thu chi trong ca có từ GĐ 1 |
| Quỹ tiền mặt, ngân hàng, ví; danh sách tài khoản ngân hàng | ＋ | 4 | |
| Chuyển tiền giữa các quỹ | ＋ | 4 | |
| Đánh dấu khoản thu chi có tính vào kết quả kinh doanh hay không | ＋ | 4 | |

## L. Báo cáo

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Cuối ngày: tổng hợp, thu chi, hàng hóa | ✓ | 1 | |
| Cuối ngày: theo phòng bàn, theo kênh bán và khuyến mại | ＋ | 2, 3 | |
| Bán hàng: theo thời gian, lợi nhuận, giảm giá, trả hàng, nhân viên | ✓ | 2, 4 | |
| Hàng hóa: bán hàng, lợi nhuận, xuất nhập tồn, xuất hủy | ✓ | 4 | |
| Khách hàng, nhà cung cấp, nhân viên, kênh bán, tài chính | ✓ | 2 đến 5 | |
| Trang Tổng quan: doanh thu trong ngày, tỷ lệ bàn đang dùng, món bán chạy, hủy món theo lý do | ＋ | 1 | |
| Phân tích hiệu quả thực đơn | ＋ | 4 | |
| Phân nhóm khách theo hành vi | ＋ | 3 | |
| Định giá cửa hàng | ⏭ | sau | Không phục vụ vận hành |
| Khung giờ tính doanh thu cho quán bán qua đêm | ✓ | 1 | |

## M. Thiết lập

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Người dùng, vai trò tự tạo, phân quyền theo từng chức năng | ✓ | 0 | |
| Sao chép vai trò; giới hạn giờ được đăng nhập | ＋ | 1 | |
| Chỉ xem giao dịch và báo cáo của chính mình | ✓ | 1 | |
| Lịch sử thao tác, lọc và xuất file | ✓ | 0 | |
| Thông tin cửa hàng, logo trên hóa đơn | ✓ | 1 | |
| Thuế: phương pháp trực tiếp hoặc khấu trừ; thuế suất theo từng món | ＋ | 1 | Thuế suất chung có ngày tự đổi; bảng thuế theo mức trên màn thanh toán và hóa đơn (KE-HOACH quyết định 14) |
| Cho phép bán khi hết tồn kho; cho phép đổi thời gian giao dịch | ＋ | 4 | Chỉ cho đổi thời gian với phiếu kho, không cho hóa đơn bán |
| Quản lý chi nhánh | ＋ | 6 | Dữ liệu đã chừa sẵn mã chi nhánh |
| Đặt lịch xóa dữ liệu giao dịch | ⏭ | sau | Trái nguyên tắc không xóa dữ liệu. Ta lưu trữ dữ liệu cũ thay vì xóa |

## N. Tích hợp

| Chức năng KiotViet | Ta | GĐ | Ghi chú |
|---|:-:|:-:|---|
| Hóa đơn điện tử: phát hành tự động, phát hành lại hàng loạt | ✓ | 2 | |
| Hóa đơn điện tử: chọn trong 5 nhà cung cấp | ◐ | 2 | Ta nối một nhà cung cấp mà quán đang dùng, lớp kết nối tách riêng để đổi được |
| Khách tự nhập thông tin xuất hóa đơn qua mã QR | ＋ | 5 | Cần mở truy cập từ internet |
| Chữ ký số, tờ khai thuế, sổ kế toán | ⏭ | sau | Dùng dịch vụ của nhà cung cấp hóa đơn hoặc kế toán |
| Máy cà thẻ, chạm thẻ trên điện thoại | ◐ | 1 | Ghi nhận hình thức "thẻ" bằng tay, không nối máy |
| Máy in, két tiền, máy quét mã vạch; màn hình phụ | ◐ | 1 | Màn hình phụ bỏ ngày 18/12/2026 (KE-HOACH quyết định 86) |
| Trợ lý hỏi số liệu bằng tiếng Việt | ＋ | 6 | Cần internet và có phí theo lượng dùng |
| Vay vốn trong ứng dụng | ⏭ | sau | Không liên quan |
| Cổng kết nối cho phần mềm khác | ⏭ | sau | Chưa có nhu cầu |

---

## Những chỗ KiotViet làm được mà ta không làm được như họ

Nói rõ để bạn cân nhắc, vì đây là giới hạn của việc tự xây phần mềm cho một quán:

1. **Tự nhận đơn GrabFood, ShopeeFood.** Các sàn chỉ cấp kết nối cho công ty phần mềm là đối tác. Quán vẫn nhận đơn trên máy của sàn, rồi nhập vào PosCRM.
2. **Ngân hàng tự báo tiền về.** KiotViet ký trực tiếp với 9 ngân hàng và ví. Ta phải đi qua một dịch vụ trung gian, có phí và cần thử.
3. **Ứng dụng cài từ App Store, Google Play.** Phần quản lý, thu ngân, bếp là trang web cho máy tính và tablet, không có giao diện điện thoại. Phục vụ có ứng dụng Flutter riêng ở GĐ7, cài trực tiếp lên máy của quán; đưa lên kho ứng dụng hay không quyết định khi làm GĐ7.
4. **Từng máy bán độc lập khi mất mạng nội bộ.** Ta phụ thuộc vào máy chủ tại quán.
5. **Đội hỗ trợ và thiết bị đồng bộ.** KiotViet bán kèm máy in, loa, màn hình đã cài sẵn. Ta phải tự thử từng thiết bị.

## Nguồn chính

- Trung tâm hướng dẫn KiotViet, nhánh nhà hàng: https://www.kiotviet.vn/huong-dan-su-dung-kiotviet/
- Gọi món: https://www.kiotviet.vn/huong-dan-su-dung-kiotviet/fnb-goi-mon/goi-mon/
- Cập nhật đơn (chuyển, gộp, tách): https://www.kiotviet.vn/huong-dan-su-dung-kiotviet/fnb-cap-nhat-don/cap-nhat-don/
- Màn hình bếp: https://www.kiotviet.vn/huong-dan-su-dung-kiotviet/fnb-che-bien/man-hinh-bep/
- Thanh toán: https://www.kiotviet.vn/huong-dan-su-dung-kiotviet/fnb-thanh-toan/thanh-toan/
- Đặt bàn: https://www.kiotviet.vn/huong-dan-su-dung-kiotviet/fnb-nhan-dat-ban/nhan-dat-ban/
- Gọi món qua mã QR: https://www.kiotviet.vn/huong-dan-su-dung-kiotviet/fnb-thuc-don-dien-tu/goi-mon-qua-ma-qr/
- Thiết lập cửa hàng: https://www.kiotviet.vn/huong-dan-su-dung-kiotviet/fnb-thiet-lap/thiet-lap-cua-hang/
- Quản lý món: https://www.kiotviet.vn/huong-dan-su-dung-kiotviet/fnb-hang-hoa/quan-ly-mon-trong-thuc-don/
- Khuyến mại: https://www.kiotviet.vn/huong-dan-su-dung-kiotviet/fnb-khuyen-mai/khuyen-mai/
- Hóa đơn điện tử: https://www.kiotviet.vn/huong-dan-su-dung-kiotviet/fnb-hoa-don-dien-tu/phat-hanh-hoa-don-dien-tu-tren-kiotviet/
- Kết nối GrabFood: https://www.kiotviet.vn/huong-dan-su-dung-kiotviet/fnb-foodapp/ket-noi-grabfood/
- Bảng giá dịch vụ: https://www.kiotviet.vn/phi-dich-vu
- Nghị định 254/2026/NĐ-CP (bản đã ký): https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/7/254-ndcp.signed.pdf
