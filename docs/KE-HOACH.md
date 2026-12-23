# Kế hoạch xây dựng PosCRM cho nhà hàng

Cập nhật: 23/12/2026 (báo tiền về tự động qua Pay2S và SePay, quyết định 130 đến 138; thêm Trạm in cho Mac chip Apple, chọn chi nhánh khi thêm trạm, quyết định 128 và 129; lần 10, 22/12/2026: mỗi quán chạy trên một VPS riêng, thêm Giai đoạn 8 gồm Trạm in Windows và máy in nối thẳng internet, quyết định 113 đến 126; lần 9, 14/12/2026: phần mềm web không làm giao diện cho điện thoại, chỉ máy tính và tablet, quyết định 19; lần 8: ứng dụng phục vụ viết bằng Flutter, làm sau cùng thành Giai đoạn 7, quyết định 18; bắt đầu viết code; lần 7: cho kế hoạch khớp với bộ giao diện đã vẽ, chi tiết ở mục 10; lần 6: chuyển sơ đồ bàn theo mặt bằng kéo thả sang nhóm Nâng cấp lần sau, thu ngân chỉ dùng sơ đồ dạng lưới; lần 5: chuyển 13 mục "không làm" sang nhóm Nâng cấp lần sau ở mục 13; lần 4: thêm Giai đoạn 6 gồm tám nhóm chức năng mở rộng; lần 3: đối chiếu đầy đủ với KiotViet nhà hàng, bổ sung chức năng thiếu và các cải tiến, sửa phần pháp lý theo Nghị định 254/2026). Trạng thái: đã duyệt, đang làm Giai đoạn 0 (bắt đầu 14/12/2026).

Tài liệu đi kèm:

