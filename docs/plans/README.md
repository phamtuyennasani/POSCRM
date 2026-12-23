# Kế hoạch code theo từng giai đoạn

Mỗi giai đoạn một file. Mỗi file có danh sách công việc và danh sách kiểm thử dạng ô đánh dấu; làm xong mục nào thì đánh dấu mục đó.

Tài liệu gốc về nghiệp vụ và thiết kế: [KE-HOACH.md](../KE-HOACH.md). Bảng đối chiếu chức năng: [DOI-CHIEU-KIOTVIET.md](../DOI-CHIEU-KIOTVIET.md).

## Các file

| Giai đoạn | File | Mốc |
|---|---|---|
| 0 | [GD0-nen-tang.md](GD0-nen-tang.md) | Nền tảng, thử máy in và hóa đơn điện tử |
| 1 | [GD1-ban-hang.md](GD1-ban-hang.md) | Bán hàng cốt lõi, chạy thử song song |
| 2 | [GD2-hoa-don-dien-tu-van-hanh.md](GD2-hoa-don-dien-tu-van-hanh.md) | **Quán dùng chính thức** |
| 3 | [GD3-khach-hang.md](GD3-khach-hang.md) | Khách hàng, khuyến mại, đặt bàn |
| 4 | [GD4-kho-tai-chinh.md](GD4-kho-tai-chinh.md) | Kho, giá vốn, sổ quỹ, lãi lỗ |
| 5 | [GD5-nhan-vien-ket-noi.md](GD5-nhan-vien-ket-noi.md) | Nhân viên, truy cập từ xa, khách tự gọi món |
| 6 | [GD6-mo-rong.md](GD6-mo-rong.md) | Tám nhóm mở rộng |
| 7 | [GD7-ung-dung-phuc-vu-flutter.md](GD7-ung-dung-phuc-vu-flutter.md) | Ứng dụng phục vụ viết bằng Flutter |
| 8 | [GD8-vps-tram-in.md](GD8-vps-tram-in.md) | Mỗi quán một VPS, Trạm in Windows và Mac, máy in nối thẳng internet |

Thứ tự: 0 → 1 → 2 là bắt buộc. Sau Giai đoạn 2, các giai đoạn 3, 4 làm theo thứ tự nào cũng được; 5 và 6 có điều kiện riêng ghi ở đầu từng file. Giai đoạn 7 (ứng dụng phục vụ Flutter) làm khi các giai đoạn trước đã xong. Giai đoạn 8 phải xong chặng 8A trước khi quán đầu tiên chạy thật trên VPS.

## Tiến độ

**23/12/2026 · [Giai đoạn 6](GD6-mo-rong.md)** thêm **chi nhánh chính** và đổi cách xem nhiều chi nhánh (6H.17, KE-HOACH quyết định 151, 152). Báo cáo, thống kê mở ra là một con số cộng mọi chi nhánh, không liệt kê từng nơi; các trang khác mở ra là chi nhánh chính. Đã thử với 100 chi nhánh trên dữ liệu thử, đạt 743/743 bài Vitest và 82 kịch bản Chrome (4 bài cần dữ liệu riêng được bỏ qua).

