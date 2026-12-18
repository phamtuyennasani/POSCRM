# Giai đoạn 3: Khách hàng (CRM)

**19/12/2026** · Đã hoàn thành 37/37 mục lập trình và 13/13 mục kiểm thử tự động. Chờ quy tắc thực tế của quán, 4 mục kiểm thử trên thiết bị và 4 mục nghiệm thu. Giai đoạn 2 còn các mục cần thử tại quán và nghiệm thu trước khi vận hành chính thức.

[Xem hướng dẫn vận hành](../VAN-HANH.md#16-khách-hàng-ưu-đãi-và-đặt-bàn) · [Thiết kế tham chiếu trong Figma](https://www.figma.com/design/fOf6eJVZVWxO1b30PQvDJk)

Tham chiếu: [KE-HOACH.md](../KE-HOACH.md) mục 8, 12; [DOI-CHIEU-KIOTVIET.md](../DOI-CHIEU-KIOTVIET.md) nhóm A7, H, I.

## Kết quả cần đạt

Quán nhận diện và giữ chân khách quen: hồ sơ khách, tích điểm, hạng thành viên, khuyến mại, mã giảm giá, thẻ trả trước, công nợ, đặt bàn có cọc.

## Cần từ bạn

- [ ] C3.1 Quy tắc tích điểm: bao nhiêu tiền một điểm, điểm đổi được gì
- [ ] C3.2 Các hạng thành viên, điều kiện lên hạng, ưu đãi từng hạng
- [ ] C3.3 Các chương trình khuyến mại quán hay chạy
- [ ] C3.4 Quán có cho khách ghi nợ không, hạn mức bao nhiêu
- [ ] C3.5 File danh sách khách hiện có (nếu có)

Khi chưa chốt các quy tắc, phần mềm để tắt tích điểm và ghi nợ. Các giá trị điền sẵn dùng để thử trên dữ liệu mẫu. Chưa nhập khách thật hoặc chạy chương trình thật.

## Công việc

### 3.1 Hồ sơ khách

- [x] 3.1.1 Mở rộng `customers`: ngày sinh, giới tính, email, địa chỉ, ghi chú, thông tin xuất hóa đơn; migration `customer_tiers`, nhóm khách (19/12/2026)
- [x] 3.1.2 Danh sách khách: tìm, lọc theo sinh nhật, lần mua cuối, tổng mua, nợ, điểm, nhóm (19/12/2026)
- [x] 3.1.3 Trang chi tiết khách: lịch sử ăn uống, món hay gọi, điểm, công nợ (19/12/2026)
- [x] 3.1.4 Nhóm khách tự tạo và nhóm tự động theo điều kiện; thêm nhóm khách vào phạm vi bảng giá (phần để lại từ 2.6.2, quyết định 76) (19/12/2026)
- [x] 3.1.5 Nhập, xuất Excel; phát hiện trùng số điện thoại (19/12/2026)
- [x] 3.1.6 Thu ngân thấy hạng, điểm, ghi chú của khách khi gắn vào đơn (19/12/2026)

### 3.2 Tích điểm và hạng

- [x] 3.2.1 Migration `point_transactions`; điểm là sổ ghi biến động (19/12/2026)
- [x] 3.2.2 Cài đặt: tỷ lệ quy đổi, có tích cho đơn giảm giá không, điều kiện dùng điểm (19/12/2026)
- [x] 3.2.3 Tự cộng điểm khi đơn trả đủ; tự trừ khi hoàn tiền (19/12/2026)
- [x] 3.2.4 Thanh toán bằng điểm tại thu ngân (19/12/2026)
- [x] 3.2.5 Điều chỉnh điểm bằng tay: cần quyền, có lý do, ghi nhật ký (19/12/2026)
- [x] 3.2.6 Hạng thành viên: tự lên hạng theo chi tiêu; ưu đãi theo hạng (19/12/2026)

### 3.3 Khuyến mại

- [x] 3.3.1 Migration: `promotions`, `promotion_rules`, `promotion_codes` (19/12/2026)
- [x] 3.3.2 Bốn hình thức: giảm giá đơn; tặng hoặc giảm theo giá trị đơn; mua món tặng hoặc giảm món; đồng giá (19/12/2026)
- [x] 3.3.3 Điều kiện: thời gian hiệu lực, thứ, khung giờ, sinh nhật khách, món, nhóm món, nhóm khách, hạng (19/12/2026)
- [x] 3.3.4 Giới hạn: ngân sách tối đa, số lần mỗi khách; cho phép hoặc không cho phép gộp chương trình (19/12/2026)
- [x] 3.3.5 Bộ tính khuyến mại là hàm thuần, nối vào hàm tính tiền; chụp lại khuyến mại đã áp vào đơn (19/12/2026)
- [x] 3.3.6 Thu ngân: tự áp dụng, xem các khuyến mại khớp, chọn, đổi món tặng, bỏ (19/12/2026)
- [x] 3.3.7 Mã khuyến mại: tạo theo cú pháp, tạo tay, nhập hàng loạt; trạng thái từng mã; nhập mã tại thu ngân (19/12/2026)
- [x] 3.3.8 Tách, ghép đơn có khuyến mại: tính lại khuyến mại sau thao tác (19/12/2026)
- [x] 3.3.9 Hoàn tiền đơn có khuyến mại: hoàn theo số tiền thực trả của từng món (19/12/2026)
- [x] 3.3.10 Trang quản lý khuyến mại: danh sách, sao chép, xem các hóa đơn đã áp dụng (19/12/2026)

### 3.4 Công nợ và thẻ trả trước

- [x] 3.4.1 Migration `customer_debts`; ghi nợ ngay tại màn thanh toán, có hạn mức (19/12/2026)
- [x] 3.4.2 Thu nợ tại thu ngân (phiếu thu), điều chỉnh nợ có lý do (19/12/2026)
- [x] 3.4.3 Migration: `prepaid_cards`, `prepaid_transactions`; bán thẻ, nạp tiền, thanh toán bằng thẻ, xem số dư (19/12/2026)
- [x] 3.4.4 Tiền bán thẻ và tiền dùng thẻ lên báo cáo đúng chỗ, không tính doanh thu hai lần (19/12/2026)

### 3.5 Đặt bàn

- [x] 3.5.1 Migration: `reservations`, `reservation_deposits`, `reservation_items` (19/12/2026)
- [x] 3.5.2 Lịch đặt bàn theo bàn và khung giờ (ngày, tuần); xem dạng danh sách (19/12/2026)
- [x] 3.5.3 Tạo phiếu đặt: khách, giờ đến, số khách, thời lượng, bàn; để trống bàn thì vào "chờ xếp bàn" (19/12/2026)
- [x] 3.5.4 Kéo thả phiếu để xếp bàn, đổi giờ (19/12/2026)
- [x] 3.5.5 Đặt cọc tiền mặt hoặc chuyển khoản; món đặt trước; in phiếu đặt (19/12/2026)
- [x] 3.5.6 Nhận bàn: mở đơn kèm món đặt trước; trừ cọc khi thanh toán (19/12/2026)
- [x] 3.5.7 Hủy đặt: hoàn cọc hoặc giữ một phần làm doanh thu (19/12/2026)
- [x] 3.5.8 Nhắc khách sắp đến và quá giờ; bàn có lượt đặt hiện trên sơ đồ thu ngân (19/12/2026)
- 3.5.9 (chuyển sang GĐ7 ngày 14/12/2026, KE-HOACH quyết định 18; ở GĐ3 thu ngân nhận bàn đặt trước) Nhận bàn đặt trước trên điện thoại và tablet phục vụ: xem khách, giờ, tiền cọc, ghi chú, món đặt trước; khách tới thì nhận bàn, món đặt trước vào đơn ở trạng thái nháp để hỏi lại khách trước khi gửi bếp

### 3.6 Báo cáo khách hàng

- [x] 3.6.1 Bán hàng theo khách, công nợ, điểm (19/12/2026)
- [x] 3.6.2 Khách quay lại, khách lâu chưa đến, chi tiêu trung bình; phân nhóm theo hành vi (19/12/2026)
- [x] 3.6.3 Hiệu quả từng chương trình khuyến mại: số lần dùng, tiền giảm, doanh thu kéo theo (19/12/2026)

## Kiểm thử

### Tự động

- [x] T3.1 Điểm: cộng đúng theo tỷ lệ; hoàn đơn thì trừ lại đúng; số dư luôn bằng tổng sổ (19/12/2026)
- [x] T3.2 Thanh toán bằng điểm không vượt số dư; hai máy dùng điểm cùng lúc không âm điểm (19/12/2026)
- [x] T3.3 Lên hạng đúng ngưỡng; ưu đãi hạng áp đúng (19/12/2026)
- [x] T3.4 Mỗi hình thức khuyến mại tính đúng với ít nhất 5 tình huống (19/12/2026)
- [x] T3.5 Hai khuyến mại cùng khớp: không gộp khi cài đặt cấm gộp (19/12/2026)
- [x] T3.6 Ngân sách khuyến mại chạm trần thì ngừng áp; mỗi khách không quá số lần cho phép (19/12/2026)
- [x] T3.7 Mã khuyến mại: dùng một lần, hết hạn, sai điều kiện đều bị từ chối đúng lý do (19/12/2026)
- [x] T3.8 Tách đơn có khuyến mại: tổng tiền sau tách tính lại đúng theo quy tắc (19/12/2026)
- [x] T3.9 Hoàn tiền đơn có khuyến mại: không hoàn nhiều hơn số đã trả (19/12/2026)
- [x] T3.10 Ghi nợ vượt hạn mức bị từ chối; thu nợ giảm đúng số dư (19/12/2026)
- [x] T3.11 Thẻ trả trước: số dư bằng tổng sổ; doanh thu không bị tính hai lần (19/12/2026)
- [x] T3.12 Đặt bàn: không xếp hai lượt trùng giờ trên một bàn; trừ cọc đúng; hủy hoàn cọc đúng (19/12/2026)
- [x] T3.13 Luồng: khách đặt bàn có cọc, đến nhận bàn, ăn, dùng mã giảm giá và điểm, thanh toán (19/12/2026)

### Dữ liệu để đối chiếu khi chạy thử

- [Kiểm thử quy tắc](../../tests/unit/crm.test.ts) bao gồm bốn hình thức, gộp ưu đãi, giới hạn và điều kiện thời gian.
- [Kiểm thử MySQL](../../tests/db/crm.test.ts) có giao dịch đồng thời, giữ mã, hoàn tiền, trả cọc, sổ điểm, thẻ và công nợ. Ở T3.13, đơn 100.000đ giảm 10% còn 90.000đ. Cọc 20.000đ và 10 điểm trị giá 10.000đ, khách trả nốt 60.000đ.
- [Kiểm thử trình duyệt](../../tests/e2e/crm.spec.ts) đi từ hồ sơ khách, tạo mã, mở phiếu đặt đến thanh toán và xem lại lịch sử. Số còn phải trả sau cọc phải khớp trước và sau khi bấm trừ cọc.

### Thủ công trên thiết bị thật

- [ ] M3.1 Gắn khách vào đơn trong 5 giây bằng số điện thoại
- [ ] M3.2 Nhập danh sách khách hiện có của quán
- [ ] M3.3 Chạy thử một chương trình khuyến mại thật trong một buổi
- [ ] M3.4 Lễ tân nhận 10 lượt đặt bàn liên tiếp trên lịch

## Nghiệm thu với bạn

- [ ] N3.1 Quy tắc điểm và hạng chạy đúng như bạn đặt ra
- [ ] N3.2 Khuyến mại của quán tạo được và tự áp đúng
- [ ] N3.3 Đặt bàn và đặt cọc dùng được trong thực tế
- [ ] N3.4 Báo cáo khách hàng cho bạn biết ai là khách quen, ai lâu chưa đến