- [DOI-CHIEU-KIOTVIET.md](DOI-CHIEU-KIOTVIET.md): bảng đối chiếu từng chức năng của KiotViet với kế hoạch này.
- [plans/README.md](plans/README.md): kế hoạch code từng giai đoạn, có ô đánh dấu tiến độ và kiểm thử. Mục 8 của tài liệu này là bản tóm tắt; khi hai bên khác nhau thì danh sách việc trong `plans/` là bản dùng để làm.
- Bộ giao diện đã vẽ: [Claude Design](https://claude.ai/artifact/C7WomWUkdMR6dih8UMM8da) để bấm thử từng màn, [Figma](https://www.figma.com/design/fOf6eJVZVWxO1b30PQvDJk) để sửa theo lớp. Danh sách màn ở mục 7.2.

Tài liệu này là nguồn gốc cho mọi quyết định. Khi có thay đổi, sửa tài liệu trước rồi mới sửa code.

---

## 1. Các quyết định đã chốt

| # | Quyết định | Hệ quả với thiết kế |
|---|---|---|
| 1 | Có cả khách **ăn xong mới trả** và khách **trả trước tại quầy** | Một loại đơn duy nhất, tách riêng "trạng thái đơn" và "trạng thái thanh toán". Thu tiền được ở bất kỳ lúc nào trước khi đóng đơn. |
| 2 | Có **món bán theo cân** | Số lượng lưu dạng số lẻ 3 chữ số thập phân. Món theo cân có bước "chờ cân", chưa cân thì chưa thanh toán được. |
| 3 | Có **combo, set** | Combo là một dòng có giá, kèm các dòng con giá 0 để bếp nhận từng món và để trừ kho. |
| 4 | Có **đơn giao hàng qua app** (GrabFood, ShopeeFood...) | Nhập tay vào phần mềm (các app này không mở kết nối cho quán nhỏ). Có "kênh bán", bảng giá riêng theo kênh, phần trăm chiết khấu của app, và hình thức thanh toán "app đối soát" không tính vào tiền trong két. |
| 5 | ~~Máy chủ đặt tại quán, mất internet vẫn bán được qua wifi nội bộ~~. Từ 22/12/2026: **mỗi quán một VPS riêng** (quyết định 113) | Mất internet là ngừng bán, nên cần mạng 4G dự phòng. Máy in trong quán đi qua Trạm in hoặc máy in nối thẳng internet (GĐ8). Trong lúc chuyển đổi, bản đặt tại quán vẫn chạy như mục 3. Sao lưu là việc bắt buộc và phải có bản nằm ngoài VPS. |
| 6 | **Hóa đơn điện tử cần ngay từ đầu** | Đơn đã thanh toán là bất biến. Mọi chỉnh sửa sau đó đi qua chứng từ hủy, điều chỉnh. Gửi hóa đơn qua hàng đợi có tự thử lại vì quán có thể mất mạng. |
| 7 | Dùng nội bộ cho nhà hàng, **mỗi quán một bản cài và một cơ sở dữ liệu riêng** (sửa 22/12/2026) | Không làm phần đăng ký thuê bao, không trộn dữ liệu nhiều quán trong một máy chủ. Vẫn gắn mã chi nhánh vào mọi bảng để một quán mở thêm chi nhánh không phải sửa. |
| 8 | Màn hình thu ngân phải **đầy đủ chức năng bán hàng nhà hàng ngay từ bản đầu**: chuyển, ghép, tách bàn, tách hóa đơn, giảm giá, hủy món có duyệt... | Các chức năng này chuyển từ GĐ2 lên GĐ1. Quan hệ giữa đơn và bàn là nhiều với nhiều (một đơn ngồi nhiều bàn, một bàn có nhiều hóa đơn). Xem mục 5.7 và 7.1. |
| 9 | Phải có **đủ chức năng của KiotViet nhà hàng** và **cải tiến thêm** | Mọi chức năng KiotViet đều được xếp vào một giai đoạn hoặc vào nhóm Nâng cấp lần sau (mục 13) trong bảng đối chiếu. Các cải tiến nằm ở mục 12. Khối lượng tăng nhiều, nên thứ tự ưu tiên là: bán hàng và hóa đơn điện tử trước (GĐ1, GĐ2), phần còn lại sau khi quán đã dùng chính thức. |
| 10 | Đưa cả **8 nhóm mở rộng** vào kế hoạch: tính tiền theo giờ, buffet, nhiều ngôn ngữ, nhiều loại tiền tệ, cân điện tử và tem mã vạch, website đặt món, trợ lý hỏi số liệu, nhiều chi nhánh | Thành Giai đoạn 6, làm sau khi quán dùng chính thức. Ba việc phải chuẩn bị ngay từ GĐ0 và GĐ1 để sau không sửa lại: mã định danh không trùng giữa các máy chủ, khoản thu có sẵn cột loại tiền và tỷ giá, loại món có sẵn chỗ cho "tính giờ" và "vé buffet". |
| 11 | 13 chức năng KiotViet có mà trước đó ghi "không làm" chuyển sang **nhóm Nâng cấp lần sau** | Không còn chức năng nào của KiotViet bị loại hẳn. 13 mục này nằm ngoài lộ trình GĐ0 đến GĐ6, làm ở đợt nâng cấp kế tiếp, mỗi mục có điều kiện ghi ở mục 13. |
| 12 | Công nghệ: **giữ Next.js + TypeScript**, không chuyển sang Laravel + Vue (đã cân nhắc ngày 11/12/2026) | Lý do: việc viết và bảo trì chủ yếu do Claude làm, nên ưu tiên một ngôn ngữ cho cả giao diện và máy chủ và kiểm tra kiểu xuyên suốt. Cái giá: hàng đợi, lịch chạy, phân quyền phải tự viết ở GĐ0 (đã có trong kế hoạch). Nếu sau này bạn thuê người biết PHP bảo trì thì nên cân nhắc lại trước khi bắt đầu GĐ0, không phải sau. |
| 13 | Thu ngân chỉ dùng **sơ đồ bàn dạng lưới** theo khu vực; sơ đồ theo mặt bằng thật có kéo thả chuyển sang **nhóm Nâng cấp lần sau** (quyết định 14/12/2026) | Bỏ 1A.2.5 và phần “theo mặt bằng” của 1A.5.3 khỏi GĐ1; chưa tạo bảng `table_layouts`. Xem mục 13, mục số 14. |
| 14 | **Thuế GTGT theo từng món** (quyết định 14/12/2026): thuế suất chung của quán là 8% đến hết 31/12/2026, tự đổi sang 10% từ 01/01/2027; bia, rượu, thuốc lá luôn 10%; chọn thuế suất ngay khi tạo hoặc sửa món | Món lưu "theo cài đặt chung" hoặc một mức riêng. Cài đặt lưu thuế suất chung kèm ngày đổi; nếu có văn bản gia hạn thì chỉ sửa ngày. Màn thanh toán và hóa đơn tách tiền thuế theo từng mức. Áp dụng khi quán tính thuế theo phương pháp khấu trừ, vẫn chờ mục A, B. Xem mục 5.3 |
| 15 | **Món khách gọi qua mã QR chỉ vào bếp sau khi phục vụ xác nhận tại bàn**, để tránh khách quét ẩu (quyết định 14/12/2026) | Món vào đơn của bàn kèm biểu tượng QR, chưa in phiếu bếp, chưa tính vào tạm tính. Phục vụ giữ hoặc bỏ từng món; món bỏ có lý do cho khách xem. Xác nhận xong thì báo bếp và tắt biểu tượng. Thu ngân xác nhận thay được. Bỏ bước thu ngân duyệt trước. Xem mục 5.2 và GĐ5 mục 5.4 |
| 16 | **Phục vụ không thu tiền** | Phục vụ xem và in tạm tính, gửi yêu cầu thanh toán kèm hình thức khách muốn trả và việc cần hóa đơn công ty. Thu ngân thấy bàn "Gọi thanh toán" trên sơ đồ, mở thẳng màn thanh toán đã điền sẵn. Xem GĐ7 mục 7.4 (chuyển từ GĐ2 theo quyết định 18) |
| 17 | **Phục vụ dùng điện thoại hoặc tablet với cùng chức năng; màn hình bếp không làm bố cục riêng cho điện thoại** (quyết định 14/12/2026) | Ứng dụng phục vụ có hai bố cục: một cột cho điện thoại, hai cột cho tablet (làm ở GĐ7, xem quyết định 18). Trang bếp chỉ có bố cục màn hình rộng cho tablet ngang, tivi, máy tính. Xem GĐ2 mục 2.3.9, GĐ7 mục 7.3 |
| 18 | **Ứng dụng cho phục vụ viết bằng Flutter, làm sau cùng khi các chức năng khác đã hoàn thành** (quyết định 14/12/2026) | Phần phục vụ không làm thành trang web nữa; toàn bộ mục phục vụ của GĐ2, GĐ3, GĐ5 chuyển sang Giai đoạn 7, làm sau GĐ6. Trước khi có ứng dụng, thu ngân làm thay mọi việc của phục vụ (gọi món, xác nhận món khách gọi qua QR, nhận bàn đặt trước). Máy chủ phải mở các thao tác bán hàng thành API dạng JSON có đăng nhập bằng mã phiên (token) ngay từ GĐ1, để ứng dụng dùng lại đúng quy tắc nghiệp vụ, không viết lại. Cài ứng dụng trực tiếp lên thiết bị của quán; có đưa lên App Store, Google Play hay không thì quyết định khi làm GĐ7 |
| 19 | **Phần mềm web (đăng nhập, thu ngân, bếp, quản lý) không làm giao diện cho điện thoại** (quyết định 14/12/2026) | Chỉ làm cho máy tính và tablet (ngang và dọc). Trên điện thoại chỉ có ứng dụng phục vụ Flutter ở GĐ7. Xem Tổng quan và báo cáo từ xa ở GĐ5 dùng máy tính hoặc tablet. Riêng trang dành cho khách (thực đơn QR ở GĐ5, trang đặt món online ở GĐ6) vẫn làm cho điện thoại vì khách chỉ dùng điện thoại |

## 2. Thông tin còn thiếu (cần bạn cung cấp)

Không chặn Giai đoạn 0, nhưng phải có trước giai đoạn ghi ở cột cuối.

| # | Cần biết | Vì sao | Cần trước |
|---|---|---|---|
| A | Quán là **hộ kinh doanh hay công ty**, đang dùng **nhà cung cấp hóa đơn điện tử nào**, có tài khoản thử nghiệm không | Quyết định cách tính thuế trên hóa đơn và cách kết nối | Cuối GĐ0 |
| B | **Giá trên thực đơn đã gồm thuế chưa**, thuế suất áp dụng | Công thức tính tiền | GĐ1 |
| C | **Máy in**: hãng, model, cắm dây mạng hay USB hay Bluetooth, mấy cái, đặt ở đâu | Cách in tự động | Cuối GĐ0 |
| D | **Máy làm máy chủ**: máy Mac này, hay một máy Windows/mini PC riêng tại quán | Cách cài đặt và sao lưu | GĐ1 |
| E | **Khu chế biến**: bếp nóng, bếp lạnh, quầy bar... món nào về khu nào | Chia phiếu bếp | GĐ1 |
| F | **Thực đơn** (file Excel hoặc ảnh menu), danh sách khu vực và bàn | Nhập dữ liệu thật để thử | GĐ1 |
| G | Có **phí dịch vụ** không, có **làm tròn** tiền không (ví dụ tới 1.000đ) | Công thức tính tiền | GĐ1 |
| H | Quán **đóng cửa mấy giờ** (có bán qua nửa đêm không) | Xác định "ngày bán hàng" cho báo cáo | GĐ1 |
| I | Quy tắc **tích điểm, hạng thành viên** mong muốn | CRM | GĐ3 |

Về pháp lý hóa đơn điện tử: văn bản hiện hành là **Nghị định 254/2026/NĐ-CP** (hiệu lực 01/7/2026, thay Nghị định 123/2020 và 70/2025). Tóm tắt ở mục 5.5. Tôi đọc từ bản đã ký trên cổng Chính phủ nhưng không phải người làm thuế, **cần kế toán của quán và nhà cung cấp hóa đơn xác nhận** trước khi dùng thật.

## 3. Kiến trúc

### Hướng mới: mỗi quán một VPS (quyết định 113, GĐ8)

```
        VPS của quán (tên miền riêng, HTTPS)
        ┌───────────────────────────────┐
        │  Next.js + MySQL + hàng đợi   │──► Hóa đơn điện tử, sao lưu ngoài VPS
        └───────────────▲───────────────┘
                        │ internet, thiết bị ở quán tự gọi ra
   ┌──────────┬─────────┴──┬──────────────┬────────────────┐
┌──┴─────┐ ┌──┴────┐ ┌─────┴─────┐ ┌──────┴──────┐ ┌───────┴────────┐
│Thu ngân│ │Phục vụ│ │Màn hình   │ │ Trạm in     │ │ Máy in nối     │
│        │ │ (app) │ │bếp        │ │ (Win, Mac)  │ │ thẳng internet │
└────────┘ └───────┘ └───────────┘ └──────┬──────┘ └────────────────┘
                                          │ LAN, USB
                                   Máy in hóa đơn, bếp, két
```

Chi tiết và thứ tự làm ở [plans/GD8-vps-tram-in.md](plans/GD8-vps-tram-in.md). Code của chặng 8A (HTTPS, duyệt máy, sao lưu ngoài VPS, bộ cài) đã viết ngày 22/12/2026. **Chưa bán hàng thật trên VPS trước khi cài thử và chạy đủ một ngày** (M8A.1).

Luồng gọi món: ứng dụng phục vụ gửi đơn lên VPS → VPS ghi đơn, đẩy ngay về màn thu ngân của chi nhánh → bấm gửi bếp thì VPS chuyển món tới đúng khu chế biến của chi nhánh đó. Ứng dụng không nối thẳng tới quầy, bếp hay máy in.

### Bản đang chạy: máy chủ tại quán

```
                     Wifi nội bộ của quán
  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐
  │ Thu ngân │  │ Phục vụ  │  │ Màn hình │  │ Chủ quán │
  │ PC/tablet│  │điện thoại│  │   bếp    │  │          │
  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────┬─────┘
       └─────────────┴──────┬──────┴─────────────┘
                            │ trình duyệt web
                   ┌────────▼─────────┐
                   │  MÁY CHỦ TẠI QUÁN │──► Máy in nhiệt (qua mạng, cổng 9100)
                   │  Next.js + MySQL  │
                   └────────┬─────────┘
                            │ chỉ khi có internet
              ┌─────────────┴─────────────┐
              ▼                           ▼
     Nhà cung cấp hóa đơn ĐT      Sao lưu lên cloud
```

### Công nghệ

| Phần | Chọn | Lý do |
|---|---|---|
| Ứng dụng | Next.js (App Router) + TypeScript | Một bộ code cho cả giao diện và xử lý phía máy chủ |
| Cơ sở dữ liệu | MySQL 8.4 + Prisma | Đã có sẵn trên máy; thay đổi cấu trúc luôn qua migration |
| Giao diện | Tailwind + shadcn/ui | Dựng nhanh, dùng tốt trên cảm ứng |
| Kiểm tra dữ liệu | Zod | Một định nghĩa dùng cho cả form và máy chủ |
| Cập nhật tức thời | SSE (máy chủ đẩy sự kiện xuống trình duyệt) | Đủ cho một máy chủ, không cần thêm dịch vụ |
| Đăng nhập | Tự làm: tên + mã PIN cho nhân viên, mật khẩu cho chủ quán, phiên lưu trong MySQL | Không phụ thuộc dịch vụ ngoài, chạy được khi mất internet |
| In | Phiếu bếp: lệnh ESC/POS đi qua Trạm in, hoặc máy chủ gửi thẳng khi đặt tại quán; bật tắt được. Hóa đơn, tạm tính: tạm thời dùng hộp thoại in của trình duyệt, hoặc chọn máy in của quán (quyết định 114) | Phiếu bếp tự in, không hiện hộp thoại. Hóa đơn in được cả khi máy chủ không thấy máy in. Lên VPS thì cả hai đi qua Trạm in (quyết định 115) |
| Kiểm thử | Vitest (công thức tính tiền, trạng thái đơn), Playwright (luồng bán hàng chính) | Phần tiền bạc phải có kiểm thử tự động |

### Hệ quả của việc đặt máy chủ tại quán

- **Địa chỉ truy cập**: các thiết bị mở `http://<địa chỉ máy chủ>:3000`. Cần cố định địa chỉ IP của máy chủ trên bộ phát wifi.
- **Không dựa vào tính năng cần HTTPS** (cài như app thật, quét mã bằng camera trong trình duyệt). Thiết bị chỉ cần "Thêm vào màn hình chính" để có biểu tượng mở nhanh.
- **Sao lưu**: tự động mỗi đêm và mỗi lần kết ca, ghi ra ổ cứng ngoài, đẩy thêm lên cloud khi có internet. Có hướng dẫn khôi phục và phải thử khôi phục thật ít nhất một lần trước khi dùng chính thức.
- **Điện**: nên có bộ lưu điện (UPS) cho máy chủ và bộ phát wifi.
- **Máy chủ nên chính là máy thu ngân**: nếu wifi của quán hỏng, điện thoại phục vụ và màn hình bếp mất kết nối nhưng thu ngân vẫn gọi món, in và thu tiền được.
- **Ứng dụng phục vụ (GĐ7, Flutter)** gọi cùng API JSON với màn thu ngân qua wifi nội bộ, đăng nhập bằng mã phiên lưu trong bảng `sessions` như trình duyệt.
- **Xem báo cáo từ xa**: chưa có trong GĐ0 đến GĐ4. Làm ở GĐ5 qua đường hầm bảo mật (Tailscale hoặc Cloudflare Tunnel).
- **Hóa đơn điện tử và sao lưu cloud** là hai việc duy nhất cần internet, cả hai đều chạy qua hàng đợi và tự gửi lại khi có mạng.

## 4. Mười nguyên tắc để ít phải sửa

Đây là các lỗi thiết kế hay gặp nhất ở phần mềm bán hàng. Áp dụng từ dòng code đầu tiên.

1. **Tiền là số nguyên VND.** Không dùng số thập phân cho tiền. Số lượng dùng `DECIMAL(10,3)`.
2. **Chụp lại tên và giá vào dòng đơn** tại thời điểm gọi món. Đổi giá thực đơn hôm nay không làm sai hóa đơn hôm qua.
3. **Đơn đã thanh toán là bất biến.** Sửa sai bằng chứng từ hoàn/hủy mới, không sửa đè.
4. **Không xóa cứng.** Dữ liệu danh mục thì đánh dấu ngừng dùng; dữ liệu giao dịch thì chỉ hủy kèm lý do.
5. **Tồn kho và điểm tích lũy là sổ ghi biến động**, con số hiện tại là tổng của sổ. Không sửa trực tiếp con số.
6. **Thanh toán là bảng riêng**, một đơn có nhiều lần trả, nhiều hình thức.
7. **Mọi thao tác nhạy cảm ghi nhật ký**: ai, lúc nào, trước và sau. Gồm hủy món đã gửi bếp, giảm giá, hoàn tiền, sửa tồn kho, sửa giá.
8. **Chống bấm trùng và sửa chồng**: mỗi lệnh tạo đơn, thu tiền có mã chống trùng; mỗi đơn có số phiên bản, hai máy cùng sửa một bàn thì máy sau được báo và tải lại.
9. **Việc gửi ra ngoài đi qua hàng đợi** (in, hóa đơn điện tử, sao lưu): có trạng thái, tự thử lại, xem được lỗi.
10. **Cấu hình thay vì viết cứng**: phí dịch vụ, thuế, làm tròn, giờ cắt ngày, mẫu in, quyền hạn đều nằm trong bảng cài đặt.

Thêm các quy ước chung:

- Mọi bảng nghiệp vụ có `branch_id`.
- Giờ lấy theo máy chủ, báo cáo theo "ngày bán hàng" (cắt theo giờ đóng cửa, không cắt lúc 0 giờ).
- **Mã định danh của mọi bản ghi là chuỗi ULID, không dùng số tự tăng.** Khi có nhiều chi nhánh, mỗi quán một máy chủ, dữ liệu gộp về trung tâm sẽ không trùng mã. Mã đơn hiển thị cho người dùng (ví dụ HD-000123) là cột riêng, có tiền tố chi nhánh.
- **Mỗi khoản thu có sẵn cột loại tiền, số tiền gốc và tỷ giá** (mặc định đồng Việt Nam, tỷ giá 1), để thêm thanh toán ngoại tệ không phải sửa bảng.
- **Cột loại món có sẵn giá trị "tính giờ" và "vé buffet"**, dù GĐ1 chưa dùng.
- **Chữ hiển thị cho khách (tên món, mô tả, nhóm) đọc qua một lớp dịch**, mặc định trả về tiếng Việt, để thêm ngôn ngữ không phải sửa từng màn hình.

## 5. Quy tắc nghiệp vụ

### 5.1 Đơn hàng

Loại đơn: `tại bàn`, `mang về`, `giao qua app`.

Hai trạng thái độc lập:

- **Trạng thái đơn**: `đang mở` → `hoàn tất`, hoặc `đã hủy`.
- **Trạng thái thanh toán**: `chưa trả` → `trả một phần` → `đã trả đủ`.

Đơn chỉ `hoàn tất` khi đã trả đủ và không còn món "chờ cân".

| Luồng | Trình tự |
|---|---|
| Ăn xong mới trả | Mở bàn → gọi món → gửi bếp (lặp lại nhiều lần) → in tạm tính → thu tiền → hoàn tất → bàn trống |
| Trả trước tại quầy | Chọn món → thu tiền → tự gửi bếp, in hóa đơn kèm số thứ tự → giao món → hoàn tất |
| Giao qua app | Chọn app, nhập mã đơn của app → chọn món theo bảng giá kênh → gửi bếp → ghi nhận thanh toán "app đối soát" → hoàn tất (chi tiết ở 5.4 "Quy tắc đơn từ app giao đồ ăn") |

### 5.2 Dòng món

Trạng thái: `nháp` (chưa gửi bếp) → `đã gửi` → `đang làm` → `xong` → `đã ra món`, hoặc `đã hủy`.

- Dòng `nháp` sửa, xóa tự do. Dòng đã gửi bếp chỉ hủy được khi có quyền và phải nhập lý do; bếp nhận phiếu báo hủy.
- **Kiểm đồ (khách trả lại trước khi thu tiền)**: đồ lấy trực tiếp (nước đóng chai, bia lon, khăn lạnh) ai gọi món được cũng ghi trả lại được. Món qua bếp chỉ trả lại phần đã mang ra, phải có lý do và quyền hủy món (thu ngân, phục vụ cần PIN quản lý). Phần chưa mang ra dùng hủy món.
- Mỗi lần bấm "gửi bếp" tạo một **phiếu bếp**, tách theo khu chế biến.
- **Món theo cân**: gọi món với số lượng ước tính, đánh dấu "chờ cân". Bếp hoặc thu ngân nhập cân thực tế. Thành tiền = đơn giá × số cân, làm tròn tới đồng. Món đã gửi bếp, đã cân mà cân lại nhẹ hơn thì phải có lý do và quyền hủy món (thu ngân, bếp cần PIN quản lý); cân lại nặng hơn thì không cần.
- **Combo**: dòng cha mang giá; các dòng con giá 0, đi về đúng khu chế biến và dùng để trừ kho. Doanh thu tính trên dòng cha.
- **Topping, lựa chọn** (ít đá, thêm trứng...): gắn vào dòng món, có thể cộng tiền.
- **Món khách gọi qua mã QR** (GĐ5): dòng mới ở trạng thái `chờ xác nhận`, đứng trước `nháp`. Dòng này hiện biểu tượng QR, không in phiếu bếp, không tính vào tạm tính. Phục vụ hoặc thu ngân xác nhận thì dòng chuyển thẳng sang `đã gửi` và in phiếu bếp; bỏ thì dòng đóng lại kèm lý do. Quá hạn mà chưa ai xác nhận thì tự hủy.

Quy tắc màn hình bếp (chi tiết khi làm 2.3, theo màn "Màn hình bếp", "Báo hết món", "Cài đặt màn hình bếp"):

- **Ai dùng**: người có quyền "Cập nhật trạng thái món, báo hết món" (mặc định Bếp, Chủ quán). Màn bếp không tự khóa như màn thu ngân.
- **Món hiện lên**: món có khu chế biến (như phiếu bếp), gửi bếp trong ngày bán hàng hiện tại, chưa xong hoặc xong mà chưa mang ra. Món của đơn đã thanh toán vẫn hiện tới khi làm xong (đơn mang về trả trước). Món đã xong của đơn tại bàn đã thanh toán thì không còn ở cột "Chờ mang ra" vì khách đã dùng xong.
- **Hai cột**: "Chờ chế biến" và "Chờ mang ra". Ba cách xem: theo bàn (thẻ từng bàn, gom các lần gửi), ưu tiên (từng món, món được nhắc lên đầu rồi tới món chờ lâu nhất), gộp theo món (tổng số phần của cùng món kèm bàn nào bao nhiêu).
- **Đổi trạng thái**: chờ → đang làm → xong. Món nhiều phần bấm "Xong 1 suất" để báo từng phần, hoặc "Xong hết"; thẻ bàn có "Xong cả bàn". Bấm lại món đã xong thì trả về đang làm (sửa bấm nhầm), phần đã mang ra giữ nguyên. Cột "Chờ mang ra" có nút "Đã mang ra". Các thao tác này không đổi tiền nên không cần duyệt, không ghi nhật ký và không làm đơn đang mở ở thu ngân bị báo "vừa sửa ở máy khác".
- **Món theo cân** phải nhập số cân ngay trên màn bếp trước khi báo xong; nhập cân ghi nhật ký như ở thu ngân.
- **Thu ngân thấy trạng thái theo bếp**: "Đang làm · xong 1/2", "Xong · chờ mang ra". Thu ngân vẫn bấm mang ra được khi bếp chưa báo xong.
- **Đồng hồ chờ** đếm từ lúc gửi bếp, đổi vàng rồi đỏ theo hai ngưỡng (mặc định 10 và 20 phút). Thẻ bàn lấy món chờ lâu nhất.
- **Báo hủy món** hiện ở đầu màn kèm bàn, món, lý do, người hủy, người duyệt và giờ, tới khi bếp bấm "Đã xem" (tối đa 2 giờ). Báo chuyển, ghép, tách bàn và nhãn "thu ngân nhắc lúc…" hiện tương tự, tắt được ở cài đặt màn.
- **Báo hết món** dùng chung trạng thái "Hết món tạm thời" của thu ngân: báo ở đâu cũng khóa gọi thêm ở mọi nơi (thu ngân, sau này ứng dụng phục vụ và thực đơn QR), phần đã gửi bếp vẫn làm. Chọn tự mở lại đầu ngày bán hàng mới (mặc định) hoặc giữ tới khi mở lại. Ghi ai báo, lúc nào; mở lại thì gọi được ngay.
- **Ẩn món khỏi màn bếp** (bia lon, nước suối, khăn lạnh): áp dụng mọi màn bếp, cần quyền sửa thực đơn (bếp phải có quản lý nhập PIN), ghi nhật ký. Món ẩn vẫn tính tiền và vẫn in phiếu nếu gán khu chế biến.
- **Lọc**: theo khu chế biến, nhóm món, bàn; tìm theo tên món hoặc tên bàn, không cần gõ dấu.
- **Cài đặt riêng từng màn** (lưu trên thiết bị): tên màn, khu chế biến hiện trên màn, cỡ chữ, giữ màn hình sáng, hai ngưỡng đồng hồ, chuông (một tiếng, ba tiếng, lặp tới khi xem), báo chuyển bàn, báo nhắc món, cách xem mặc định, hiện cột "Chờ mang ra".
- **Chuông** kêu khi có phiếu mới hoặc báo hủy; thẻ phiếu mới viền vàng tới khi bấm xem. Trình duyệt chặn âm thanh tự phát nên sau khi mở màn phải bấm "Bật chuông" một lần.
- Chạy trên tablet ngang, tivi, máy tính; không có bố cục điện thoại (quyết định 17).

Quy tắc thông báo từ bếp trên thu ngân (chi tiết khi làm 2.5.2, theo màn "Thông báo, yêu cầu thanh toán"):

- **Chuông trên thanh trên cùng** của màn thu ngân, số đỏ là số thông báo máy này chưa mở xem mà còn phải để ý (món chờ mang ra, món đang hết, món vừa mở bán lại); món đã mang ra, đã hủy thì thôi không tính. Mở danh sách là coi như đã xem. Danh sách giữ thông báo trong ngày bán hàng, mới nhất ở trên, tối đa 50. Thông báo lưu ở máy chủ: máy mở sau, mất mạng rồi có lại vẫn thấy; ứng dụng phục vụ ở GĐ7 dùng chung.
- **Món xong**: mỗi lần bếp báo xong món của một đơn tạo một thông báo, ví dụ "Bàn 5 · 2 Bò lúc lắc đã xong", ghi khu chế biến báo. Báo xong nhiều món cùng lúc thì gom thành "Bàn 5 · 3 món đã xong" kèm danh sách. Đơn tại bàn đã thanh toán thì không báo (bếp bấm xong cho gọn màn).
- **Thông báo món xong tự cập nhật trạng thái**: "Chờ mang ra" (có nút "Đã mang ra" và "Mở đơn"), "Đã mang ra", "Bếp trả về đang làm" (bếp sửa bấm nhầm), "Món đã hủy", "Đơn đã thanh toán". Khách chuyển, ghép, tách bàn sau khi bếp báo thì thông báo ghi thêm "Nay ở Bàn 7" để mang đúng chỗ. "Đã mang ra" chỉ tính đúng phần bếp báo trong thông báo đó. Bấm "Đã mang ra" trên thông báo được cả với đơn mang về đã trả trước; giống bếp, thao tác này không đổi tiền nên không đổi phiên bản đơn.
- **Món hết, mở bán lại**: báo hết ở bất kỳ đâu (màn bếp, máy thu ngân khác) đều có thông báo cho mọi máy thu ngân, kèm ai báo, phần còn chờ bếp làm ở bàn nào và cách tự mở lại. Mở bán lại thủ công cũng có thông báo; tự mở lại đầu ngày bán hàng mới thì không báo. Thông báo hết món đổi sang "Đã mở bán lại" khi món bán lại được.
- **Khi có thông báo mới**: hiện một dòng nhắc ngay dưới chuông trong 6 giây (không che nút Gửi bếp, Thanh toán), bấm vào là mở danh sách; nhiều thông báo tới cùng lúc thì gom một dòng. Kêu một tiếng chuông nhỏ; tắt chuông ở "Tùy chọn hiển thị" của từng máy. Món hết, mở bán lại do chính máy này bấm thì không tính mới, không nhắc, không kêu.

### 5.3 Công thức tính tiền

Tính theo đúng thứ tự này, mỗi bước lưu thành một cột riêng trên đơn:

1. Tiền hàng = tổng (đơn giá × số lượng + topping − giảm giá từng món)
   - Giảm giá từng món theo % hoặc số tiền, có lý do. Giảm theo % thì tự tính lại khi số lượng đổi (hủy bớt, kiểm đồ, tách); giảm theo số tiền không vượt thành tiền của dòng
   - Sửa giá món: dòng món giữ giá gốc và lý do để đối chiếu
2. Giảm giá cả đơn (theo % hoặc số tiền, có lý do và người duyệt)
3. Thu khác: một hoặc nhiều khoản (phí dịch vụ, phụ thu ngày lễ, phí đóng gói...). Mỗi khoản tính theo % × (tiền hàng − giảm giá cả đơn) hoặc một số tiền cố định, có thuế suất riêng. Khoản nào tự áp dụng thì chọn theo loại đơn và khu vực bàn (ví dụ phí phục vụ chỉ cho đơn tại bàn, hoặc chỉ ở Phòng VIP); thu ngân bật tắt được từng khoản trên từng đơn. Đơn đổi loại hoặc đổi bàn thì phần mềm áp lại các khoản tự áp dụng; khoản thu ngân đã tắt trên đơn đó thì giữ tắt. Giá trị và thuế suất của khoản được chụp vào đơn lúc áp dụng
4. Thuế, theo cài đặt của quán (chờ mục A và B):
   - Phương pháp trực tiếp (thường là hộ kinh doanh): hóa đơn không tách dòng thuế, giá bán là giá cuối
   - Phương pháp khấu trừ (thường là công ty): mỗi món có thuế suất riêng, hóa đơn tách giá chưa thuế, thuế suất, tiền thuế; cài đặt "giá đã gồm thuế" hay "cộng thêm thuế"
   - Thuế suất của món là "theo cài đặt chung" hoặc một mức riêng: 10%, 8%, 5%, 0%, không chịu thuế. Thuế suất chung hiện là 8% theo Nghị quyết 204/2025/QH15 và Nghị định 174/2025/NĐ-CP, áp dụng đến hết 31/12/2026; đến ngày 14/12/2026 chưa thấy văn bản gia hạn. Cài đặt lưu ngày tự đổi sang 10%; có văn bản mới thì chỉ sửa ngày. Bia, rượu, thuốc lá không được giảm, luôn 10%
   - Thuế suất được chụp vào dòng món lúc gọi; hóa đơn đã lập giữ thuế suất lúc bán. Khoản thu khác tính thuế theo thuế suất riêng của khoản đó
   - Giá đã gồm thuế: tiền thuế từng mức = tổng tiền các dòng ở mức đó × thuế suất ÷ (1 + thuế suất), tính trước khi làm tròn. Màn thanh toán và hóa đơn hiện bảng thuế theo từng mức (giá chưa thuế, tiền thuế); bản in đánh ký hiệu mức thuế cạnh từng món
   - Cách chia giảm giá cả đơn vào từng mức thuế: chờ kế toán xác nhận (mục A). Trong lúc chờ, phần mềm chia theo tỷ lệ tiền hàng của từng mức thuế; kế toán chốt cách khác thì chỉ sửa hàm tính tiền
5. Làm tròn theo cài đặt, lưu riêng số tiền làm tròn
6. Tổng phải trả = tiền hàng − giảm giá cả đơn + thu khác + thuế cộng thêm (nếu có) ± làm tròn

Công thức này nằm trong một hàm duy nhất, có kiểm thử tự động, được dùng chung cho màn hình, bản in và hóa đơn điện tử.

Quy tắc kênh bán, bảng giá (chi tiết khi làm 2.6, theo màn "Kênh bán, bảng giá"):

- **Kênh bán**: "Tại quán" và "Mang về" có sẵn, không xóa được; đơn tại bàn, đơn mang về tự thuộc hai kênh này. Quán thêm kênh cho từng app giao đồ ăn, ghi % chiết khấu và phí mỗi đơn của app. Nhập đơn của app và đối soát theo quy tắc ở mục 5.4.
- **Giá niêm yết** là giá trên thực đơn. Mỗi **bảng giá** ghi giá riêng cho từng món, từng cỡ món, cả combo; món không có giá riêng trong bảng thì bán theo giá niêm yết. Topping và tiền đổi món trong combo giữ giá chung, không theo bảng giá.
- **Phạm vi của bảng giá**: ngày hiệu lực từ, đến; thứ trong tuần; khung giờ (được qua nửa đêm); khu vực bàn; kênh bán. Để trống điều kiện nào là không giới hạn điều kiện đó. Ngày và thứ tính theo ngày bán hàng; khung giờ 14:00–17:00 gồm món gọi lúc 16:59, không gồm món gọi lúc 17:00. Phạm vi theo nhóm khách làm ở GĐ3 khi có nhóm khách.
- **Tự áp**: lúc gọi món, đúng một bảng giá khớp thì dùng bảng đó. Không bảng nào khớp thì dùng giá niêm yết. Từ hai bảng cùng khớp thì không tự áp: món tính giá niêm yết, đơn hiện nhắc để thu ngân chọn.
- **Giá chốt lúc gọi món**: hết giờ vàng thì món đã gọi giữ giá giờ vàng, món gọi sau tính giá mới thành dòng riêng. Chuyển bàn, ghép, tách, đổi loại đơn không đổi giá món đã gọi; món gọi sau theo khu và kênh mới.
- **Thu ngân đổi bảng giá cho đơn**: chọn giữa các bảng đang cùng khớp (hoặc giữ giá niêm yết) thì làm ngay, lựa chọn giữ tới khi bảng đó hết khớp. Chọn bảng không khớp, hoặc bỏ bảng đang tự áp, là đổi giá nên cần quyền "Sửa giá món tại thu ngân" hoặc PIN quản lý, và giữ cho cả đơn. Khi đổi chọn tính lại món đã gọi hay chỉ món gọi thêm; món đã sửa giá tay giữ nguyên giá tay. Mỗi lần đổi ghi nhật ký.
- **Nhập giá theo công thức**: lấy giá niêm yết hoặc một bảng giá khác, tăng hoặc giảm theo % hay số tiền, làm tròn tới 100, 500, 1.000, 5.000đ; áp cho cả bảng hoặc các món đang lọc, rồi sửa tay từng món. Công thức chỉ để nhập nhanh: đổi giá niêm yết sau đó không tự đổi giá trong bảng.
- **So sánh**: trang quản lý xếp giá niêm yết và các bảng giá cạnh nhau, báo trước hai bảng có lúc cùng khớp.
- **Sửa giá niêm yết từ thu ngân**: cần quyền "Sửa thực đơn, giá, bàn", thu ngân phải có quản lý nhập PIN; ghi nhật ký giá cũ, giá mới, người duyệt. Áp dụng ngay cho món gọi sau ở mọi máy; món đã gọi và giá riêng trong các bảng giá giữ nguyên.

### 5.4 Thanh toán và ca làm việc

- Hình thức: tiền mặt, chuyển khoản (hiện mã VietQR kèm số tiền), thẻ, app đối soát, điểm/voucher (GĐ3). Một đơn trả được bằng nhiều hình thức.
- Chỉ tiền mặt có tiền thừa. Chuyển khoản, thẻ không được lớn hơn số còn phải thu.
- Mỗi lần thu được lưu ngay vào đơn. Thu chưa đủ thì đơn ở trạng thái "đã thu một phần", vẫn gọi thêm món được; sửa đơn mà tổng mới thấp hơn số đã thu thì bị chặn. Hủy một khoản đã thu khi đơn chưa xong cần quyền hoàn tiền (thu ngân: PIN quản lý), ghi nhật ký.
- Trả đủ thì đơn hoàn tất, bàn trống, đơn không sửa được nữa; áp dụng cả khi khách tại bàn trả trước. Khách gọi thêm thì mở đơn mới. Thu tiền thì tự gửi bếp món chưa gửi (theo cài đặt), nên đơn mang về trả trước chỉ vào bếp sau khi thu tiền.
- Chuyển khoản ở GĐ1: mã VietQR theo chuẩn NAPAS, đúng số tiền, nội dung là mã đơn; thu ngân thấy tiền về tài khoản của quán rồi mới bấm "Đã nhận tiền". Tự khớp tiền về làm ở GĐ5.
- Chuyển khoản khi bật Pay2S hoặc SePay (quyết định 130 đến 138): mã QR vẫn do phần mềm tạo, nội dung có mã chi nhánh đứng trước mã đơn, ví dụ `CN1DH000123`. Tiền về đúng đơn, đúng số còn phải thu thì đơn tự hoàn tất và màn thu ngân đang mở tự báo. Thiếu, thừa, sai nội dung, đơn đã thu hoặc đã hủy thì chờ người xử lý. Tắt cả hai thì trở lại đúng cách làm ở gạch đầu dòng trên.
- Chia đều theo đầu người: mỗi phần làm tròn lên 1.000đ, người cuối trả phần còn lại để tổng đúng; mỗi người trả xong lưu ngay.
- Thẻ: máy POS của ngân hàng chạy riêng, phần mềm chỉ ghi nhận số tiền, máy POS, loại thẻ, mã chuẩn chi, 4 số cuối thẻ (không bắt buộc). Không bao giờ nhập số thẻ đầy đủ. Thẻ bị từ chối thì đơn vẫn còn phải thu, thu ngân cho thử lại hoặc đổi hình thức. Kết ca đối chiếu tổng tiền thẻ với phiếu tổng kết của máy POS.
- Chỉ thu ngân, quản lý, chủ quán thu tiền. Phục vụ gửi yêu cầu thanh toán cho thu ngân (GĐ2).
- Thu ngân phải **mở ca** (nhập tiền đầu ca) mới thu tiền được. Mọi khoản thu gắn với ca.
- Quán có một két tiền nên mỗi lúc chỉ có **một ca đang mở** cho cả quán. Ai có quyền thu tiền (thu ngân, quản lý, chủ quán) đều thu vào ca đang mở. Ca đặt tên theo thứ tự trong ngày bán hàng: Ca 1, Ca 2.
- Chưa mở ca vẫn mở bàn, gọi món, gửi bếp, in tạm tính; chỉ không thu tiền, không hủy khoản đã thu, không lập phiếu thu chi. Màn thu ngân nhắc "Chưa mở ca" ở thanh trên và sơ đồ bàn.
- Mở ca: đếm tiền lẻ trong két, nhập tiền đầu ca (gợi ý bằng tiền đầu ca của ca trước). Mở ca thì mở két.
- **Phiếu thu, phiếu chi** trong ca (mua đá, mua rau, trả tiền hàng, tạm ứng, nộp thêm tiền lẻ...): chọn loại, số tiền, người nộp hoặc nhận, ghi chú. Lưu là in phiếu và mở két. Thu ngân tự lập, không cần PIN; mọi phiếu ghi nhật ký và hiện lại khi kết ca. Lập nhầm thì hủy phiếu khi ca chưa kết, cần quyền hoàn tiền (thu ngân: PIN quản lý).
- Tiền mặt lý thuyết = tiền đầu ca + tiền mặt thu trong ca (đã trừ tiền thừa trả khách) + phiếu thu − phiếu chi. Khoản tiền mặt của ca trước bị hủy trong ca này thì trừ vào ca này, vì tiền trả lại khách lấy từ két đang dùng.
- **Kết ca**: phần mềm tính tiền mặt lý thuyết, thu ngân đếm theo từng mệnh giá, phần mềm ghi lại chênh lệch; chênh lệch khác 0 phải ghi lý do. Tiền thẻ đối chiếu theo từng máy POS: thu ngân nhập số trên phiếu tổng kết của máy POS, phần mềm báo lệch. Chuyển khoản, app đối soát chỉ hiện tổng. Đơn đang mở giữ nguyên, tiền thu sau vào ca kế tiếp. Người kết ca không bắt buộc là người mở ca (quản lý kết thay được), phiếu ghi cả hai. Ca đã kết không mở lại, không sửa.
- In phiếu bàn giao ca khi kết ca (mặc định in, bỏ chọn được), in lại được. Chủ quán xem danh sách ca ở Quản lý → Hóa đơn và ca.
- Hoàn tiền sau khi đã trả đủ: tạo chứng từ hoàn, cần quyền quản lý, kéo theo xử lý hóa đơn điện tử tương ứng.

Quy tắc hoàn tiền (chi tiết khi làm 2.2, theo màn "Phiếu hoàn tiền"; cách ghi hóa đơn điện tử chờ kế toán xác nhận, mục C2.2):

- **Hoàn theo một hóa đơn đã thu đủ**, mở từ chi tiết hóa đơn (Quản lý → Hóa đơn và ca). Chọn món và số lượng (món theo cân hoàn được số lẻ), chọn khoản thu khác, hoặc bấm "Hoàn toàn bộ". Một hóa đơn hoàn được nhiều lần cho tới khi hết; mỗi lần là một phiếu hoàn có mã riêng (PH-000001).
- **Số tiền hoàn do phần mềm tính**, không gõ tay: mỗi món hoàn theo tiền khách thực trả cho món đó (đã trừ giảm giá của món và phần giảm giá cả đơn chia cho món, cộng thuế nếu giá chưa gồm thuế), theo tỷ lệ số lượng hoàn. Khoản thu khác hoàn nguyên khoản. Hoàn hết mọi món và khoản thu khác thì tổng các phiếu hoàn bằng đúng số khách đã trả, gồm cả tiền làm tròn.
- **Hình thức hoàn**: mỗi phiếu một hình thức, mặc định là hình thức khách đã trả. Tiền mặt lấy từ két của ca đang mở: lưu phiếu thì in phiếu hoàn và mở két, tiền mặt lý thuyết của ca trừ đi khoản này. Chuyển khoản, thẻ: quán tự chuyển trả hoặc hoàn trên máy POS, phần mềm chỉ ghi nhận.
- **Điều kiện**: cần ca đang mở; cần quyền hoàn tiền (thu ngân phải có quản lý nhập PIN); bắt buộc lý do; ghi nhật ký.
- **Hóa đơn gốc giữ nguyên**: món, tiền, khoản thu của đơn không đổi; chi tiết hóa đơn hiện các phiếu hoàn của nó và số tiền còn hoàn được.
- **Phiếu hoàn không hủy được.** Lập nhầm thì lập phiếu thu trong ca để cân két, ghi rõ lý do.
- **Báo cáo**: tiền hoàn tính vào ngày bán hàng và ca lúc lập phiếu, không sửa doanh thu của ngày đã bán. Báo cáo ngày, báo cáo ca, phiếu bàn giao ca có thêm "Hoàn tiền" (theo hình thức) và "Doanh thu thuần" = doanh thu − hoàn tiền.
- **Hóa đơn điện tử**: mỗi phiếu hoàn kéo theo đúng một yêu cầu gửi nhà cung cấp. Phiếu đầu tiên đã hoàn toàn bộ hóa đơn thì hủy hóa đơn điện tử; các trường hợp khác lập hóa đơn điều chỉnh giảm gồm các món, khoản thu khác được hoàn (số âm). Hóa đơn gốc chưa phát hành (chờ gửi, lỗi) thì chờ phát hành xong rồi mới gửi điều chỉnh, hủy; hóa đơn đã thay thế thì điều chỉnh trên hóa đơn thay thế; hóa đơn đã hủy thì không gửi gì.
- **In phiếu hoàn**: tên quán, "PHIẾU HOÀN TIỀN", mã phiếu, giờ, ca, người lập, người duyệt, hóa đơn gốc, các món hoàn (số lượng, tiền), tổng tiền hoàn, hình thức, lý do, chỗ ký của người lập và khách nhận tiền. In lại được, có chữ "IN LẠI".
- **Danh sách phiếu hoàn** ở Quản lý → Bán hàng → Phiếu hoàn tiền: lọc theo kỳ, tìm theo mã phiếu, mã hóa đơn; tổng tiền hoàn, tỷ lệ trên doanh thu, số phiếu chờ xử lý hóa đơn điện tử; xuất Excel. Cần quyền xem báo cáo; người chỉ xem "của mình" chỉ thấy phiếu mình lập.
- **Điểm khách hàng khi hoàn**. Đơn đã tích điểm được tính lại theo phần tiền còn lại và quy tắc tích điểm của lúc bán. Chênh lệch ghi vào lịch sử điểm của khách.
- **Nhập lại kho khi hoàn**. Nếu món còn dùng được, chọn nhập lại trên phiếu hoàn. Kho cộng theo lượng và giá vốn đã xuất của món trên đơn gốc. Lập phiếu riêng cho phần không nhập lại. Đơn chưa từng ghi xuất kho không tạo tồn mới khi hoàn.

Quy tắc đơn từ app giao đồ ăn (chi tiết khi làm 2.7, theo màn "Đối soát app, giao hàng"; % chiết khấu, phí thật của từng app chờ mục C2.3):

- **Nhập đơn app**: bấm "Đơn từ app" ở thu ngân, chọn app, nhập mã đơn hiện trên app. Bắt buộc có mã. Cùng một app, cùng một mã trong cùng ngày bán hàng mà đơn trước chưa hủy thì không cho nhập lần hai, phần mềm báo đơn đã nhập và mở đơn đó. Khác ngày thì được, vì app dùng lại mã ngắn.
- **Đơn app là một đơn riêng**: không xếp bàn, không có số thứ tự mang về, không ghép, không tách, không đổi loại. Mọi màn hình, phiếu bếp, hóa đơn ghi tên app và mã đơn, ví dụ "GrabFood · GF-123", để đối chiếu khi tài xế tới lấy.
- **Sửa app, mã đơn** được khi đơn còn mở và chưa thu tiền, có ghi nhật ký. Đổi sang app khác thì món đã gọi tính lại theo bảng giá của app mới, món đã sửa giá tay giữ nguyên.
- **Tổng đơn phải khớp số tiền trên app**: giá theo bảng giá của kênh, không tự thêm món khi mở đơn, không tự áp khoản thu khác, không làm tròn. Khuyến mại quán chịu thì ghi bằng giảm giá đơn. Thu ngân so tổng đơn với app trước khi gửi bếp.
- **"App đối soát"** tự có khi nhập đơn app, không cần bật trong cài đặt và chỉ dùng cho đơn app. Khoản này không vào két, không tính vào tiền mặt lý thuyết của ca; kết ca chỉ hiện tổng. Vẫn cần mở ca vì hóa đơn và doanh thu thuộc về ca. Tài xế trả tiền tại quầy thì thu tiền mặt hoặc chuyển khoản như đơn thường; phần đó không tính vào số phải nhận từ app.
- **Chiết khấu và phí** của app chụp lại vào đơn lúc nhập đơn; sửa % ở kênh bán chỉ áp dụng cho đơn nhập sau. Phải nhận của một đơn = tiền ghi "app đối soát" − chiết khấu − phí mỗi đơn. Chiết khấu = tiền ghi "app đối soát" × %, làm tròn tới đồng.
- **Hoàn tiền đơn app**: phiếu hoàn mặc định bằng "app đối soát", nghĩa là app trả lại khách và trừ của quán. Số phải nhận giảm ở ngày lập phiếu hoàn, chiết khấu tính lại trên phần còn lại; hoàn hết thì phí mỗi đơn cũng không tính. Đơn đã nhận tiền rồi mới hoàn thì phần giảm nằm ở lần nhận sau.
- **Đối soát** ở Quản lý → Bán hàng → Đối soát app: chọn kỳ theo ngày bán hàng; mỗi app một dòng gồm số đơn, doanh thu theo giá kênh, hoàn tiền, chiết khấu, phí, phải nhận, đã nhận, còn lại; bấm vào app để xem từng đơn. Kỳ trước còn tiền chưa nhận thì có nhắc. Xuất Excel.
- **Đánh dấu đã nhận**: chọn app và kỳ, mọi đơn chưa nhận được chọn sẵn, bỏ chọn đơn app chưa trả; nhập số tiền app chuyển và ngày nhận. Số app chuyển khác số phải nhận thì ghi lý do (app trừ quảng cáo, thuế, khuyến mại). Mỗi lần nhận có mã riêng (DS-000001). Đánh dấu nhầm thì hủy lần nhận, ghi lý do, các đơn trở về chưa nhận. Có ghi nhật ký.
- Xem và đánh dấu cần quyền xem báo cáo của cả quán (quản lý, chủ quán). Khi đã cấu hình quỹ ngân hàng mặc định, lần nhận tiền app ghi vào quỹ theo số thực nhận và ngày nhận. Hủy lần nhận thì ghi bút toán ngược ở quỹ ban đầu.

### 5.5 Hóa đơn điện tử

- Đơn trả đủ → tạo bản ghi hóa đơn ở trạng thái `chờ gửi` → hàng đợi gửi sang nhà cung cấp → `đã phát hành` (lưu mã tra cứu, mã cơ quan thuế) hoặc `lỗi` (tự thử lại, có màn hình theo dõi).
- Mất internet: vẫn bán và in hóa đơn bán hàng bình thường, hóa đơn điện tử gửi bù khi có mạng. Thời hạn gửi bù cho phép cần nhà cung cấp xác nhận.
- Khách cần hóa đơn công ty: nhập tên, mã số thuế, địa chỉ, email ngay ở màn thanh toán.
- Phần kết nối viết thành một lớp riêng theo từng nhà cung cấp, đổi nhà cung cấp không ảnh hưởng phần bán hàng.

Tóm tắt Nghị định 254/2026/NĐ-CP, những điểm ảnh hưởng tới thiết kế (cần kế toán xác nhận):

| Nội dung | Quy định | Ảnh hưởng tới phần mềm |
|---|---|---|
| Ai phải dùng | Ngành ăn uống dùng hóa đơn từ máy tính tiền. Hộ kinh doanh bắt buộc khi doanh thu trên 1 tỷ đồng/năm; doanh nghiệp không có ngưỡng | Câu hỏi mục A quyết định quán thuộc diện nào |
| Thời hạn gửi dữ liệu | Hóa đơn có mã: gửi trong ngày. Hóa đơn không mã: chậm nhất ngày làm việc tiếp theo | Hàng đợi gửi bù phải cảnh báo khi hóa đơn sắp quá hạn |
| Nội dung bắt buộc | Tên, địa chỉ, mã số thuế người bán; tên hàng, đơn giá, số lượng, giá thanh toán; thời điểm lập; mã cơ quan thuế hoặc dữ liệu tra cứu. Người nộp thuế khấu trừ phải tách giá chưa thuế, thuế suất, tiền thuế | Quyết định mẫu hóa đơn và công thức thuế ở mục 5.3 |
| Thông tin người mua | Chỉ ghi khi người mua yêu cầu. Không có thì ghi "Bán cho người tiêu dùng" | Ô thông tin xuất hóa đơn là tùy chọn |
| Cách giao hóa đơn | Gửi điện tử hoặc đưa đường dẫn, mã QR tra cứu | In mã tra cứu lên hóa đơn giấy |
| Chữ ký số | Không bắt buộc với hóa đơn máy tính tiền | Giảm việc phải làm khi kết nối |
| Sự cố | Bất khả kháng: lập và gửi trong 3 ngày làm việc sau khi khắc phục, phải lưu chứng cứ | Lưu nhật ký thời gian mất kết nối |
| Mất internet tại quán | Nghị định không có khoản riêng | Phải hỏi cơ quan thuế hoặc nhà cung cấp hóa đơn |

Thuế hộ kinh doanh từ 01/01/2026: bỏ thuế khoán, chuyển sang kê khai (Nghị quyết 198/2025/QH15); ngưỡng doanh thu không chịu thuế là 1 tỷ đồng/năm. Mức thuế cụ thể tôi chưa đọc từ văn bản gốc, kế toán của quán cần xác nhận.

Quy tắc phát hành (chi tiết khi làm 2.1, theo bộ giao diện "Hóa đơn điện tử"; các điểm về thuế chờ kế toán xác nhận, mục C2.2):

- **Bật phát hành**: chọn nhà cung cấp trong cài đặt hóa đơn điện tử. Chưa bật thì đơn trả đủ vẫn có hóa đơn "chờ gửi" nhưng không gửi đi và không cảnh báo hạn; bật lên thì gửi tất cả hóa đơn đang chờ. Trong lúc chưa có tài khoản thật (C2.1) dùng nhà cung cấp "Thử nghiệm" để tập và kiểm thử; nhà cung cấp thử có chế độ giả lập mất mạng, lỗi dữ liệu.
- **Thời điểm lập** trên hóa đơn điện tử là lúc thu đủ tiền, kể cả khi gửi bù sau khi có mạng.
- **Nội dung gửi đi** lấy từ hàm tính tiền duy nhất (mục 5.3), tổng các dòng khớp đúng tổng tiền của đơn:
  - Mỗi món một dòng: tên, đơn vị, số lượng, đơn giá (gồm topping), giảm giá của dòng, thành tiền, thuế suất.
  - Giảm giá cả đơn thành dòng "Giảm giá" âm, tách theo từng mức thuế đúng như phần chia trong hàm tính tiền.
  - Mỗi khoản thu khác một dòng, theo thuế suất riêng của khoản.
  - Tiền làm tròn thành dòng "Làm tròn", không chịu thuế.
  - Phương pháp khấu trừ: từng dòng có giá chưa thuế và tiền thuế; tiền thuế của các dòng cộng lại đúng bằng tiền thuế từng mức. Phương pháp trực tiếp: hóa đơn bán hàng, không tách thuế.
  - Không có thông tin người mua thì để nhà cung cấp ghi "Người mua không lấy hóa đơn" hoặc "Bán cho người tiêu dùng" theo mẫu đã đăng ký.
- **Hạn gửi** theo cài đặt: "trong ngày lập" (mặc định, hết 23:59 ngày thu tiền) hoặc "ngày làm việc tiếp theo" (bỏ thứ bảy, chủ nhật). Còn dưới 3 giờ (cài được) thì báo vàng "sắp quá hạn"; quá hạn thì báo đỏ.
- **Lỗi mạng** (mất internet, nhà cung cấp không trả lời): hóa đơn giữ "chờ gửi", tự thử lại, khoảng chờ tăng dần tối đa 10 phút, thử liên tục trong 7 ngày. Lần gửi đầu tiên thành công sau khi có mạng lại thì các hóa đơn đang chờ được gửi ngay, không chờ tới lượt. Mỗi đợt mất kết nối ghi nhật ký giờ bắt đầu, giờ kết thúc, số lần lỗi, lỗi cuối, để làm chứng cứ khi gửi trễ.
- **Lỗi dữ liệu** (mã số thuế người mua sai, thiếu mã số thuế của quán...): dừng thử lại, báo đỏ. Người xử lý sửa thông tin người mua (tra cứu theo mã số thuế) rồi bấm "Phát hành lại"; chọn nhiều hóa đơn để phát hành lại một lượt.
- **In**: hóa đơn đã phát hành in mã tra cứu và mã QR tra cứu (theo mẫu in). Chưa phát hành kịp thì in dòng "Hóa đơn điện tử đang phát hành"; in lại sau khi phát hành sẽ có mã.
- **Tra cứu mã số thuế** đi qua nhà cung cấp hóa đơn điện tử (quyết định 27), có ở màn thanh toán và màn xử lý lỗi. Mất mạng thì nhập tay.
- **Sai sót sau khi phát hành**: cần quyền hoàn tiền (thu ngân phải có PIN quản lý), bắt buộc lý do, ghi nhật ký. "Thay thế": lập hóa đơn mới thay hóa đơn sai thông tin người mua. "Điều chỉnh": điều chỉnh thông tin người mua; điều chỉnh tiền đi cùng phiếu hoàn tiền (2.2). "Hủy": chỉ khi nhà cung cấp cho phép. Hóa đơn gốc đổi sang "đã thay thế", "đã điều chỉnh", "đã hủy". Dùng loại nào cho trường hợp nào chờ kế toán xác nhận.
- **Ai làm gì**: xem và phát hành lại cần quyền xem báo cáo cả quán; sửa cài đặt hóa đơn điện tử cần quyền hệ thống.

### 5.6 Phân quyền

Chủ quán (admin) có quyền vào `/quan-ly`. Quản lý và Thu ngân chỉ dùng `/thu-ngan`. Bếp vào `/bep`. Phục vụ đăng nhập bằng ứng dụng Flutter, đích `/phuc-vu` là màn hình của ứng dụng. Màn đăng nhập web dùng tên đăng nhập và PIN hoặc mật khẩu. Danh sách tài khoản và bàn phím số dành cho màn khóa sau khi nhân viên đã đăng nhập.

| Khả năng | Chủ quán | Quản lý | Thu ngân | Phục vụ | Bếp |
|---|:-:|:-:|:-:|:-:|:-:|
| Gọi món, gửi bếp | ✓ | ✓ | ✓ | API ứng dụng | |
| Xem và tạo lịch hẹn tại POS | ✓ | ✓ | ✓ | | |
| Thu tiền, mở và kết ca | ✓ | ✓ | ✓ | | |
| Hủy món đã gửi bếp, trả lại món bếp đã làm, cân lại nhẹ hơn, giảm giá, sửa giá tại POS, mở két | ✓ | ✓ | cần PIN quản lý | | |
| Hoàn tiền, hủy đơn đã trả | ✓ | ✓ | | | |
| Xem báo cáo ca đang mở tại POS, xếp lịch làm việc | ✓ | ✓ | | | |
| Cập nhật trạng thái món trên màn bếp | ✓ | | | | ✓ |
| Quản trị thực đơn, bảng giá, bàn và kho | ✓ | | | | |
| Báo cáo doanh thu toàn quán, lãi lỗ | ✓ | | | | |
| Hồ sơ nhân viên, chấm công, bảng lương, phân quyền, cài đặt | ✓ | | | | |

Quản lý chọn **Điều hành ca** ngay trên POS. Quyền duyệt bằng PIN cho từng thao tác phụ thuộc quyền bán hàng. Sửa giá niêm yết tại quầy và ẩn món trên màn bếp có thể dùng PIN của Quản lý có quyền sửa giá đầy đủ. Lịch hẹn ở **Phòng bàn** dùng chung phiếu đặt bàn với trang quản trị.

Hạn mức giảm giá của thu ngân (người có quyền giảm giá ở mức "cần PIN quản lý"): chủ quán cài số % và số tiền tối đa thu ngân tự giảm không cần PIN, riêng cho giảm giá món và giảm giá cả đơn. Giảm theo % so với hạn mức %, giảm theo số tiền so với hạn mức tiền. Mặc định là 0, nghĩa là mọi lần giảm giá của thu ngân đều cần PIN quản lý như bảng trên. Bỏ giảm giá không cần duyệt. Sửa giá món theo quyền riêng "Sửa giá món tại thu ngân".

- **Sao chép vai trò**: chỉ sao chép các quyền trong phạm vi vai trò mới. Quyền truy cập trang Quản lý và quyền Điều hành ca không truyền sang vai trò sao chép. Không chép người dùng sang. Vai trò Phục vụ không sao chép được: mỗi chi nhánh dùng một vai trò Phục vụ, không chia theo tầng (quyết định 121).
- **Giờ được đăng nhập** đặt riêng cho từng người, để trống là không giới hạn, phải nhập đủ cả giờ bắt đầu và giờ kết thúc; khoảng giờ qua nửa đêm được (ví dụ 16:00 đến 02:00, tính theo giờ Việt Nam). Ngoài giờ thì không đăng nhập, không mở khóa màn hình và không dùng mã PIN để duyệt thao tác cho người khác. Đang đăng nhập mà hết giờ thì phiên kết thúc: thao tác kế tiếp đưa về màn đăng nhập, phần đã lưu (món đã gọi, tiền đã thu) giữ nguyên. Người có vai trò Chủ quán không bị giới hạn giờ.
- Tùy chọn giới hạn báo cáo của cá nhân chỉ thu hẹp phạm vi. Quyền cũ trong dữ liệu không cho phép Thu ngân hoặc Quản lý vào trang quản trị.

### 5.7 Chuyển bàn, ghép bàn, tách bàn, tách hóa đơn

Nguyên tắc chung cho cả bốn thao tác:

- Chỉ làm được trên đơn **đang mở và chưa thu đồng nào**. Đơn đã thu một phần thì chỉ được làm đơn nhận (đơn đích) khi ghép.
- Món đã gửi bếp **giữ nguyên trạng thái**, bếp không phải làm lại. Bếp nhận một phiếu thông báo ngắn (ví dụ "Bàn 3 chuyển sang Bàn 7") nếu bật trong cài đặt.
- Tổng tiền hàng của tất cả các đơn trước và sau thao tác phải bằng nhau. Có kiểm thử tự động cho điều này. Giảm giá cả đơn, thu khác theo %, thuế và làm tròn tính lại theo từng đơn, nên tổng phải trả có thể lệch vài đồng do làm tròn.
- Mỗi thao tác ghi nhật ký: ai làm, lúc nào, từ đâu sang đâu, những món nào.

| Thao tác | Cách hoạt động |
|---|---|
| **Chuyển bàn** | Đổi bàn của đơn sang một bàn trống. Bàn cũ trở về trống. Nếu bàn đích đang có khách, phần mềm hỏi có muốn ghép không. |
| **Ghép bàn (gộp đơn)** | Chọn một hoặc nhiều đơn nguồn và một đơn đích. Toàn bộ món chuyển sang đơn đích. Đơn nguồn đóng lại với trạng thái "đã ghép" và ghi rõ ghép vào đơn nào. Thu ngân chọn: giải phóng bàn nguồn, hoặc giữ bàn nguồn gắn với đơn đích (nhóm khách ngồi nhiều bàn, một hóa đơn). |
| **Tách bàn** | Chọn món và số lượng cần tách, chuyển sang một bàn khác (bàn trống thì tạo đơn mới, bàn có khách thì nhập vào đơn của bàn đó). |
| **Tách hóa đơn** | Như tách bàn nhưng đơn mới vẫn ở cùng bàn. Một bàn có thể có nhiều hóa đơn, thanh toán riêng từng cái. |

Chi tiết khi tách:

- Tách một phần số lượng: dòng "5 bia" tách 2 thì dòng gốc còn 3, đơn mới có dòng 2, dòng mới ghi nhớ nó tách từ dòng nào.
- Combo tách nguyên cả combo, không tách lẻ món con. Món theo cân tách nguyên dòng.
- Topping, ghi chú và giảm giá từng món đi theo dòng món.
- Giảm giá cả đơn theo %: áp dụng cho cả hai đơn. Giảm giá cả đơn theo số tiền: ở lại đơn gốc, phần mềm nhắc thu ngân kiểm tra lại. Tách vào một đơn đang có sẵn thì đơn đó giữ giảm giá của chính nó.
- Đơn mới tạo khi tách tự áp các khoản thu khác theo loại đơn và khu vực bàn của nó.
- Ghép đơn: đơn nguồn đang có giảm giá cả đơn thì phải bỏ giảm giá trước khi ghép, để không mất giảm giá mà thu ngân không biết. Đơn nhận giữ giảm giá và thu khác của nó, áp cho toàn bộ món sau khi ghép.
- Khách hàng gắn với đơn gốc được sao sang đơn mới, sửa được.

### 5.8 Hóa đơn và báo cáo

- **Hóa đơn** là đơn đã thu đủ tiền. Hóa đơn thuộc **ngày bán hàng lúc thu đủ tiền**, không theo lúc mở bàn. Giờ cắt ngày 04:00: đơn trả lúc 01:00 sáng 15/12 tính vào ngày 14/12; đơn mở 03:50 nhưng trả lúc 04:20 tính vào ngày 15/12. Báo cáo cuối ngày đã in lúc đóng cửa không đổi vì đơn trả sau giờ cắt.
- **Doanh thu** = tổng phải trả của các hóa đơn trong kỳ (đã trừ giảm giá, đã cộng thu khác, thuế cộng thêm, làm tròn). Tiền đã thu trước của đơn chưa xong chưa tính vào doanh thu ngày, nhưng tiền mặt vẫn vào két của ca (mục 5.4).
- **Theo hình thức thanh toán** lấy các khoản thu của chính các hóa đơn đó, nên tổng các hình thức luôn bằng doanh thu.
- Tổng hợp tách từng bước như công thức tính tiền (mục 5.3): tiền hàng trước giảm giá, giảm giá món, giảm giá cả đơn, thu khác, thuế, làm tròn, doanh thu.
- **Hủy món** tính theo lúc hủy trong ngày bán hàng, chỉ tính món đã gửi bếp (món chưa gửi bếp xóa đi không tính). Hủy cả đơn thì các món đã gửi bếp của đơn đó cũng tính là hủy món, lý do là lý do hủy đơn. Giá trị món hủy = (đơn giá + topping) × số lượng hủy.
- **Hàng hóa bán ra**: số lượng và thành tiền (sau giảm giá từng món, trước giảm giá cả đơn) của các món trong hóa đơn, trừ phần khách trả lại khi kiểm đồ. Combo tính một dòng, không tính món con.
- **Danh sách hóa đơn** hiện cả đơn đã hủy và đơn đã ghép để tra cứu, nhưng doanh thu chỉ tính hóa đơn đã thu đủ. Lọc theo ngày, ca, bàn, nhân viên, hình thức; xem chi tiết; in lại (ghi "IN LẠI", ghi nhật ký); xuất Excel.
- **Báo cáo ca**: số liệu của ca (hóa đơn thu đủ trong ca, tiền mặt trong két, phiếu thu chi, hàng hóa, hủy món trong giờ ca). Ca đang mở xem và in được số liệu tới lúc đó.
- **Báo cáo cuối ngày**: tổng hợp, theo hình thức, theo loại đơn, theo ca, thu chi, hàng hóa, hủy món theo lý do, đơn hủy. In ra máy in hóa đơn (khổ giấy cuộn) hoặc in A4 từ trình duyệt; xuất Excel.
- **Phân quyền xem**. Chủ quán xem danh sách hóa đơn và báo cáo trong Quản lý. Quản lý chỉ xem báo cáo ca đang mở từ POS. Khi hoàn hóa đơn cũ cần nhập chính xác mã trên phiếu.
- **Trang Tổng quan**: doanh thu, số hóa đơn, lượt khách, bàn đang dùng và khách đang ngồi, món bán chạy, hủy món theo lý do, doanh thu 14 ngày gần nhất, tiền mặt lý thuyết trong két của ca đang mở. So sánh doanh thu hôm nay với cùng thứ tuần trước, tính tới cùng giờ.

**Báo cáo vận hành (2.10)** gồm ba trang: "Bán hàng theo kỳ", "Hủy món, giảm giá, hoàn tiền", "Dấu hiệu bất thường". Chọn kỳ: hôm nay, hôm qua, 7 ngày, tháng này, tháng trước, hoặc từ ngày đến ngày (tối đa một năm). Cả ba cần quyền xem báo cáo của cả quán và xuất được Excel.

- **Bán hàng theo kỳ**: cùng một tập hóa đơn xem theo năm cách, tổng của cách nào cũng bằng doanh thu của kỳ:
  - *Thời gian*: theo ngày bán hàng, theo giờ trong ngày, theo thứ, theo tháng. Giờ và thứ lấy lúc thu đủ tiền.
  - *Nhân viên*: doanh thu tính cho nhân viên phụ trách đơn. Cột "tiền đã thu" tính cho người bấm thu tiền.
  - *Món*: số lượng, tiền giảm, thành tiền (sau giảm giá từng món, trước giảm giá cả đơn), tỷ trọng, gộp được theo nhóm món. Riêng cách xem này tổng là tiền hàng, không phải doanh thu.
  - *Phòng bàn*: đơn ngồi nhiều bàn tính cả cho bàn chính (bàn đầu tiên lúc thu tiền), không chia. Có thời gian ngồi trung bình. Đơn mang về, đơn app để dòng riêng.
  - *Kênh bán*: tại quán, mang về, từng app. **Còn lại = doanh thu − tiền hoàn trong kỳ − chiết khấu app − phí app.** Chiết khấu và phí lấy đúng số ở trang Đối soát app. Xem lãi sau khi trừ thêm giá vốn ở **Tài chính → Lãi lỗ → Lãi theo kênh**.
- **Hủy món, giảm giá, hoàn tiền**: mỗi loại xem tổng, theo lý do, theo người làm, từng lần kèm người duyệt.
  - Hủy món: như quy tắc hủy món ở trên. Kèm danh sách đơn hủy cả đơn. Món khách trả lại khi kiểm đồ và món cân lại nhẹ hơn liệt kê riêng, không cộng vào tiền hủy món.
  - Giảm giá: lấy ở các hóa đơn thu đủ tiền trong kỳ, gồm giảm giá món và giảm giá cả đơn, nên khớp với báo cáo cuối ngày. Sửa giá món liệt kê riêng, không cộng vào tiền giảm giá.
  - Hoàn tiền: các phiếu hoàn lập trong kỳ.
- **Dấu hiệu bất thường**: liệt kê để chủ quán xem lại, không chặn thao tác, không kết luận ai làm sai.
  - *Hủy món sau khi in tạm tính*: so với lần in tạm tính **đầu tiên** của đơn, vì hủy món rồi in lại là cách che dấu dễ gặp nhất. Đơn tách ra, đơn nhận ghép giữ mốc này của đơn gốc. Hủy cả đơn tính một lần.
  - *In tạm tính nhiều lần*: từ 2 lần trở lên, hiện số tiền từng lần in. Tổng giảm mà không phải do khách trả lại món khi kiểm đồ thì đánh dấu đỏ.
  - *Đơn mở quá lâu*: quá 3 giờ từ lúc mở tới lúc thu đủ hoặc hủy; đơn đang mở thì tính tới lúc xem.
  - *Mở két không có giao dịch*: thu ngân bấm "Mở két", in thử có mở két, hoặc mở két để đếm tiền mà 30 phút sau chưa kết ca. Mở két do thu tiền, phiếu thu chi, phiếu hoàn, mở ca, kết ca không tính.
  - *Tỷ lệ hủy món, giảm giá theo nhân viên*: tỷ lệ hủy = tiền món hủy ÷ tiền hàng (gồm món hủy); tỷ lệ giảm = tiền giảm giá ÷ tiền hàng. Xem theo người thao tác hoặc theo nhân viên phụ trách đơn. Đánh dấu khi gấp 2 lần phần còn lại của quán và có từ 3 lần trở lên.
  - Số lần in, số giờ, số lần gấp đổi được trong Cài đặt.
- **Mở két ngoài giao dịch**: nút "Mở két" trong menu ca của thu ngân, phải chọn lý do (đổi tiền lẻ, kiểm tra tiền, khác), theo quyền "Mở két không có giao dịch" (thu ngân cần PIN quản lý), ghi nhật ký.

### 5.9 Xuất toàn bộ dữ liệu

- Dữ liệu là của quán (cải tiến #16): người có quyền "Xuất toàn bộ dữ liệu" (mặc định chỉ chủ quán) tải về một file Excel nhiều trang bất cứ lúc nào. Mỗi lần xuất ghi vào nhật ký.
- **Danh mục** luôn xuất đủ, kể cả mục đã ngừng: thực đơn, combo, topping, khu chế biến, khu vực và bàn, hình thức thanh toán, thu khác, lý do hủy, khách hàng, người dùng, vai trò và quyền, cài đặt. Trang "Thực đơn" và "Bàn" cùng mẫu với file nhập nên dùng để nhập lại được.
- **Giao dịch** chọn "Toàn bộ" hoặc một khoảng ngày bán hàng: đơn hàng (gồm đơn hủy, đơn ghép, đơn đang mở), món trong đơn, thanh toán, ca, phiếu thu chi, hóa đơn điện tử, nhật ký thao tác. Đơn thuộc ngày theo cùng quy tắc với danh sách hóa đơn (mục 5.8): đơn đã thu đủ theo lúc thu đủ, đơn hủy theo lúc hủy, đơn đang mở theo lúc mở.
- Không xuất mã PIN, mật khẩu, phiên đăng nhập. Tiền là số đồng, giờ theo giờ Việt Nam, mỗi dòng có mã đơn để nối các trang với nhau. Trang quá 1 triệu dòng tự sang trang tiếp theo.

### 5.10 Sao lưu và cài đặt tại quán

- **Khi nào sao lưu**: mỗi đêm ngay sau giờ cắt ngày (luôn bật; máy tắt qua đêm thì sao lưu ngay khi bật lại), sau mỗi lần kết ca (mặc định bật, tắt được; chạy sau khi kết ca 2 phút để không làm chậm việc in phiếu bàn giao), và khi bấm "Sao lưu ngay".
- **Lưu ở đâu**: mỗi bản lưu trước trên máy chủ (thư mục sao lưu trong `.env`), kiểm tra trọn vẹn ngay sau khi lưu, rồi chép sang **ổ cứng ngoài** nếu đã khai báo đường dẫn. Ổ ngoài không cắm thì bản trên máy chủ vẫn còn, phần mềm báo lỗi và tự thử chép lại; cắm ổ rồi bấm "Chạy lại" là chép được. Thư mục trên ổ ngoài phải có sẵn, phần mềm không tự tạo (tránh ghi nhầm vào ổ trong khi ổ ngoài chưa cắm).
- **Giữ bao nhiêu bản**: giữ số bản gần nhất theo cài đặt (mặc định 30, chọn từ 7 đến 90) ở từng nơi, bản cũ hơn tự xóa.
- **Báo lỗi**: người có quyền hệ thống thấy cảnh báo ở đầu trang quản lý và trên Tổng quan: màu đỏ khi lần sao lưu hoặc lần chép ra ổ ngoài gần nhất bị lỗi; màu vàng khi đã hơn 30 giờ chưa có bản mới, hoặc đang không thấy ổ cứng ngoài. Cảnh báo tự hết khi lần sau thành công. Gửi thông báo về điện thoại chủ quán làm ở GĐ5 (5.7.5).
- **Khôi phục** chỉ làm trên máy chủ bằng lệnh, theo "Hướng dẫn khôi phục" in ra đặt cạnh máy chủ (trang in trong phần mềm điền sẵn đường dẫn và tên cơ sở dữ liệu của quán). Không có nút khôi phục trên giao diện web vì khôi phục ghi đè toàn bộ dữ liệu và phải dừng phần mềm. Lệnh khôi phục: kiểm tra file trọn vẹn trước, tự tạo cơ sở dữ liệu nếu máy mới chưa có, tự sao lưu dữ liệu đang có trước khi ghi đè cơ sở dữ liệu chính, thiếu xác nhận thì không chạy.
- **Chạy như dịch vụ**: máy chủ chạy phần mềm bằng trình quản lý dịch vụ của hệ điều hành: tự chạy khi bật máy (không cần đăng nhập vào máy), tự chạy lại sau khoảng 10 giây đến 1 phút nếu bị tắt do lỗi. Có tập lệnh cài cho macOS, Windows và Linux; chọn theo máy chủ của quán (mục 2, D).
- **Khi chạy trên VPS** (GĐ8 · 8A.6, 8A.7): thay ổ cứng ngoài bằng một nơi giữ ngoài VPS. Bản sao được mã hóa trên VPS rồi mới gửi. Trang quản lý báo đỏ khi chưa khai báo nơi giữ hoặc gửi lỗi, báo vàng khi quá 30 giờ chưa có bản ngoài mới. Địa chỉ mở phần mềm là tên miền của quán, máy mới phải được duyệt một lần (quyết định 118). Lên bản mới bằng một lệnh, bản mới không chạy được thì tự quay về bản cũ.
- **Địa chỉ mở phần mềm**: phục vụ dùng ứng dụng nên không cần địa chỉ. Máy thu ngân, bếp, quản lý gõ tên miền của quán (hoặc địa chỉ máy chủ khi đặt tại quán) vào trình duyệt. Trang quản lý không có khung địa chỉ, mã QR hay cách thêm biểu tượng (quyết định 120).
- **Biểu tượng mở nhanh**: phần mềm có tên và biểu tượng riêng khi "Thêm vào màn hình chính".

## 6. Cấu trúc dữ liệu

Thiết kế đủ cho cả 5 giai đoạn ngay từ đầu, nhưng mỗi giai đoạn chỉ tạo các bảng của giai đoạn đó. Tên bảng dùng tiếng Anh.

Hai bảng được tạo sớm từ GĐ1 vì màn hình thu ngân cần: `customers` (bản tối giản: tên, số điện thoại) và `cash_transactions` (phiếu thu, chi trong ca).

**Hệ thống**

| Bảng | Nội dung chính |
|---|---|
| `branches` | Chi nhánh (hiện chỉ có 1) |
| `users`, `roles`, `role_permissions`, `sessions` | Nhân viên, mã PIN, vai trò, quyền, phiên đăng nhập |
| `settings` | Cài đặt dạng khóa và giá trị theo chi nhánh |
| `audit_logs` | Nhật ký thao tác: ai, lúc nào, đối tượng, trước, sau, lý do |
| `sequences` | Bộ đếm mã đơn, số thứ tự theo ngày |
| `outbox_jobs` | Hàng đợi: in, hóa đơn điện tử, sao lưu; trạng thái, số lần thử, lỗi |
| `stations`, `printers` | Khu chế biến; máy in (địa chỉ, khổ giấy, dùng cho việc gì) |

**Thực đơn**

| Bảng | Nội dung chính |
|---|---|
| `categories` | Nhóm món |
| `products` | Món: loại (thường, combo), bán theo cân, đơn vị, giá gốc, thuế suất (theo cài đặt chung hoặc mức riêng), khu chế biến, còn bán hay hết |
| `combo_items` | Các món thành phần của combo và số lượng |
| `modifier_groups`, `modifiers`, `product_modifier_groups` | Nhóm lựa chọn và topping, gắn với món |
| `sales_channels` | Kênh bán: tại quán, mang về (có sẵn), GrabFood, ShopeeFood...; % chiết khấu và phí mỗi đơn của app |
| `price_lists`, `price_list_items` | Bảng giá: ngày hiệu lực, thứ, khung giờ, khu vực bàn, kênh; giá riêng của từng món, từng cỡ món |

**Bán hàng**

| Bảng | Nội dung chính |
|---|---|
| `areas`, `tables` | Khu vực, bàn, số chỗ, vị trí trên sơ đồ |
| `orders` | Mã, loại, kênh, bảng giá thu ngân chọn, khách, hai trạng thái, số khách, các cột tiền (tiền hàng, giảm giá, phí dịch vụ, thuế, làm tròn, tổng, đã trả), ngày bán hàng, ca, đơn app (mã đơn của app, tên app, % chiết khấu và phí đã chụp lại), đã ghép vào đơn nào, số phiên bản |
| `order_tables` | Đơn nào đang ngồi bàn nào. Một đơn nhiều bàn, một bàn nhiều đơn |
| `order_items` | Tên, giá và thuế suất đã chụp lại, bảng giá đã dùng và giá niêm yết lúc gọi, số lượng, chờ cân, dòng cha (combo), tách từ dòng nào, ghi chú, trạng thái, nguồn gọi (thu ngân, phục vụ, mã QR), phiếu bếp, thông tin hủy |
| `order_item_modifiers` | Lựa chọn và topping của dòng món, đã chụp lại tên và giá |
| `order_discounts` | Giảm giá: loại, giá trị, lý do, người duyệt |
| `kitchen_tickets` | Phiếu bếp: đơn, khu chế biến, lần gửi, giờ gửi |
| `notifications` | Thông báo cho thu ngân (và ứng dụng phục vụ ở GĐ7): loại (món xong, hết món, mở bán lại), đơn, nội dung đã chụp lại, các món kèm số đã xong, người tạo, giờ |
| `payment_methods`, `payments` | Hình thức; từng lần thu: số tiền, ca, mã tham chiếu (mã chuẩn chi và 4 số cuối thẻ, nội dung chuyển khoản), mã chống trùng |
| `refunds`, `refund_items` | Chứng từ hoàn tiền |
| `app_receivables` | Khoản phải nhận từ app: mỗi đơn app thu đủ một dòng, mỗi phiếu hoàn qua app một dòng âm; tiền ghi "app đối soát", chiết khấu, phí, phải nhận, đã nhận ở lần nào |
| `app_receipts` | Lần nhận tiền từ app: mã, kênh, kỳ của các đơn, ngày nhận, số phải nhận, số app chuyển, lý do lệch, người ghi, thông tin hủy |
| `shifts` | Ca: người mở, tiền đầu ca, tiền lý thuyết, tiền đếm được, chênh lệch |
| `einvoices` | Hóa đơn điện tử: đơn, trạng thái, nhà cung cấp, mã tra cứu, mã cơ quan thuế, thông tin người mua, lỗi |

**Bổ sung sau khi đối chiếu KiotViet**

| Bảng | Nội dung chính | GĐ |
|---|---|:-:|
| `product_variants` | Thuộc tính món (cỡ nhỏ, vừa, lớn), mỗi biến thể có mã và giá riêng | 1 |
| `combo_groups`, `combo_group_items` | Combo tùy chọn: các nhóm món, số món được chọn tối thiểu và tối đa mỗi nhóm | 1 |
| `product_images`, `product_tags` | Ảnh và nhãn món | 1 |
| `default_order_items` | Món tự thêm khi mở đơn (khăn lạnh, trà đá) | 1 |
| `surcharges`, `order_surcharges` | Các khoản thu khác và khoản đã áp vào từng đơn (chụp lại tên, giá trị, thuế) | 1 |
| `cancel_reasons` | Danh mục lý do hủy món, hủy đơn | 1 |
| `item_returns` | Kiểm đồ: món khách trả lại trước khi thanh toán | 1 |
| `print_templates` | Mẫu in theo loại phiếu và khổ giấy | 1 |
| `table_layouts` | Vị trí bàn trên sơ đồ mặt bằng | Nâng cấp lần sau (mục 13) |
| `payment_requests` | Yêu cầu thanh toán từ phục vụ gửi thu ngân: hình thức khách muốn trả, cần hóa đơn công ty, trạng thái (chờ, thu ngân đã nhận, đã thu, đã hủy) | 2 |
| `customer_debts` | Sổ công nợ khách: ghi nợ, thu nợ, điều chỉnh | 3 |
| `promotion_rules`, `promotion_codes` | Điều kiện khuyến mại và mã phát hành | 3 |
| `reservation_deposits`, `reservation_items` | Tiền cọc và món đặt trước | 3 |
| `prepaid_cards`, `prepaid_transactions` | Thẻ trả trước và sổ biến động | 3 |
| `production_orders`, `production_order_items` | Phiếu sản xuất bán thành phẩm | 4 |
| `internal_issues`, `purchase_returns`, `purchase_costs` | Xuất dùng nội bộ, trả hàng nhập, chi phí nhập hàng | 4 |
| `cash_accounts`, `cash_transfers` | Quỹ tiền mặt, ngân hàng, ví và chuyển tiền giữa các quỹ | 4 |
| `period_locks` | Khóa sổ | 4 |
| `employees`, `work_shifts`, `schedules`, `timesheets`, `clock_devices`, `clock_proofs` | Hồ sơ nhân viên, ca, lịch, chấm công, thiết bị và ảnh đối chiếu | 5 |
| `payrolls`, `payroll_items`, `commissions` | Bảng lương, hoa hồng | 5 |
| `message_templates`, `message_logs` | Tin Zalo, SMS, email và lịch sử gửi | 5 |
| `qr_order_requests` | Lượt gọi món của khách qua mã QR: bàn, giờ gửi, trả trước hay trả sau, trạng thái (chờ phục vụ xác nhận, đã xác nhận, bị bỏ, hết hạn), người xác nhận, món bỏ và lý do. Các món nằm trong `order_items` ở trạng thái `chờ xác nhận` | 5 |
| `time_sessions`, `time_session_segments` | Phiên tính giờ của một dòng món: bắt đầu, dừng, khối làm tròn; các đoạn theo từng khung giá | 6 |
| `buffet_tickets`, `buffet_rounds` | Vé buffet trên đơn, từng lượt gọi món của vé | 6 |
| `translations` | Bản dịch: đối tượng, trường, ngôn ngữ, nội dung | 6 |
| `currencies`, `exchange_rates` | Ngoại tệ được nhận và tỷ giá theo ngày | 6 |
| `barcode_formats`, `label_templates` | Cấu trúc mã vạch của cân; mẫu tem mã vạch | 6 |
| `online_orders` | Đơn từ website: người nhận, địa chỉ, giờ nhận, trạng thái xác nhận | 6 |
| `assistant_conversations` | Câu hỏi và câu trả lời của trợ lý số liệu | 6 |
| `stock_transfers`, `stock_transfer_items`, `sync_logs` | Chuyển hàng giữa chi nhánh; nhật ký đồng bộ với máy chủ trung tâm | 6 |

**Khách hàng (GĐ3)**

| Bảng | Nội dung chính |
|---|---|
| `customers`, `customer_tiers` | Hồ sơ khách, số điện thoại, sinh nhật, hạng |
| `point_transactions` | Sổ điểm: cộng, trừ, lý do, đơn liên quan |
| `promotions`, `vouchers` | Chương trình khuyến mãi, mã giảm giá |
| `reservations` | Đặt bàn: khách, giờ, số người, bàn, trạng thái |

**Kho và tài chính (GĐ4)**

| Bảng | Nội dung chính |
|---|---|
| `ingredients`, `unit_conversions` | Nguyên liệu, đơn vị, quy đổi (thùng sang chai, kg sang g) |
| `recipes` | Định lượng: món dùng bao nhiêu nguyên liệu |
| `suppliers`, `purchase_orders`, `purchase_order_items` | Nhà cung cấp, phiếu nhập |
| `stock_movements` | Sổ kho: nhập, bán, hủy, kiểm kê; số lượng, giá vốn |
| `stock_counts`, `stock_count_items` | Phiếu kiểm kho |
| `stock_policies`, `stock_events` | Cài đặt và lượng nguyên liệu chờ xuất theo từng đơn |
| `purchase_costs`, `purchase_returns` | Chi phí mua và trả hàng theo dòng gốc |
| `internal_issues`, `production_orders`, `production_order_items` | Xuất hủy, xuất nội bộ, sản xuất bán thành phẩm |
| `cash_transactions`, `cash_accounts`, `cash_entries`, `cash_transfers` | Phiếu trong ca, quỹ tiền, bút toán và chuyển quỹ |
| `period_locks` | Ngày khóa sổ kho và quỹ theo chi nhánh |

## 7. Danh sách màn hình

| Nhóm | Màn hình | Giai đoạn |
|---|---|---|
| Chung | Đăng nhập bằng PIN, đổi người dùng nhanh | 0 |
| Thu ngân | Sơ đồ bàn dạng lưới theo khu vực (trống, có khách, đã in tạm tính, đã gộp); thanh đơn đang mở và danh sách tất cả đơn đang mở | 1 |
| Thu ngân | Gọi món: nhóm món, tìm kiếm, topping, ghi chú, món theo cân, combo | 1 |
| Thu ngân | Bán nhanh trả trước (mang về), có số thứ tự | 1 |
| Thu ngân | Thanh toán: nhiều hình thức, mã VietQR, tiền thừa, thông tin xuất hóa đơn | 1 |
| Thu ngân | Mở ca, kết ca, danh sách đơn trong ca | 1 |
| Thu ngân | Đơn giao qua app | 2 |
| Thu ngân | Chuyển bàn, ghép bàn, tách bàn, tách hóa đơn | 1 |
| Thu ngân | Thông báo: phục vụ gọi thanh toán (bàn đỏ trên sơ đồ, mở thẳng màn thanh toán), bếp báo món xong, món hết | 2 |
| Thu ngân | Món khách gọi qua mã QR chờ xác nhận: biểu tượng trên bàn và đơn, xác nhận thay hoặc bỏ | 5 |
| Phục vụ | Ứng dụng Flutter trên điện thoại và tablet: bàn của tôi, mở bàn, gọi món, gửi bếp, trạng thái món, mang ra, kiểm đồ, thao tác bàn, tạm tính, yêu cầu thanh toán, thông báo, mất kết nối | 7 |
| Phục vụ | Nhận bàn đặt trước (GĐ3 làm ở thu ngân) | 7 |
| Phục vụ | Xác nhận món khách gọi qua mã QR (GĐ5 làm ở thu ngân); chấm công bằng mã QR | 7 |
| Bếp | Màn hình bếp theo khu: ba cách xem, đổi trạng thái món, báo hết món, nhập cân, cài đặt màn hình. Cho tablet ngang, tivi, máy tính; không có bố cục điện thoại | 2 |
| Quản lý | Thực đơn, combo, topping, bảng giá | 1 |
| Quản lý | Khu vực và bàn, khu chế biến, máy in, mẫu in | 1 |
| Quản lý | Nhân viên, vai trò, cài đặt chung | 1 |
| Quản lý | Cài đặt thuế GTGT: phương pháp, giá đã gồm thuế, thuế suất chung và ngày đổi, thuế suất theo nhóm món | 1 |
| Quản lý | Báo cáo cuối ngày, theo món, theo ca, theo nhân viên, theo kênh | 1, bổ sung dần |
| Quản lý | Theo dõi hóa đơn điện tử, hàng đợi in, nhật ký thao tác | 2 |
| Quản lý | Kênh bán và bảng giá, đối soát app, phiếu hoàn tiền, dấu hiệu bất thường | 2 |
| Quản lý | Khách hàng, điểm, hạng, khuyến mãi, voucher, đặt bàn | 3 |
| Quản lý | Nguyên liệu, định lượng, nhập hàng, kiểm kho, nhà cung cấp, sổ quỹ, lãi lỗ | 4 |
| Quản lý | Lịch làm việc, chấm công, bảng lương, gọi món bằng QR, tin nhắn | 5 |
| Khách | Thực đơn QR tại bàn: chọn món, giỏ, trả trước, theo dõi trạng thái, gọi nhân viên, yêu cầu thanh toán | 5 |
| Quản lý | Tính giờ và buffet, bản dịch, ngoại tệ, cân và tem mã vạch, website đặt món, trợ lý số liệu, chi nhánh | 6 |

### 7.1 Màn hình thu ngân chi tiết

Mục tiêu: thu ngân làm được mọi việc bán hàng của một nhà hàng trên một màn hình, với chức năng tương đương các phần mềm bán hàng nhà hàng phổ biến như KiotViet. Bố cục theo kiểu quen thuộc để nhân viên dễ làm quen; hình ảnh, màu sắc và biểu tượng tự thiết kế, không sao chép.

Bố cục:

```
┌───────────────────────────────────────────────────────────────────────┐
│ [Bàn 3•] [Bàn 7•] [Mang về #12] [+6 đơn] [+]  Tìm món, bàn…  🔔 Mai ▾ │
├──────────────────────────────────────┬────────────────────────────────┤
│ ( Phòng bàn )  ( Thực đơn )          │ Bàn 3 · 4 khách · Khách: A.Nam │
│                                      │────────────────────────────────│
│ Khu: Tất cả | Tầng 1 | Sân | VIP     │ 2  Lẩu thái           360.000  │
│ Lọc: Tất cả | Trống | Có khách       │ 5  Bia Tiger          125.000  │
│                                      │ 1,35kg Cá chẽm (chờ cân)       │
│  ┌────┐ ┌────┐ ┌────┐ ┌────┐         │ ...                            │
│  │ B1 │ │ B2 │ │ B3 │ │ B4 │         │────────────────────────────────│
│  └────┘ └────┘ └────┘ └────┘         │ Tiền hàng            485.000   │
│  ┌────┐ ┌────┐ ┌────┐ ┌────┐         │ Giảm giá · Phí DV · Thuế       │
│  │ B5 │ │ B6 │ │ B7 │ │ B8 │         │ TỔNG                 485.000   │
│  └────┘ └────┘ └────┘ └────┘         │────────────────────────────────│
│                                      │ [Chuyển · Ghép] [Tách]         │
│                                      │ [Giảm giá] [Tạm tính]          │
│                                      │ [Gửi bếp]  [ THANH TOÁN   F9 ] │
└──────────────────────────────────────┴────────────────────────────────┘
```

Danh sách chức năng:

| Nhóm | Chức năng | GĐ |
|---|---|:-:|
| Sơ đồ bàn | Xem bàn theo khu vực; lọc bàn trống, có khách, chờ thanh toán | 1 |
| Sơ đồ bàn | Mỗi bàn hiện số khách, thời gian đã ngồi, số tiền tạm tính | 1 |
| Sơ đồ bàn | Mở bàn, nhập số khách | 1 |
| Sơ đồ bàn | Thanh dưới luôn hiện tên chi nhánh đang làm việc | 6 |
| Sơ đồ bàn | Nhiều đơn mở cùng lúc, chuyển qua lại bằng thẻ ở thanh trên | 1 |
| Sơ đồ bàn | Thanh trên hiện tối đa 4 thẻ đơn gần nhất; nút "+N đơn" mở danh sách mọi đơn đang mở, tìm theo bàn, khu, mang về | 1 |
| Sơ đồ bàn | Bàn phục vụ gọi thanh toán hiện màu đỏ, có băng thông báo và chuông; mở thẳng màn thanh toán | 2 |
| Sơ đồ bàn | Bàn và thẻ đơn có món khách gọi qua mã QR chờ xác nhận hiện biểu tượng QR kèm số món | 5 |
| Sơ đồ bàn | Bàn đặt trước hiện trên sơ đồ | 3 |
| Gọi món | Chọn món theo nhóm; tìm theo tên (gõ không dấu vẫn ra) hoặc mã món | 1 |
| Gọi món | Tăng giảm số lượng, nhập nhanh số lượng; món theo cân nhập số kg | 1 |
| Gọi món | Topping, lựa chọn, ghi chú món (có sẵn ghi chú mẫu: ít cay, không hành...) | 1 |
| Gọi món | Combo, set | 1 |
| Gọi món | Món hết hiện mờ, không chọn được | 1 |
| Gọi món | Đánh dấu một món là "mang về" trong đơn tại bàn | 1 |
| Gọi món | Giảm giá từng món; sửa giá (cần quyền) | 1 |
| Gọi món | Hủy món đã gửi bếp, bắt buộc lý do, cần quyền hoặc PIN quản lý | 1 |
| Gọi món | Gửi bếp; nhắc bếp món làm lâu | 1 |
| Gọi món | Món khách gọi qua mã QR nằm riêng ở đầu đơn, chưa tính tiền; thu ngân xác nhận thay phục vụ hoặc bỏ từng món | 5 |
| Gọi món | Đổi bảng giá cho đơn (theo kênh, theo khung giờ); nhắc khi nhiều bảng giá cùng khớp | 2 |
| Gọi món | Sửa giá niêm yết ngay từ thu ngân (cần quyền quản lý) | 2 |
| Thao tác bàn | Chuyển bàn | 1 |
| Thao tác bàn | Ghép bàn, gộp đơn | 1 |
| Thao tác bàn | Tách bàn (chuyển một số món sang bàn khác) | 1 |
| Thao tác bàn | Tách hóa đơn (một bàn nhiều hóa đơn, trả riêng) | 1 |
| Thao tác bàn | Một đơn ngồi nhiều bàn | 1 |
| Thao tác bàn | Hủy đơn chưa thanh toán, có lý do | 1 |
| Thanh toán | In tạm tính | 1 |
| Thanh toán | Giảm giá cả đơn (% hoặc số tiền), phí dịch vụ, thuế, làm tròn | 1 |
| Thanh toán | Bảng thuế GTGT theo từng thuế suất (giá chưa thuế, tiền thuế); nhãn thuế suất cạnh món | 1 |
| Thanh toán | Nhiều hình thức trong một lần trả; gợi ý mệnh giá; tính tiền thừa | 1 |
| Thanh toán | Mã VietQR chuyển khoản kèm đúng số tiền | 1 |
| Thanh toán | Ghi nhận thẻ từ máy POS: loại thẻ, mã chuẩn chi, 4 số cuối; xử lý thẻ bị từ chối | 1 |
| Thanh toán | Gắn khách hàng: tìm theo số điện thoại, thêm khách mới ngay tại chỗ | 1 |
| Thanh toán | Nhập thông tin xuất hóa đơn công ty | 1 |
| Thanh toán | In hóa đơn, in lại | 1 |
| Thanh toán | Phát hành hóa đơn điện tử | 2 |
| Thanh toán | Mở từ yêu cầu của phục vụ: điền sẵn hình thức khách muốn trả và hóa đơn công ty, báo lại phục vụ | 2 |
| Thanh toán | Dùng điểm, voucher, khuyến mãi tự động | 3 |
| Ca và sau bán | Mở ca, kết ca, in báo cáo ca | 1 |
| Ca và sau bán | Danh sách hóa đơn trong ngày: xem lại, in lại | 1 |
| Ca và sau bán | Phiếu thu, phiếu chi nhanh trong ca (mua đá, trả tiền hàng...) | 1 |
| Ca và sau bán | Báo cáo cuối ngày | 1 |
| Ca và sau bán | Hoàn tiền, hủy hóa đơn đã trả | 2 |
| Tiện ích | Phím tắt bàn phím cho thao tác chính (tìm món, gửi bếp, thanh toán) | 1 |
| Tiện ích | Khóa màn hình, đổi người dùng nhanh bằng PIN | 1 |
| Tiện ích | Dùng được trên cả máy tính (chuột, phím) và tablet (cảm ứng) | 1 |
| Tiện ích | Thông báo từ bếp: món đã xong, món hết | 2 |
| Tiện ích | Nhập đơn giao qua app | 2 |

Các chức năng bổ sung sau khi đối chiếu KiotViet (đánh dấu ＋ trong [bảng đối chiếu](DOI-CHIEU-KIOTVIET.md)) được liệt kê trong lộ trình ở mục 8, dưới dòng "Bổ sung sau đối chiếu KiotViet" của từng giai đoạn.

### 7.2 Bộ giao diện đã vẽ

Vẽ ngày 14/12/2026, 132 màn, cùng nội dung ở [Claude Design](https://claude.ai/artifact/C7WomWUkdMR6dih8UMM8da) và [Figma](https://www.figma.com/design/fOf6eJVZVWxO1b30PQvDJk). Màn của giai đoạn sau GĐ1 ghi giai đoạn trong ngoặc.

| Trang | Số màn | Các màn |
|---|:-:|---|
| Thu ngân | 32 | Đăng nhập PIN và mở ca · Sơ đồ bàn · Tất cả đơn đang mở · Mở bàn · Gọi món · Thanh toán · Luồng chuyển, ghép, tách · Chuyển bàn · Ghép bàn, gộp đơn · Tách bàn · Tách hóa đơn cùng bàn · Một bàn nhiều hóa đơn · Cỡ, topping, ghi chú · Combo tùy chọn · Nhập cân · Thao tác trên món (hủy có PIN) · Lịch sử gửi bếp · Cảnh báo, trạng thái, phím tắt · Thông báo, yêu cầu thanh toán (GĐ2) · Thanh toán mở từ yêu cầu của phục vụ (GĐ2) · Chuyển khoản VietQR · Thẻ qua máy POS · Màn hình khách (không làm, quyết định 86) · Giảm giá, thu khác · Gắn khách hàng · Chia đều theo đầu người · Bán nhanh mang về · Mẫu in · Phiếu thu, phiếu chi · Kết ca · Danh sách hóa đơn · Báo cáo cuối ngày |
| Phục vụ (GĐ7) | 34 | Mỗi màn có bản điện thoại và bản tablet: Đăng nhập PIN · Danh sách bàn · Mở bàn · Nhận bàn đặt trước (GĐ3) · Gọi món · Cỡ, topping, ghi chú · Món theo cân · Combo tự chọn · Đơn của bàn, trạng thái món · Xác nhận món khách gọi qua QR (GĐ5) · Kiểm đồ trả lại · Thao tác bàn · Chuyển bàn, tách bàn · Tạm tính, yêu cầu thanh toán · Mất kết nối wifi · Thông báo · Tài khoản, chấm công (GĐ5) |
| Bếp (GĐ2) | 5 | Theo bàn · Ưu tiên · Gộp theo món · Báo hết món · Cài đặt màn hình |
| Quản lý | 49 | GĐ0–1: Tổng quan · Món · Sửa món · Nhập thực đơn từ Excel · Nhóm món, ghi chú mẫu · Topping, lựa chọn · Combo · Khu vực, bàn · Khu chế biến, máy in · Mẫu in · Người dùng · Vai trò, quyền · Cài đặt chung · Cài đặt thuế GTGT · Hóa đơn và ca · Báo cáo · Nhật ký thao tác · Hàng đợi, sao lưu. GĐ2: Hóa đơn điện tử · Kênh bán, bảng giá · Đối soát app, giao hàng (phần giao hàng không làm, quyết định 85) · Phiếu hoàn tiền · Dấu hiệu bất thường. GĐ3: Khách hàng · Chi tiết khách · Tích điểm, hạng · Khuyến mại · Tạo khuyến mại · Đặt bàn. GĐ4: Nguyên liệu · Định lượng, giá vốn · Nhập hàng · Nhà cung cấp · Kiểm kho · Thẻ kho, chứng từ · Sổ quỹ · Lãi lỗ. GĐ5: Lịch làm việc · Chấm công · Bảng lương · Gọi món bằng QR · Tin nhắn. GĐ6: Tính giờ, buffet · Bản dịch · Ngoại tệ · Cân, tem mã vạch · Website đặt món · Trợ lý số liệu · Chi nhánh |
| Khách gọi món QR (GĐ5) | 12 | Thực đơn tại bàn · Cỡ, topping, ghi chú · Giỏ món, trả sau hoặc trả trước · Chuyển khoản trước · Đã gửi, chờ phục vụ xác nhận · Quán đã nhận món · Quán không nhận món, kèm lý do · Đơn của bàn, trạng thái món · Gọi nhân viên, yêu cầu thanh toán · Quán tạm ngưng nhận món · Ngoài khu vực quán · Mã QR không dùng được |

Có trong kế hoạch nhưng chưa vẽ, vẽ khi rà lại giai đoạn tương ứng:

- Thu ngân: nhập đơn giao qua app, đổi bảng giá cho đơn (GĐ2); khuyến mại và voucher ở màn thanh toán (GĐ3); tính giờ, vé buffet, thanh toán ngoại tệ, nhận đơn từ website (GĐ6).
- Khách: tự nhập thông tin xuất hóa đơn qua mã QR, tự đặt bàn online (GĐ5).

## 8. Lộ trình

Thứ tự ưu tiên: GĐ0 đến GĐ2 đưa quán vào dùng chính thức. GĐ3 đến GĐ5 hoàn thiện cho đủ chức năng như KiotViet. GĐ6 là tám nhóm mở rộng. GĐ7 là ứng dụng phục vụ viết bằng Flutter (quyết định 18). GĐ8 đưa hệ thống lên VPS của từng quán, kèm Trạm in và máy in nối thẳng internet (quyết định 113 đến 116).

Mỗi giai đoạn làm theo cùng một trình tự: mô tả màn hình và luồng để bạn duyệt → viết code kèm kiểm thử → bạn thử với dữ liệu thật của quán → sửa lỗi → chốt. Yêu cầu mới phát sinh giữa chừng được ghi vào mục 10 và xử lý sau khi chốt giai đoạn, trừ khi nó làm sai nghiệp vụ.

### Giai đoạn 0: Nền tảng và thử hai rủi ro lớn

Việc cần làm:

- Dựng dự án, kết nối MySQL, quy ước code, khởi tạo git.
- Tạo nhóm bảng Hệ thống; đăng nhập bằng PIN; phân quyền theo khả năng; nhật ký thao tác.
- Hàng đợi công việc (`outbox_jobs`) có thử lại.
- **Thử rủi ro 1, in**: in một hóa đơn tiếng Việt có dấu ra máy in thật của quán qua mạng. Phương án chính là dựng hóa đơn thành ảnh rồi in, để chắc chắn không lỗi dấu.
- **Thử rủi ro 2, hóa đơn điện tử**: gọi thử môi trường thử nghiệm của nhà cung cấp, phát hành được một hóa đơn mẫu.
- Dữ liệu mẫu.

Nghiệm thu:

- [ ] Đăng nhập bằng PIN trên máy tính và tablet trong cùng wifi.
- [ ] Người không có quyền bị chặn, thao tác nhạy cảm có trong nhật ký.
- [ ] Máy in thật in ra hóa đơn tiếng Việt đúng dấu, đúng khổ giấy.
- [ ] Phát hành được hóa đơn mẫu trên môi trường thử nghiệm, hoặc xác định rõ nhà cung cấp cần gì thêm.

Cần từ bạn: mục A, C.

### Giai đoạn 1: Bán hàng cốt lõi

Việc cần làm:

Giai đoạn này làm toàn bộ các chức năng ghi "GĐ 1" ở mục 7.1. Vì khối lượng lớn nên chia hai chặng, bạn thử và chốt từng chặng.

Chặng 1A, thiết lập và gọi món:

- Quản lý thực đơn: nhóm món, món, món theo cân, combo, topping, ghi chú mẫu; nhập thực đơn từ Excel.
- Khu vực, bàn, khu chế biến, máy in, mẫu in.
- Màn hình thu ngân: sơ đồ bàn, mở bàn, nhiều đơn cùng lúc (quá 4 đơn thì xem trong danh sách đầy đủ), gọi món đầy đủ, tìm món, phím tắt.
- Gửi bếp, tự in phiếu bếp theo khu; hủy món có lý do và duyệt; nhắc bếp.
- Hàm tính tiền theo mục 5.3, có kiểm thử.
- Bổ sung sau đối chiếu KiotViet:
  - Thực đơn: thuộc tính món (cỡ), combo tùy chọn, nhóm nhiều cấp, ảnh và nhãn món, xuất Excel, thao tác hàng loạt.
  - Gọi món: món hay bán lên đầu, quét mã vạch, tạo món nhanh tại thu ngân, món tự thêm khi mở bàn, món ưu tiên, ghi chú cả đơn, nhân viên phụ trách.
  - Hết món tạm thời: bật tắt tại thu ngân, tự mở lại mỗi ngày.
  - Gửi bếp: cảnh báo còn món chưa gửi, lịch sử gửi bếp, báo lỗi máy in và in lại, tự gửi khi in tạm tính hoặc thanh toán.
  - Danh mục lý do hủy; trả món cho khách; kiểm đồ.
  - Bàn: tìm bàn, thêm bàn hàng loạt, trạng thái "đã in tạm tính" và "đã gộp". (Sơ đồ mặt bằng kéo thả chuyển sang nhóm Nâng cấp lần sau, mục 13.)
  - In: khổ 58mm và A4, số bản in, in riêng từng món, mở két tiền, mẫu in bật tắt từng dòng.

Chặng 1B, thao tác bàn và thu tiền:

- Chuyển bàn, ghép bàn, tách bàn, tách hóa đơn, một đơn nhiều bàn theo mục 5.7, có kiểm thử.
- Giảm giá từng món và cả đơn, phí dịch vụ, thuế, làm tròn.
- In tạm tính; thanh toán nhiều hình thức, gợi ý mệnh giá, mã VietQR; in và in lại hóa đơn.
- Gắn khách hàng theo số điện thoại; nhập thông tin xuất hóa đơn công ty.
- Bán nhanh trả trước cho đơn mang về.
- Mở ca, kết ca, phiếu thu chi trong ca, danh sách hóa đơn, báo cáo ca và báo cáo cuối ngày.
- Sao lưu tự động và hướng dẫn khôi phục.
- Bổ sung sau đối chiếu KiotViet:
  - Thu khác nhiều khoản thay cho một mức phí dịch vụ; thuế theo phương pháp trực tiếp hoặc khấu trừ; thuế suất theo món, thuế suất chung có ngày tự đổi, bảng thuế theo mức trên màn thanh toán và hóa đơn (quyết định 14).
  - Đổi loại đơn (tại bàn, mang về); thanh toán trước một số món; chia đều hóa đơn theo đầu người.
  - Tạm tính in kèm mã QR chuyển khoản; mặc định số tiền khách trả và hình thức thanh toán.
  - Trang Tổng quan cho chủ quán: doanh thu trong ngày, bàn đang dùng, món bán chạy, hủy món theo lý do.
  - Sao chép vai trò, giới hạn giờ đăng nhập; xuất toàn bộ dữ liệu ra Excel.

Nghiệm thu:

- [ ] Bán trọn một bữa tại bàn: gọi 3 đợt món, có món theo cân và combo, in tạm tính, trả nửa tiền mặt nửa chuyển khoản.
- [ ] Bán một đơn mang về trả trước, bếp nhận phiếu ngay sau khi thu tiền.
- [ ] Chuyển Bàn 3 sang Bàn 7, ghép Bàn 7 vào Bàn 9, tách 2 trong 5 chai bia sang bàn khác: tổng tiền trước và sau khớp nhau, bếp không nhận lại phiếu làm món.
- [ ] Chia một bàn thành 2 hóa đơn và thanh toán riêng từng hóa đơn.
- [ ] Thu ngân không có quyền thì không hủy được món đã gửi bếp và không giảm giá được nếu thiếu PIN quản lý.
- [ ] Thu ngân làm được một đơn hoàn chỉnh chỉ bằng bàn phím, và chỉ bằng cảm ứng trên tablet.
- [ ] Hai thiết bị cùng mở một bàn không làm mất món của nhau.
- [ ] Kết ca ra đúng tiền mặt lý thuyết; báo cáo cuối ngày khớp tổng các hóa đơn.
- [ ] Rút dây internet, vẫn bán và in bình thường.
- [ ] Khôi phục được dữ liệu từ bản sao lưu trên một máy khác.

Kết quả: chạy thử song song với cách làm hiện tại của quán, chưa dùng chính thức.

Cần từ bạn: mục B, D, E, F, G, H.

### Giai đoạn 2: Hóa đơn điện tử và vận hành đầy đủ → dùng chính thức

Việc cần làm:

- Phát hành hóa đơn điện tử thật, màn hình theo dõi, gửi bù khi có mạng, xử lý hủy và điều chỉnh.
- Đơn giao qua app: kênh bán, bảng giá theo kênh, thanh toán "app đối soát".
- Màn hình bếp tức thời, báo hết món, nhập cân tại bếp; chạy trên tablet ngang, tivi, máy tính.
- (Chuyển sang GĐ7 ngày 14/12/2026, quyết định 18) Gọi món trên điện thoại và tablet cho phục vụ. Ở GĐ2 thu ngân làm thay phục vụ.
- Hoàn tiền và hủy hóa đơn đã trả (đi kèm xử lý hóa đơn điện tử).
- Thông báo từ bếp hiện trên màn hình thu ngân.
- Báo cáo theo kênh, theo nhân viên, theo món.
- Bổ sung sau đối chiếu KiotViet:
  - Hóa đơn điện tử: phát hành lại hàng loạt, cảnh báo hóa đơn sắp quá hạn gửi, tra cứu mã số thuế tự điền tên và địa chỉ.
  - Màn hình bếp: hai cột chờ làm và chờ mang ra; ba cách xem (ưu tiên, gộp theo món, theo bàn); hoàn thành từng suất; lọc theo khu; chuông; đồng hồ chờ đổi màu; bếp báo hết thì tự khóa món.
  - (Chuyển sang GĐ7) Phục vụ gửi yêu cầu thanh toán kèm hình thức khách muốn trả; thu ngân thấy bàn "Gọi thanh toán", mở thẳng màn thanh toán đã điền sẵn.
  - (Bỏ ngày 18/12/2026, quyết định 85) Giao đi do quán tự giao: người giao, phí giao, thu hộ, đối soát.
  - Bảng giá: phạm vi theo khu vực bàn, kênh, nhóm khách, khung giờ; sửa giá niêm yết từ thu ngân.
  - (Bỏ ngày 18/12/2026, quyết định 86) Màn hình phụ cho khách; in tem dán ly; tiền tip.
  - Báo cáo dấu hiệu bất thường (mục 12).

Nghiệm thu:

- [ ] Mỗi đơn trả đủ có một hóa đơn điện tử phát hành thành công, hoặc nằm trong danh sách chờ có lý do rõ ràng.
- [ ] Mất mạng 30 phút rồi có lại: các hóa đơn chờ tự gửi hết, không trùng, không sót.
- [ ] Thu ngân gửi bếp, màn hình bếp hiện trong vòng 2 giây.
- [ ] Hoàn tiền một đơn đã trả tạo đúng chứng từ và xử lý đúng hóa đơn điện tử.
- [ ] Kế toán của quán xác nhận hóa đơn đúng yêu cầu.
- [ ] Chạy trọn một ngày bán hàng thật không cần quay về cách cũ.

Kết quả: **quán dùng chính thức**.

### Giai đoạn 3: Khách hàng (CRM)

- Hồ sơ khách, tìm theo số điện thoại ngay ở màn thanh toán, lịch sử ăn uống.
- Tích điểm, hạng thành viên, dùng điểm khi thanh toán.
- Khuyến mãi theo khung giờ, theo món, theo hạng; voucher.
- Đặt bàn trước, hiển thị trên sơ đồ bàn.
- Báo cáo khách hàng: khách quay lại, khách lâu chưa đến, chi tiêu trung bình.
- Bổ sung sau đối chiếu KiotViet:
  - Khuyến mại bốn hình thức (giảm giá đơn; tặng hoặc giảm theo giá trị đơn; mua món tặng món; đồng giá), điều kiện theo sinh nhật, khung giờ, nhóm khách; ngân sách tối đa; số lần mỗi khách.
  - Phát hành mã khuyến mại hàng loạt, theo dõi từng mã.
  - Đặt bàn kiểu lễ tân: lịch theo bàn và giờ, chờ xếp bàn, đặt cọc, món đặt trước, hủy và hoàn cọc; trừ cọc khi thanh toán.
  - Công nợ khách: ghi nợ ngay khi thanh toán, hạn mức nợ, thu nợ tại thu ngân.
  - Nhóm khách tự động theo điều kiện; bộ lọc khách; nhập, xuất Excel.
  - Hạng thành viên tự nâng hạng; thẻ trả trước.

Nghiệm thu: gắn khách vào đơn trong 5 giây; điểm cộng trừ đúng kể cả khi hoàn đơn; khuyến mãi không cộng dồn sai.

### Giai đoạn 4: Kho và tài chính

- Nguyên liệu, đơn vị quy đổi, định lượng món; bán món tự trừ kho (kể cả combo và món theo cân).
- Nhập hàng, nhà cung cấp, công nợ nhà cung cấp.
- Kiểm kho, xuất hủy, cảnh báo sắp hết.
- Sổ quỹ thu chi; giá vốn; báo cáo lãi lỗ theo món và theo kỳ.
- Bổ sung sau đối chiếu KiotViet:
  - Bán thành phẩm nấu sẵn và phiếu sản xuất; công thức hai cấp.
  - Trả hàng nhập; chi phí nhập hàng phân bổ vào giá vốn; xuất dùng nội bộ; định mức tồn nhỏ nhất và lớn nhất.
  - Giá vốn trung bình hoặc cố định; cảnh báo hết tồn khi gọi món.
  - Quỹ tiền mặt, ngân hàng, ví; chuyển tiền giữa các quỹ; khóa sổ.
  - Phân tích hiệu quả thực đơn; lãi theo kênh sau khi trừ chiết khấu của app giao đồ ăn; gợi ý nhập hàng mỗi ngày.

Nghiệm thu: tồn kho lý thuyết sau một tuần lệch so với kiểm kê thực tế trong mức bạn chấp nhận; báo cáo lãi lỗ khớp với sổ quỹ.

### Giai đoạn 5: Nhân viên và kết nối ra ngoài quán

Nhân viên:

- Hồ sơ nhân viên, ca làm việc, lịch làm việc lặp hàng tuần.
- Chấm công bằng tay và bằng mã QR tại quán; đi muộn, về sớm, làm thêm giờ, phạt vi phạm.
- Lương theo ca, giờ, ngày hoặc cố định; phụ cấp, giảm trừ, thưởng doanh thu; bảng lương, ứng lương; trả lương tạo phiếu chi.
- Hoa hồng theo món hoặc nhóm món.

Kết nối ra ngoài (tất cả đều cần internet và một đường truy cập bảo mật từ ngoài vào máy chủ tại quán):

- Xem Tổng quan và báo cáo từ xa trên máy tính hoặc tablet (không làm bố cục điện thoại, quyết định 19).
- Khách quét mã QR tại bàn để xem thực đơn và tự gọi món; giới hạn theo vị trí; trả trước hoặc trả sau; gọi nhân viên. Món khách gọi hiện biểu tượng QR ở máy phục vụ và thu ngân, chỉ vào bếp sau khi phục vụ xác nhận tại bàn (quyết định 15).
- Khách tự nhập thông tin xuất hóa đơn qua mã QR; khách tự đặt bàn online.
- Tự xác nhận tiền chuyển khoản đã về, đọc số tiền qua loa máy thu ngân (cần thử dịch vụ trung gian trước khi cam kết).
- Tin Zalo, SMS, email tự gửi cho khách theo sự kiện.
- Báo cáo cuối ngày và cảnh báo tự gửi cho chủ quán.

Nghiệm thu: bảng lương một tháng khớp với bảng chấm công; khách gọi món bằng QR, phục vụ xác nhận tại bàn rồi bếp nhận được như đơn do phục vụ gọi; mất internet thì các chức năng trong quán không bị ảnh hưởng.

### Giai đoạn 6: Tám nhóm chức năng mở rộng

Ngày 11/12/2026 bạn quyết định đưa cả 8 nhóm vào kế hoạch. Chúng làm sau khi quán đã dùng chính thức, theo thứ tự dưới đây: nhóm ít phụ thuộc làm trước, nhiều chi nhánh làm cuối vì ảnh hưởng tới cách đặt máy chủ.

**6A. Tính tiền theo giờ và combo tính giờ**

- Loại món "dịch vụ tính giờ": thêm vào đơn là đồng hồ bắt đầu chạy; dừng tính, tiếp tục, sửa giờ bắt đầu và kết thúc.
- Làm tròn theo khối thời gian (mặc định 15 phút), cài đặt được.
- Giá theo khung giờ: phiên dùng qua nhiều khung giờ thì tự tách dòng theo từng mức giá.
- Combo tính giờ: combo kèm số giờ miễn phí, giờ vượt tính theo bảng giá và in thành dòng riêng.
- Bấm thanh toán khi đồng hồ còn chạy thì phần mềm hỏi "dừng tính và thanh toán".
- Cải tiến: mọi lần dừng, sửa giờ, xóa dòng tính giờ đều ghi nhật ký và cần quyền. Đây là chỗ người dùng KiotViet phàn nàn là xóa được mà không để lại dấu vết (nguồn bên thứ ba).
- Nghiệm thu: một phiên dùng từ 17:30 đến 19:10 qua hai khung giá ra đúng tiền từng khung; sửa giờ thì có trong nhật ký.

**6B. Buffet gọi món**

- Loại món "vé buffet": gồm các nhóm món được gọi, giới hạn số lượng mỗi nhóm cho mỗi lượt.
- Gọi nhiều lượt trong cùng một vé; món ngoài vé tính tiền riêng.
- Hóa đơn chỉ in tên vé và số vé; phiếu bếp chỉ in món thành phần.
- Cải tiến: giới hạn thời gian ngồi theo vé, cảnh báo bàn sắp hết giờ; báo cáo lượng món đã ra trên mỗi vé để tính lãi thật của buffet.
- Nghiệm thu: bàn 4 vé gọi 3 lượt, có món ngoài vé, hóa đơn đúng 4 vé cộng món ngoài; kho trừ đúng món đã ra.

**6C. Nhiều ngôn ngữ**

- Dịch tay tên món, mô tả, nhóm món, ghi chú sang tiếng Anh, Trung, Hàn, Nhật.
- In tạm tính và hóa đơn song ngữ (tên món hai dòng). Phiếu bếp vẫn chỉ tiếng Việt.
- Thực đơn QR cho khách chọn ngôn ngữ.
- Cải tiến: gợi ý bản dịch tự động để người quản lý sửa lại thay vì gõ từ đầu (cần internet).
- Nghiệm thu: một đơn in ra hóa đơn Việt và Anh đúng tên món; món chưa dịch thì hiện tên tiếng Việt, không để trống.

**6D. Thanh toán nhiều loại tiền tệ**

- Khai báo ngoại tệ được nhận và tỷ giá, sửa tỷ giá theo ngày, lưu lịch sử tỷ giá.
- Màn thanh toán nhập số tiền theo từng loại tiền; tiền thừa trả bằng đồng Việt Nam; mã QR chuyển khoản chỉ theo đồng Việt Nam.
- Mỗi khoản thu lưu loại tiền, số tiền gốc và tỷ giá lúc thu. Kết ca đếm riêng từng loại tiền.
- Nghiệm thu: đơn 1.200.000đ trả bằng 30 đô la và phần còn lại tiền mặt ra đúng tiền thừa; đổi tỷ giá hôm sau không làm sai hóa đơn hôm trước.

**6E. Cân điện tử và tem mã vạch**

- Đọc mã vạch do cân in ra (trong mã có mã món và khối lượng): quét là thêm món với đúng số cân.
- Kết nối trực tiếp với cân để lấy số cân tức thời: làm theo model cân cụ thể của quán.
- In tem mã vạch cho món và hàng đóng gói: chọn khổ tem, in kèm tên và giá hoặc không.
- Nghiệm thu: quét tem cân 1,35 kg thì dòng món ra 1,35 kg và đúng tiền; tem in ra quét lại được.
- Cần từ bạn: model cân và máy in tem.

**6F. Website đặt món riêng**

- Trang công khai của quán: xem thực đơn, đặt giao hàng hoặc đến lấy, tra cứu đơn theo số điện thoại.
- Đơn về mục "Đơn online" ở thu ngân có chuông báo: xác nhận hoặc từ chối kèm lý do, đang chuẩn bị, giao hàng, hoàn thành.
- Dùng phần truy cập từ internet của GĐ5. Quán tự giao thì không quản lý người giao, phí ship không tính vào đơn (quyết định 85).
- Cải tiến: khách trả trước bằng mã QR; khách đặt giờ nhận; món hết tự ẩn trên website.
- Nghiệm thu: đặt một đơn từ điện thoại ngoài quán, thu ngân nhận trong vòng 5 giây, bếp nhận phiếu sau khi xác nhận.
- Cần từ bạn: tên miền của quán.

**6G. Trợ lý hỏi số liệu bằng tiếng Việt**

- Chủ quán gõ câu hỏi ("tuần này món nào bán chạy nhất?", "doanh thu thứ bảy so với thứ bảy trước?"), trợ lý trả lời kèm số liệu và biểu đồ.
- Chỉ đọc, không tạo hay sửa dữ liệu. Chỉ tài khoản chủ quán dùng được.
- Gửi báo cáo định kỳ theo lịch.
- Cần internet và có phí theo lượng dùng của dịch vụ AI. Chỉ gửi ra ngoài phần số liệu tổng hợp cần cho câu hỏi; tên và số điện thoại khách hàng không được gửi đi.
- Nghiệm thu: 20 câu hỏi mẫu trả về số khớp với báo cáo trong phần mềm.

**6H. Nhiều chi nhánh**

- Quản lý chi nhánh: thêm, sửa, bật, tắt; mỗi người dùng có vai trò riêng ở từng chi nhánh.
- Trang Quản lý làm việc theo chi nhánh chủ quán đang chọn, tách khỏi thu ngân, app Phục vụ và bếp ở từng nơi.
- Thực đơn, bảng giá, khuyến mại, thu khác áp dụng theo chi nhánh.
- Chuyển hàng giữa chi nhánh: phiếu tạm, đang chuyển, đã nhận; chi nhánh nhận sửa được số thực nhận.
- Báo cáo gộp và báo cáo theo từng chi nhánh; khách hàng, điểm, thẻ trả trước dùng chung.
- Điểm cần quyết định khi làm: vì mỗi quán có máy chủ riêng đặt tại chỗ, nhiều chi nhánh cần thêm một máy chủ trung tâm trên cloud để gom báo cáo và đồng bộ thực đơn, khách hàng giữa các quán. Đây là nhóm lớn nhất, nên làm khi bạn chuẩn bị mở quán thứ hai.
- Để không phải sửa lại: ngay từ GĐ0, mọi bảng đã có mã chi nhánh và mọi bản ghi dùng mã định danh không trùng nhau giữa các máy chủ (xem mục 4).
- Nghiệm thu: hai chi nhánh bán cùng lúc, mất internet ở một quán không ảnh hưởng quán kia, báo cáo gộp khớp tổng hai quán sau khi đồng bộ.

Tóm tắt 8 nhóm:

| Chức năng | Ai cần |
|---|---|
| Tính tiền theo giờ, combo tính giờ | Quán có phòng riêng, karaoke, bida |
| Buffet gọi món | Quán bán vé buffet |
| Thanh toán nhiều loại tiền tệ | Quán đón khách nước ngoài trả ngoại tệ |
| Thực đơn và hóa đơn nhiều ngôn ngữ | Quán đón khách nước ngoài |
| Nhiều chi nhánh, chuyển hàng giữa chi nhánh | Khi mở quán thứ hai |
| Website đặt món riêng | Quán muốn tự nhận đơn giao hàng online |
| Kết nối cân điện tử, in tem mã vạch | Quán bán nhiều món theo cân, hàng đóng gói |
| Trợ lý hỏi số liệu bằng tiếng Việt | Chủ quán muốn hỏi nhanh thay vì mở báo cáo |

### Giai đoạn 7: Ứng dụng phục vụ (Flutter)

Ngày 14/12/2026 bạn quyết định ứng dụng cho phục vụ viết bằng Flutter và làm sau cùng, khi các chức năng khác đã hoàn thành (quyết định 18). Chi tiết ở [plans/GD7-ung-dung-phuc-vu-flutter.md](plans/GD7-ung-dung-phuc-vu-flutter.md).

- Một ứng dụng cho điện thoại và tablet (quyết định 17): bàn của tôi, mở bàn, gọi món đủ cỡ, topping, combo, món theo cân, gửi bếp, trạng thái món, mang ra, kiểm đồ, thao tác bàn theo quyền, tạm tính, yêu cầu thanh toán (phục vụ không thu tiền, quyết định 16), thông báo, mất wifi vẫn giữ món nháp.
- Các mục phục vụ của giai đoạn khác dồn về đây: nhận bàn đặt trước (từ GĐ3), xác nhận món khách gọi qua mã QR và chấm công bằng mã QR (từ GĐ5).
- Dùng lại API JSON của máy chủ, không viết lại quy tắc nghiệp vụ trong ứng dụng.
- Nghiệm thu: phục vụ dùng điện thoại và tablet trọn một ca, bếp nhận món trong vòng 2 giây, thu ngân nhận yêu cầu thanh toán đúng hình thức khách chọn.

### Giai đoạn 8: Chạy trên VPS, Trạm in và máy in qua internet

Ngày 22/12/2026 bạn quyết định mỗi quán mua một VPS để chạy phần mềm (quyết định 113). Chi tiết ở [plans/GD8-vps-tram-in.md](plans/GD8-vps-tram-in.md).

- **8.0 In tạm thời** (đã xong): bật tắt phiếu bếp; hóa đơn, tạm tính và các phiếu ở quầy in bằng hộp thoại của trình duyệt.
- **8A Lên VPS**: tên miền và HTTPS cho từng quán, duyệt thiết bị trước khi đăng nhập bằng PIN, sao lưu ra ngoài VPS, bộ cài và cập nhật.
- **8B Trạm in cho Windows và Mac**: chương trình nhỏ trên một máy tính ở mỗi chi nhánh, nhận phiếu từ VPS rồi in ra máy LAN hoặc USB, mở két. Máy in, khổ giấy, khu bếp khai báo trên trang Quản lý theo từng chi nhánh.
- **8C Máy in nối thẳng internet**: máy in tự lấy phiếu từ VPS, không cần máy tính; làm theo model quán chọn.
- **8D Ứng dụng phục vụ**: chỉ hỏi tên và PIN, chi nhánh lấy theo tài khoản, không nhập địa chỉ (quyết định 117).
- Nghiệm thu: một chi nhánh chạy trọn một ngày trên VPS, phiếu bếp ra giấy trong vòng 3 giây, rớt mạng rồi nối lại không in lặp và không mất phiếu.

## 9. Rủi ro và cách xử lý

| Rủi ro | Mức độ | Cách xử lý |
|---|---|---|
| Máy in lỗi dấu tiếng Việt hoặc không hỗ trợ in qua mạng | Cao | Thử trên máy in thật ngay ở GĐ0; in dạng ảnh; nếu chỉ có cổng USB thì in từ máy chủ cắm trực tiếp |
| Nhà cung cấp hóa đơn điện tử không mở kết nối, hoặc quy trình cấp phép lâu | Cao | Hỏi nhà cung cấp ngay từ GĐ0; lớp kết nối tách riêng để đổi nhà cung cấp được |
| Máy chủ hỏng, mất dữ liệu | Cao | Sao lưu tự động ra nơi khác (ổ ngoài khi đặt tại quán, kho lưu trữ riêng khi ở VPS); thử khôi phục trước khi dùng chính thức |
| Quán mất internet khi máy chủ ở VPS | Cao | Mạng 4G dự phòng ở từng chi nhánh; quy trình ghi giấy ở VAN-HANH mục 18; ứng dụng phục vụ giữ món nháp |
| Trang đăng nhập nằm trên internet, PIN chỉ có 4 số | Cao | Chỉ thiết bị đã duyệt mới dùng được PIN; giới hạn số lần thử; xong trước khi mở cho quán đầu tiên (8A.3, 8A.4) |
| Máy tính cài Trạm in tắt hoặc hỏng | Trung bình | Báo ngay trên thu ngân; chuyển sang máy in dự phòng ở trạm khác; hóa đơn in tạm bằng trình duyệt |
| Hai người cùng sửa một bàn | Trung bình | Số phiên bản trên đơn, cập nhật tức thời |
| Wifi chập chờn làm bấm thu tiền hai lần | Trung bình | Mã chống trùng trên mọi lệnh thu tiền và tạo đơn |
| Yêu cầu phát sinh làm dự án phình ra | Trung bình | Ghi vào mục 10, xử lý sau khi chốt giai đoạn |
| Nhân viên khó làm quen | Thấp | Chạy song song ở GĐ1; màn hình thu ngân ít bước, nút to |

## 10. Yêu cầu phát sinh (ghi dần)

**14/12/2026: cho kế hoạch khớp với bộ giao diện đã vẽ** (132 màn, xem mục 7.2). Sửa mục 1, 5.2, 5.3, 5.4, 6, 7, 8, 12 của tài liệu này, các file giai đoạn và [bảng đối chiếu KiotViet](DOI-CHIEU-KIOTVIET.md). Chưa có mục nào được đánh dấu, nên không sửa mục đã làm.

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 1 | Thuế GTGT theo từng món; thuế suất chung có ngày tự đổi; bảng thuế theo mức trên màn thanh toán và bản in (quyết định 14) | GĐ1: sửa C1.4; thêm 1A.1.15, 1A.3.6, 1B.2.7, 1B.2.8, T1B.19, T1B.20 |
| 2 | Món khách gọi qua mã QR chờ phục vụ xác nhận tại bàn, thu ngân xác nhận thay được; bỏ bước thu ngân duyệt trước (quyết định 15) | GĐ5: sửa 5.4.4, T5.8, M5.4, N5.3; thêm 5.4.8, T5.14 |
| 3 | Phục vụ không thu tiền; yêu cầu thanh toán kèm hình thức khách muốn trả; thu ngân mở thẳng màn thanh toán (quyết định 16) | GĐ2: sửa 2.4.4; thêm 2.5.3, T2.14 |
| 4 | Phục vụ dùng tablet đủ chức năng như điện thoại; bàn của tôi; mang ra theo số lượng; đổi món hết; kiểm đồ; mất wifi vẫn giữ món nháp (quyết định 17) | GĐ2: sửa 2.4.1, C2.4; thêm 2.4.6 đến 2.4.9, T2.15, M2.8 |
| 5 | Màn hình bếp không làm bố cục điện thoại (quyết định 17) | GĐ2: sửa 2.3.9 |
| 6 | Thanh đơn đang mở tối đa 4 thẻ, nút "+N đơn" mở danh sách đầy đủ | GĐ1: thêm 1A.5.20 |
| 7 | Ghi nhận thanh toán thẻ: loại thẻ, mã chuẩn chi, 4 số cuối, thẻ bị từ chối, đối chiếu khi kết ca | GĐ1: thêm 1B.3.15 |
| 8 | Khoản thu khác áp theo loại đơn (phí phục vụ không áp cho mang về) | GĐ1: sửa 1B.2.4 |
| 9 | Phục vụ nhận bàn đặt trước trên điện thoại và tablet | GĐ3: thêm 3.5.9 |
| 10 | Chấm công bằng mã QR ngay trên trang Tài khoản của phục vụ | GĐ5: sửa 5.1.6 |

**14/12/2026: ứng dụng phục vụ viết bằng Flutter, làm sau cùng** (quyết định 18). Các mục phục vụ chuyển sang file mới [GD7-ung-dung-phuc-vu-flutter.md](plans/GD7-ung-dung-phuc-vu-flutter.md); ở file cũ mục được bỏ ô đánh dấu và ghi "chuyển sang GĐ7", giống cách làm với 1A.2.5. Chưa có mục nào được đánh dấu, nên không sửa mục đã làm.

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 11 | Phục vụ trên điện thoại và tablet chuyển sang GĐ7 | GĐ2: chuyển 2.4.1 đến 2.4.9, T2.15, M2.8; sửa M2.3, T2.13, N2.3, C2.4 cho phần còn lại ở thu ngân và bếp |
| 12 | Yêu cầu thanh toán từ phục vụ chuyển sang GĐ7 | GĐ2: chuyển 2.5.1, 2.5.3, T2.14 |
| 13 | Nhận bàn đặt trước trên máy phục vụ chuyển sang GĐ7; GĐ3 nhận bàn ở thu ngân | GĐ3: chuyển 3.5.9 |
| 14 | Phục vụ xác nhận món QR và chấm công QR trên máy phục vụ chuyển sang GĐ7; ở GĐ5 thu ngân xác nhận thay, chấm công tại máy thu ngân | GĐ5: sửa 5.1.6, 5.4.4 |
| 15 | Máy chủ mở thao tác bán hàng thành API JSON, đăng nhập bằng mã phiên cho cả trình duyệt và ứng dụng | GĐ0: thêm 0.3.10; GĐ1: thêm 1A.5.21 |

**14/12/2026: phần mềm web không làm giao diện cho điện thoại** (quyết định 19).

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 16 | Màn đăng nhập, thu ngân, bếp, quản lý chỉ làm cho máy tính và tablet; trang cho khách vẫn làm cho điện thoại | GĐ0: sửa mục tiêu, 0.8.4, M0.1, M0.2, N0.1; GĐ5: sửa 5.3.4, M5.3 |

**14/12/2026: mã PIN đúng 4 chữ số** (trước đó nhận 4 đến 6 số).

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 17 | Mã PIN của nhân viên gồm đúng 4 chữ số; bàn phím không nhận số thứ năm; đủ 4 số tự đăng nhập hoặc tự duyệt | GĐ0: thêm 0.3.11 |

**15/12/2026: tự kết nối lại MySQL sau khi khởi động lại.** Khi MySQL vừa khởi động lại (mất điện, khởi động lại máy chủ), phần mềm không đăng nhập được vào MySQL và báo "pool failed to retrieve a connection" cho tới khi có người can thiệp. Nay MySQL nằm cùng máy với phần mềm thì phần mềm tự kết nối lại được.

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 18 | Phần mềm tự kết nối lại MySQL sau khi MySQL hoặc máy chủ khởi động lại | GĐ0: thêm 0.2.9, T0.14 |

**15/12/2026: chi tiết giảm giá và thu khác khi làm 1B.2.** Bổ sung những chỗ mục 5.3, 5.6, 5.7 chưa nói rõ, theo bộ giao diện đã vẽ (màn "Giảm giá, thu khác", "Thao tác trên món", "Cài đặt thuế GTGT"). Mặc định giữ đúng quy tắc cũ: thu ngân giảm giá vẫn cần PIN quản lý.

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 19 | Hạn mức giảm giá thu ngân tự làm không cần PIN, cài được, mặc định 0 | GĐ1: sửa 1B.2.2, 1B.2.3 |
| 20 | Giảm giá món theo % tự tính lại khi số lượng đổi; sửa giá giữ giá gốc | GĐ1: sửa 1B.2.2 |
| 21 | Thu khác tự áp dụng theo loại đơn và khu vực bàn; áp lại khi đổi loại đơn hoặc đổi bàn | GĐ1: sửa 1B.2.4 |
| 22 | Chuyển, ghép, tách: bất biến là tổng tiền hàng; ghép đơn nguồn có giảm giá cả đơn phải bỏ giảm giá trước | GĐ1: sửa 1B.1.7 |

**15/12/2026: chi tiết thu tiền khi làm 1B.3.** Bổ sung mục 5.4 theo bộ giao diện đã vẽ (màn "Thanh toán", "Chuyển khoản VietQR", "Thẻ qua máy POS", "Chia đều theo đầu người", "Gắn khách hàng").

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 23 | Mỗi lần thu lưu ngay; thu một phần vẫn gọi thêm món được, nhưng không cho tổng xuống dưới số đã thu; hủy khoản đã thu cần quyền hoàn tiền | GĐ1: sửa 1B.3.4 |
| 24 | Chỉ tiền mặt có tiền thừa; chuyển khoản, thẻ không vượt số còn phải thu | GĐ1: sửa 1B.3.4 |
| 25 | Trả đủ là đơn hoàn tất và bàn trống, kể cả khách tại bàn trả trước | GĐ1: sửa 1B.3.11 |
| 26 | Chuyển khoản GĐ1 do thu ngân xác nhận khi thấy tiền về; nội dung chuyển khoản là mã đơn | GĐ1: sửa 1B.3.5 |
| 27 | Tra cứu tên công ty theo mã số thuế làm cùng nhà cung cấp hóa đơn điện tử ở GĐ2; GĐ1 nhập tay | GĐ1: sửa 1B.3.9 |

**15/12/2026: chi tiết ca và thu chi khi làm 1B.4.** Bổ sung mục 5.4 theo bộ giao diện đã vẽ (màn "Đăng nhập PIN và mở ca", "Phiếu thu, phiếu chi", "Kết ca", "Hóa đơn và ca").

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 28 | Một ca đang mở cho cả quán (một két); ai có quyền thu tiền đều thu vào ca đó; ca tên Ca 1, Ca 2 theo ngày bán hàng | GĐ1: sửa 1B.4.2 |
| 29 | Chưa mở ca vẫn gọi món, gửi bếp, in tạm tính; chỉ chặn thu tiền, hủy khoản thu, phiếu thu chi | GĐ1: sửa 1B.4.2 |
| 30 | Phiếu thu chi: thu ngân tự lập không cần PIN, in phiếu và mở két; hủy phiếu lập nhầm cần quyền hoàn tiền | GĐ1: sửa 1B.4.3 |
| 31 | Kết ca đếm theo mệnh giá, chênh lệch phải có lý do, đối chiếu tiền thẻ theo máy POS; quản lý kết thay được | GĐ1: sửa 1B.4.4 |
| 32 | Khoản tiền mặt của ca trước bị hủy trong ca sau thì trừ vào ca sau | GĐ1: thêm T1B.21 |

**15/12/2026: chi tiết hóa đơn và báo cáo khi làm 1B.5.** Thêm mục 5.8 theo bộ giao diện đã vẽ (màn "Danh sách hóa đơn", "Báo cáo cuối ngày", "Hóa đơn và ca", "Báo cáo", "Tổng quan").

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 33 | Hóa đơn thuộc ngày bán hàng lúc thu đủ tiền, không theo lúc mở bàn | GĐ1: sửa 1B.5.1, T1B.15 |
| 34 | Doanh thu chỉ tính hóa đơn đã thu đủ; "theo hình thức" lấy khoản thu của chính các hóa đơn đó nên luôn khớp doanh thu | GĐ1: sửa 1B.5.3 |
| 35 | Hủy món chỉ tính món đã gửi bếp, theo lúc hủy; hủy cả đơn thì món đã gửi bếp cũng tính | GĐ1: sửa 1B.5.3, 1B.5.4 |
| 36 | Thu ngân chỉ xem hóa đơn, báo cáo của ca mình mở hoặc kết; không xem báo cáo cả ngày và Tổng quan | GĐ1: sửa 1B.5.1, 1B.5.2 |

**15/12/2026: chi tiết quản trị khi làm 1B.6.** Thêm vào mục 5.6 ba quy tắc (sao chép vai trò, giờ được đăng nhập, chỉ xem của chính mình) và thêm mục 5.9 theo bộ giao diện đã vẽ (màn "Vai trò, quyền", "Người dùng", tab "Xuất dữ liệu" của "Hàng đợi, sao lưu").

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 37 | Ngoài giờ được đăng nhập thì không đăng nhập, không mở khóa, không duyệt bằng PIN; đang dùng mà hết giờ thì phiên kết thúc ở thao tác kế tiếp; chủ quán không bị giới hạn | GĐ1: sửa 1B.6.1, thêm T1B.22 |
| 38 | "Chỉ xem của chính mình" hạ quyền xem báo cáo của người đó xuống "chỉ ca của mình", không cấp thêm quyền, không áp dụng cho chủ quán | GĐ1: sửa 1B.6.2, thêm T1B.23 |
| 39 | Xuất toàn bộ dữ liệu: danh mục luôn đủ, giao dịch chọn toàn bộ hoặc khoảng ngày bán hàng; không có mã PIN, mật khẩu; mỗi lần xuất ghi nhật ký | GĐ1: sửa 1B.6.3, thêm T1B.24 |

**15/12/2026: chi tiết sao lưu và cài đặt khi làm 1B.7.** Thêm mục 5.10 theo bộ giao diện đã vẽ (tab "Sao lưu" của "Hàng đợi, sao lưu").

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 40 | Sao lưu mỗi đêm (luôn bật) và sau mỗi lần kết ca (tắt được); mỗi bản kiểm tra trọn vẹn; giữ 30 bản gần nhất ở mỗi nơi | GĐ1: sửa 1B.7.1, thêm T1B.25 |
| 41 | Bản sao lưu luôn lưu trên máy chủ trước rồi chép sang ổ cứng ngoài; ổ ngoài không cắm thì báo lỗi, chép lại khi cắm ổ | GĐ1: sửa 1B.7.1, thêm M1B.8 |
| 42 | Báo sao lưu lỗi ngay trong trang quản lý và Tổng quan; quá 30 giờ không có bản mới cũng báo | GĐ1: sửa 1B.7.1, thêm T1B.25 |
| 43 | Khôi phục chỉ bằng lệnh trên máy chủ theo hướng dẫn in sẵn; lệnh tự kiểm tra file, tự sao lưu dữ liệu đang có trước khi ghi đè | GĐ1: sửa 1B.7.2, thêm T1B.26 |
| 44 | Địa chỉ máy chủ chủ quán đã chọn bị đổi thì trang quản lý báo; tab "Kết nối, thiết bị" có mã QR và cách thêm biểu tượng | GĐ1: sửa 1B.7.3, 1B.7.4, thêm M1B.9 |

**15/12/2026: chi tiết hóa đơn điện tử khi làm 2.1.** Thêm vào mục 5.5 "Quy tắc phát hành". Chưa có tài khoản thật của nhà cung cấp (C2.1) nên 2.1.1 chờ; các phần còn lại làm với nhà cung cấp "Thử nghiệm".

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 45 | Bật phát hành bằng cài đặt nhà cung cấp; chưa bật thì hóa đơn giữ "chờ gửi", bật lên thì gửi hết hóa đơn đang chờ; thời điểm lập là lúc thu đủ tiền | GĐ2: sửa 2.1.3 |
| 46 | Giảm giá cả đơn thành dòng âm theo từng mức thuế; thu khác mỗi khoản một dòng; làm tròn thành dòng không chịu thuế; tổng các dòng khớp tổng đơn | GĐ2: sửa 2.1.2 |
| 47 | Hạn gửi "trong ngày lập" hoặc "ngày làm việc tiếp theo", báo vàng khi còn dưới 3 giờ, báo đỏ khi quá hạn | GĐ2: sửa 2.1.6 |
| 48 | Lỗi mạng thử lại liên tục 7 ngày; có mạng lại thì gửi ngay mọi hóa đơn đang chờ; nhật ký mất kết nối có giờ bắt đầu, kết thúc, số lần lỗi | GĐ2: sửa 2.1.4, 2.1.9 |
| 49 | Hóa đơn chưa phát hành kịp lúc in thì in dòng "đang phát hành"; in lại sau sẽ có mã tra cứu và QR | GĐ2: sửa 2.1.5 |
| 50 | Thay thế, điều chỉnh, hủy hóa đơn đã phát hành cần quyền hoàn tiền và lý do; điều chỉnh tiền đi cùng hoàn tiền | GĐ2: sửa 2.1.10, thêm T2.16 |

**15/12/2026: chi tiết hoàn tiền khi làm 2.2.** Thêm vào mục 5.4 "Quy tắc hoàn tiền".

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 51 | Số tiền hoàn do phần mềm tính theo tiền khách thực trả của từng món, không gõ tay; hoàn hết thì tổng các phiếu bằng đúng số khách đã trả | GĐ2: sửa 2.2.2 |
| 52 | Mỗi phiếu một hình thức hoàn, mặc định hình thức đã thu; tiền mặt lấy từ két ca đang mở, in phiếu và mở két | GĐ2: sửa 2.2.3 |
| 53 | Hóa đơn gốc giữ nguyên; tiền hoàn tính vào ngày và ca lập phiếu; báo cáo có "Hoàn tiền" và "Doanh thu thuần" | GĐ2: sửa 2.2.3, 2.2.5, thêm T2.17 |
| 54 | Phiếu hoàn không hủy được; lập nhầm thì lập phiếu thu để cân két | GĐ2: sửa 2.2.3 |
| 55 | Hóa đơn điện tử: hoàn toàn bộ ngay phiếu đầu thì hủy, còn lại lập điều chỉnh giảm; hóa đơn chưa phát hành thì chờ phát hành xong | GĐ2: sửa 2.2.4 |
| 56 | Danh sách phiếu hoàn cần quyền xem báo cáo; người chỉ xem "của mình" chỉ thấy phiếu mình lập | GĐ2: sửa 2.2.5 |

**15/12/2026: chi tiết màn hình bếp khi làm 2.3.** Thêm vào mục 5.2 "Quy tắc màn hình bếp".

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 57 | Màn bếp chỉ hiện món có khu chế biến gửi trong ngày bán hàng; món của đơn đã trả vẫn hiện tới khi làm xong; món xong của đơn tại bàn đã trả thì rời cột "Chờ mang ra" | GĐ2: sửa 2.3.1 |
| 58 | Bếp báo xong từng suất hoặc cả món, bấm lại để sửa nhầm; đổi trạng thái không cần duyệt, không ghi nhật ký, không làm thu ngân bị báo xung đột | GĐ2: sửa 2.3.3, thêm T2.18 |
| 59 | Món theo cân phải nhập số cân trên màn bếp trước khi báo xong | GĐ2: sửa 2.3.7 |
| 60 | Đồng hồ chờ mặc định vàng sau 10 phút, đỏ sau 20 phút; ngưỡng, khu, chuông, cách xem, cỡ chữ cài riêng từng màn | GĐ2: sửa 2.3.4, 2.3.9 |
| 61 | Báo hủy món hiện tới khi bếp bấm "Đã xem", tối đa 2 giờ; báo chuyển bàn và nhắc món tắt được | GĐ2: sửa 2.3.5 |
| 62 | Báo hết món chọn tự mở lại đầu ngày bán hàng mới hoặc giữ tới khi mở lại; ghi ai báo, lúc nào | GĐ2: sửa 2.3.6 |
| 63 | Ẩn món khỏi màn bếp áp dụng mọi màn, cần quyền sửa thực đơn hoặc PIN quản lý; món ẩn vẫn tính tiền, vẫn in phiếu nếu có khu | GĐ2: sửa 2.3.8 |
| 64 | Chuông kêu khi có phiếu mới hoặc báo hủy; mở màn phải bấm "Bật chuông" một lần | GĐ2: sửa 2.3.9 |

**18/12/2026: chi tiết thông báo từ bếp trên thu ngân khi làm 2.5.2.** Thêm vào mục 5.2 "Quy tắc thông báo từ bếp trên thu ngân", thêm bảng `notifications` vào mục 6.

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 65 | Thông báo nằm ở chuông trên thanh trên cùng của thu ngân; số "mới" tính riêng từng máy, chỉ đếm việc còn phải để ý, mở danh sách là đã xem; giữ trong ngày bán hàng, tối đa 50; lưu ở máy chủ, GĐ7 dùng chung | GĐ2: sửa 2.5.2, thêm T2.19 |
| 66 | Mỗi lần bếp báo xong món của một đơn là một thông báo; đơn tại bàn đã thanh toán thì không báo | GĐ2: sửa 2.5.2 |
| 67 | Thông báo món xong tự cập nhật trạng thái và bàn hiện tại ("Nay ở Bàn 7"); bấm "Đã mang ra" ngay trên thông báo, được cả đơn mang về đã trả, không đổi phiên bản đơn | GĐ2: sửa 2.5.2 |
| 68 | Báo hết món ở đâu cũng báo mọi máy thu ngân, kèm phần đang chờ; mở bán lại thủ công cũng báo, tự mở lại đầu ngày thì không | GĐ2: sửa 2.5.2 |
| 69 | Thông báo mới hiện dòng nhắc dưới chuông và kêu một tiếng, tắt chuông được từng máy; hết món do chính máy này bấm thì không tính mới | GĐ2: sửa 2.5.2 |

**18/12/2026: chi tiết kênh bán, bảng giá khi làm 2.6.** Thêm vào mục 5.3 "Quy tắc kênh bán, bảng giá". Chưa có danh sách kênh, bảng giá và % chiết khấu thật của quán (C2.3) nên làm với dữ liệu mẫu, quán tự nhập ở trang "Kênh bán, bảng giá".

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 70 | Kênh "Tại quán", "Mang về" có sẵn; quán thêm kênh app kèm % chiết khấu và phí mỗi đơn | GĐ2: sửa 2.6.1 |
| 71 | Bảng giá ghi giá riêng từng món, từng cỡ; món không có giá riêng bán theo giá niêm yết; topping giữ giá chung; ngày và thứ tính theo ngày bán hàng, không tính phút cuối của khung giờ | GĐ2: sửa 2.6.2 |
| 72 | Giá chốt lúc gọi món: hết giờ, chuyển bàn, ghép, tách không đổi giá món đã gọi | GĐ2: sửa 2.6.4 |
| 73 | Từ hai bảng cùng khớp thì tính giá niêm yết và nhắc thu ngân chọn; chọn trong các bảng đang khớp không cần duyệt, chọn bảng khác cần quyền sửa giá hoặc PIN quản lý | GĐ2: sửa 2.6.4 |
| 74 | Công thức chỉ để nhập nhanh, áp cho cả bảng hoặc món đang lọc; đổi giá niêm yết sau đó không tự đổi các bảng giá | GĐ2: sửa 2.6.3 |
| 75 | Sửa giá niêm yết từ thu ngân cần quyền sửa thực đơn hoặc PIN quản lý; món đã gọi giữ giá cũ; nhật ký ghi cả giá từng cỡ món | GĐ2: sửa 2.6.5 |
| 76 | Phạm vi bảng giá theo nhóm khách chuyển sang GĐ3, khi có nhóm khách | GĐ2: sửa 2.6.2; GĐ3: sửa 3.1.4 |

**18/12/2026: chi tiết đơn từ app giao đồ ăn khi làm 2.7.** Thêm vào mục 5.4 "Quy tắc đơn từ app giao đồ ăn", thêm bảng `app_receivables`, `app_receipts` vào mục 6. % chiết khấu và phí thật của từng app vẫn chờ C2.3, quán tự nhập ở trang "Kênh bán, bảng giá".

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 77 | Nhập đơn app phải chọn app và nhập mã đơn; trùng mã cùng app trong một ngày bán hàng thì chặn và mở đơn đã nhập; màn hình, phiếu bếp, hóa đơn ghi "GrabFood · GF-123" | GĐ2: sửa 2.7.1 |
| 78 | Đơn app là một đơn riêng: không xếp bàn, không ghép, tách, đổi loại; sửa được app, mã đơn khi chưa thu tiền, đổi app thì tính lại giá | GĐ2: sửa 2.7.1 |
| 79 | Tổng đơn phải khớp số tiền trên app: không tự thêm món, không tự áp thu khác, không làm tròn | GĐ2: sửa 2.7.1 |
| 80 | "App đối soát" tự có khi nhập đơn app, chỉ dùng cho đơn app, không cần bật trong cài đặt, không vào két; tài xế trả tại quầy thì thu như đơn thường và không tính phải nhận từ app | GĐ2: sửa 2.7.2 |
| 81 | % chiết khấu và phí chụp lại lúc nhập đơn; phải nhận = tiền app đối soát − chiết khấu (làm tròn tới đồng) − phí mỗi đơn | GĐ2: sửa 2.7.3 |
| 82 | Hoàn tiền đơn app mặc định qua app đối soát, trừ vào số phải nhận ở ngày lập phiếu; chiết khấu tính lại trên phần còn lại, hoàn hết thì bỏ cả phí | GĐ2: sửa 2.7.3 |
| 83 | Đánh dấu đã nhận theo từng app, từng kỳ, bỏ chọn được từng đơn app chưa trả; số app chuyển lệch phải ghi lý do; hủy được lần nhận | GĐ2: sửa 2.7.4 |
| 84 | Xem và đánh dấu đối soát cần quyền xem báo cáo cả quán; chưa ghi vào sổ quỹ (GĐ4) | GĐ2: sửa 2.7.4 |

**18/12/2026: bỏ 2.8 và 2.9** theo quyết định của bạn.

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 85 | Không làm phần giao đi do quán tự giao (người giao, trạng thái chuyến, thu hộ, đối soát): quán tự giao thì nhập như bán mang về, không có loại "giao đi" riêng; phí ship không tính vào đơn hàng, nên không nằm trong tổng tiền, hóa đơn và doanh thu | GĐ2: bỏ 2.8.1 đến 2.8.4, T2.11; GĐ6: sửa điều kiện 6F |
| 86 | Không làm màn hình phụ cho khách, in tem dán ly, ghi nhận tiền tip | GĐ2: bỏ 2.9.1 đến 2.9.3, M2.6 |

**18/12/2026: báo cáo vận hành** (mục 5.8, chờ bạn xem lại).

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 87 | Báo cáo bán hàng theo kỳ: giờ tính lúc thu đủ tiền; doanh thu tính cho nhân viên phụ trách đơn, kèm cột tiền đã thu theo người thu; đơn nhiều bàn tính cho bàn chính | GĐ2: sửa 2.10.1 |
| 88 | Giảm giá trong báo cáo lấy theo hóa đơn thu đủ trong kỳ; sửa giá món liệt kê riêng, không cộng vào tiền giảm giá | GĐ2: sửa 2.10.2 |
| 89 | Hủy món sau tạm tính tính từ lần in tạm tính đầu tiên, không phải lần in cuối; áp dụng cả báo cáo cuối ngày và Tổng quan | GĐ2: sửa 2.10.3 |
| 90 | Ngưỡng bất thường ban đầu: in tạm tính từ 2 lần, đơn mở quá 3 giờ, tỷ lệ hủy hoặc giảm giá gấp 2 lần phần còn lại của quán và từ 3 lần; đổi được trong Cài đặt | GĐ2: sửa 2.10.3 |
| 91 | Thêm nút "Mở két" cho thu ngân, phải chọn lý do, theo quyền "Mở két không có giao dịch". Mở két để đếm tiền mà 30 phút sau chưa kết ca cũng tính là bất thường | GĐ2: sửa 2.10.3 |
| 92 | Còn lại theo kênh = doanh thu − tiền hoàn − chiết khấu − phí app; chưa trừ giá vốn (GĐ4) | GĐ2: sửa 2.10.4 |
| 93 | Ba trang báo cáo vận hành cần quyền xem báo cáo của cả quán | GĐ2: sửa 2.10.1 đến 2.10.4 |

**19/12/2026. Rà soát thu tiền và mẫu in POS**

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 94 | Khi thu đủ, lưu cách tính và số tiền của đơn để in lại, hoàn tiền và phát hành hóa đơn điện tử sau khi đổi cấu hình. Dừng phát hành nếu các khoản thu không khớp. Mã chống trùng chỉ trả lại kết quả cho đúng chi nhánh, người thao tác, loại lệnh và nội dung ban đầu. | GĐ1 · 1B.3.16, T1B.27, T1B.28 |
| 95 | Dàn lại năm mẫu POS cho giấy 58 và 80 mm. Hóa đơn và tạm tính ghi “Đã bao gồm thuế GTGT” ngay dưới tổng khi có tiền thuế, kể cả khi ẩn bảng chi tiết. Tạm tính sau khi thu một phần làm nổi bật số còn phải trả và chỉ tạo mã chuyển khoản cho phần còn thiếu. | GĐ1 · 1A.3.7, T1A.17 |

**19/12/2026. Triển khai khách hàng và đặt bàn theo yêu cầu**

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 96 | Triển khai phần mềm GĐ3 song song với các mục chờ thử và nghiệm thu GĐ2. Chưa bật tích điểm và ghi nợ tại quán. Cấu hình gợi ý có thể thay đổi, hạng tính theo chi sau hoàn trong 12 tháng. Chờ chủ quán chốt C3.1–C3.5. | GĐ3 · 3.1, 3.2, 3.4 |
| 97 | Giữ ngân sách và mã khi bắt đầu thu. Tính lại khi tách, ghép. Ghi nhận bán thẻ, nạp thẻ, thu nợ bằng phiếu thu riêng để phân biệt với tiền bán hàng. | GĐ3 · 3.3, 3.4, 3.6 |
| 98 | Nhận bàn tại quầy, đưa món đặt trước vào đơn nháp. Tự trừ cọc khi thu tiền hoặc hoàn tất đơn. Tạm tính, hóa đơn và mã chuyển khoản thể hiện số còn phải trả sau cọc. Hủy đơn nhận nhầm khi chưa thu sẽ đưa phiếu về lịch. | GĐ3 · 3.5 |

**19/12/2026. Kho, quỹ và báo cáo quản trị**

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 99 | Triển khai GĐ4 ở môi trường phát triển trong lúc chờ nghiệm thu GĐ2. Mặc định tắt trừ kho. Không nhập sẵn số tồn, tài khoản hay số dư của quán. | GĐ4 · C4.1–C4.5 |
| 100 | Số lượng lưu theo phần nghìn đơn vị cơ sở. Giá vốn tính theo từng nguyên liệu, bình quân gia quyền hoặc cố định. Công thức của cỡ thay công thức món. Topping cộng riêng, combo tính từng món con. | GĐ4 · 4.1 |
| 101 | Thu đủ tiền thì lưu lượng cần dùng và tạo việc xuất kho trong cùng giao dịch. Khóa theo chi nhánh khi ghi sổ. Hoàn theo lượng và giá trị của lần bán, ghi bút toán mới. | GĐ4 · 4.2 |
| 102 | Phân bổ phí theo giá trị nhập, trừ nợ trả hàng theo tiền hàng sau giảm giá. Phiếu tạm chưa ghi sổ. Chứng từ ghi lùi ngày cần quyền hệ thống và không thay đổi giá trị của các lần xuất đã chốt. | GĐ4 · 4.3, 4.4 |
| 103 | Ghi sổ quỹ theo giao dịch thực thu, thực chi kể từ lúc cấu hình quỹ mặc định. Hủy trả về quỹ gốc. Lương có hàm lập phiếu một lần theo mã chi lương, bảng lương thuộc GĐ5. | GĐ4 · 4.5, GĐ5 · 5.2.5 |
| 104 | Báo cáo quản trị dùng tổng hóa đơn sau hoàn, phân bổ theo tỷ trọng tiền món. Phân loại hiệu quả theo lượng bán và tỷ suất lãi trong kỳ. Các khoản thu chi ngoài bán hàng cần được đánh dấu để tính vào lãi lỗ. | GĐ4 · 4.6 |
| 105 | Thử trọn luồng thu ngân, bếp và hóa đơn điện tử với bộ mô phỏng. Thêm hướng dẫn ghi phiếu tạm và đối chiếu sự cố trong giờ bán. Vẫn chờ kết nối thật, tập với nhân viên và nghiệm thu tại quán. | GĐ2 · 2.11.4, T2.13 |
| 106 | Theo yêu cầu tiếp tục GĐ5, triển khai và thử tại máy phát triển. Chưa đưa vào vận hành khi chưa nghiệm thu GĐ2 và các đầu việc tại quán. Quy ước thử cho làm thêm là hệ số 1,5, quy đổi ngày 8 giờ, kỳ cố định 26 ngày. Chờ đối chiếu ca, mức công và chính sách của quán trước khi chốt thật. | GĐ5 · 5.1–5.2, C5.1–C5.2 |
| 107 | Tách địa chỉ thực đơn và báo cáo khỏi mạng nhân viên. Phiên báo cáo có hạn 2 giờ và yêu cầu mật khẩu mạnh. Đường truy cập Internet và thử từ 4G còn chờ duyệt. | GĐ5 · 5.3, C5.4 |
| 108 | Yêu cầu QR nằm riêng đến lúc xác nhận để không cộng nhầm tiền hoặc gửi cả món nháp ở quầy. Lượt chờ có hạn 15 phút, tối đa 10 yêu cầu mỗi giờ mỗi bàn. Chuyển khoản tính cho cả bàn sau xác nhận và trừ tiền đã thu, tiền cọc chưa dùng. Mã nhập thông tin hóa đơn dùng một lần trong 15 phút. | GĐ5 · 5.4–5.5, quyết định 15 |
| 109 | Thử báo có và cổng chuyển tiếp tin bằng dữ liệu mô phỏng. Mỗi giao dịch và mỗi lần gửi có mã chống trùng. Chưa kết nối ngân hàng, chưa gửi tin thật, giữ xác nhận tay trong khi chờ chọn nhà cung cấp. | GĐ5 · 5.6–5.7, C5.3, C5.5 |
| 110 | Ngày 19/12/2026, quán chưa có cân và máy in tem. Kiểm thử tem mẫu EAN-13. Đợi model để đọc cân trực tiếp. | GĐ6 · 6E |
| 111 | Chỉ triển khai cục bộ. Dùng gợi ý dịch tại máy, xác nhận đơn bằng mã do thu ngân đọc, trợ lý từ khóa và trung tâm dữ liệu dùng chung máy quán. Không bật dịch vụ ngoài. | GĐ6 · 6C, 6F–6H |
| 112 | Mỗi phiên giữ chính sách lúc mở. Khấu trừ phút tặng một lần, làm tròn tổng thời gian còn phải trả một lần. Buffet giới hạn theo nhóm cho cả bàn mỗi lượt. Quy đổi ngoại tệ làm tròn nửa lên đến đồng. Các quy ước này chờ nghiệm thu. | GĐ6 · N6A.1, N6B.1, N6D.1 |

**22/12/2026: chuyển sang VPS và cách in mới.** Sửa mục 1, 3, 8, 9, 11, 12; thêm [Giai đoạn 8](plans/GD8-vps-tram-in.md).

| # | Thay đổi | Nơi sửa trong `plans/` |
|---|---|---|
| 113 | Mỗi quán mua một VPS riêng để chạy phần mềm, không đặt máy chủ tại quán nữa. Thay quyết định 5, sửa quyết định 7 và 111. Các chi nhánh của một quán dùng chung VPS của quán đó | GĐ8 · 8A, 8D |
| 114 | Tạm thời: bật tắt in phiếu bếp cho cả chi nhánh; hóa đơn, tạm tính và các phiếu ở quầy in bằng hộp thoại của trình duyệt (mặc định), đổi lại được sang máy in mạng. Trình duyệt không mở được két và ứng dụng phục vụ không in được, nên hai việc này chờ Trạm in | GĐ8 · 8.0 |
| 115 | Làm Trạm in bản Windows: cài ở từng chi nhánh, tự gọi ra VPS lấy phiếu, in máy LAN và USB, mở két. Khai báo máy in trên trang Quản lý | GĐ8 · 8B |
| 116 | Làm thêm cách nối máy in thẳng qua internet cho dòng máy hỗ trợ. Không mở cổng máy in ra internet | GĐ8 · 8C |
| 117 | Ứng dụng phục vụ chỉ hỏi tên đăng nhập và PIN. Chi nhánh lấy theo tài khoản. Địa chỉ quán gắn sẵn trong bản cài của quán đó, không có ô nhập địa chỉ, không quét mã. Thay cách nhập địa chỉ ở 7.1.2 và 8D cũ | GĐ8 · 8D |
| 118 | Khi vào bằng tên miền, máy mới phải được duyệt một lần mới dùng được PIN. Máy hiện mã 6 số, quản lý chi nhánh hoặc chủ quán đối chiếu rồi bấm Duyệt. Chủ quán có mật khẩu mạnh vào được từ máy chưa duyệt để duyệt máy đầu tiên. Cài đặt chạy trong mạng quán giữ như cũ | GĐ8 · 8A.3 |
| 119 | Bản sao lưu ngoài VPS được mã hóa trên VPS trước khi gửi. Mã khóa phải được chủ quán cất ở nơi khác, mất mã khóa thì không ai mở được bản sao | GĐ8 · 8A.6 |
| 120 | Bỏ khung "Địa chỉ máy chủ cho các thiết bị" (địa chỉ, mã QR, cách thêm biểu tượng) khỏi trang quản lý, kèm cảnh báo đổi địa chỉ máy chủ. Phục vụ dùng ứng dụng hết nên không cần. Thay quyết định 44 | GĐ8 · 8A.10 |
| 121 | Mỗi chi nhánh dùng một vai trò Phục vụ, không chia theo tầng. Không cho sao chép vai trò Phục vụ, vì bản sao không vào được ứng dụng Phục vụ | GĐ6 · 6H.10 |
| 122 | Tên chi nhánh luôn hiện ở thanh dưới của màn thu ngân, thay cho dòng nhắc phím F3, F4, F10, F9. Các phím vẫn dùng như cũ, xem ở **Phím tắt** | GĐ6 · 6H.11 |
| 123 | Trạm in viết bằng Go, không dùng C# như đề xuất ban đầu và là phần thứ hai lệch quyết định 12. Lý do: ra một tệp chạy nhỏ, không cần cài thêm gì trên máy quán, đóng gói được ngay trên máy Mac đang làm phần mềm. Cần Windows 10 hoặc 11 bản 64-bit | GĐ8 · 8B |
| 124 | Phiếu chờ trạm quá 10 phút (chỉnh được) thì dừng lại, hỏi thu ngân in hay bỏ. Lệnh mở két chờ quá 30 giây thì bỏ, không mở két bất ngờ khi trạm nối lại | GĐ8 · 8B.5 |
| 125 | Trạm in hóa đơn mất kết nối thì phiếu ở quầy tự chuyển sang hộp thoại in của trình duyệt, không xếp hàng chờ | GĐ8 · 8B.11 |
| 126 | Trạm đã nhận phiếu rồi mất liên lạc và phiếu phải sang máy dự phòng thì đầu phiếu ghi **CÓ THỂ ĐÃ IN**, để bếp đối chiếu trước khi làm | GĐ8 · 8B.6 |
| 127 | Trạm in viết lại bằng Rust theo yêu cầu ngày 22/12/2026. Thay quyết định 123, các điểm khác của quyết định đó giữ nguyên: một tệp chạy, không cần cài thêm gì trên máy quán, Windows 10 hoặc 11 bản 64-bit. Cách nói chuyện với máy chủ, tệp dữ liệu trên máy và khóa ký không đổi. Đóng gói trên máy Mac phải cài thêm mingw-w64 | GĐ8 · 8B |
| 128 | Thêm Trạm in cho Mac chip Apple theo yêu cầu ngày 23/12/2026, macOS 13 trở lên, dùng chung mã nguồn với bản Windows nên cách in, chống in lặp và trang của trạm giống nhau. Trạm chạy nền từ lúc bật máy, cài và gỡ hỏi mật khẩu máy Mac một lần. Máy chủ giữ hai bản cài, mỗi trạm chỉ nhận bản của máy mình. Không làm cho Mac chip Intel | GĐ8 · 8B.12 |
| 129 | Thêm trạm in thì chọn chi nhánh ngay trong hộp thoại, theo yêu cầu ngày 23/12/2026. Chủ quán thêm, đổi tên, lấy mã mới, gỡ trạm của mọi chi nhánh mình quản lý mà không phải đổi nơi làm việc. Khai báo máy in và khu chế biến vẫn làm tại từng chi nhánh | GĐ8 · 8B.13 |
| 130 | Dùng Pay2S để báo tiền về, theo yêu cầu ngày 23/12/2026. Chọn loại **webhook giao dịch**: Pay2S gửi mọi khoản tiền vào tài khoản đã liên kết, nên khoản thiếu, thừa, sai nội dung cũng tới được thu ngân. Không chọn loại tạo đơn thanh toán trên Pay2S (Collection Link) vì loại đó chỉ báo đơn trả đủ và mỗi mã QR phải chờ Pay2S trả lời. Mã QR vẫn do phần mềm tự tạo, Pay2S gặp sự cố thì khách vẫn quét trả được, thu ngân xác nhận tay như cũ | GĐ5 · 5.6.6, C5.5 |
| 131 | Bật Pay2S thì nội dung chuyển khoản là mã chi nhánh liền mã đơn (`CN1DH000123`), vì chi nhánh nào cũng có thể có đơn DH-000123. Quán chỉ có một chi nhánh thì nội dung chỉ có mã đơn vẫn được nhận. Nhiều chi nhánh mà thiếu mã chi nhánh thì không đoán, đưa cho người xem | GĐ5 · 5.6.6 |
| 132 | Máy chỉ tự ghi thu khi đúng đơn đang mở và đúng số còn phải thu. Thiếu: thu ngân ghi phần đã về, đơn thu tiếp phần còn lại. Thừa: ghi đúng số phải thu, phần thừa hiện ra để quán trả khách. Đơn đã thu, đã hủy, đã ghép hoặc sai nội dung: chọn đơn, đối chiếu với khoản đã thu tay, hoặc đóng lại kèm lý do và có nhật ký. Còn món chưa gửi bếp, chưa mở ca, đang nhập hóa đơn công ty thì cũng chờ người bấm | GĐ5 · 5.6.8 |
| 133 | Mã bí mật của webhook Pay2S chỉ lưu dạng dấu băm một chiều trong bảng riêng, không nằm trong cài đặt chung, không hiện lại và không vào nhật ký. Mất mã thì tạo webhook mới trên Pay2S rồi dán mã mới | GĐ5 · 5.6.7 |
| 134 | Cài Pay2S riêng cho từng chi nhánh. Hai chi nhánh dùng chung một tài khoản vẫn được: một giao dịch chỉ ghi một lần và vào chi nhánh có mã trong nội dung. Giao dịch của tài khoản khác với tài khoản đã khai thì bỏ qua | GĐ5 · 5.6.7 |
| 135 | Thêm SePay làm cổng báo tiền về thứ hai, theo yêu cầu ngày 23/12/2026. Dùng **Webhooks** của SePay (báo mọi khoản tiền vào), xác thực bằng chữ ký HMAC-SHA256 là cách SePay khuyên dùng. Không dùng sản phẩm "Cổng thanh toán" của SePay, cùng lý do đã bỏ Collection Link ở quyết định 130. Cách tự ghi thu, khoản thiếu, thừa, sai nội dung giữ như quyết định 131 và 132 | GĐ5 · 5.6.9 |
| 136 | Pay2S và SePay bật tắt riêng cho từng chi nhánh, bật cả hai cũng được. Mã QR chỉ dẫn tới một tài khoản: bật thêm cổng thứ hai không tự đổi tài khoản, chủ quán tự chọn. Nút tự ghi thu dùng chung cho cả hai cổng, để cùng một khoản tiền không lúc tự ghi lúc chờ bấm tùy cổng nào báo trước. Đang bật tự ghi thu thì chỉ người có quyền thu tiền mới đổi được khóa, tài khoản hoặc bật cổng. Tắt hết thì trở lại mã VietQR như cũ | GĐ5 · 5.6.10 |
| 137 | Hai cổng cùng báo một lần chuyển thì chỉ ghi một khoản, dù hai bên dùng mã giao dịch khác nhau và chép nội dung khác nhau. Phần mềm ghép theo tài khoản, số tiền, cùng mã ngân hàng hoặc cùng mã đơn, trong 6 giờ, mỗi khoản ghép một lần. Hai người cùng chuyển số tiền bằng nhau cho một đơn vẫn ra hai khoản | GĐ5 · 5.6.10 |
| 138 | Khóa ký của SePay phải đọc lại được để kiểm tra chữ ký nên không lưu dạng băm. Khóa được mã hóa bằng `APP_SECRET` (nằm ngoài cơ sở dữ liệu), không hiện lại, không vào nhật ký. Đổi `APP_SECRET` thì dán lại khóa | GĐ5 · 5.6.9 |
| 139 | Trang Quản lý chỉ để quản trị hệ thống và xem báo cáo, tách hẳn khỏi màn thu ngân, ứng dụng Phục vụ và màn bếp (ý kiến ngày 23/12/2026). Bỏ các nút **Mở màn thu ngân**, **Mở màn bếp**, **Đổi nơi làm việc** khỏi trang Quản lý. Mỗi chi nhánh bán hàng bằng tài khoản nhân viên của chi nhánh đó | GĐ6 · 6H.13 |
| 140 | ~~Chủ quán chọn **chi nhánh đang quản lý** ở thanh trên cùng, mọi trang xem và sửa dữ liệu của đúng chi nhánh đó.~~ Đã thay bằng quyết định 146 ngay trong ngày: chủ quán cần xem tổng, không muốn phải chuyển qua lại từng nơi | GĐ6 · 6H.13 |
| 141 | Chi nhánh tắt được, không xóa. Còn đơn đang mở, ca chưa kết, tiền về chưa xử lý, hàng chuyển chưa nhận hoặc lịch hẹn sắp tới thì chưa cho tắt. Luôn còn ít nhất một chi nhánh hoạt động. Tắt xong thì nhân viên nơi đó bị đăng xuất, số liệu cũ giữ nguyên | GĐ6 · 6H.12 |
| 142 | Khách hàng thuộc chi nhánh tạo ra khách đó. Danh sách và file Excel có cột **Chi nhánh**, chủ quán xem gộp được mọi chi nhánh | GĐ6 · 6H.14 |
| 143 | Mọi ô chọn ngày, giờ dùng một thư viện (`react-day-picker`) để giống nhau trên mọi máy, thay ô có sẵn của trình duyệt. Vẫn gõ tay được theo kiểu 23/12/2026 | GĐ6 · 6H.15 |
| 144 | Trang Quản lý dùng hết chiều ngang màn hình. Nút, ô nhập, bộ lọc cao 40px; nút trong dòng của bảng cao 32px. Không đặt cỡ riêng cho từng trang | GĐ6 · 6H.15 |
| 145 | PosCRM tạo sẵn khóa ký webhook cho SePay bằng nút **Tạo khóa** rồi dán sang SePay. Pay2S tự cấp khóa của họ nên chỉ dán vào được | GĐ5 · 5.6.9 |
| 146 | Trang Quản lý xem được **tất cả chi nhánh** mà chủ quán có quyền; dưới tiêu đề mỗi trang có hàng lọc **Chi nhánh** để xem và thao tác riêng một nơi (ý kiến ngày 23/12/2026, thay quyết định 140). Bỏ ô **Đang quản lý** ở thanh trên cùng. Quán chỉ có một chi nhánh thì không có hàng lọc và mọi thứ như cũ. Bộ lọc là của từng trang: mở trang khác từ menu thì trang đó mở theo mặc định của nó (quyết định 151), còn bấm từ một con số sang trang chi tiết thì giữ nơi đang lọc | GĐ6 · 6H.16 |
| 147 | Số của nhiều chi nhánh luôn tính riêng từng nơi theo giờ cắt ngày của nơi đó rồi mới cộng. Cách hiện khi xem tất cả theo quyết định 152 (thay cách xếp mỗi chi nhánh một khối của bản đầu ngày 23/12/2026) | GĐ6 · 6H.16, 6H.17 |
| 148 | Mọi lệnh thêm, sửa, xóa ở trang Quản lý phải ghi rõ một chi nhánh. Đang xem tất cả mà bấm thêm mới thì phần mềm hỏi **Thêm vào chi nhánh nào?**; sửa một dòng thì lệnh đi vào chi nhánh của dòng đó. Máy chủ từ chối lệnh thiếu chi nhánh hoặc gửi "tất cả", không tự đoán, để không bao giờ ghi nhầm sang nơi khác | GĐ6 · 6H.16 |
| 149 | Tài khoản không phải chủ quán, admin (quản lý ca, thu ngân, phục vụ, bếp) đăng nhập ở chi nhánh nào thì chỉ làm việc trên dữ liệu chi nhánh đó: không xem gộp, không lọc sang nơi khác. Màn thu ngân, app Phục vụ, màn bếp của chủ quán cũng luôn theo chi nhánh lúc đăng nhập | GĐ6 · 6H.16 |
| 150 | **Trang Quản lý chỉ dùng trên máy tính** (ý kiến ngày 23/12/2026): không cần giao diện cho điện thoại. Thiết kế, rà soát và kiểm thử trang Quản lý theo màn máy tính (1.366 px trở lên). Những màn vốn chạy trên điện thoại thì không đổi: khách gọi món bằng QR, chấm công bằng điện thoại, app Phục vụ | GĐ6 · 6H.16 |
| 151 | **Chi nhánh chính** (ý kiến ngày 23/12/2026): danh sách chi nhánh luôn có đúng một nơi được tích **Chi nhánh chính**; quán chỉ có một chi nhánh thì nơi đó là chính. Tích nơi khác thì nơi cũ tự bỏ, không bỏ tích suông được, không tắt được nơi đang là chính. **Báo cáo, thống kê** (tổng quan, báo cáo, sổ quỹ, lãi lỗ) mở ra là tất cả chi nhánh. **Các trang khác** mở ra là chi nhánh chính: những trang ghép được (hóa đơn, hóa đơn điện tử, phiếu hoàn, đối soát app, món, khách hàng, khuyến mại, kho, người dùng, nhật ký, hàng đợi và sao lưu) có thêm mục **Tất cả chi nhánh** ở hàng lọc; những trang khai báo riêng từng nơi (bàn, bếp và máy in, bảng giá, lịch làm, cài đặt…) thì mỗi lần làm với một chi nhánh. Đăng nhập không chọn chi nhánh thì vào chi nhánh chính | GĐ6 · 6H.17 |
| 152 | Xem tất cả chi nhánh là xem **một con số đã cộng**, không xếp chi nhánh 1 rồi tới chi nhánh 2 (ý kiến ngày 23/12/2026), vì chuỗi có thể tới trăm chi nhánh. Ca, phiếu thu chi, quỹ, phòng bàn cộng theo loại; món, nguyên liệu, nhà cung cấp, app trùng tên gộp một dòng; cảnh báo đầu trang mỗi việc một dòng và chỉ đếm số nơi gặp. Danh sách từng chứng từ (từng phiếu, từng lần hủy món, khách, hóa đơn) mới có cột **Chi nhánh** và hiện dần từng đoạn. Muốn xem từng nơi cạnh nhau thì vào **Chi nhánh → So sánh số liệu**, hoặc xuất Excel. Từ 7 chi nhánh trở lên hàng lọc đổi thành ô chọn có tìm kiếm. Máy chủ mỗi lúc chỉ đọc vài chi nhánh để không giành kết nối của máy thu ngân | GĐ6 · 6H.17 |

## 11. Ngoài phạm vi

Sau khi 13 mục "không làm" được chuyển sang nhóm Nâng cấp lần sau (mục 13), phần ngoài phạm vi chỉ còn:

- Tự nhận đơn GrabFood, ShopeeFood (các sàn chỉ mở kết nối cho công ty phần mềm đối tác). Thay bằng nhập tay nhanh và đối soát.
- Ứng dụng cài từ App Store, Google Play cho thu ngân, bếp, quản lý: các màn này vẫn là trang web. Riêng ứng dụng phục vụ viết bằng Flutter (GĐ7, quyết định 18) cài trực tiếp lên thiết bị của quán; đưa lên kho ứng dụng hay không quyết định khi làm GĐ7.
- Kết nối trực tiếp với máy cà thẻ. Thay bằng ghi nhận hình thức "thẻ" bằng tay.
- Quản lý người giao, phí ship, thu hộ khi quán tự giao (quyết định 85); màn hình phụ cho khách, in tem dán ly, tiền tip (quyết định 86).
- Bán phần mềm theo thuê bao, nhiều quán chung một máy chủ. Mỗi quán một bản cài riêng trên VPS của quán (quyết định 113).

## 12. Cải tiến so với KiotViet

Mỗi cải tiến dựa trên một giới hạn đọc được từ chính tài liệu của KiotViet, hoặc một chức năng không tìm thấy trong tài liệu của họ.

| # | Cải tiến của PosCRM | KiotViet hiện tại (theo tài liệu) | GĐ |
|---|---|---|:-:|
| 1 | Hóa đơn bán khi mất mạng tự phát hành hóa đơn điện tử khi có mạng lại, có cảnh báo sắp quá hạn | Không phát hành hóa đơn điện tử cho hóa đơn offline | 2 |
| 2 | Mất internet vẫn đủ mọi chức năng trong quán; hóa đơn vẫn ghi vào ca. **Chỉ còn đúng với bản đặt máy chủ tại quán; chạy trên VPS thì không còn** (quyết định 113) | Hóa đơn offline không ghi vào ca; một số chức năng bị khóa | 1 |
| 3 | Màn hình bếp chạy qua trình duyệt trên tablet ngang, tivi, máy tính, có đồng hồ chờ từng món đổi màu khi quá lâu | Màn hình bếp chỉ hỗ trợ trên máy tính | 2 |
| 4 | Bếp báo hết món thì món tự khóa ở thu ngân, điện thoại phục vụ và thực đơn QR | Báo hết ở bếp và "hết món tạm thời" là hai chức năng độc lập | 2 |
| 5 | Chống in lặp; tự chuyển sang máy in dự phòng khi máy chính lỗi. Bản đặt tại quán in thẳng từ máy chủ; bản VPS dùng Trạm in, hoặc máy in nối thẳng internet thì không cần máy tính trung gian (GĐ8) | Cần ứng dụng chạy ngầm trên máy tính; có cảnh báo in lặp khi in từ điện thoại | 1 |
| 6 | Báo cáo dấu hiệu bất thường: hủy món sau khi in tạm tính, in tạm tính nhiều lần, tỷ lệ hủy và giảm giá theo từng nhân viên, đơn mở quá lâu, mở két không có giao dịch | Có báo cáo hủy món theo lý do và nhân viên | 2 |
| 7 | Sơ đồ bàn theo mặt bằng thật, kéo thả sắp xếp | Tài liệu chỉ mô tả danh sách bàn theo khu vực | Nâng cấp lần sau (mục 13, #14) |
| 8 | Chia đều hóa đơn theo đầu người | Không tìm thấy trong tài liệu | 1 |
| 9 | Ghi nợ ngay tại màn thanh toán cho khách quen và khách công ty, có hạn mức nợ | Công nợ chỉ thấy qua phiếu thu và tiền cọc dư | 3 |
| 10 | Hạng thành viên tự nâng hạng theo chi tiêu, ưu đãi theo hạng; thẻ trả trước | Không tìm thấy trong tài liệu bản nhà hàng | 3 |
| 11 | Tách, ghép đơn và hoàn tiền được cả với đơn có khuyến mại (tính lại khuyến mại sau khi tách) | Máy bán hàng không tách ghép đơn có khuyến mại; hóa đơn có khuyến mại không trả hàng được | 3 |
| 12 | Lãi thật theo kênh: tự trừ chiết khấu và phí của app giao đồ ăn | Phí quảng cáo của app phải ghi phiếu chi bằng tay | 4 |
| 13 | Gợi ý danh sách nhập hàng mỗi ngày từ định lượng, tồn kho và mức bán gần đây | Có định mức tồn nhỏ nhất và lớn nhất | 4 |
| 14 | Khách tự đặt bàn online | Đặt bàn do nhân viên nhập | 5 |
| 15 | Báo cáo cuối ngày và cảnh báo tự gửi cho chủ quán | Có thông báo đẩy trên ứng dụng quản lý | 5 |
| 16 | Dữ liệu thuộc về quán: không phí thuê bao hàng tháng, xuất toàn bộ ra Excel bất kỳ lúc nào | Thuê bao từ 270.000đ/tháng; có phàn nàn về việc khóa dữ liệu khi ngừng trả phí (nguồn bên thứ ba) | 1 |
| 17 | Món theo cân có bước "chờ cân", bếp nhập số cân, chưa cân thì chưa thanh toán được | Dùng cân điện tử in mã vạch | 1 |

## 13. Nhóm nâng cấp lần sau

Ngày 11/12/2026 bạn quyết định đưa 13 chức năng KiotViet có mà trước đó ghi "không làm" vào nhóm này. Chúng không nằm trong lộ trình GĐ0 đến GĐ6, sẽ làm ở đợt nâng cấp kế tiếp. Mỗi mục ghi điều kiện cần có trước khi làm.

**Cần thêm rào chắn khi làm (3)**

Ba mục này mở ra khả năng thất thoát hoặc sai hóa đơn, nên chỉ làm kèm các điều kiện dưới đây.

| # | Chức năng | Điều kiện khi làm |
|---|---|---|
| 1 | Sửa lại thời điểm thanh toán của hóa đơn | Chỉ chủ quán; chỉ khi hóa đơn điện tử chưa phát hành; ghi nhật ký giờ cũ, giờ mới, lý do |
| 2 | Trả hàng nhanh không cần hóa đơn gốc | Cần quyền quản lý; bắt buộc lý do; hiện trong báo cáo dấu hiệu bất thường; kế toán xác nhận cách xử lý hóa đơn điện tử |
| 3 | Đặt lịch xóa dữ liệu giao dịch | Chỉ chủ quán, xác nhận bằng mật khẩu; tự xuất bản sao lưu trước khi xóa; không xóa dữ liệu còn trong thời hạn phải lưu chứng từ |

**Cần bên thứ ba đồng ý hoặc cần thiết bị cụ thể (5)**

| # | Chức năng | Cần có trước |
|---|---|---|
| 4 | Đặt xe giao hàng qua hãng (Ahamove, Xanh SM): so phí, theo dõi hành trình | Quán đăng ký tài khoản kết nối với từng hãng và được họ cấp quyền |
| 5 | Thực đơn qua Zalo Mini App | Tài khoản Zalo chính thức của quán đã xác thực; đăng ký Mini App và được Zalo duyệt |
| 6 | Đồng bộ hóa đơn đầu vào từ cơ quan thuế, tạo phiếu nhập từ hóa đơn | Nhà cung cấp hóa đơn điện tử của quán có cung cấp dữ liệu hóa đơn đầu vào |
| 7 | Chấm công bằng máy vân tay | Model máy chấm công của quán |
| 8 | In từ điện thoại qua Bluetooth | Model máy in Bluetooth. Trình duyệt trên iPhone không nối được Bluetooth, nên có thể phải làm thêm ứng dụng cài riêng |

**Cần kế toán xác nhận công thức (2)**

| # | Chức năng | Cần có trước |
|---|---|---|
| 9 | Chữ ký số, tờ khai thuế, sổ kế toán | Kế toán cho biết mẫu biểu quán phải nộp. Bước đầu là xuất số liệu đúng mẫu; chữ ký số đi qua nhà cung cấp |
| 10 | Bảo hiểm và thuế thu nhập cá nhân trong bảng lương | Kế toán xác nhận mức đóng và cách tính; làm sau khi phần lương ở GĐ5 đã chạy ổn |

**Làm được từ dữ liệu sẵn có (3)**

| # | Chức năng | Ghi chú |
|---|---|---|
| 11 | Định giá cửa hàng | Tính từ doanh thu, lợi nhuận, dòng tiền đã có ở GĐ4. Cần thống nhất công thức |
| 12 | Hỗ trợ vay vốn | Khoản vay là sản phẩm của ngân hàng, phần mềm không tự cho vay được. Phần làm được là bộ báo cáo tài chính để nộp hồ sơ vay |
| 13 | Cổng kết nối cho phần mềm khác | Làm khi có phần mềm cụ thể cần lấy hoặc đẩy dữ liệu |

**Chuyển từ lộ trình sang (1)**

Ngày 14/12/2026 bạn quyết định bỏ mục này khỏi GĐ1: thu ngân dùng sơ đồ bàn dạng lưới theo khu vực là đủ để bán hàng.

| # | Chức năng | Điều kiện khi làm |
|---|---|---|
| 14 | Sơ đồ bàn theo mặt bằng thật: kéo thả vị trí bàn theo từng khu vực, thu ngân xem được dạng mặt bằng bên cạnh dạng lưới (trước đây là 1A.2.5, một phần 1A.5.3 và cải tiến #7) | Quán có bản vẽ hoặc ảnh mặt bằng; làm khi số khu vực, số bàn nhiều tới mức dạng lưới khó tìm bàn. Cần thêm bảng `table_layouts` |
