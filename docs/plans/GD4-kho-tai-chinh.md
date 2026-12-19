# Giai đoạn 4: Kho và tài chính

**19/12/2026 · Hoàn thành 37/37 mục lập trình và 15/15 mục kiểm thử tự động trên dữ liệu thử.** Chờ C4.1–C4.5, M4.1–M4.4 và N4.1–N4.4 tại quán. Giữ điều kiện nghiệm thu Giai đoạn 2 trước khi đưa vào vận hành.

[Hướng dẫn kho và tài chính](../VAN-HANH.md#17-kho-và-tài-chính) · [Kiểm thử nghiệp vụ](../../tests/db/inventory.test.ts) · [Kiểm thử trên Chrome](../../tests/e2e/inventory.spec.ts)

Trừ kho mặc định tắt. Quỹ ghi tự động từ thời điểm cấu hình. Phần chi lương đã có phiếu chi và hàm ghi sổ theo mã thanh toán. Bảng lương và chấm công thuộc 5.2. Không có số dư, công nợ hoặc định lượng mẫu nào được nhập vào dữ liệu của quán.

Tham chiếu: [KE-HOACH.md](../KE-HOACH.md) mục 4 (nguyên tắc 5), 8, 12; [DOI-CHIEU-KIOTVIET.md](../DOI-CHIEU-KIOTVIET.md) nhóm F, G, K, L.

## Kết quả cần đạt

Quán biết giá vốn và lãi thật: bán món tự trừ nguyên liệu, có nhập hàng, kiểm kho, công nợ nhà cung cấp, sổ quỹ, báo cáo lãi lỗ.

## Cần từ bạn

- [ ] C4.1 Danh sách nguyên liệu, đơn vị mua và đơn vị dùng
- [ ] C4.2 Định lượng của các món bán chạy (làm trước 20 món, bổ sung dần)
- [ ] C4.3 Danh sách nhà cung cấp và công nợ hiện tại
- [ ] C4.4 Tồn kho đầu kỳ (kiểm kê một lần trước khi bật)
- [ ] C4.5 Các tài khoản ngân hàng, ví của quán và số dư đầu kỳ

## Công việc

### 4.1 Nguyên liệu và định lượng

- [x] 4.1.1 Migration: `ingredients`, `unit_conversions`, `recipes` (19/12/2026)
- [x] 4.1.2 Nguyên liệu và công cụ dụng cụ: nhóm, đơn vị, quy đổi (thùng sang chai, kg sang g), tồn nhỏ nhất và lớn nhất (19/12/2026)
- [x] 4.1.3 Định lượng món: nguyên liệu và số lượng; theo từng cỡ món; topping (19/12/2026)
- [x] 4.1.4 Công thức hai cấp: bán thành phẩm làm thành phần của món (19/12/2026)
- [x] 4.1.5 Giá vốn món tính từ thành phần; cài đặt giá vốn trung bình hoặc cố định (19/12/2026)
- [x] 4.1.6 Nhập định lượng từ Excel (19/12/2026)

### 4.2 Sổ kho và trừ kho khi bán

- [x] 4.2.1 Migration `stock_movements`; tồn kho là tổng của sổ, không sửa trực tiếp (19/12/2026)
- [x] 4.2.2 Đơn trả đủ thì trừ nguyên liệu theo định lượng: món thường, combo, món theo cân, topping (19/12/2026)
- [x] 4.2.3 Hoàn tiền và kiểm đồ: cộng lại kho theo lựa chọn (19/12/2026)
- [x] 4.2.4 Hủy món đã chế biến: ghi nhận hao hụt (19/12/2026)
- [x] 4.2.5 Trừ kho chạy qua hàng đợi, không làm chậm thanh toán; chạy lại không trừ hai lần (19/12/2026)
- [x] 4.2.6 Thẻ kho từng nguyên liệu: mọi biến động có chứng từ gốc (19/12/2026)

### 4.3 Nhập hàng và nhà cung cấp

- [x] 4.3.1 Migration: `suppliers`, `purchase_orders`, `purchase_order_items`, `purchase_returns`, `purchase_costs` (19/12/2026)
- [x] 4.3.2 Nhà cung cấp: hồ sơ, công nợ, lịch sử nhập (19/12/2026)
- [x] 4.3.3 Phiếu nhập: phiếu tạm và hoàn thành; giảm giá; trả tiền ngay hoặc ghi nợ; nhập từ Excel (19/12/2026)
- [x] 4.3.4 Chi phí nhập hàng (vận chuyển, bốc xếp) phân bổ vào giá vốn (19/12/2026)
- [x] 4.3.5 Trả hàng nhập theo phiếu nhập (19/12/2026)
- [x] 4.3.6 Trả nợ nhà cung cấp tạo phiếu chi (19/12/2026)

### 4.4 Nghiệp vụ kho khác

- [x] 4.4.1 Migration: `stock_counts`, `stock_count_items`, `internal_issues`, `production_orders`, `production_order_items` (19/12/2026)
- [x] 4.4.2 Kiểm kho: lưu tạm, cân bằng kho, chênh lệch và giá trị chênh lệch (19/12/2026)
- [x] 4.4.3 Xuất hủy có lý do; xuất dùng nội bộ có loại xuất (19/12/2026)
- [x] 4.4.4 Phiếu sản xuất bán thành phẩm: trừ nguyên liệu, cộng thành phẩm (19/12/2026)
- [x] 4.4.5 Cảnh báo sắp hết; cảnh báo hết tồn khi gọi món; cài đặt cho phép bán khi hết tồn (19/12/2026)
- [x] 4.4.6 Gợi ý danh sách nhập hàng mỗi ngày từ định lượng, tồn kho và mức bán gần đây (19/12/2026)
- [x] 4.4.7 Cho phép ghi lùi ngày với chứng từ kho (nhập, hủy, kiểm kho) theo quyền; không áp dụng cho hóa đơn bán (19/12/2026)

### 4.5 Sổ quỹ

- [x] 4.5.1 Migration: `cash_accounts`, `cash_transfers`; mở rộng `cash_transactions` (19/12/2026)
- [x] 4.5.2 Quỹ tiền mặt, ngân hàng, ví; số dư đầu kỳ (19/12/2026)
- [x] 4.5.3 Phiếu thu, phiếu chi ngoài bán hàng; loại thu chi; đánh dấu có tính vào kết quả kinh doanh hay không (19/12/2026)
- [x] 4.5.4 Chuyển tiền giữa các quỹ (19/12/2026)
- [x] 4.5.5 Tiền bán hàng, tiền nhập hàng, lương tự vào đúng quỹ (19/12/2026)
- [x] 4.5.6 Migration `period_locks`; khóa sổ: chặn sửa chứng từ kho và quỹ trước ngày khóa (19/12/2026)

### 4.6 Báo cáo

- [x] 4.6.1 Xuất nhập tồn tổng hợp và chi tiết; xuất hủy; giá trị tồn kho (19/12/2026)
- [x] 4.6.2 Lợi nhuận theo món, theo nhóm, theo kỳ (19/12/2026)
- [x] 4.6.3 Hiệu quả thực đơn: bán chạy và lãi cao, bán chạy mà lãi thấp, bán chậm (19/12/2026)
- [x] 4.6.4 Lãi theo kênh sau khi trừ chiết khấu app và giá vốn (19/12/2026)
- [x] 4.6.5 Công nợ nhà cung cấp; nhập hàng theo nhà cung cấp (19/12/2026)
- [x] 4.6.6 Báo cáo tài chính theo tháng, quý, năm: doanh thu, giá vốn, chi phí, lợi nhuận (19/12/2026)

## Kiểm thử

### Tự động

- [x] T4.1 Quy đổi đơn vị: nhập 2 thùng 24 chai, dùng 5 chai, tồn 43 chai (19/12/2026)
- [x] T4.2 Bán một món có định lượng: kho trừ đúng từng nguyên liệu (19/12/2026)
- [x] T4.3 Combo và món có topping, có cỡ: trừ đúng theo thành phần (19/12/2026)
- [x] T4.4 Món theo cân 1,35 kg: trừ đúng 1,35 kg (19/12/2026)
- [x] T4.5 Công thức hai cấp: bán món trừ bán thành phẩm, sản xuất bán thành phẩm trừ nguyên liệu (19/12/2026)
- [x] T4.6 Chạy lại việc trừ kho của cùng một đơn không trừ lần hai (19/12/2026)
- [x] T4.7 Hoàn tiền có chọn cộng lại kho: tồn trở về đúng (19/12/2026)
- [x] T4.8 Giá vốn trung bình tính lại đúng sau mỗi lần nhập khác giá (19/12/2026)
- [x] T4.9 Chi phí nhập hàng phân bổ đúng vào giá vốn từng dòng (19/12/2026)
- [x] T4.10 Kiểm kho cân bằng: tồn sau cân bằng đúng số đếm, sổ có dòng chênh lệch (19/12/2026)
- [x] T4.11 Tồn kho bất kỳ lúc nào bằng tổng sổ kho (19/12/2026)
- [x] T4.12 Công nợ nhà cung cấp = nhập − trả hàng − đã trả (19/12/2026)
- [x] T4.13 Số dư từng quỹ bằng tổng phiếu; chuyển quỹ không làm đổi tổng quỹ (19/12/2026)
- [x] T4.14 Khóa sổ: sửa chứng từ trước ngày khóa bị từ chối (19/12/2026)
- [x] T4.15 Báo cáo lãi lỗ khớp: doanh thu − giá vốn − chi phí; khớp với sổ quỹ ở phần tiền (19/12/2026)

### Thủ công trên thiết bị thật

- [ ] M4.1 Nhập tồn đầu kỳ thật và định lượng 20 món bán chạy
- [ ] M4.2 Nhập một phiếu mua hàng thật từ hóa đơn giấy của nhà cung cấp
- [ ] M4.3 Sau một tuần bán: kiểm kê thật và so với tồn trên phần mềm
- [ ] M4.4 Thanh toán giờ cao điểm không chậm đi sau khi bật trừ kho

## Nghiệm thu với bạn

- [ ] N4.1 Chênh lệch tồn kho sau một tuần nằm trong mức bạn chấp nhận
- [ ] N4.2 Bạn xem được món nào lãi nhiều, món nào lãi ít
- [ ] N4.3 Báo cáo lãi lỗ tháng khớp với sổ quỹ
- [ ] N4.4 Danh sách gợi ý nhập hàng dùng được khi đi chợ