**23/12/2026 · [Giai đoạn 6](GD6-mo-rong.md)** trang Quản lý chuyển sang **xem tất cả chi nhánh, lọc từng nơi** (6H.16, KE-HOACH quyết định 146 đến 150). Chủ quán, admin vào là thấy số của mọi chi nhánh; hàng lọc **Chi nhánh** dưới tiêu đề mỗi trang để xem và thao tác riêng một nơi. Bỏ ô **Đang quản lý** ở thanh trên cùng. Quản lý ca, thu ngân, phục vụ, bếp chỉ làm việc ở chi nhánh đăng nhập. Trang Quản lý chỉ dùng trên máy tính. Xem [hướng dẫn nhiều chi nhánh](../VAN-HANH.md#207-nhiều-chi-nhánh-trên-cùng-máy-chủ).

- **Kiểm thử trên dữ liệu thử** đạt 736/736 bài Vitest (52 bài về xem tất cả và lọc chi nhánh) và 81 kịch bản Chrome (4 bài cần dữ liệu riêng được bỏ qua). TypeScript, ESLint và bản dựng đạt. Đã mở 47 trang Quản lý ở cả hai chế độ, trên màn 1.366, 1.440 và 1.920 px: không lỗi, không tràn ngang.
- **Chưa thử** trên quán thật có nhiều chi nhánh, và chưa thử phần duyệt thiết bị qua tên miền khi đang xem tất cả chi nhánh.

**23/12/2026 · [Giai đoạn 5](GD5-nhan-vien-ket-noi.md#56-tự-xác-nhận-tiền-về)** đã nối phần báo tiền về với Pay2S và SePay (5.6.6 đến 5.6.10, KE-HOACH quyết định 130 đến 138). Mã QR có mã chi nhánh và mã đơn, tiền về đủ thì đơn tự hoàn tất và màn thu ngân đang mở tự báo, thiếu, thừa hoặc sai nội dung thì chờ người xử lý. Chủ quán bật tắt từng cổng cho từng chi nhánh, bật cả hai thì mỗi lần khách chuyển vẫn chỉ ghi một khoản. Mặc định tắt cả hai. Xem [cách cài](../VAN-HANH.md#tự-báo-tiền-về-qua-pay2s-hoặc-sepay).

- **Mới thử bằng gói tin giả** trên dữ liệu thử: đạt 668/668 bài Vitest (59 bài về hai cổng) và 77 kịch bản Chrome (8 kịch bản về hai cổng, 4 bài cần dữ liệu riêng được bỏ qua). Ba bài hỏng từ trước khi nối Pay2S đã sửa cùng ngày: chọn chi nhánh khi thêm trạm in, màn bếp ẩn nước, giao quầy trên hai tab.
- **Chưa thử với Pay2S, SePay thật**, vì cần tài khoản của quán (C5.5) và máy chủ có tên miền HTTPS. Mục 5.6.1, M5.5 và N5.4 còn mở.

**22/12/2026 · [Giai đoạn 8](GD8-vps-tram-in.md)** đã xong phần in tạm thời và viết đủ code để lên VPS (chặng 8A): vào bằng tên miền, duyệt máy mới, sao lưu mã hóa ra ngoài, bộ cài và chuyển dữ liệu. Ứng dụng phục vụ chỉ còn hỏi tên và PIN. Xem [hướng dẫn chạy trên VPS](../VAN-HANH.md#21-chạy-trên-vps) và [hướng dẫn in](../VAN-HANH.md#7-máy-in).

- **Kiểm thử trên dữ liệu riêng** đạt 586/586 bài Vitest, 70 kịch bản Chrome (2 bài cần dữ liệu riêng được bỏ qua) và 46/46 bài Flutter. Bản phần mềm chép ra thư mục mới, cài và chạy giống cách của bộ cài cũng đạt.
- **Chưa thử được** bộ cài, chứng chỉ HTTPS và nơi giữ bản sao lưu trên VPS thật. Các mục 8A.1, 8A.7, 8A.9, T8A.2 chờ C8.1; gửi bản sao thật chờ C8.4.
- **Trạm in Windows (8B)** đã viết xong: ghép bằng mã một lần, in máy LAN và USB, mở két, chống in lặp khi rớt mạng, hỏi thu ngân với phiếu chờ quá lâu. Đã in thử trọn đường từ máy chủ tới máy in giả. Chương trình ở quán viết bằng Rust, đạt bài thử tự động trên Windows của GitHub: cài, bị tắt ngang thì tự bật lại, tự cập nhật, in qua bộ in của Windows và qua mạng, gỡ sạch. Bản cho Mac chip Apple (23/12/2026) đã chạy trên một máy Mac với máy in giả. **Chưa chạy trên máy in thật** nên M8B.1 đến M8B.5 còn mở. Xem hướng dẫn cài trên [Windows](../VAN-HANH.md#trạm-in-windows) và [Mac](../VAN-HANH.md#trạm-in-trên-mac).
- **Chưa làm** máy in nối thẳng internet (8C) và in tạm tính từ ứng dụng phục vụ (8D.5).

**19/12/2026 · [Giai đoạn 6](GD6-mo-rong.md)** đã triển khai 49/52 mục phần mềm và đạt 27/28 mục kiểm thử tự động. Tám nhóm đều có chức năng dùng trên máy quán. Còn dịch qua Internet, đọc cân trực tiếp, kết nối và thử hai máy chủ độc lập. Trang nhận đơn, lịch báo cáo và đồng bộ đều mặc định tắt. Xem [hướng dẫn vận hành](../VAN-HANH.md#20-dịch-vụ-mở-rộng-tại-quán).

**19/12/2026 · [Giai đoạn 5](GD5-nhan-vien-ket-noi.md)** đã triển khai phần nhân viên và kết nối. Có lịch tuần, chấm công, bảng lương và phiếu cá nhân, gọi món QR, đặt bàn, nhập thông tin hóa đơn, xem báo cáo từ xa, đối chiếu tiền về và gửi tin qua cổng chuyển tiếp. Xem [hướng dẫn vận hành](../VAN-HANH.md#19-nhân-viên-và-kết-nối).

- **Kiểm thử trên dữ liệu riêng** đạt 436/436 bài Vitest và 24/24 kịch bản Chrome. TypeScript, ESLint và bản dựng đạt. Đã kiểm tra giao diện quản lý 1.440 px, báo cáo trên tablet 1.024 px qua HTTPS cục bộ, thực đơn và phiếu lương cá nhân 390 px.
- **Đang chờ** 5.3.1 cần duyệt đường hầm HTTPS, 5.6.1 cần tài khoản dịch vụ báo có. Chưa gửi tin ra ngoài. Chưa áp dụng mức lương thật. Các kết nối ngoài đã thử bằng mô phỏng nội bộ. Giữ nguyên các mục C5.1–C5.5, M5.1–M5.7 và N5.1–N5.5. Vẫn cần nghiệm thu GĐ2 trước khi đưa vào vận hành.

**19/12/2026 · [Giai đoạn 4](GD4-kho-tai-chinh.md)** đã xong 37/37 mục lập trình và 15/15 mục kiểm thử tự động. Đã bổ sung tám màn hình quản lý nguyên liệu, định lượng, nhập hàng, nhà cung cấp, kiểm kho, thẻ kho, sổ quỹ và lãi lỗ. Xem [hướng dẫn thiết lập và ghi sổ](../VAN-HANH.md#17-kho-và-tài-chính).

- **Kiểm thử trên dữ liệu riêng** đã đạt 417/417 bài Vitest và 22/22 bài Playwright trên Chrome. TypeScript, ESLint và bản dựng đều đạt. T2.19 đã chạy lại hai lần liên tiếp để kiểm tra bếp mở bán lại đúng món.
- **Thanh toán gửi lại cùng mã** chỉ tạo một phiếu thu 190.000đ và một dòng xuất 300 g cho hai suất. Giá vốn 6.000đ khớp với báo cáo Excel. Tệp xuất có đủ năm trang tính.
- **Chờ tại quán** gồm C4.1–C4.5, M4.1–M4.4 và N4.1–N4.4. Trừ kho mặc định tắt. Chưa nhập tồn, công nợ hay số dư thật. Quỹ tự ghi các giao dịch mới sau khi cấu hình. Bảng lương và chấm công đã được triển khai để thử ở [Giai đoạn 5](GD5-nhan-vien-ket-noi.md).

**19/12/2026 · [Giai đoạn 3](GD3-khach-hang.md)** đã xong 37/37 mục lập trình và 13/13 mục kiểm thử tự động. Đã tích hợp hồ sơ khách, nhóm và bảng giá, hạng và điểm, khuyến mại, thẻ trả trước, công nợ, đặt bàn có cọc và báo cáo vào quản lý và thu ngân. [Hướng dẫn vận hành](../VAN-HANH.md#16-khách-hàng-ưu-đãi-và-đặt-bàn).

- **Đã kiểm tra trên dữ liệu thử** gồm 393 bài Vitest và 20 bài Playwright trên Chrome. Đã kiểm tra tệp Excel trùng số, kéo thả xếp bàn và phiếu đặt trên A4, A5.
- **Chờ tại quán** gồm C3.1–C3.5, M3.1–M3.4 và N3.1–N3.4. Tích điểm và ghi nợ mặc định tắt. Chưa chạy khuyến mại thật. Việc triển khai phần mềm GĐ3 theo yêu cầu không thay đổi trạng thái nghiệm thu GĐ2.

**Giai đoạn 2 đã xong 2.11.1, [2.11.4](../VAN-HANH.md#18-dự-phòng-khi-gặp-sự-cố-trong-giờ-bán) và T2.13.** Hướng dẫn ca bán hàng cho thu ngân, phục vụ và bếp có [bản in A4 một trang](../../output/pdf/huong-dan-ca.pdf) và [bản HTML](../HUONG-DAN-CA.html). Tiếp theo là [2.11.2, tập cho nhân viên với dữ liệu thử](GD2-hoa-don-dien-tu-van-hanh.md#211-đưa-vào-dùng-chính-thức).

- **Hóa đơn và thanh toán** (1B.3.16, T1B.27, T1B.28). Số tiền đã chốt được dùng khi in lại, hoàn tiền và gửi hóa đơn điện tử. Gửi lại cùng lệnh chỉ ghi một khoản thu. Hệ thống từ chối dùng lại mã cho giao dịch khác.
- **Mẫu in POS** (1A.3.7, T1A.17). Đã kiểm tra năm mẫu khổ 58 và 80 mm trên phần mềm. Hóa đơn và tạm tính ghi “Đã bao gồm thuế GTGT” ngay dưới tổng khi có thuế. Bản tạm tính nêu rõ số tiền còn phải trả.
- **Sao lưu và kiểm thử** (1B.7, T1B.26, T2.12, T2.22). Đã sửa khôi phục bản sao lưu trên Windows và chuẩn bị dữ liệu cho bài kiểm thử báo cáo để chạy được cả khi chưa có giao dịch.
- **Còn mở**. Mục 2.1.1 chờ tài khoản và mẫu hóa đơn thật (C2.1). T2.13 đã kiểm tra trọn luồng gọi món, bếp báo xong, thu tiền và phát hành qua bộ mô phỏng. Các mục thử trên thiết bị và nghiệm thu tại quán vẫn để mở.

Số trong bảng là số mục đã xong trên tổng số mục của kế hoạch.

| Giai đoạn | Công việc | Kiểm thử tự động | Kiểm thử thủ công | Nghiệm thu | Cần từ bạn |
|---|:-:|:-:|:-:|:-:|:-:|
| 0. Nền tảng | 55/59 | 14/14 | 0/7 | 0/4 | 0/2 |
| 1. Bán hàng | 122/122 | 45/45 | 0/16 | 0/9 | 0/6 |
| 2. Hóa đơn điện tử, vận hành | 39/42 | 19/19 | 0/6 | 0/6 | 0/4 |
| 3. Khách hàng | 37/37 | 13/13 | 0/4 | 0/4 | 0/5 |
| 4. Kho, tài chính | 37/37 | 15/15 | 0/4 | 0/4 | 0/5 |
| 5. Nhân viên, kết nối | 41/43 | 24/24 | 0/7 | 0/5 | 0/5 |
| 6. Mở rộng | 51/54 | 27/28 | 0/7 | 0/8 | 0/0 |
| 7. Ứng dụng phục vụ (Flutter) | 17/19 | 4/4 | 0/3 | 0/2 | 0/2 |
| 8. VPS, Trạm in | 28/37 | 11/13 | 0/9 | 0/5 | 0/6 |
| **Tổng** | **427/450** | **172/175** | **0/63** | **0/47** | **0/35** |

Bảng này lấy từ lệnh đếm tự động, không điền tay:

```bash
bash scripts/tien-do.sh
```

<details>
<summary>Chi tiết các phần đã làm đến 18/12/2026</summary>

Giai đoạn 0: phần code xong (thêm 0.2.9: tự kết nối lại MySQL sau khi khởi động lại), chờ máy in, hóa đơn điện tử và thử trên thiết bị của quán.

Giai đoạn 1: xong toàn bộ phần code chặng 1A, chặng 1A chờ thử trên thiết bị thật và nghiệm thu.

Chặng 1B: xong 1B.1 chuyển bàn, ghép bàn, tách bàn, tách hóa đơn cùng bàn (kèm lối tắt "thanh toán trước một số món"), một đơn nhiều bàn, phiếu báo bếp.

Xong 1B.2 giảm giá, thu khác, thuế (khối thuế theo từng thuế suất có trên màn thanh toán).

Xong 1B.3 thanh toán: in tạm tính kèm mã QR chuyển khoản, màn thanh toán nhiều hình thức (tiền mặt, chuyển khoản VietQR, thẻ), chia đều theo đầu người, gắn khách, thông tin hóa đơn công ty, hóa đơn điện tử "chờ gửi", in hóa đơn, mở két, bán mang về trả trước.

Xong 1B.4 ca và thu chi: mở ca (một ca đang mở cho cả quán, chưa mở ca vẫn gọi món nhưng không thu tiền được), phiếu thu và phiếu chi in ra kèm mở két, kết ca đếm tiền theo mệnh giá, ghi chênh lệch và lý do, đối chiếu tiền thẻ theo từng máy POS, in phiếu bàn giao ca, trang "Hóa đơn và ca" xem lại và in lại.

Xong 1B.5 hóa đơn và báo cáo: hóa đơn tính vào ngày bán hàng lúc thu đủ tiền, danh sách hóa đơn lọc theo ngày, ca, bàn, nhân viên, hình thức, xem chi tiết, in lại, xuất Excel; báo cáo ca và báo cáo cuối ngày (theo hình thức khớp doanh thu, theo ca, thu chi, hàng hóa, hủy món theo lý do) in khổ giấy cuộn, in A4, xuất Excel; trang Tổng quan có doanh thu so với cùng giờ tuần trước, bàn đang dùng, món bán chạy, doanh thu 14 ngày.

Xong 1B.6 quản trị: sao chép vai trò; giờ được đăng nhập theo từng người (áp cả khi mở khóa, khi duyệt bằng PIN, hết giờ thì phiên kết thúc); tùy chọn "chỉ xem giao dịch và báo cáo của chính mình"; xuất toàn bộ dữ liệu ra một file Excel nhiều trang (danh mục và giao dịch, toàn bộ hoặc theo khoảng ngày, không có mã PIN, mật khẩu).

Xong 1B.7 sao lưu và cài đặt tại quán: sao lưu mỗi đêm và sau mỗi lần kết ca, kiểm tra trọn vẹn, chép ra ổ cứng ngoài, giữ số bản theo cài đặt, báo lỗi ở đầu trang quản lý; trang in "Hướng dẫn khôi phục" và lệnh khôi phục tự kiểm tra file, tự sao lưu dữ liệu đang có; tập lệnh cài máy chủ chạy như dịch vụ (macOS, Windows, Linux), báo khi địa chỉ máy chủ đổi; biểu tượng mở nhanh và mã QR địa chỉ máy chủ.

Giai đoạn 1 xong toàn bộ phần code; còn cài thử tại quán, kiểm thử thủ công M1A, M1B và nghiệm thu (cần mục C1.1 đến C1.6).

Giai đoạn 2: xong 2.1 hóa đơn điện tử trừ 2.1.1 (chờ tài khoản thật của nhà cung cấp, C2.1): ánh xạ đơn sang hóa đơn (dòng âm giảm giá theo mức thuế, làm tròn, thuế từng dòng khớp tổng), tự phát hành qua hàng đợi khi thu đủ, bật bằng cài đặt với nhà cung cấp "Thử nghiệm" giả lập mất mạng, lỗi dữ liệu; mất mạng tự gửi lại trong 7 ngày, có mạng lại gửi ngay, nhật ký mất kết nối; lỗi dữ liệu dừng chờ sửa; in mã tra cứu hoặc QR, chưa phát hành in "đang phát hành"; hạn gửi "trong ngày" hoặc "ngày làm việc tiếp theo", báo sắp quá hạn, quá hạn; trang "Hóa đơn điện tử" lọc, phát hành lại từng cái hoặc hàng loạt, tra cứu mã số thuế (cả ở màn thanh toán), thay thế, điều chỉnh thông tin, hủy hóa đơn đã phát hành.

Xong 2.2 hoàn tiền: phiếu hoàn theo hóa đơn đã thu đủ (toàn bộ hoặc một số món, món theo cân hoàn số lẻ, khoản thu khác, hoàn nhiều lần tới hết), số tiền phần mềm tính theo tiền khách thực trả của từng món, chọn hình thức hoàn, ghi vào ca đang mở (tiền mặt trừ vào két), cần quyền hoàn tiền và lý do, hóa đơn gốc giữ nguyên; mỗi phiếu kéo theo đúng một hóa đơn điều chỉnh giảm hoặc hủy hóa đơn điện tử (chờ hóa đơn gốc phát hành xong); in phiếu hoàn, trang "Phiếu hoàn tiền" (tổng, tỷ lệ trên doanh thu, xuất Excel); báo cáo ngày, ca, phiếu bàn giao ca có "Hoàn tiền" và "Doanh thu thuần".

Xong 2.3 màn hình bếp: hai cột "chờ chế biến" và "chờ mang ra", ba cách xem (theo bàn, ưu tiên, gộp theo món), báo xong từng suất hoặc cả món, cả phiếu, sửa bấm nhầm, đánh dấu đã mang ra; thu ngân thấy ngay "Đang làm · xong 1/2" mà không bị báo xung đột; đơn mang về trả trước vẫn làm tiếp; đồng hồ chờ đổi màu theo hai ngưỡng; báo hủy kèm người hủy, người duyệt, giờ (gom theo lần hủy), báo chuyển bàn, nhãn nhắc món; báo hết món giữ tới đầu ngày mới hoặc tới khi mở lại, khóa gọi ở thu ngân; nhập cân tại bếp, chưa cân chưa báo xong; lọc theo khu, nhóm món, bàn, tìm không dấu; ẩn món khỏi màn bếp (cần PIN quản lý); chuông phiếu mới, giữ màn hình sáng, cỡ chữ; cài đặt riêng từng màn.

Xong 2.5.2 thông báo từ bếp trên thu ngân (2.5.1, 2.5.3 thuộc GĐ7): nút chuông có số chưa xem, dòng nhắc và một tiếng chuông; món xong tự cập nhật trạng thái và bàn hiện tại, bấm "Đã mang ra" ngay trên thông báo (cả đơn mang về đã trả trước); báo hết món và mở bán lại báo mọi máy thu ngân kèm phần đang chờ.

Xong 2.6 kênh bán và bảng giá (chạy với dữ liệu mẫu, chờ C2.3 để nhập giá thật): kênh "Tại quán", "Mang về" có sẵn, thêm kênh app kèm chiết khấu và phí; bảng giá theo ngày, thứ, khung giờ, khu vực, kênh, giá riêng từng món, từng cỡ; nhập nhanh theo công thức, so sánh các bảng, báo trước hai bảng có lúc cùng khớp; thu ngân tự áp khi đúng một bảng khớp, từ hai bảng thì nhắc chọn, giá chốt lúc gọi món; đổi bảng giá cho đơn, chọn bảng không khớp cần PIN quản lý; sửa giá niêm yết từ thu ngân cần quản lý duyệt.

Xong 2.7 đơn từ app giao đồ ăn, nhập tay (chạy với dữ liệu mẫu, chờ C2.3): nút "Đơn từ app" chọn app, nhập mã đơn, chặn trùng mã trong ngày kể cả hai máy nhập cùng lúc; giá theo bảng giá của app, không tự áp thu khác, không làm tròn để khớp tiền trên app; tên app và mã đơn hiện ở thu ngân, bếp, phiếu in, hóa đơn; sửa app, mã đơn khi chưa thu; hình thức "App đối soát" không vào két; số phải nhận từng đơn sau chiết khấu, phí, trừ khi hoàn tiền; trang "Đối soát app" theo kỳ, từng đơn, đánh dấu đã nhận, ghi lý do lệch, hủy lần nhận, xuất Excel.

Bỏ 2.8 giao đi do quán tự giao và 2.9 màn hình phụ, tem ly, tiền tip (KE-HOACH quyết định 85, 86).

Xong 2.10 báo cáo vận hành: trang "Bán hàng theo kỳ" (theo ngày, giờ, thứ, tháng, nhân viên, món, phòng bàn, kênh bán; tiền còn lại theo kênh sau khi trừ hoàn tiền, chiết khấu, phí app), trang "Hủy món, giảm giá, hoàn tiền" (theo lý do, người làm, từng lần kèm người duyệt), trang "Dấu hiệu bất thường" (hủy sau lần in tạm tính đầu tiên, in tạm tính nhiều lần, đơn mở quá lâu, mở két không có giao dịch, tỷ lệ hủy và giảm giá theo nhân viên; ngưỡng đổi trong Cài đặt); nút "Mở két" có lý do cho thu ngân; cả ba xuất Excel.

</details>

## Năm loại ô đánh dấu

| Mã | Loại | Ai đánh dấu | Đánh dấu khi nào |
|---|---|---|---|
| số (ví dụ `1A.4.10`) | Công việc code | Claude | Code xong, kiểm thử tự động liên quan đã qua, không còn lỗi kiểm tra kiểu và quy tắc code |
| `T` | Kiểm thử tự động | Claude | Bài kiểm thử đã viết và chạy qua. Phải còn chạy qua ở mọi lần chạy sau |
| `M` | Kiểm thử thủ công | Claude hoặc bạn | Đã làm trên thiết bị thật của quán, ghi ngày bên cạnh |
| `N` | Nghiệm thu | **Chỉ bạn** | Bạn tự thử và xác nhận. Claude không tự đánh dấu loại này |
| `C` | Cần từ bạn | Claude | Bạn đã cung cấp thông tin hoặc thiết bị |

## Quy tắc làm việc

1. **Làm theo thứ tự trong file.** Mỗi lần chỉ làm một mục, xong mới sang mục kế.
2. **Kiểm thử đi cùng code.** Mục công việc nào có bài kiểm thử tương ứng thì viết bài kiểm thử trước hoặc cùng lúc, không để dồn cuối giai đoạn.
3. **Đánh dấu ngay khi xong**, kèm ngày: `- [x] 0.2.4 Thư viện tiền ... (12/12/2026)`.
4. **Không đánh dấu khi chưa đạt.** Nếu kiểm thử chưa qua thì mục vẫn để trống và ghi lý do bên dưới.
5. **Mục bị chặn** ghi thêm `⛔ chờ: <lý do>` ở cuối dòng và chuyển sang mục kế không phụ thuộc.
6. **Mỗi mục xong là một lần lưu mã nguồn**, lời ghi bắt đầu bằng mã mục (ví dụ `1A.4.10: hàm tính tiền`), để sau này tra được mục nào làm ở đâu.
7. **Toàn bộ kiểm thử tự động của các giai đoạn trước phải còn chạy qua** trước khi nghiệm thu giai đoạn mới.
8. **Yêu cầu phát sinh giữa chừng**: ghi vào mục 10 của KE-HOACH.md, rồi thêm mục mới với mã mới vào file giai đoạn phù hợp. Không sửa lặng lẽ một mục đã đánh dấu.
9. **Đổi nghiệp vụ**: sửa KE-HOACH.md trước, rồi mới sửa file giai đoạn và code.
10. **Một giai đoạn kết thúc** khi mọi ô công việc, `T`, `M` đã đánh dấu và bạn đã đánh dấu hết các ô `N`. Sau đó cập nhật bảng tiến độ ở trên.

## Mức chi tiết của từng file

- Giai đoạn 0 và 1 đã chia tới từng việc nhỏ, làm được ngay.
- Giai đoạn 2 đến 6 chia tới từng chức năng. Trước khi bắt đầu mỗi giai đoạn, Claude rà lại file đó với thông tin bạn cung cấp ở phần "Cần từ bạn" và chia nhỏ thêm nếu cần. Việc rà lại chỉ thêm mục, không bỏ mục, trừ khi bạn đồng ý.
