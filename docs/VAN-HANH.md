# Hướng dẫn vận hành tại quán

**Dành cho thu ngân, phục vụ và bếp.** [In hướng dẫn ca bán hàng trên một trang A4](../output/pdf/huong-dan-ca.pdf) hoặc [mở bản HTML](HUONG-DAN-CA.html). Tờ hướng dẫn đi từ mở ca đến bàn giao, kèm cách kiểm tra khi chưa rõ đã thu tiền hay chưa.

**Chạy trên VPS thì đọc [mục 21](#21-chạy-trên-vps) thay cho mục 1, 2, 3 và 6.** Các mục còn lại dùng chung.

Tài liệu cho người cài đặt và chủ quán. Mục 1 đến 3 viết cho máy chủ đặt tại quán, các máy khác (máy tính thu ngân, tablet) mở bằng trình duyệt qua wifi của quán. Phần mềm web không làm giao diện cho điện thoại; phục vụ dùng điện thoại sẽ có ứng dụng riêng ở Giai đoạn 7.

## 1. Máy chủ

- Một máy tính để bàn hoặc mini PC luôn bật trong giờ bán, cắm dây mạng vào bộ phát wifi (không dùng wifi cho máy chủ).
- Cài Node.js 26, pnpm 11, MySQL 8.4 theo [README.md](../README.md). Cho MySQL tự chạy khi bật máy (macOS: `brew services start mysql`; Windows: bộ cài MySQL đã tạo dịch vụ; Linux: `sudo systemctl enable mysql`).
- Tạo người dùng MySQL `poscrm` có quyền trên hai cơ sở dữ liệu: `poscrm` (dữ liệu chính) và `poscrm_thu` (để thử khôi phục). Đăng nhập MySQL bằng tài khoản root rồi chạy, thay `<mật khẩu>`:

```sql
CREATE USER 'poscrm'@'127.0.0.1' IDENTIFIED BY '<mật khẩu>';
GRANT ALL PRIVILEGES ON `poscrm`.* TO 'poscrm'@'127.0.0.1';
GRANT ALL PRIVILEGES ON `poscrm_thu`.* TO 'poscrm'@'127.0.0.1';
```

- Trong `.env`, điền `DB_CONNECTION=mysql`, `DB_HOST=localhost`, `DB_PORT=3306` (đổi theo cổng thực tế), `DB_DATABASE=poscrm`, `DB_USERNAME=poscrm` và `DB_PASSWORD` bằng mật khẩu của tài khoản vừa tạo. Xem [mẫu cấu hình](../README.md#chạy-lần-đầu-trên-máy-lập-trình). Đặt `BACKUP_DIR` bằng đường dẫn đầy đủ tới thư mục sao lưu trên máy chủ.
- Máy chủ tại quán có thể bỏ hai biến `DB_TEST_DATABASE` và `DB_SHADOW_DATABASE`. Khi nâng cấp từ cấu hình URL, giữ nguyên tên cơ sở dữ liệu, cổng và tài khoản cũ. Gỡ các biến URL tương ứng trước khi khởi động lại. Kiểm tra bằng `pnpm exec prisma migrate status` để xác nhận đúng máy chủ và cơ sở dữ liệu.
- Chạy bản chính thức:

```bash
pnpm install
```

```bash
pnpm db:deploy
```

```bash
pnpm build
```

- Cho phần mềm chạy như dịch vụ: tự chạy khi bật máy (không cần đăng nhập vào máy), bị tắt do lỗi thì tự chạy lại sau 10 giây (lỗi liên tục thì chờ dần tới 1 phút). Chạy một lần trong thư mục PosCRM, theo hệ điều hành của máy chủ:

```bash
sudo bash scripts/dich-vu/cai-macos.sh
```

```bash
sudo bash scripts/dich-vu/cai-linux.sh
```

```powershell
powershell -ExecutionPolicy Bypass -File scripts\dich-vu\cai-windows.ps1
```

- Windows: mở PowerShell bằng "Run as administrator". Gỡ thì thêm `--go` (macOS, Linux) hoặc `-Go` (Windows). Nhật ký máy chủ ở `logs/may-chu.log`. Mỗi lần cập nhật phần mềm: dừng dịch vụ, `pnpm install`, `pnpm db:deploy`, `pnpm build`, rồi chạy lại dịch vụ (lệnh dừng, chạy ở "Hướng dẫn khôi phục" bước 3 và 6).
- Tắt chế độ ngủ của máy chủ (macOS: `sudo pmset -a sleep 0 disksleep 0`; Windows: Cài đặt → Hệ thống → Nguồn → Ngủ: Không bao giờ).
- Thử: khởi động lại máy chủ, không đăng nhập vào máy, mở `http://<địa chỉ máy chủ>:3000/api/health` từ máy khác.

## 2. Cố định địa chỉ máy chủ

Các máy khác mở phần mềm bằng địa chỉ IP của máy chủ, nên địa chỉ này không được đổi.

1. Xem địa chỉ hiện tại của máy chủ (ví dụ `192.168.1.10`): Windows chạy `ipconfig`, macOS vào Cài đặt hệ thống → Mạng.
2. Vào trang quản trị bộ phát wifi (thường là `192.168.1.1`), tìm mục **DHCP** → **Đặt trước địa chỉ** (DHCP reservation / Static lease), gán địa chỉ đó cho máy chủ theo địa chỉ MAC.
3. Khởi động lại máy chủ, kiểm tra địa chỉ vẫn như cũ.

Nếu bộ phát không có mục này, đặt địa chỉ tĩnh ngay trên máy chủ, chọn số nằm ngoài dải địa chỉ bộ phát tự cấp.

## 3. Mở phần mềm từ máy khác

1. Máy tính thu ngân, tablet kết nối cùng wifi của quán.
2. Mở trình duyệt (Chrome hoặc Safari), gõ `http://<địa chỉ máy chủ>:3000`, ví dụ `http://192.168.1.10:3000`.
3. Lần đầu trên mỗi máy: bấm **Đặt tên thiết bị** ở màn đăng nhập (ví dụ "Quầy thu ngân", "Tablet tầng 2"). Tên này hiện trong nhật ký thao tác.
4. Thêm biểu tượng PosCRM để mở nhanh, không phải gõ lại địa chỉ:
   - iPad: Safari → Chia sẻ → "Thêm vào MH chính".
   - Tablet Android: Chrome → menu ⋮ → "Thêm vào màn hình chính".
   - Máy tính: Chrome → menu ⋮ → "Truyền, lưu và chia sẻ" → "Tạo lối tắt…" → chọn "Mở dưới dạng cửa sổ"; Edge → menu … → "Ứng dụng" → "Cài đặt trang này dưới dạng ứng dụng".

Không mở được thì kiểm tra lần lượt:

- Máy đó có đúng wifi của quán không (không phải wifi khách hoặc 4G).
- Mở `http://<địa chỉ máy chủ>:3000/api/health` trên chính máy chủ: thấy `"status":"ok"` là phần mềm đang chạy.
- Tường lửa của máy chủ đã cho phép cổng 3000 trong mạng nội bộ chưa.

### Phím tắt trên máy thu ngân

Bấm **Alt + 1** để mở **Phòng bàn** hoặc **Alt + 2** để mở **Thực đơn**. Khi chuyển, POS giữ nguyên đơn đang chọn và các món nháp. Nếu muốn gõ tìm ngay, dùng **F4** để tìm bàn hoặc **F3** để tìm món. Hai nút chuyển màn hình hiển thị phím đang dùng trên máy này.

Bấm **Phím tắt** ở thanh dưới của POS hoặc nhấn **F1**. Chọn phím cho từng thao tác rồi bấm **Lưu phím tắt**. Có thể dùng **Tab** để đến ô cần đổi và nhấn phím muốn gán. Chọn **Tắt** để bỏ một phím.

Nếu phím đã được dùng, POS cho đổi chỗ hai thao tác. Chọn **Bỏ qua** để giữ nguyên. Muốn dùng lại bộ phím ban đầu, chọn **Khôi phục mặc định** rồi lưu.

| Phím mặc định | Tại quầy | Phím mặc định | Xử lý đơn |
| --- | --- | --- | --- |
| F1 | Mở bảng phím tắt | F7 | Mở giảm giá |
| F2 | Bán mang về | F9 | Mở thanh toán |
| F3 | Tìm món | F10 | Gửi bếp |
| F4 | Tìm bàn | Shift+F3 | Xem lịch sử gửi bếp |
| F6 | Chọn khách | Shift+F4 | Chuyển, ghép bàn |
| F8 | Đơn từ app | Shift+F7 | Tách đơn |
| Shift+F2 | Khóa màn hình | Shift+F9 | In tạm tính |

**Gọi món ngay trên Phòng bàn.** Chọn bàn đang có khách hoặc đơn đang mở. Bấm ô **Tìm món** trên thanh trên cùng hoặc nhấn **F3**. Gõ tên có dấu, không dấu hoặc mã món. Bấm vào kết quả hoặc dùng ↑, ↓ và Enter để thêm vào đơn. Chọn cỡ hay tùy chọn nếu được hỏi. Nhấn Esc để xóa từ khóa và đóng danh sách. Khi chưa chọn đơn, bạn vẫn có thể tra giá. Trên màn hẹp, F3 mở ô tìm trong Thực đơn.

**Kiểm tra món nháp trước khi in tạm tính.** Nếu bật tự gửi, POS chốt các món này trước khi in. Khi [tắt màn hình bếp](#11-màn-hình-bếp), F10 là **Chốt món** và Shift+F3 là **Lịch sử chốt món**. F9 mở màn thanh toán, thu ngân vẫn phải xác nhận thu tiền.

Các tab cùng trình duyệt và hồ sơ dùng chung bộ phím khi mở cùng địa chỉ POS. Đầu ca, nhấn **?** khi con trỏ ở ngoài ô nhập để xem cấu hình đang dùng. Nếu bàn phím dùng hàng phím F để chỉnh âm lượng hoặc độ sáng, thử giữ **Fn** khi bấm.

### Một nhóm khách ngồi nhiều bàn

- **Khi mở bàn**, chọn bàn chính trên sơ đồ, nhập tổng số khách của nhóm rồi bấm **Ghép bàn trống**. Chọn các bàn ngồi thêm, kiểm tra tổng số ghế và bấm **Mở 2 bàn** nếu nhóm ngồi hai bàn. Món tự thêm theo đầu khách tính một lần cho cả nhóm.
- **Khi đã mở đơn**, kể cả lúc chưa gọi món, chọn **Chuyển · Ghép → Ghép bàn → Ghép bàn trống**. Chọn một hoặc nhiều bàn rồi bấm **Ghép thêm**. Số khách và món đã gọi được giữ nguyên. Nếu hai bàn đã có đơn riêng, chọn **Gộp đơn đang mở** và kiểm tra lựa chọn giữ hoặc trả bàn nguồn.
- Sơ đồ hiển thị tiền ở bàn chính. Chạm bất kỳ bàn nào trong nhóm để mở cùng một đơn. Khi thanh toán đủ hoặc hủy đơn, các bàn được trả lại nếu không còn đơn nào khác.
- **Chuyển cả nhóm** bằng cách chọn **Chuyển · Ghép → Chuyển bàn**. Ví dụ, đang ngồi Bàn 1 + Bàn 2 + Bàn 3, giữ lựa chọn **Chuyển cả nhóm**, bấm Bàn 4 rồi **Chuyển sang Bàn 4** để dồn về một bàn. Nếu muốn sang hai bàn, chọn Bàn 4 rồi Bàn 5 và bấm **Chuyển sang 2 bàn**. Bàn được chọn đầu tiên là bàn chính. Chỉ sau khi xác nhận thành công, đơn mới rời cả ba bàn cũ.
- **Ghép thêm** trên cùng màn hình sẽ giữ nguyên các bàn cũ. Ví dụ, mở Bàn 1, chọn Bàn 2 và Bàn 3 rồi bấm **Ghép thêm 2 bàn** để nhóm dùng cả ba bàn chung một hóa đơn.
- **Đổi riêng một bàn** bằng cách bấm **Chỉ Bàn 2**, chọn một bàn trống rồi bấm **Chuyển sang**. Những bàn còn lại vẫn thuộc đơn. Chuyển bàn giữ mã đơn, số khách và trạng thái món. Phụ thu tự động được tính lại theo khu vực. Với đơn đã thu một phần, chỉ có thể ghép thêm bàn trống hoặc trả bớt bàn.
- **Trả riêng một bàn** bằng cách mở **Chuyển · Ghép → Chuyển bàn** rồi bấm dấu × cạnh tên bàn cần trả. Đơn phải giữ lại ít nhất một bàn.
- Một đơn có thể chọn tối đa 20 bàn. Nếu máy khác vừa mở một bàn đang chọn, bỏ chọn bàn được báo bận rồi xác nhận lại. Kiểm tra giờ đặt trước khi ghép và lưu ý bảng giá, phụ thu theo khu vực của quán.

## 4. Kiểm tra sức khỏe

Địa chỉ `http://<địa chỉ máy chủ>:3000/api/health` trả về tình trạng máy chủ, cơ sở dữ liệu và hàng đợi (số việc đang chờ, đang thử lại, bị lỗi). Không cần đăng nhập, không lộ dữ liệu bán hàng.

Trong phần mềm: **Quản lý → Hệ thống → Hàng đợi, sao lưu** xem việc in, hóa đơn điện tử, sao lưu; việc bị lỗi bấm **Chạy lại** sau khi đã sửa nguyên nhân.

## 5. Sao lưu

- Phần mềm tự sao lưu:
  - mỗi ngày bán hàng một lần, ngay sau giờ cắt ngày (mặc định 04:00) nếu máy chủ đang bật; máy tắt qua đêm thì sao lưu ngay khi bật lại;
  - sau mỗi lần kết ca 2 phút (tắt được ở tab Sao lưu);
  - khi bấm **Sao lưu ngay**.
- Mỗi bản lưu trước ở thư mục `BACKUP_DIR` trên máy chủ, được kiểm tra trọn vẹn, rồi chép sang **ổ cứng ngoài** nếu đã khai báo. Giữ 30 bản gần nhất ở mỗi nơi (đổi được từ 7 đến 90).
- Khai báo ổ cứng ngoài ở **Hệ thống → Hàng đợi, sao lưu → Sao lưu**:
  1. Cắm ổ, tạo sẵn một thư mục trên ổ, ví dụ `PosCRM`.
  2. Nhập đường dẫn đầy đủ: macOS `/Volumes/<tên ổ>/PosCRM`, Windows `E:\PosCRM`, Linux `/media/<tên>/<tên ổ>/PosCRM`.
  3. Bấm **Lưu cài đặt**. Phần mềm ghi thử vào thư mục, không ghi được thì báo ngay.
  4. Ổ ngoài nên cắm thường trực vào máy chủ. Windows: đặt cố định ký tự ổ (Quản lý đĩa → Đổi ký tự ổ) để cắm lại vẫn đúng chữ.
- Ổ ngoài bị rút: bản sao lưu vẫn lưu trên máy chủ, việc chép báo lỗi. Cắm lại ổ, bấm **Chạy lại** ở dòng lỗi; lần sao lưu sau cũng tự chép bù các bản còn thiếu.
- Báo lỗi: người có quyền hệ thống thấy cảnh báo ở đầu mọi trang quản lý khi sao lưu lỗi, chép ra ổ ngoài lỗi, không thấy ổ ngoài, hoặc hơn 30 giờ chưa có bản mới. Cảnh báo tự hết khi lần sau thành công.
- Sao lưu thủ công trên máy chủ (không chép ra ổ ngoài):

```bash
pnpm backup
```

- Mỗi tháng nên mang một bản ra khỏi quán (USB khác, Google Drive) phòng cháy, mất trộm. Máy chủ ở VPS thì phần mềm tự gửi bản đã mã hóa ra ngoài, xem [mục 21.4](#214-sao-lưu-ra-ngoài-vps).

## 6. Khôi phục

Khôi phục **ghi đè toàn bộ** dữ liệu của cơ sở dữ liệu đích. Chỉ làm khi máy chủ hỏng hoặc dữ liệu bị mất, và báo cho mọi người ngừng bán trong lúc khôi phục. Không có nút khôi phục trên giao diện web.

In **Hướng dẫn khôi phục** ở **Hệ thống → Hàng đợi, sao lưu → Sao lưu → Hướng dẫn khôi phục** và đặt cạnh máy chủ: trang in điền sẵn thư mục phần mềm, thư mục sao lưu, tên cơ sở dữ liệu của quán và đủ các lệnh. Tóm tắt:

1. Xem các bản đang có: `pnpm restore`.
2. Dừng dịch vụ PosCRM.
3. Thử trước vào cơ sở dữ liệu thử:

```bash
pnpm restore -- <đường dẫn file>.sql.gz --db poscrm_thu --yes
```

4. Khôi phục vào cơ sở dữ liệu chính:

```bash
pnpm restore -- <đường dẫn file>.sql.gz --db poscrm --yes
```

5. Bổ sung phần còn thiếu nếu bản sao được tạo trước lần cập nhật phần mềm gần nhất. Đã đủ thì lệnh không đổi gì:

```bash
pnpm db:deploy
```

6. Chạy lại dịch vụ, đăng nhập, xem đơn và báo cáo ngày gần nhất có đủ không.

Lệnh khôi phục tự làm các việc an toàn: kiểm tra file trọn vẹn (file bị cắt giữa chừng bị từ chối, dữ liệu đang có không bị đụng); tạo cơ sở dữ liệu nếu máy mới chưa có; ghi đè cơ sở dữ liệu chính thì sao lưu dữ liệu đang có trước thành file `..._truoc-khoi-phuc.sql.gz`; xóa các bảng cũ rồi mới nạp, để dữ liệu khớp hoàn toàn với bản sao; từ chối cơ sở dữ liệu của phần mềm khác; khôi phục xong in số đơn, số ca, giờ đơn mới nhất để đối chiếu. Thiếu `--yes` thì lệnh từ chối chạy, để tránh gõ nhầm.

Phải thử khôi phục thật sang một máy khác ít nhất một lần trước khi dùng chính thức.

## 7. Máy in

Vào **Quản lý → Quán → Khu chế biến, máy in**. Đầu trang có hai lựa chọn cho chi nhánh, đổi là lưu ngay (cần quyền quản lý hệ thống):

| Lựa chọn | Ý nghĩa |
| --- | --- |
| **In phiếu bếp** bật hoặc tắt | Bật thì phiếu tự ra máy in của từng khu. Tắt khi bếp chỉ dùng màn hình. |
| **In hóa đơn, tạm tính** | **Hộp thoại của trình duyệt** (mặc định) hoặc **Máy in của quán**. Áp dụng cho cả phiếu thu chi, phiếu hoàn, phiếu bàn giao ca và báo cáo khổ cuộn. |

### In hóa đơn bằng hộp thoại của trình duyệt

Chuẩn bị một lần trên máy thu ngân:

1. Cài driver của máy in hóa đơn, chọn khổ giấy 80mm hoặc 58mm trong phần tùy chọn in của Windows, đặt làm máy in mặc định.
2. Trong PosCRM chọn đúng **Giấy 80mm** hoặc **Giấy 58mm**, bấm **In thử hóa đơn**.
3. Ở hộp thoại in, chọn máy in hóa đơn, để tỷ lệ mặc định (100%). Các lần sau trình duyệt nhớ máy in đã chọn.

Khi bán hàng:

- Bấm **In tạm tính** hoặc thu đủ tiền thì hộp thoại in tự mở, bấm **In** (hoặc Enter). Bỏ chọn **In hóa đơn khi thu đủ** nếu khách không lấy hóa đơn.
- Bấm **Hủy** trong hộp thoại vẫn tính là một lần in tạm tính. Hóa đơn in lại có chữ **IN LẠI**.
- Phần mềm **không mở được két** ở cách in này, nên các nút mở két được ẩn. Dùng chìa khóa, hoặc bật mở két khi in trong driver nếu máy in có tùy chọn đó.
- Ứng dụng phục vụ không in được tạm tính. Phục vụ gửi yêu cầu thanh toán, thu ngân in cho bàn đó.
- Đơn được thu tự động từ báo có không tự mở hộp thoại in. Mở **Hóa đơn và ca** để in lại.
- Sau khi đổi cách in, tải lại trang trên các máy thu ngân đang mở để nút mở két ẩn hoặc hiện đúng.

### Máy in của quán

Mỗi máy in khai báo ở thẻ **Máy in** chọn một trong hai cách nối:

| Nối qua | Dùng khi nào |
| --- | --- |
| **Trạm in** | Phần mềm chạy trên VPS. Dùng được máy in LAN và máy in USB. Xem [Trạm in Windows](#trạm-in-windows), [Trạm in trên Mac](#trạm-in-trên-mac). |
| **Máy chủ gửi thẳng** | Máy chủ đặt tại quán, cùng mạng với máy in LAN. |

- Máy in nhiệt nối mạng (cổng 9100) nên đặt địa chỉ cố định giống máy chủ (mục 2).
- Khai báo xong bấm **In thử** để kiểm tra dấu tiếng Việt và khổ giấy.
- Máy in lỗi: phiếu nằm chờ rồi tự in lại khi máy in chạy lại. Khu chế biến có máy in dự phòng thì từ lần thử thứ hai phiếu chuyển sang máy dự phòng, kể cả khi máy đó ở trạm khác. Đầu phiếu có dòng **CÓ THỂ ĐÃ IN** thì đối chiếu với máy chính trước khi làm món.
- Chưa có máy in thật: máy in có địa chỉ `file` sẽ in ra file ảnh trong thư mục `PRINT_DRY_RUN_DIR` để xem thử.

### Trạm in Windows

Trạm in là chương trình nhỏ chạy trên một máy tính Windows ở chi nhánh, thường là máy thu ngân. Trạm tự nối ra máy chủ qua internet để nhận phiếu nên bộ phát wifi không phải cài đặt gì. **Chưa chạy thử trên máy in thật**: cài thử ở một máy, in đủ một ca (M8B.1 đến M8B.3 trong [Giai đoạn 8](plans/GD8-vps-tram-in.md)) rồi mới dùng chính thức.

Cần Windows 10 hoặc 11 bản 64-bit, bật suốt giờ bán, không để máy tự ngủ. Máy lỡ ngủ thì phiếu chờ trên máy chủ, thức dậy là trạm nối lại và in tiếp.

**Đóng gói bộ cài** (một lần cho mỗi phiên bản, trên máy có mã nguồn và [Rust](../apps/tram-in/README.md#cần-cài-trước)):

```bash
pnpm tram-in:dong-goi
```

Lần đầu lệnh tạo **khóa ký** ở `~/.poscrm/tram-in.khoa`. Cất thêm một bản ở nơi khác. Mất khóa này thì các trạm không tự cập nhật được nữa, phải cài lại từng máy. Đóng gói xong thì đưa bản mới lên VPS như [mục 21.6](#216-lên-bản-mới-quay-lại-bản-cũ).

**Cài ở chi nhánh:**

1. Trên trang **Khu chế biến, máy in**, bấm **Thêm trạm in**, chọn **Chi nhánh** đặt máy tính, đặt tên theo chỗ để máy rồi bấm **Lấy mã ghép**. Mã dùng một lần, hết hạn sau 10 phút. Chủ quán làm được cho mọi chi nhánh từ một chỗ, đọc mã cho người đang ngồi ở máy tính bên kia.
2. Trên máy tính ở quán, bấm **Tải bộ cài** rồi mở `TramIn.exe`. Windows báo chương trình lạ thì bấm **More info → Run anyway**, vì bộ cài chưa mua chứng thư của Microsoft. Bấm **Yes** khi Windows hỏi quyền.
3. Trang của trạm tự mở. Nhập địa chỉ quán và mã ghép.
4. Trang **Khu chế biến, máy in** hiện các máy in trạm tìm thấy, mỗi trạm ghi rõ chi nhánh. Xem tất cả chi nhánh hay lọc riêng một nơi đều được. Bấm **Dùng máy này**, chọn khổ giấy và việc cần in, lưu rồi **In thử**.
5. In thử đạt thì đổi **In hóa đơn, tạm tính** sang **Máy in của quán**. Từ đó phần mềm mở được két.

Máy in USB phải cài driver trong Windows trước. Máy in mạng mà một người dùng tự thêm vào Windows thì trạm không thấy: nhập thẳng địa chỉ IP của máy in.

**Dùng hằng ngày:**

- Trạm chạy cùng Windows, không cần đăng nhập. Bấm biểu tượng ở góc phải thanh tác vụ để xem tình trạng, phiếu gần đây và nhật ký.
- Trạm mất kết nối quá 30 giây thì màn thu ngân báo ở đầu trang. Hóa đơn, tạm tính tự chuyển sang hộp thoại của trình duyệt; phiếu bếp chờ trạm hoặc sang máy dự phòng.
- Phiếu chờ quá 10 phút không tự in. Thu ngân bấm **phiếu chưa in** ở đầu màn hình rồi chọn **In** hoặc **Bỏ**. Đổi số phút ở **Cài đặt chung → Gọi món, bếp**. Phiếu không ai chọn thì tự bỏ sau 24 giờ.
- Máy tính tắt giữa lúc in: phiếu đó cũng dừng lại để hỏi, vì có thể giấy đã ra.
- Lệnh mở két chờ quá 30 giây thì bỏ, két không bật bất ngờ khi trạm nối lại.

**Thay đổi:**

- **Đổi máy tính**: bấm **Đổi máy tính** ở dòng của trạm, cài Trạm in trên máy mới bằng mã vừa hiện. Máy in đã khai báo giữ nguyên, máy cũ hết quyền ngay khi máy mới ghép xong.
- **Máy tính bị mất hoặc bán**: bấm **Gỡ** ở dòng của trạm.
- **Ghép máy này sang quán hoặc trạm khác**: bấm **Gỡ** trên trang Quản lý trước, trang của trạm mới hiện lại ô nhập mã. Không bỏ ghép ngay trên máy được, để người dùng chung máy không làm ngừng in.
- **Cập nhật**: trạm tự lấy bản mới từ máy chủ khi rảnh, có kiểm tra chữ ký. Bản mới không chạy được thì tự quay về bản cũ.
- **Gỡ khỏi máy**: Windows → Settings → Apps → **Trạm in PosCRM** → Uninstall.

### Trạm in trên Mac

Dùng cho máy Mac chip Apple (M1 trở lên), macOS 13 trở lên. Mac chip Intel không dùng được. Ghép, in, xử lý phiếu chờ, đổi máy tính và tự cập nhật giống [Trạm in Windows](#trạm-in-windows); phần dưới đây chỉ ghi chỗ khác. **Chưa chạy thử trên máy in thật** (M8B.4, M8B.5).

**Đóng gói bộ cài**, trên máy Mac có mã nguồn và Rust:

```bash
pnpm tram-in:dong-goi-mac
```

Lệnh này dùng chung khóa ký và thư mục với bản Windows, hai bản nằm cạnh nhau. Trang Quản lý hiện nút tải của bản nào đã đóng gói.

**Cài ở chi nhánh:**

1. Lấy mã ghép ở trang **Khu chế biến, máy in**, bấm **Tải cho Mac chip Apple**. Trình duyệt chưa tự giải nén thì bấm đúp vào `TramIn-Mac.zip`.
2. Mở `TramIn`. macOS chặn lần đầu vì bộ cài chưa có chứng thư của Apple: bấm **Xong** (Done), vào **Cài đặt hệ thống → Quyền riêng tư & Bảo mật**, kéo xuống cuối, bấm **Vẫn mở** (Open Anyway) rồi xác nhận.
3. Nhập mật khẩu máy Mac khi được hỏi. Trang của trạm tự mở, nhập địa chỉ quán và mã ghép.
4. Chọn máy in và **In thử** trên trang Quản lý.

Máy in USB phải thêm vào máy Mac trước, ở **Cài đặt hệ thống → Máy in & Máy quét**. Hãng không có driver cho Mac thì chọn **Generic PostScript Printer**: trạm gửi thẳng lệnh in, không qua driver. Máy in LAN không cần thêm, trạm tự tìm.

**Dùng hằng ngày:**

- Trạm chạy từ lúc bật máy, không cần đăng nhập. Máy bật **FileVault** thì mỗi lần khởi động lại phải có người nhập mật khẩu một lần, trước đó trạm chưa chạy.
- Bấm biểu tượng máy in ở thanh menu để xem tình trạng và mở trang của trạm. Ô **xanh** là sẵn sàng in, ô **cam** kèm dấu **!** là chưa in được. Biểu tượng chỉ nằm ở thanh menu, góc trên bên phải màn hình, không có ở Dock. Lỡ ẩn thì mở `TramIn` trong thư mục **Ứng dụng**.
- Không để máy tự ngủ trong giờ bán: **Cài đặt hệ thống → Năng lượng** (máy xách tay: **Pin → Tùy chọn**), bật mục ngăn máy tự ngủ khi màn hình tắt.
- **Gỡ khỏi máy**: bấm biểu tượng → **Gỡ Trạm in khỏi máy này…**. Chỉ kéo `TramIn` vào Thùng rác thì trạm vẫn chạy.

## 8. Mất internet

Khi máy chủ đặt tại quán, phần mềm chạy trong mạng wifi của quán nên mất internet vẫn bán, in, thu tiền mặt bình thường. Khi máy chủ ở VPS thì mất internet là không dùng được phần mềm: chuyển sang mạng 4G dự phòng hoặc ghi giấy theo mục 18. Các việc cần internet (hóa đơn điện tử, kiểm tra chuyển khoản) nằm chờ trong hàng đợi và tự gửi khi có mạng lại.

## 9. Hóa đơn điện tử

Bật ở **Quản lý → Bán hàng → Hóa đơn điện tử → Cài đặt** (người có quyền hệ thống). Trước khi bật cần khai báo tên, địa chỉ, mã số thuế của quán ở **Cài đặt chung**.

- Nhà cung cấp "Thử nghiệm" chỉ để tập: hóa đơn không gửi cơ quan thuế. Có chế độ giả lập mất mạng và lỗi dữ liệu để tập xử lý. Khi có tài khoản thật, nhà cung cấp thật được thêm vào danh sách này.
- Đang tắt: hóa đơn của đơn đã thu vẫn lưu ở trạng thái "chờ gửi". Bật lên thì phần mềm gửi ngay mọi hóa đơn đang chờ.
- Mất internet: hóa đơn giữ "chờ gửi", tự gửi lại trong 7 ngày; có mạng lại thì gửi ngay. Trang Hóa đơn điện tử có "Nhật ký mất kết nối" ghi giờ bắt đầu, giờ có lại, số lần gửi lỗi, dùng làm chứng cứ khi gửi trễ.
- Lỗi dữ liệu (ví dụ mã số thuế người mua sai): hóa đơn dừng ở "Lỗi dữ liệu" và báo ở đầu trang quản lý. Bấm vào hóa đơn, sửa thông tin (nút "Tra cứu" điền tên, địa chỉ theo mã số thuế), bấm "Phát hành lại". Nhiều hóa đơn cùng lỗi (ví dụ quên mã số thuế của quán) thì sửa nguyên nhân rồi chọn nhiều dòng, bấm "Phát hành lại" một lần.
- Hạn gửi theo cài đặt ("trong ngày lập" hoặc "ngày làm việc tiếp theo"); sắp quá hạn báo vàng, quá hạn báo đỏ ở đầu trang quản lý.
- Sai sót sau khi phát hành: "Điều chỉnh" (sửa thông tin người mua), "Thay thế" (lập hóa đơn mới thay hóa đơn sai), "Hủy" (chỉ khi nhà cung cấp cho phép). Cần quyền hoàn tiền và ghi lý do; vai trò "cần PIN quản lý" thì nhập PIN.

## 10. Hoàn tiền

Khi khách trả lại món sau khi đã thanh toán, nhờ người có quyền hoàn tiền vào **Quản lý → Bán hàng → Hóa đơn và ca**, chọn hóa đơn rồi bấm **Hoàn tiền**.

- Chọn món, số lượng (món theo cân nhập số kg), khoản thu khác, hoặc bấm "Hoàn toàn bộ phần còn lại". Số tiền do phần mềm tính theo tiền khách thực trả của từng món (đã trừ giảm giá), không gõ tay.
- Chọn hình thức hoàn (mặc định hình thức khách đã trả), chọn hoặc ghi lý do. Nếu quyền hoàn tiền yêu cầu duyệt, quản lý nhập PIN để xác nhận.
- Phải có ca đang mở. Tiền mặt: phần mềm in phiếu hoàn, mở két, tiền mặt lý thuyết của ca giảm đúng số hoàn. Chuyển khoản, thẻ: quán tự chuyển trả hoặc hoàn trên máy POS, phần mềm chỉ ghi nhận.
- Hóa đơn gốc giữ nguyên. Báo cáo ngày, ca lập phiếu có thêm "Hoàn tiền" và "Doanh thu thuần".
- Phiếu hoàn không hủy được. Lập nhầm thì lập phiếu thu trong ca để cân két, ghi rõ lý do.
- Hóa đơn điện tử: phần mềm tự gửi hóa đơn điều chỉnh giảm (hoặc hủy, khi hoàn toàn bộ ngay lần đầu). Hóa đơn gốc chưa phát hành thì gửi sau khi phát hành xong. Theo dõi ở cột "Hóa đơn điện tử" của trang **Phiếu hoàn tiền**.
- Danh sách, in lại phiếu, xuất Excel ở **Quản lý → Bán hàng → Phiếu hoàn tiền**.

## 11. Màn hình bếp

### Bật hoặc tắt cho cả chi nhánh

Chủ quán vào **Quản lý → Hệ thống → Cài đặt chung → Gọi món, bếp**. Chọn **Màn hình bếp** và **In phiếu bếp toàn quán** theo cách phục vụ rồi bấm **Lưu**. Hai công tắc mặc định bật và áp dụng độc lập cho mọi máy tại chi nhánh hiện tại.

| Quán sử dụng | Màn hình bếp | In phiếu bếp toàn quán |
| --- | --- | --- |
| Màn hình và phiếu giấy | Bật | Bật |
| Chỉ màn hình | Bật | Tắt |
| Chỉ phiếu giấy | Tắt | Bật |
| Chốt và giao món tại quầy | Tắt | Tắt |

### In phiếu bếp toàn quán

Có thể bật tắt nhanh ngay ở **Quán → Khu chế biến, máy in**, công tắc **In phiếu bếp**, hoặc chọn **Cài đặt in phiếu bếp** để mở thẳng hai công tắc này. Nút **In thử** trên từng máy vẫn dùng được để kiểm tra giấy và kết nối.

- **Tắt** để ngừng in phiếu gọi món, nhắc bếp, hủy món và báo chuyển, ghép hoặc tách bàn ở mọi khu. POS và màn bếp sẽ ẩn nút in lại. Hóa đơn khách, tạm tính và phiếu bàn giao ca vẫn in theo cài đặt riêng.
- Nếu để **Màn hình bếp** bật, bếp vẫn nhận món và cập nhật tiến độ. Mở lịch sử đơn bằng **Shift+F3** để xem phiếu nào ghi **Không in theo cài đặt**. Phiếu đã chuyển tới máy in trước khi tắt có thể vẫn ra giấy.
- **Bật lại** để in các phiếu mới theo máy chính, máy dự phòng và số bản đã chọn tại từng khu. Hệ thống không tự in bù phiếu cũ. Muốn in một phiếu cụ thể, mở lịch sử đơn rồi chọn **In lại** ở đúng khu.

### Khi đổi công tắc Màn hình bếp

- **Khi tắt**, chọn **Chốt món** (mặc định F10) tại quầy. Món hiện **Chờ phục vụ**. Khi giao cho khách, bấm **Đã mang ra**. Món bán theo cân vẫn cần số cân thực tế. Nước và món **Lấy trực tiếp** giữ cách giao như trước.
- Hai tùy chọn tự chốt khi in tạm tính và khi thanh toán vẫn hoạt động độc lập. Nếu tắt tự chốt khi thanh toán, cần chốt hết món trước khi thu đủ tiền.
- Nếu vẫn bật **In phiếu bếp toàn quán**, các khu đã gán máy in vẫn nhận phiếu. Mở **Lịch sử chốt món** (mặc định Shift+F3) để kiểm tra và in lại.
- **Khi bật lại**, màn bếp tự kết nối và tiếp tục các món còn dang dở từ trước khi tắt trong ngày bán hàng. Những món chốt lúc tắt vẫn theo dõi tại quầy, tránh làm trùng. Thao tác bật/tắt giữ nguyên tiền đơn và số phần đã giao.

### Dùng màn hình bếp

Tablet ngang, tivi hoặc máy tính đặt ở bếp mở địa chỉ máy chủ, đăng nhập bằng người dùng vai trò **Bếp** của chi nhánh đó. Màn bếp không tự khóa.

- Lần đầu trên mỗi thiết bị: bấm biểu tượng bánh răng, đặt tên màn, chọn khu chế biến màn này hiện (ví dụ chỉ "Bếp nóng"), cỡ chữ, hai ngưỡng đồng hồ, kiểu chuông, rồi **Lưu cài đặt**. Cài đặt lưu trên chính thiết bị đó.
- Mỗi lần mở màn bếp phải chạm vào màn một lần (hoặc bấm **Bật chuông**) thì chuông mới kêu: trình duyệt chặn âm thanh tự phát.
- Giữ màn hình sáng chỉ chạy khi trình duyệt hỗ trợ; tablet nên tắt chế độ tự khóa màn hình trong cài đặt máy.
- Bấm ô vuông bên trái món: chờ → đang làm → xong. Món nhiều phần bấm **Xong 1 suất**. Bấm nhầm thì bấm lại món đã xong. Món theo cân phải nhập số cân trước khi báo xong.
- Cột **Chờ mang ra**: phục vụ mang món ra thì bấm **Đã mang ra**. Thu ngân thấy trạng thái từng món ngay trên đơn.
- **Báo hết món**: chọn món, chọn tự mở lại đầu ngày mới hoặc giữ tới khi mở lại. Thu ngân không gọi thêm được món đó tới khi mở lại.
- Với nước đóng chai, bia lon hoặc khăn lạnh, vào **Bếp → Cài đặt → Ẩn món khỏi màn bếp → Thêm món**. Quản lý có thể duyệt bằng PIN. Cài đặt áp dụng cho mọi màn bếp. Nước pha chế vẫn để hiện ở quầy bar.
- Khi bấm **Gửi bếp**, món ẩn và món lẻ không gán khu chế biến vào nhóm **Lấy trực tiếp** trên đơn, ở trạng thái **Chờ mang ra**. Khi giao cho khách, bấm **Đã mang ra** ở dòng món hoặc trên chuông thông báo. Đơn mang về trả trước vẫn xác nhận được qua chuông. Món vẫn tính tiền. Phiếu chỉ in khi quán bật in phiếu bếp và khu có máy in.
- Ẩn khi đơn đang mở cũng chuyển phần còn chờ sang lấy trực tiếp. Món chờ cân phải nhập cân trước. Lọc theo khu trên riêng một màn hình không làm thay đổi trạng thái món.
- Khách trả lại hết nước chưa dùng thì chọn **Thao tác → Kiểm đồ · khách trả lại**. POS trừ tiền, hiện **Đã trả hết** và dừng nhắc giao.
- Chỉ món thuộc nhóm **Lấy trực tiếp** trả lại được ngay. Món qua bếp phải bấm **Đã mang ra** trước, nhập lý do và có PIN quản lý. Món chưa mang ra thì dùng **Hủy món**. Nước đóng chai mà bị hỏi PIN nghĩa là món đó chưa nằm trong danh sách ẩn khỏi màn bếp ở trên. Phục vụ gặp món cần duyệt thì báo quầy thu ngân.
- Món theo cân đã gửi bếp và đã cân: cân lại nặng hơn thì lưu ngay, cân lại nhẹ hơn thì nhập lý do và cần PIN quản lý. Gõ nhầm số cân quá lớn cũng sửa theo cách này, nên xem lại số trước khi bấm **Lưu cân**.
- Mọi lần trả lại, cân lại nhẹ hơn có trong **Quản lý → Báo cáo → Hủy, giảm giá, hoàn tiền**, thẻ **Hủy món**.
- Khi màn bếp mất Wi-Fi, màn hình báo "Mất kết nối máy chủ quán" và tự nối lại. Nếu đã bật in phiếu bếp, các máy in còn kết nối với máy chủ vẫn nhận phiếu.

## 12. Thông báo từ bếp trên thu ngân

Nút chuông ở thanh trên cùng màn thu ngân báo khi bếp làm xong món, báo hết món hoặc mở bán lại. Số đỏ là số thông báo máy này chưa xem.

- Có thông báo mới thì hiện một dòng nhắc dưới chuông và kêu một tiếng. Bấm vào dòng nhắc hoặc nút chuông để mở danh sách (giữ trong ngày bán hàng, tối đa 50).
- Món xong: báo phục vụ mang ra, rồi bấm **Đã mang ra** ngay trên thông báo. Bấm **Mở đơn** để xem cả đơn. Nhãn "Nay ở Bàn 7" nghĩa là khách đã chuyển bàn sau khi bếp báo, mang ra bàn mới.
- Món hết: thông báo ghi còn mấy phần đang chờ bếp làm ở bàn nào. Bếp không đủ nguyên liệu thì đổi món cho khách.
- Không nghe chuông: chạm vào màn thu ngân một lần sau khi mở trang (trình duyệt chặn âm thanh tự phát), kiểm tra loa của máy và mục **Kêu chuông khi bếp báo món xong, hết món** ở menu tên người dùng → **Tùy chọn hiển thị** (cài riêng từng máy).

## 13. Kênh bán, bảng giá

Khai báo ở **Quản lý → Thực đơn → Kênh bán, bảng giá** (cần quyền sửa thực đơn).

- **Kênh bán**: "Tại quán" và "Mang về" có sẵn. Thêm một kênh cho mỗi app giao đồ ăn, ghi % chiết khấu và phí mỗi đơn theo hợp đồng.
- **Thêm bảng giá**: đặt tên, chọn ngày hiệu lực, thứ, khung giờ, kênh, khu vực bàn. Để trống điều kiện nào là không giới hạn điều kiện đó. Khung giờ 14:00–17:00 gồm món gọi lúc 16:59, không gồm món gọi lúc 17:00.
- **Nhập giá nhanh**: chọn giá gốc, tăng hay giảm, mức, làm tròn rồi bấm **Điền … giá**. Công thức chỉ điền cho các món đang hiện, nên lọc theo nhóm món trước nếu mỗi nhóm giảm khác nhau. Sửa tay từng ô được; ô để trống bán theo giá niêm yết. Bấm **Lưu** mới áp dụng.
- **Cảnh báo "Có lúc cùng khớp"**: hai bảng có thể cùng áp cho một đơn. Khi đó thu ngân phải chọn, món tính giá niêm yết tới lúc chọn. Muốn tự áp thì sửa khung giờ, khu hoặc kênh để hai bảng không trùng nhau.

Trên màn thu ngân:

- Cạnh tên bàn có nút ghi bảng giá đang áp. Thực đơn hiện giá theo bảng, giá niêm yết gạch ngang. Tới giờ bắt đầu hoặc hết giờ, màn hình tự đổi giá.
- Món đã gọi giữ giá lúc gọi, kể cả khi hết giờ, chuyển bàn, ghép hay tách. Dòng món ghi "Giá Giờ vàng chiều" là món gọi theo bảng giá khác bảng đang áp.
- Bấm nút bảng giá để đổi cho đơn, chọn **Tính lại cả món đã gọi** hoặc **Chỉ món gọi thêm**. Chọn bảng không khớp với đơn thì cần PIN quản lý.
- **Sửa giá niêm yết**: menu tên người dùng → **Sửa giá niêm yết**, tìm món, nhập giá mới, quản lý nhập PIN. Giá mới dùng cho món gọi sau ở mọi máy. Giá riêng trong các bảng giá không đổi theo, cần thì sửa ở trang Kênh bán, bảng giá.
- Xem lại ai đổi giá, ai duyệt: **Quản lý → Hệ thống → Nhật ký thao tác**.

## 14. Đơn từ app giao đồ ăn, đối soát

Phần mềm chưa nối với app. Thu ngân nhận đơn trên máy của app rồi nhập lại vào phần mềm để bếp làm và chủ quán đối soát tiền.

Chuẩn bị ở **Quản lý → Thực đơn → Kênh bán, bảng giá**: mỗi app một kênh (% chiết khấu, phí mỗi đơn theo hợp đồng) và một bảng giá riêng cho kênh đó. Nút **Đơn từ app** chỉ hiện khi có ít nhất một kênh app đang dùng.

Trên màn thu ngân:

1. Bấm **Đơn từ app** (F8), chọn app, gõ mã đơn trên app rồi chọn món. Giá tự theo bảng giá của app.
2. So **Tổng thanh toán** với tiền món trên app. Đơn app không tự thêm khoản thu khác và không làm tròn. Món trên app đang khuyến mại do quán chịu thì nhập bằng nút **Giảm giá**.
3. Gửi bếp như thường. Phiếu bếp và màn hình bếp ghi tên app, mã đơn để giao đúng túi cho tài xế.
4. Thanh toán: **App đối soát** được chọn sẵn. Tiền này không vào két. Tài xế trả tiền tại quầy thì chọn Tiền mặt hoặc Chuyển khoản; đơn đó không tính vào số phải nhận.

Trùng mã trong ngày thì phần mềm không cho mở và đưa tới đơn đã nhập. Nhập nhầm app hoặc nhầm mã thì bấm **Sửa app, mã đơn** khi chưa thu tiền; đổi app thì giá tính lại theo app mới. Đơn app không xếp bàn, không ghép, không tách.

Khách báo app thiếu món, app trả lại tiền cho khách: hoàn tiền ở **Hóa đơn và ca**, hình thức **App đối soát**. Số phải nhận giảm ở ngày lập phiếu, két không đổi.

Khách gọi điện đặt, quán tự giao thì không phải đơn app: bấm **Bán mang về**. Phí ship không nhập vào đơn.

Đối soát ở **Quản lý → Bán hàng → Đối soát app** (cần quyền xem báo cáo cả quán):

- **Phải nhận** là tiền đơn trừ hoàn tiền, trừ chiết khấu, trừ phí. Phần mềm lấy % và phí lúc nhập đơn, nên sửa hợp đồng giữa tháng chỉ áp cho đơn nhập sau.
- Bấm vào tên app để dò từng đơn với bảng kê app gửi.
- App chuyển tiền thì bấm **Đánh dấu đã nhận**, bỏ chọn đơn app chưa trả, nhập đúng số tiền về tài khoản. Lệch thì phải ghi lý do, ví dụ app trừ quảng cáo hoặc trừ thuế.
- Đánh dấu nhầm thì bấm **Hủy** ở mục Các lần nhận tiền rồi làm lại.
- **Kỳ trước còn …** nghĩa là có đơn cũ app chưa trả; chọn lại khoảng ngày để xem và đánh dấu.

## 15. Báo cáo vận hành, mở két

Ba trang ở **Quản lý → Báo cáo**, cần quyền xem báo cáo cả quán. Chọn kỳ ở đầu trang, tối đa một năm; nút **Xuất Excel** tải đúng kỳ đang xem.

- **Bán hàng theo kỳ**: doanh thu theo ngày, giờ, thứ, tháng; theo nhân viên; theo món, nhóm món; theo phòng bàn; theo kênh bán. Giờ lấy lúc khách trả đủ tiền, không phải lúc gọi món. Doanh thu tính cho nhân viên phụ trách đơn; ai bấm thu tiền xem ở cột **Tiền đã thu**. **Còn lại** ở cách xem Kênh bán đã trừ tiền hoàn, chiết khấu và phí app, chưa trừ giá vốn.
- **Hủy, giảm giá, hoàn tiền**: theo lý do, theo người làm, rồi từng lần kèm người duyệt. Bấm mã đơn để mở hóa đơn. Danh sách dài hơn 300 dòng thì xuất Excel để xem đủ.
- **Dấu hiệu bất thường**: các thao tác nên xem lại. Số đỏ cạnh tên trang là số sự việc của hôm nay. Bấm vào một ô đếm để chỉ xem loại đó.

Đọc trang Dấu hiệu bất thường:

- **Hủy sau tạm tính**: khách đã xem phiếu tạm tính rồi mới có món bị hủy. Tính từ lần in đầu tiên, nên hủy rồi in lại phiếu mới vẫn hiện.
- **Tạm tính nhiều lần**: xem số tiền từng lần in. Nhãn đỏ là tiền giảm mà không phải do khách trả lại món.
- **Mở két**: mở két mà không thu, chi, hoàn tiền; gồm cả mở két để đếm tiền rồi 30 phút sau chưa kết ca.
- **Tỷ lệ theo nhân viên**: so một người với phần còn lại của quán. **Người thao tác** là người bấm hủy, bấm giảm giá; **Nhân viên phụ trách đơn** là người đứng tên đơn, dù ai bấm.
- Danh sách quá dài hoặc quá ít thì đổi mức ở **Quản lý → Hệ thống → Cài đặt chung → Báo cáo**. Đổi xong, các kỳ cũ cũng tính lại.

Mở két khi không thu tiền, ví dụ đổi tiền lẻ (chỉ có khi hóa đơn in ra máy in của quán, xem [mục 7](#7-máy-in); mở bằng chìa khóa thì phần mềm không ghi lại được): trên màn thu ngân bấm tên ca → **Mở két**, chọn lý do, quản lý nhập PIN. Lấy tiền ra hoặc bỏ tiền vào thì lập **Phiếu thu, phiếu chi** để tiền mặt lý thuyết vẫn đúng.

## 16. Khách hàng, ưu đãi và đặt bàn

### Chuẩn bị trước ca

- Sau khi sao lưu, chạy `pnpm db:deploy` và `pnpm db:generate` trên máy chủ khi cập nhật phiên bản. Bản này có migration `20261218190000_crm`. Khởi động lại ứng dụng sau khi dựng bản mới.
- Người có quyền **Khách hàng, khuyến mại** quản lý hồ sơ, hạng, điều chỉnh và chương trình. Người có quyền **Thu tiền, mở và kết ca** có thể đặt bàn và ghi nhận tiền. Cần quyền gọi món để nhận bàn. Mở ca trước khi nhận hoặc hoàn tiền.
- Trong **Quản lý → Khách hàng → Tích điểm, hạng**, tích điểm và ghi nợ mặc định tắt. Quán kiểm tra các mức trước khi bật. Mức gợi ý là 10.000đ được 1 điểm, mỗi điểm đổi 1.000đ, tối thiểu 50 điểm và tối đa 50% giá trị đơn. Có thể đổi cả bốn mức.
- Tạo từng hạng theo tổng chi sau hoàn tiền trong 12 tháng gần nhất. Phần mềm tự chọn hạng cao nhất đủ điều kiện. Mức giảm của hạng được tính riêng với khuyến mại. Mỗi khách có hạn mức nợ riêng, mặc định bằng 0.

### Hồ sơ và báo cáo

1. Mở **Khách hàng → Khách hàng**. Dùng **Xuất Excel** lấy mẫu. Bổ sung tên và số điện thoại dưới dạng văn bản để giữ số 0 đầu. Ngày sinh theo dạng `YYYY-MM-DD`. Để nhập, chỉ giữ các khách mới và tiêu đề ở trang tính đầu tiên. Các cột tổng chi, điểm, công nợ và lần cuối do hệ thống tính.
2. Chọn **Nhập Excel** với tệp .xlsx tối đa 5 MB và 5.000 dòng dữ liệu. Số bắt đầu bằng +84 được đổi về đầu 0. Nếu có số trùng trong tệp hoặc đã có trong quán, sửa tệp rồi nhập lại. Hệ thống lưu cả đợt trong một giao dịch.
3. Tạo nhóm thủ công hoặc theo điều kiện. Có thể giới hạn bảng giá trong **Quản lý → Thực đơn → Kênh bán, bảng giá** cho các nhóm đã chọn. Ở màn thu ngân, **Chọn khách** trước khi gọi món để dùng đúng bảng giá. Món đã gọi giữ đơn giá đã chốt.
4. Bấm tên khách để xem lịch sử, món hay gọi, sổ điểm, công nợ và thẻ. Điều chỉnh tay phải có lý do và sẽ vào nhật ký. Báo cáo tổng hợp ở dưới danh sách. Tỷ lệ quay lại tính trên khách có giao dịch trong 30 ngày gần nhất, trong đó khách quay lại là người đã có ít nhất hai lần mua. Nhóm vắng 60 ngày tính từ lần mua cuối.

### Công nợ khách hàng và thẻ trả trước

Hai chức năng này mặc định tắt cho mọi chi nhánh cùng máy chủ. Trong `.env` có hai công tắc độc lập.

| Biến | Khi đặt thành `true` |
|---|---|
| `POS_CUSTOMER_DEBT_ENABLED=false` | Cho phép thu nợ, điều chỉnh nợ và cấu hình hạn mức. Để ghi nợ khi thanh toán, bật thêm **Cho phép ghi nợ** trong **Tích điểm, hạng** và đặt hạn mức trong hồ sơ khách. |
| `POS_PREPAID_CARD_ENABLED=false` | Cho phép bán, nạp và thanh toán bằng thẻ trả trước do quán phát hành. |

Sau khi sửa `.env`, khởi động lại máy chủ POS rồi tải lại trang. Không cần dựng lại ứng dụng. Tắt cả hai sẽ ẩn nút **Thu nợ, thẻ trả trước** ở Phòng bàn và giữ **Dùng điểm** khi đơn đã gắn khách. Thanh toán bằng thẻ ngân hàng, chuyển khoản và tự trừ cọc vẫn hoạt động theo cấu hình hiện có.

Khi tắt, hệ thống giữ số dư, hạn mức và lịch sử. Chủ quán vẫn xem được các giao dịch cũ trong hồ sơ khách. Nếu hủy khoản thu trên đơn đang mở, hệ thống vẫn ghi bút toán ngược theo quy tắc của giao dịch gốc.

### Tính tiền

- Khi **chia đều**, mỗi người chỉ có một phần đã thu trên đơn. Nếu ghi nhầm, hủy đúng khoản đó trước khi thu lại.
- Khi thu nhiều lần, bật **Xuất hóa đơn công ty** và nhập thông tin người mua. Sau lần thu đầu, thu ngân có thể mở lại đơn trên máy khác để kiểm tra, sửa hoặc tắt thông tin đã lưu. Hủy hết các khoản thu sẽ bỏ nháp tại quầy. Thông tin khách gửi qua QR vẫn được dùng nếu không có thông tin tại quầy.

- **Khuyến mại** cho phép tạo hoặc sao chép chương trình. Với mã, nhập từng dòng, tạo theo mẫu có ký tự X hoặc nhập tệp Excel có tiêu đề và mã ở cột A. Ở màn thanh toán chọn **Khuyến mại, mã giảm giá** để nhập mã, đổi món được giảm hoặc bỏ ưu đãi. Nếu món tặng chưa có, chọn món rồi bấm **Thêm phần còn thiếu vào đơn**. Kiểm tra món khách thực sự gọi trước khi gửi bếp.
- Chốt mã, lượt và ngân sách khi bắt đầu thu tiền. Hủy hết các khoản đã thu trên đơn mở để đổi ưu đãi. Khi tách hoặc ghép, đối chiếu lại từng đơn. Khi hoàn món, phần mềm lấy tiền thực trả theo món. Bấm tên chương trình để xem các hóa đơn đã dùng, tiền giảm và doanh thu sau hoàn.
- Với khách đã gắn, chọn **Dùng điểm** hoặc **Điểm, thẻ trả trước, ghi nợ** tùy cấu hình. Hệ thống kiểm tra số dư và hạn mức ngay khi thu. Mặc định đơn giảm giá vẫn tích điểm, đơn trả bằng điểm không tích thêm. Tiền trả bằng điểm và ghi nợ không vào số tiền tích điểm. Hoàn tiền sẽ tính lại điểm đã cộng theo tỷ lệ lúc bán. Nếu khách đã tiêu điểm, phần thiếu hiện ở **Chờ thu hồi**. Điểm mới tích sẽ bù phần này trước khi khách có thể dùng tiếp.
- Trên đơn đang mở, hủy khoản thu bằng điểm, thẻ hoặc ghi nợ sẽ ghi bút toán ngược vào sổ tương ứng. Với đơn đã hoàn tất, **Hoàn tiền** dùng hình thức chi trả trên phiếu hoàn. Phần mềm tính lại điểm đã tích, không tự nạp lại thẻ, trả lại điểm đã đổi hoặc xóa nợ. Kiểm tra sổ khách và cách trả tiền trước khi xác nhận để tránh hoàn hai lần.
- Khi đã bật cả hai chức năng, tại **Phòng bàn → Thu nợ, thẻ trả trước**, chọn khách và nghiệp vụ để bán thẻ, nạp thẻ hoặc thu nợ bằng tiền mặt. Mỗi lần lập một phiếu thu. Đối chiếu phiếu và sổ của khách. Bán và nạp thẻ là tiền nhận trước. Doanh thu bán hàng chỉ ghi nhận khi hoàn tất đơn dùng thẻ.

### Từ đặt bàn đến thanh toán

1. Mở **Đặt bàn → + Phiếu đặt**. Tìm khách hoặc thêm nhanh, chọn giờ, thời lượng, số người, món trước và tiền cọc. Bỏ trống bàn để vào **Chờ xếp bàn**. Lịch có chế độ ngày, tuần và danh sách. Kéo phiếu để xếp bàn hoặc bấm **Đổi giờ, đổi bàn**.
2. Chỉ chọn chuyển khoản sau khi đối chiếu giao dịch ngân hàng. Cọc bổ sung dùng cùng hình thức với lần đầu. Có thể in phiếu qua trình duyệt. Sơ đồ thu ngân nhắc trong 30 phút trước giờ đến và khi quá giờ.
3. Bấm **Nhận bàn**. Đơn mở với khách và các món ở trạng thái nháp. Nếu món hết hoặc cần chọn cỡ, sau khi nhận bàn báo lỗi, chọn **Nhận bàn và chọn lại món tại quầy**. Đọc danh sách trong ghi chú, nhập lại món và kiểm tra với khách trước khi gửi bếp.
4. Kiểm tra ưu đãi rồi xem **Đã đặt cọc** và **Còn phải trả**. Màn thanh toán, phiếu tạm tính và mã QR tự trừ cọc. Ví dụ đơn 25.000đ được giảm 2.500đ và đã cọc 10.000đ thì chỉ thu thêm **12.500đ**. Cọc được ghi vào đơn khi xác nhận khoản thu đầu tiên. Nếu cọc đủ, bấm **Hoàn tất**. Nếu cọc dư, trả khách đúng số **Hoàn cọc thừa**. Hệ thống ghi nhận khoản hoàn khi hoàn tất đơn, nhân viên thực hiện chuyển khoản hoàn tiền ngoài ứng dụng. Hóa đơn giữ nguyên tổng sau ưu đãi, ghi số cọc, số cần trả sau cọc và xác nhận **Đã thanh toán đủ**.
5. Nếu nhận nhầm, hủy đơn chưa thu tiền để trả phiếu về lịch cùng tiền cọc. Khi hủy phiếu, nhập lý do và phần giữ lại. Phần còn lại trả khách. Kiểm tra phiếu thu chi tiền mặt trong ca và phần cọc giữ lại ở báo cáo khách hàng. **Lãi lỗ** tính phần giữ lại vào kỳ hủy đặt bàn. Quỹ đã nhận tiền lúc đặt cọc nên không lập phiếu thu lần nữa.
6. Khi **Kết ca**, xem **Đối soát tiền cọc** trên màn hình và phiếu bàn giao. **Cọc nhận trong ca** gồm cọc tiền mặt đã có phiếu thu và cọc chuyển khoản. **Cọc ca trước đã trừ** là phần cọc nhận từ các ca trước được dùng để thanh toán trong ca này. Không thu lại hoặc cộng lại vào két. Nếu có nhiều lần cọc, POS dùng cọc cũ trước và ghi riêng **Cọc ca này đã trừ**. Tiền hoàn và việc hủy trừ cọc của ca trước có dòng riêng. Xem hoặc in lại tại **Hóa đơn → Ca làm việc**.
7. Bàn giao theo **Tổng cọc đang giữ** và số phiếu có cọc của khách chưa đến. Số này gồm cọc tiền mặt và chuyển khoản của các phiếu còn chờ nhận bàn tại chi nhánh, kể cả cọc từ ca trước. Một phiếu có nhiều lần cọc chỉ đếm một lần. Phiếu đã nhận bàn, đã hủy hoặc đã hoàn tất không nằm trong số này. Số dư được lưu lúc kết ca, không cộng thêm vào tiền két hay doanh thu. Phiếu cũ chưa lưu số dư sẽ không in dòng này.

## 17. Kho và tài chính

### Trước khi bật trừ kho

1. Sao lưu, kiểm tra bản sao rồi cập nhật bằng `pnpm db:deploy`, `pnpm db:generate` và `pnpm build`. Khởi động lại ứng dụng sau khi dựng. Migration `20261219073000_kho_tai_chinh` thêm sổ kho và quỹ, giữ các chứng từ cũ. Không chạy lệnh tạo dữ liệu mẫu tại quán.
2. Vào **Quản lý → Kho → Nguyên liệu**. Khai báo mã, nhóm, loại, đơn vị cơ sở, giá vốn ban đầu và tồn tối thiểu, tối đa. Ví dụ, nếu dùng chai và mua thùng, nhập đơn vị cơ sở là chai rồi thêm quy đổi 1 thùng bằng 24 chai. Giữ độ chính xác đến 0,001 đơn vị. Dùng g hoặc ml nếu định lượng quá nhỏ.
3. Chọn giá bình quân để tính chi phí xuất theo giá trị tồn chia cho số lượng trước khi xuất. Giá cố định dùng đơn giá đã khai báo. Loại, đơn vị cơ sở và cách tính vốn của mã đã tạo được giữ nguyên để đọc được lịch sử. Khi chưa có tồn dương, chương trình dùng giá ban đầu. Kiểm tra giá này trước khi cho phép bán âm.
4. Trong **Định lượng, giá vốn**, chọn món, cỡ hoặc topping. Nhập lượng nguyên liệu cho **một** đơn vị bán. Cỡ có công thức riêng sẽ dùng công thức đó, các cỡ còn lại dùng công thức món. Combo đã trừ theo món con, chỉ khai báo nguyên liệu riêng của dòng combo nếu có dùng thêm. Với bán thành phẩm, khai báo lượng nguyên liệu thô để làm ra một đơn vị thành phẩm và khai báo lượng thành phẩm trong món.
5. Có thể tải tệp mẫu từ **Nhập Excel**. Mỗi tệp tối đa 300 dòng và 5 MB. Dùng ID ở trang danh mục của tệp, giữ nguyên hàng tiêu đề. Khi nhập định lượng, ghi đủ thành phần của từng món cần thay thế. Mã không hợp lệ sẽ làm cả lần nhập bị từ chối. Nhập hàng bằng Excel tạo phiếu tạm.
6. Đếm hàng, vào **Kiểm kho**, nhập số thực tế. Để trống những dòng chưa kiểm. Nhập 0 khi đã xác nhận không còn hàng. Soát chênh lệch, chọn **Cân bằng kho**. Nếu có phát sinh trong lúc kiểm, tải lại và đếm lại trước khi cân bằng.
7. Đối chiếu tồn, chạy thử trên dữ liệu riêng rồi người có quyền hệ thống bật **Bật trừ kho và cảnh báo**. Chỉ đơn thu đủ tiền sau lúc bật mới được xếp hàng trừ kho. **Cho bán khi hết tồn** cho phép bán thiếu và báo cho thu ngân. Khi tắt tùy chọn này, phần mềm kiểm tra lại lúc thu đủ, kể cả lượng của đơn đã thanh toán còn chờ xuất kho.

### Ghi nhận phát sinh

- **Nhập hàng**. Tạo nhà cung cấp và công nợ đầu kỳ trước. Chọn số lượng theo đơn vị mua, nhập giá mỗi đơn vị, giảm giá chung và phí nhập. Chi phí được chia theo giá trị hàng, phần tiền trả ngay ghi vào quỹ đã chọn. Phiếu tạm có thể mở lại, kiểm tra và hoàn thành một lần. Phiếu nhập có thể tạo từ danh sách gợi ý. Hãy kiểm tra lại giá và nhà cung cấp khi dùng gợi ý.
- **Trả hàng nhập**. Mở phiếu đã hoàn thành, chọn **Trả hàng** tại từng dòng, nhập số lượng bằng đơn vị cơ sở. Công nợ giảm theo giá sau chiết khấu, chưa tính phí vận chuyển. Nếu số dư âm, nhà cung cấp còn nợ lại quán. Vào **Nhà cung cấp → Trả nợ** để lập phiếu chi khi thanh toán công nợ.
- **Thẻ kho, chứng từ**. Chọn nguyên liệu và kỳ để xem nguồn biến động. Tab xuất hủy và dùng nội bộ cần lý do. Phiếu sản xuất trừ nguyên liệu thô, cộng bán thành phẩm. Gợi ý nhập dùng mức tiêu thụ từ bán hàng trừ phần hoàn trong 7 ngày gần nhất, so với định mức tồn, rồi bù tới mức tối đa nếu đã khai báo.
- **Kiểm đồ trước thanh toán**. Với hàng còn sử dụng được, đánh dấu nhập lại để loại phần khách trả ra khỏi lượng bán. Nếu bỏ dấu, phần đó ghi hao hụt. Hủy món đang chế biến hoặc đã làm xong cũng ghi hao hụt. **Hoàn tiền sau thanh toán** chỉ cộng kho khi chọn ô tương ứng. Tách phiếu nếu chỉ một số món hoàn có thể nhập lại. Số lượng và giá vốn lấy từ lần bán gốc.
- **Tài chính → Sổ quỹ**. Người có quyền quản lý kho và xem báo cáo toàn chi nhánh tạo quỹ tiền mặt, ngân hàng hoặc ví. Nhập số dư tại thời điểm mở sổ. Chọn một quỹ mặc định mỗi loại. Chỉ giao dịch mới sau cấu hình được ghi tự động. Chuyển khoản, thẻ và tiền app nhận khi đối soát vào ngân hàng. Tiền cọc vào sổ khi nhận, lúc trừ cọc trên đơn không thu lại. Phiếu chi lương được tính vào chi phí. Chấm công, tính lương và trả lương từ bảng lương thuộc GĐ5.
- **Lãi lỗ**. Xem tháng, quý, năm đến hôm nay hoặc chọn khoảng ngày. Doanh thu lấy tổng tiền đơn đã thu đủ trừ hoàn tiền. Báo cáo chia tổng đơn theo tỷ trọng thành tiền từng món. Lãi theo kênh trừ phí và chiết khấu app. Tiền nhập hàng vào tồn kho, giá vốn được tính khi bán. Chuyển quỹ và trả nợ không làm tăng chi phí. Các khoản ngoài bán hàng chỉ tính khi được đánh dấu. Lợi nhuận là số quản trị tạm tính khi còn đơn chờ, thiếu công thức hoặc chưa phản ánh đủ chi phí.
- **Ghi lùi ngày và khóa sổ**. Chỉ người có quyền hệ thống được ghi lùi ngày nhập, kiểm, hủy và xuất nội bộ. Sổ tính theo ngày chứng từ, không định giá lại các lần xuất đã chốt sau đó. Không đổi ngày hóa đơn bán. Hoàn tất phiếu tạm, kiểm tra hàng đợi, quỹ và đối chiếu chứng từ trước khi khóa. Khóa đến hết ngày đã chọn, tối đa đến hôm qua. Giao diện không có thao tác mở khóa.

## 18. Dự phòng khi gặp sự cố trong giờ bán

**Trưởng ca** ghi giờ bắt đầu, người phụ trách và bàn đang dở. Chỉ định một thu ngân giữ sổ tạm và một người chuyển phiếu cho bếp. Đặt sẵn giấy, bút, bảng giá và số liên hệ quản lý cạnh két. Thống nhất từng máy hoặc từng bàn đang dùng phần mềm hay ghi giấy, tránh hai người nhập cùng một đơn.

| Tình huống | Việc làm ngay | Kiểm tra trước khi tiếp tục |
|---|---|---|
| Một máy treo hoặc mất wifi | Chuyển sang máy còn hoạt động. Tìm đúng bàn và mã đơn. | Xem lần gọi món và khoản thu cuối đã lưu chưa. Đừng bấm lại nếu chưa rõ kết quả. |
| Mất internet, mạng nội bộ vẫn chạy | Tiếp tục bán trên mạng nội bộ. Ghi riêng các khoản chuyển khoản đang chờ xác minh. | Khi có mạng, kiểm tra tiền thực nhận và danh sách hóa đơn điện tử còn chờ. |
| Máy in hoặc màn bếp ngừng hoạt động | Bếp đọc lại mã đơn và món đã nhận. Với món chưa nhận, chuyển phiếu giấy có giờ và số thứ tự. | So với hàng đợi trước khi in lại. Đánh dấu các món đã làm để bếp không làm thêm khi phiếu in muộn. |
| Chưa rõ thanh toán thành công | Giữ lại mã đơn, giờ, số tiền, hình thức và mã giao dịch. Kiểm tra lịch sử khoản thu và số còn phải trả. | Đối chiếu tiền thực nhận. Khoản chưa rõ giao trưởng ca xác minh trước khi thu tiếp hoặc hoàn tiền. |
| Nhiều máy cùng mất kết nối hoặc mất điện | Thử địa chỉ kiểm tra ở [mục 4](#4-kiểm-tra-sức-khỏe) từ máy chủ. Nếu không thao tác được, chuyển sang sổ tạm. | Người phụ trách kiểm tra nguồn điện, mạng, MySQL và dịch vụ POS. Tránh xóa dữ liệu, đặt lại bộ đếm hay phục hồi đè lên dữ liệu đang bán. |

### Mẫu ghi tạm

Mỗi đơn một số liên tiếp theo ca, ví dụ **T-001**. Dùng cùng số cho phiếu bếp và phiếu thu. Ghi mã đơn POS nếu đã có. Ghi từng lần gọi thêm, hủy, trả món và từng khoản khách đưa. Để trống thông tin giao dịch chưa xác nhận, đánh dấu **chờ đối chiếu**.

| Số tạm, mã POS, giờ, bàn | Món, cỡ, topping, số lượng | Bếp đã nhận hoặc đã làm | Thành tiền, giảm, còn phải thu | Tiền mặt, chuyển khoản, cọc, tiền thừa | Người thu và trạng thái |
|---|---|---|---|---|---|
| | | | | | |
| | | | | | |

### Khi hệ thống hoạt động lại

1. Trưởng ca ghi giờ chuyển lại phần mềm và số phiếu giấy cuối. Kiểm tra một bàn đã biết, lịch sử thanh toán và hàng đợi. Nếu dữ liệu bị thiếu, ngừng nhập bù và liên hệ người phụ trách sao lưu theo [mục 5](#5-sao-lưu) và [mục 6](#6-khôi-phục).
2. Tìm theo mã POS, bàn, giờ, món và số tiền. Với đơn đã có, chỉ bổ sung phần còn thiếu. Với đơn chưa có, nhập một lần, ghi số phiếu tạm vào ghi chú và ghi mã POS ngược lại lên giấy. Báo bếp nhận diện phiếu nhập bù trước khi gửi. Nếu qua giờ cắt ngày, chuyển trưởng ca đối chiếu riêng, không tự đổi ngày bán.
3. Đối chiếu khoản thu từng hình thức, cọc, tiền thừa và tiền thực có trong két. Chỉ ghi khoản đã nhận còn thiếu trong phần mềm. Không thu lại của khách. Kiểm tra các phiếu hoàn và đơn chờ đối soát.
4. Theo dõi hàng đợi in, trừ kho và hóa đơn điện tử. Khi một hóa đơn chưa rõ trạng thái, kiểm tra mã tham chiếu đã có trước khi thử lại. Không lập đơn mới để gửi lại hóa đơn. Kiểm tra thẻ kho trước khi ghi phiếu điều chỉnh.
5. Đánh dấu từng số tạm đã đối chiếu, ghi các chênh lệch còn lại, người xử lý và thời điểm bàn giao. Trưởng ca ký xác nhận, giữ phiếu cùng báo cáo ca và sao lưu sau đối chiếu.

## 19. Nhân viên và kết nối

### Đăng nhập và khóa màn hình

Mở [Đăng nhập](/dang-nhap), nhập **tên đăng nhập** cùng **mật khẩu hoặc mã PIN**. Tài khoản thuộc chi nhánh nào thì vào chi nhánh đó, tên chi nhánh hiện ở thanh dưới của màn thu ngân và ở đầu màn bếp. Quyền và màn hình làm việc phụ thuộc vai trò tại nơi đã chọn.

| Vai trò | Màn hình sau đăng nhập | Công việc |
|---|---|---|
| Chủ quán (admin) | [Quản lý](/quan-ly) | Quản trị quán, hồ sơ nhân viên, kho, cài đặt và báo cáo toàn quán. Có thể chuyển sang POS hoặc bếp. |
| Quản lý | [POS](/thu-ngan) | Nghiệp vụ tại quầy, duyệt PIN, hoàn tiền, báo cáo ca đang mở và xếp lịch nhân viên. |
| Thu ngân | [POS](/thu-ngan) | Phòng bàn, lịch hẹn, gọi món, thu tiền, mở ca, kết ca và in phiếu bàn giao theo quyền bán hàng. |
| Bếp | [Bếp](/bep) | Nhận và xử lý món khi quán bật màn hình bếp. |
| Phục vụ | Phòng bàn trên ứng dụng Flutter | Xem bàn theo khu vực bằng tài khoản Phục vụ. |

Khi tạm rời quầy, bấm tên người dùng → **Khóa màn hình**. Màn đồng hồ và danh sách nhân viên cho phép chọn lại tài khoản, nhập PIN hoặc mật khẩu để tiếp tục. Khóa vô hiệu hóa mã phiên cũ. Để rời máy hẳn, chọn **Đăng xuất** để quay về trang nhập tên tài khoản. Khóa hay đăng xuất không kết ca bán hàng.

### Thu ngân trực ca trên POS

1. Quản lý đăng nhập bằng PIN. Trên thanh trên cùng của POS, bấm **Thu ngân trực ca**. Chọn người đứng quầy rồi bấm **Giao quầy**. Nếu chỉ có một người phù hợp, POS chọn sẵn tên đó.
2. Kiểm tra tên và dòng **Đang trực quầy** trước khi thu tiền. Máy dùng đúng quyền của người trực. Hóa đơn ghi người thu tiền, kể cả khi in lại sau bàn giao. Phiếu kết ca tách người mở ca và người thực thu khi bật in thông tin thu ngân.
3. Để đổi người, chọn **Thu ngân trực ca**, chọn tên mới rồi bấm **Đổi người trực**. Để Quản lý nhận lại máy, chọn **Trở lại điều hành**. Cả hai thao tác đều cần PIN của chính Quản lý đã giao quầy.
4. Khi khóa máy, người trực mở lại bằng mã của mình để tiếp tục bán hàng. Quản lý có thể nhập PIN của mình trên màn khóa để nhận lại quầy. Đăng xuất kết thúc phiên trực. Kết ca bán hàng không tự trả quyền Quản lý.

Việc giao quầy áp dụng cho các tab dùng chung phiên đăng nhập trên máy này. Ca bán hàng và các đơn đang mở vẫn giữ nguyên. Nhật ký ghi người giao, người nhận, thời gian và thiết bị. Để thu ngân xuất hiện trong danh sách, kiểm tra tài khoản thuộc vai trò **Thu ngân** cùng chi nhánh, còn hoạt động, được phép đăng nhập vào giờ hiện tại và có quyền gọi món, thu tiền.

### Lịch hẹn cho khách

Cả Thu ngân và Quản lý chọn **Phòng bàn → Lịch hẹn** ngay trên POS. Chọn ngày để xem danh sách đặt bàn. Bấm **Tạo lịch hẹn** để ghi thông tin khách, giờ đến, số khách, bàn và tiền cọc nếu có. Lịch hẹn dùng chung dữ liệu với mục **Đặt bàn** của chủ quán. Khi khách tới, chọn phiếu → **Nhận bàn**. Khi thanh toán, kiểm tra số tiền đã cọc và số còn phải thu.

### Điều hành ca trên POS

- Chọn **Điều hành ca → Mở ca** để nhập tiền đầu ca. Khi bàn giao, bấm **Kết ca** để kiểm đếm, đối chiếu và in phiếu.
- **Báo cáo ca** hiển thị số liệu ca đang mở tại chi nhánh. Bấm **Làm mới** để cập nhật.
- **Hoàn tiền** liệt kê hóa đơn đã thanh toán trong ca. Để tìm hóa đơn ca trước, nhập chính xác mã đơn in trên phiếu. Chọn hóa đơn, số tiền hoặc món cần hoàn và nhập lý do.
- **Lịch làm việc** cho phép tạo ca, xếp lịch theo tuần, sao chép tuần trước và đổi người khi chưa chấm công. Chủ quán tạo hồ sơ nhân viên trước khi xếp lịch.
- Khi thao tác cần duyệt, chọn tên quản lý trong hộp thoại tại quầy rồi để quản lý nhập PIN của mình. Nhật ký lưu người thực hiện và người duyệt.

Chỉ Chủ quán được vào khu Quản lý. Quyền cũ trên dữ liệu của Quản lý hay Thu ngân không mở được khu này. Chủ quán vẫn có thể điều chỉnh các quyền bán hàng và các thao tác cần duyệt PIN.

### Tài khoản Phục vụ

Tài khoản có vai trò **Phục vụ** tại chi nhánh đang chọn chỉ đăng nhập qua ứng dụng Phục vụ trên điện thoại hoặc máy tính bảng. Màn khóa tại quầy ẩn tài khoản này. Nếu đã đăng nhập web trước đó, nhân viên phải đăng nhập lại trên app. Khi chuyển chi nhánh, nhân viên dùng quyền và màn hình đăng nhập của vai trò mới.

Ứng dụng chỉ hỏi tên đăng nhập và PIN. Tài khoản thuộc chi nhánh nào thì vào chi nhánh đó. Địa chỉ quán đã gắn sẵn trong bản cài. Chạy trên VPS thì điện thoại mới hiện mã 6 số và chờ quản lý [duyệt một lần](#213-duyệt-máy-mới). Xem [hướng dẫn Phục vụ](../apps/phuc-vu/README.md). Khi quán chưa triển khai ứng dụng, thu ngân dùng tài khoản của mình để nhận bàn và gọi món, sau đó chọn nhân viên phụ trách. Việc đổi kênh đăng nhập không tự bật chấm công QR.

### Xếp lịch, chấm công và xem lương

1. Chủ quán vào **Quản lý → Lịch làm việc**. Tạo hồ sơ theo ngày vào làm, gắn đúng tài khoản để tính doanh số và xem phiếu cá nhân. Khi cho nghỉ, các phiên của người đó bị thu hồi. Tạo ca, nhập giờ nghỉ và khoảng cho phép chấm. Xếp theo tuần, kiểm tra cả ca qua đêm. Chỉ đổi người khi ca chưa chấm.
2. Mở **Quản lý → Chấm công** để ghi công từng người hoặc hàng loạt. Nếu đã bật QR, nhân viên có thể [chấm công bằng điện thoại tại quầy](#chấm-công-bằng-điện-thoại-tại-quầy).
3. Người có quyền quản lý hệ thống sửa công tại **Quản lý → Chấm công**. Kiểm tra giờ vào, giờ ra, ca chưa ghi công, nghỉ có lương, nghỉ không lương và vi phạm trước khi tạm tính. Đi muộn và về sớm được ghi theo phút. Khoản phạt cần có loại vi phạm và số tiền được nhập riêng.
4. Tại **Bảng lương**, chọn nhân viên, đặt mức lương và ngày hiệu lực, lưu rồi tạo kỳ. Nếu thay đổi mức lương giữa kỳ, tách hai kỳ tại ngày hiệu lực. Người có quyền xem lương toàn quán xem được bảng và báo cáo. Muốn sửa, ứng hoặc chi lương cần thêm quyền hệ thống. Nhân viên có quyền truy cập trang cá nhân trên web xem tối đa 24 phiếu đã chốt của mình ở `/phieu-luong`.
5. Chọn quỹ khi ứng hoặc trả lương. **Tạm tính** lại sau mọi thay đổi. Đối chiếu khoản thực nhận và báo cáo từng người trước khi **Chốt bảng lương**. Kỳ đã chốt khóa sửa công và lương. Mỗi lần ứng có mã riêng, mỗi dòng trả lương chỉ tạo một phiếu chi. Nếu mất mạng, kiểm tra sổ quỹ và trạng thái trước khi tạo giao dịch khác.

**Cách tính đang dùng để thử** cần đối chiếu C5.1 và C5.2 trước khi trả lương thật.

- Theo giờ lấy số phút công thường sau khi trừ nghỉ giữa ca, đi muộn và về sớm. Theo ca tính số ca được tính công. Theo ngày tính số ngày có công, nhiều ca cùng ngày tính một ngày. Nghỉ có lương tính theo ca đã xếp. Mức cố định áp dụng trọn kỳ, kể cả khi tạo kỳ ngắn.
- Làm thêm tính phần sau giờ kết thúc ca. Hệ số mặc định 1,5 có thể thay đổi. Đơn giá quy đổi theo số phút của ca, 8 giờ cho một ngày hoặc 26 ngày × 8 giờ cho một kỳ cố định.
- Thưởng dựa trên doanh thu hoàn tất của nhân viên phụ trách đơn sau khi trừ hoàn. Hoa hồng tính theo số lượng, ưu tiên mức theo món rồi đến nhóm. Hoàn ở kỳ sau ghi giảm ở kỳ hoàn theo thiết lập đang áp dụng. Thực nhận gồm lương chính, làm thêm, phụ cấp, thưởng và hoa hồng trừ giảm trừ, phạt và khoản đã ứng. Chưa tính bảo hiểm hay thuế thu nhập cá nhân.

### Chấm công bằng điện thoại tại quầy

**Mặc định tắt.** Khi triển khai, xác nhận với đơn vị sử dụng về cách chấm công. Nếu chọn điện thoại, đặt `POS_QR_ATTENDANCE_ENABLED=true` trong `.env` của máy chủ, khởi động lại POS và tải lại các màn hình. Cờ áp dụng cho mọi chi nhánh cùng máy chủ. Không cần dựng lại phần mềm khi chỉ đổi cờ.

- Giữ `POS_QR_ATTENDANCE_ENABLED=false` nếu quán ghi công thủ công hoặc dự kiến dùng máy chấm công riêng. Tích hợp máy chấm công cần khảo sát theo thiết bị.
- Khi thiếu cờ hoặc giá trị khác `true`, POS ẩn liên kết, QR, danh sách thiết bị và ảnh đối chiếu. Trang chấm công trên điện thoại và API liên quan cũng bị khóa. Quản lý vẫn xếp lịch, ghi công thủ công và tính lương bình thường.
- Nên đổi chế độ sau khi nhân viên ra ca. Nếu tắt giữa ca, quản lý có thể bổ sung giờ ra thủ công. Công cũ và đăng ký máy được giữ. Ảnh cũ tiếp tục hết hạn sau 30 ngày kể cả khi tắt.

**Chuẩn bị trước khi dùng**

- Sao lưu và kiểm tra bản sao, cập nhật bằng `pnpm db:deploy`, `pnpm db:generate`, `pnpm build` rồi khởi động lại ứng dụng. Migration `20261219100000_cham_cong_xac_thuc` thêm hai bảng thiết bị và ảnh đối chiếu, giữ nguyên công trước đây.
- Chạy trên VPS thì dùng ngay tên miền của quán, bỏ qua hai gạch đầu dòng này. Máy chủ đặt tại quán thì dùng địa chỉ **HTTPS nội bộ** mà điện thoại truy cập được và tin cậy chứng chỉ. Mở quản lý qua địa chỉ đó hoặc đặt `POS_LAN_URL` theo địa chỉ gốc, kể cả cổng. Nếu dùng tên máy, thêm tên vào `POS_LAN_HOSTS` (bỏ giao thức và cổng). Giữ cùng địa chỉ mỗi lần quét. `localhost` trên điện thoại trỏ về chính điện thoại. HTTP qua IP mạng LAN không mở được camera và khóa thiết bị.
- Tách mạng khách khỏi mạng nhân viên, giới hạn truy cập ở mạng quán và giữ đúng tên máy tại cổng HTTPS. POS kiểm tra địa chỉ máy chủ và dấu của cổng truy cập. POS không đọc tên Wi-Fi, không định vị và không nhận diện khuôn mặt.
- Mỗi nhân viên cần hồ sơ đang làm việc gắn với **tài khoản PIN cá nhân** và đã được xếp ca. Dùng cùng trình duyệt thường trên điện thoại cá nhân. Người có toàn quyền quản lý hệ thống (mặc định là **Chủ quán**) phụ trách duyệt máy và đối chiếu ảnh tại quán.

**Thao tác mỗi ca**

1. Ở **Quản lý → Chấm công**, chọn **Phóng to** để nhân viên quét QR trên màn hình. Mã đổi mỗi 30 giây. Giữ máy quản lý trong tầm kiểm soát, không gửi ảnh mã hoặc dùng mã in cũ.
2. Nhân viên quét bằng camera điện thoại, mở đường dẫn, nhập tên đăng nhập và PIN 4 số, chọn **Xem ca làm việc**. Mỗi lượt quét có 2 phút để hoàn tất. Nếu hết hạn, quét mã mới.
3. Lần đầu, so tên và mã đối chiếu trên điện thoại với mục **Thiết bị cá nhân**. Chỉ chọn **Duyệt → Đã đối chiếu, duyệt máy** khi đúng người, đúng máy. Nhân viên bấm **Kiểm tra lại**. Người duyệt không thể tự duyệt máy của mình.
4. Chọn đúng ca, bấm **Vào ca**, cho phép mở camera, chụp rõ mặt rồi **Xác nhận vào ca**. Có thể chọn **Chụp lại** trước khi gửi. Khi **Ra ca**, quét QR mới và chụp ảnh mới. Mỗi máy chỉ ghi được một lượt trên cùng mã. Đợi thông báo đã chấm trước khi đóng trang.
5. Tại bảng công, làm mới và bấm số ảnh của từng dòng để so ảnh, giờ ghi nhận và mã thiết bị lúc vào và ra. Khi cần chỉnh công, kiểm tra và sửa tại bảng công. Dòng sửa có nhãn **Thủ công** và vẫn giữ giờ, ảnh gốc trong thời hạn lưu. Việc duyệt, thu hồi, sửa công và xem ảnh đều có nhật ký.

**Đổi máy và lưu ảnh**

- Mỗi người có một thiết bị được duyệt trong mỗi chi nhánh. Khóa gắn với trình duyệt và địa chỉ trang. Khi mất máy, đổi trình duyệt hoặc xóa dữ liệu trang, chọn **Thu hồi** máy cũ rồi đăng ký và duyệt khóa mới. Nếu yêu cầu đang chờ không đúng, chọn **Từ chối**. Khóa đã thu hồi không được dùng lại.
- Thông báo cho nhân viên về mục đích đối chiếu và thời hạn lưu trước khi dùng. Ảnh được mã hóa tại quán. Bảo quản `APP_SECRET` riêng và giữ đúng khóa khi khôi phục để đọc được ảnh. Ảnh hết quyền xem sau 30 ngày. Tác vụ nền xóa ảnh và dấu kiểm tra trùng đã hết hạn, giữ dữ liệu tính công. Bản sao lưu cũ có thể vẫn chứa ảnh mã hóa, cần quản lý riêng quyền truy cập và thời gian lưu bản sao.

### Gọi món, đặt bàn và thông tin hóa đơn

- Ở **Quản lý → Gọi món bằng QR**, chọn món cần ẩn và lưu trước khi in thử một mã bàn. Chạy trên VPS thì mã tự dẫn tới tên miền của quán. Nếu dùng trong mạng quán, đặt `POS_LAN_URL` bằng địa chỉ gốc mà thiết bị truy cập được, gồm giao thức và cổng. Nếu dùng tên máy nội bộ, thêm tên vào `POS_LAN_HOSTS`, cách nhau bằng dấu phẩy, bỏ giao thức và cổng. Địa chỉ `localhost` trên điện thoại trỏ về chính điện thoại. Khi có `POS_GUEST_HOST`, mã ưu tiên tên miền HTTPS dành cho khách. Giới hạn khoảng cách cần HTTPS và sự cho phép định vị trên máy khách.
- Mã từng bàn có chữ ký. Tắt gọi món hoặc đổi mã sẽ hết hạn lượt chờ. Sau khi đổi mã phải in lại. Giới hạn là 10 yêu cầu mỗi bàn trong một giờ, mỗi lượt chờ 15 phút. Khách có thể theo dõi lượt gọi trong 24 giờ. Trình duyệt giữ tối đa 10 lượt gần nhất trong phiên.
- Tại thu ngân, mở yêu cầu QR, xác nhận tại bàn, giữ từng món hoặc ghi lý do bỏ để khách thấy. Trước khi duyệt, món nằm ở danh sách chờ, chưa cộng tiền và chưa gửi bếp. Yêu cầu cũ sẽ hết hiệu lực khi duyệt nếu bàn đã đổi lượt khách, kể cả khi khách gửi lúc bàn còn trống. Chế độ gửi thẳng cần bật riêng. Nếu có thay đổi giá, tồn kho hoặc bàn, kiểm tra lại lượt chờ tại quầy.
- Khách có thể yêu cầu nhân viên, gọi thanh toán, hoặc chọn chuyển khoản cho **cả bàn** sau khi nhận món. Mã chuyển khoản trừ số đã thu và số cọc chưa dùng. Còn món nháp hoặc món chờ cân thì chờ nhân viên xử lý. Báo có được đối chiếu với số còn phải trả sau cọc.
- Bật riêng chức năng nhập thông tin hóa đơn và đặt bàn. QR trên tạm tính cần địa chỉ quán đã cấu hình, dùng một lần trong 15 phút. In lại sẽ thay mã chưa dùng. Đối chiếu thông tin trước khi phát hành. Lượt đặt online chỉ vào lịch sau khi nhân viên chọn bàn và xác nhận.

### Báo cáo từ xa và cổng công khai

**Quán chạy trên VPS không cần mục này**: chủ quán mở thẳng tên miền của quán ở bất cứ đâu. Phần dưới dành cho máy chủ đặt tại quán.

Hiện chưa mở đường hầm ra Internet. Chỉ triển khai sau khi chốt dịch vụ và quyền truy cập ở C5.4. Các biến dưới đây đặt trên máy chủ. Không đưa giá trị bí mật vào mã nguồn, trình duyệt, URL hoặc nhật ký.

- Dùng hai tên miền riêng `POS_GUEST_HOST` và `POS_REPORT_HOST`. Chỉ nhập tên máy, không kèm giao thức, cổng hay đường dẫn. Chặn kết nối trực tiếp từ Internet tới cổng ứng dụng và cơ sở dữ liệu. Không chuyển tiếp miền lạ hoặc miền nội bộ. Giữ đúng `Host`, xóa tiêu đề nhận diện do máy khách tự gửi, đặt lại địa chỉ máy khách và ép HTTPS tại cổng tin cậy. Cổng này phải tự đặt `X-Forwarded-Proto: https` và `X-Pos-Edge` bằng `POS_EDGE_SECRET` ngẫu nhiên ít nhất 32 ký tự.
- Chỉ công bố các đường dẫn được cho phép ở `src/modules/access/zone.ts`. Miền khách phục vụ `/khach`, `/api/guest`, điểm nhận báo có có chữ ký và địa chỉ webhook của Pay2S, SePay. Miền báo cáo dùng `/tu-xa`, cho xem tổng quan, báo cáo ngày, ca và theo kỳ. Tổng quan tự cập nhật mỗi phút. Từ xa có thể in A4 bằng trình duyệt hoặc xuất Excel. Chỉ tại quán mới gửi lệnh đến máy in cuộn. Kiểm tra miền khách không mở được nhân viên, thu ngân, quản lý hoặc chấm công. Kiểm tra miền báo cáo không mở được bảng lương, thu ngân hoặc thao tác ghi sổ.
- Đăng nhập từ xa cần tài khoản mật khẩu có quyền báo cáo toàn quán. Dùng ít nhất 12 ký tự có chữ hoa, chữ thường, số và ký tự đặc biệt. Phiên có hạn 2 giờ. Xem nhật ký đăng nhập, từ chối và lượt mở quản lý từ xa. Đăng xuất sau khi xem. Khi có sự cố, tắt tuyến ngoài ở cổng, thu hồi phiên và thay khóa nếu có khả năng lộ.

### Tự báo tiền về qua Pay2S hoặc SePay

Khách chuyển khoản xong thì màn thu ngân tự báo, đúng đơn và đủ tiền thì đơn tự hoàn tất. Pay2S và SePay là hai dịch vụ bên ngoài, theo dõi tài khoản ngân hàng của quán rồi báo sang phần mềm. Phần mềm gọi chung là **cổng báo tiền về**. Phần mềm không giữ mật khẩu ngân hàng và không chuyển tiền đi được. Tắt cả hai cổng thì thu ngân xem tiền về rồi bấm **Đã nhận tiền** như trước.

**Chọn cổng nào.** Bật một cổng là đủ. Xem cổng nào nối được ngân hàng của quán và so phí trên trang của từng bên. Bật cả hai thì khi một cổng trục trặc vẫn còn cổng kia báo, nhưng quán trả phí cho cả hai.

**Cần có trước**

- Máy chủ có tên miền HTTPS ([chạy trên VPS](#21-chạy-trên-vps)). Máy chủ chỉ mở ở `localhost` hoặc mạng nội bộ của quán thì hai cổng không gọi tới được.
- Tài khoản của quán trên cổng muốn dùng, đã nối tài khoản ngân hàng nhận tiền. Pay2S: **Ngân hàng → Thêm tài khoản** trên pay2s.vn. SePay: **Tài khoản ngân hàng → Thêm tài khoản** trên my.sepay.vn, trạng thái phải là **Hoạt động**.

**Bật, tắt.** Trên PosCRM, chọn đúng chi nhánh, mở **Quản lý → Cài đặt chung → Thanh toán**, ô **Cổng báo tiền về**. Mỗi cổng có một nút gạt. Cổng chưa cài thì gạt nút là mở hộp cài đặt. Tắt một cổng không làm mất tài khoản và khóa đã lưu, gạt lại là chạy tiếp.

**Cài Pay2S, làm riêng cho từng chi nhánh**

1. Bấm **Cài Pay2S**, bấm **Chép** ở dòng **Địa chỉ webhook**. Địa chỉ có dạng `https://<tên miền của quán>/api/pay2s?cn=CN1`, trong đó `CN1` là mã chi nhánh.
2. Trên Pay2S, vào **Webhooks → Thêm webhook**. Chọn tài khoản ngân hàng của quán, sự kiện **Nhận tiền**, dán địa chỉ vừa chép vào ô **Endpoint**. Không bật điều kiện lọc theo mã thanh toán, nếu bật thì khoản ghi sai nội dung sẽ không được báo về.
3. Pay2S hiện **Token** một lần duy nhất. Dán vào ô **Mã bí mật của webhook** trên PosCRM.
4. Chọn ngân hàng, nhập đúng số tài khoản đã liên kết trên Pay2S (nhận tiền qua tài khoản định danh thì nhập số tài khoản định danh), tên chủ tài khoản, rồi **Lưu và bật**.

**Cài SePay, làm riêng cho từng chi nhánh**

1. Bấm **Cài SePay**, bấm **Chép** ở dòng **Địa chỉ webhook**. Địa chỉ có dạng `https://<tên miền của quán>/api/sepay?cn=CN1`.
2. Trên my.sepay.vn, vào **Tích hợp → Webhooks → Thêm webhook**, đi qua bốn bước:
   - **Cơ bản**: dán địa chỉ vừa chép vào ô **URL**, loại sự kiện **Tiền vào**, để nguyên Content-Type `application/json`, bật **Tự động gửi lại khi server trả lỗi**.
   - **Tài khoản**: chọn đúng tài khoản nhận tiền của quán. Không bật **Bỏ qua giao dịch không có mã**, không chọn tiền tố mã thanh toán.
   - **Bảo mật**: chọn **HMAC-SHA256**. Trên PosCRM bấm **Tạo khóa**, bấm **Chép** rồi dán vào ô **Secret Key** của SePay. Để SePay tự tạo cũng được, khi đó chép khóa của SePay dán ngược về PosCRM. Hai bên phải cùng một khóa. Kiểu API Key, OAuth và không xác thực không dùng được với PosCRM.
   - **Cảnh báo**: tùy quán, nên bật để biết khi webhook lỗi liên tục.
3. Trên PosCRM, xem lại ô **Khóa ký webhook** đã có đúng khóa đó, chọn ngân hàng, nhập số tài khoản, tên chủ tài khoản, rồi **Lưu và bật**.
4. Trên SePay, bấm **⋮ → Gửi thử** ở webhook vừa tạo. Ô cài đặt trên PosCRM phải hiện **Đã nhận tin gửi thử của SePay, kết nối tốt**.

Hai trường hợp riêng của SePay:

- **Ngân hàng chỉ báo qua tài khoản ảo**: BIDV cá nhân và hộ kinh doanh, MSB, OCB, KienlongBank, Vietcombank. Tạo một tài khoản ảo (VA) trên SePay rồi nhập **số tài khoản ảo** vào PosCRM, khách sẽ chuyển vào số đó.
- **VietinBank**: SePay đòi nội dung chuyển khoản có chữ `SEVQR`, thiếu là không báo. Phần mềm tự thêm vào mã QR, ví dụ `SEVQR CN1DH000123`. Khách gõ tay phải ghi cả chữ này.

**Sau khi cài cổng nào cũng làm một lượt thử**: mở một đơn nhỏ, chọn **Chuyển khoản**, quét mã và chuyển thật một khoản nhỏ. Màn thu ngân phải tự hiện **Đã thu đủ**. Nếu không, xem dòng **Tin gần nhất** của cổng đó ở ô cài đặt và lịch sử webhook trên trang của cổng. Trang của cổng báo lỗi 401 là sai khóa, sai mã chi nhánh hoặc cổng đang tắt trên PosCRM.

PosCRM không hiện lại khóa. Mất khóa hoặc nghi bị lộ thì tạo khóa mới trên trang của cổng rồi dán vào PosCRM. Không gửi khóa qua tin nhắn, không chụp màn hình. Chuyển sang máy chủ có `APP_SECRET` khác thì phải dán lại khóa của SePay.

**Khi bật cả hai cổng**

- Hai cổng nối cùng một tài khoản: mỗi lần khách chuyển có hai tin báo, phần mềm chỉ ghi một khoản.
- Hai cổng nối hai tài khoản khác nhau: chọn tài khoản hiện trên mã QR ở dòng **Mã QR dùng tài khoản**. Bật thêm cổng thứ hai không tự đổi tài khoản trên mã QR. Khoản khách chuyển vào tài khoản kia, ví dụ theo phiếu tạm tính in từ trước, vẫn được báo.
- **Tự ghi thu và hoàn tất đơn khi tiền về khớp đủ** dùng chung cho cả hai cổng.

Khi **Tự ghi thu** đang bật, chỉ người vừa có quyền cài đặt vừa có quyền thu tiền mới đổi được khóa, tài khoản hoặc bật cổng. Máy tự ghi thu nhờ quyền của người lưu cài đặt gần nhất. Người đó nghỉ việc hoặc mất quyền thu tiền thì tiền về lại chờ thu ngân bấm, cho tới khi người khác lưu lại cài đặt.

**Khi bán hàng**

- Mã QR trên màn thanh toán và phiếu tạm tính có đúng số còn phải thu, nội dung là mã chi nhánh liền mã đơn, ví dụ `CN1DH000123`. Khách gõ tay thì phải ghi đúng nội dung này.
- **Đủ tiền**: đơn tự hoàn tất, màn đang mở hiện **Tiền chuyển khoản đã về, máy tự ghi thu**. In hóa đơn theo cài đặt **Tự in hóa đơn khi thu đủ tiền**. Quán in bằng hộp thoại của trình duyệt thì hóa đơn chỉ tự hiện khi màn thanh toán của đơn đó đang mở; không mở thì vào đơn đã thu và in lại.
- **Chuyển thiếu**: màn thanh toán hiện số đã về. Bấm **Ghi thu**, rồi thu tiếp phần còn lại bằng cách nào cũng được.
- **Chuyển thừa**: bấm **Ghi thu** để ghi đúng số phải thu. Phần thừa hiện trên danh sách, quán tự trả lại khách. Phần mềm không tự chuyển tiền trả lại.
- **Sai nội dung, đơn đã thu hoặc đã hủy**: bấm biểu tượng mã QR ở thanh trên của màn thu ngân, mở **Yêu cầu QR và tiền về**. Chọn đơn rồi **Xác nhận thu**, hoặc bấm **Không thuộc đơn nào** và ghi lý do. Lý do được ghi vào nhật ký.
- **Đã lỡ bấm "Đã nhận tiền" trước khi cổng báo**: bấm **Đúng khoản đã thu**. Phần mềm nối hai khoản lại, không thu thêm.
- Tiền về nhưng còn món chưa gửi bếp, chưa mở ca hoặc đang nhập hóa đơn công ty thì phần mềm chờ thu ngân bấm **Ghi thu**.
- Tiền về mãi chưa báo: xem app ngân hàng, thấy tiền thì bấm **Đã nhận tiền** như cũ. Khi cổng báo tới sau, dùng **Đúng khoản đã thu**.

**Nhiều chi nhánh**

- Mỗi chi nhánh có địa chỉ webhook và khóa riêng, chọn cổng riêng. Hai chi nhánh dùng chung một tài khoản ngân hàng thì tạo hai webhook. Mỗi giao dịch chỉ ghi một lần, vào chi nhánh có mã trong nội dung.
- Khoản không có mã chi nhánh nằm ở danh sách chờ của một trong hai chi nhánh. Khi không tìm thấy khoản tiền, xem cả bên kia.

**Thử không cần tiền thật.** Pay2S có tài khoản demo, SePay có **Test mode**. Giao dịch giả lập của hai bên gửi tới y như tiền thật, nên chỉ trỏ tới máy chủ **chạy dữ liệu thử**, không trỏ tới máy đang bán. Người làm phần mềm có thể gửi gói giả bằng lệnh dưới đây.

```bash
curl -X POST "http://localhost:3107/api/pay2s?cn=CN1" -H "Content-Type: application/json" -H "Authorization: Bearer MA_THU" -d '{"transactions":[{"id":900001,"gateway":"VCB","transactionDate":"2026-12-23 09:00:00","transactionNumber":"FT900001","accountNumber":"0071000123456","content":"CN1DH000123","transferType":"IN","transferAmount":165000,"checksum":"thu"}]}'
```

```bash
K=KHOA_THU; T=$(date +%s); B='{"id":900002,"gateway":"Vietcombank","transactionDate":"2026-12-23 10:00:00","accountNumber":"0071000123456","subAccount":"","code":null,"content":"CN1DH000123","transferType":"in","description":"","transferAmount":165000,"accumulated":0,"referenceCode":"FT900002"}'; curl -X POST "http://localhost:3107/api/sepay?cn=CN1" -H "Content-Type: application/json" -H "X-SePay-Timestamp: $T" -H "X-SePay-Signature: sha256=$(printf '%s.%s' "$T" "$B" | openssl dgst -sha256 -hmac "$K" | sed 's/.*= *//')" -d "$B"
```

Máy chủ trả `{"success":true}` là đã nhận. Trả 401 là sai khóa, sai mã chi nhánh hoặc cổng đang tắt ở chi nhánh đó. Với SePay còn là đồng hồ máy chủ lệch quá 5 phút.

### Báo có và gửi tin

**Báo có qua bộ chuyển tiếp riêng.** Quán dùng Pay2S hoặc SePay thì bỏ qua phần này. Phần này dành cho người lập trình nối một dịch vụ báo có khác, đến nay mới thử bằng bộ mô phỏng. Bộ chuyển tiếp của nhà cung cấp cần xác minh đúng tài khoản nhận, chỉ gửi khoản tiền vào có mã giao dịch duy nhất. Đặt `POS_CREDIT_SECRET` riêng, ngẫu nhiên ít nhất 32 ký tự. Gửi `POST /api/credit` với nội dung JSON như sau.

```json
{"branchCode":"CN1","reference":"GD-001","direction":"IN","currency":"VND","memo":"DH000001","amount":150000}
```

Khi có nhiều cơ sở hoạt động, bộ chuyển tiếp phải đưa `branchCode` của chi nhánh nhận tiền vào nội dung trước khi ký. Máy chủ từ chối gói thiếu mã hoặc sai cơ sở. Với một chi nhánh duy nhất có thể bỏ trường này.

Đặt `X-Pos-Time` là số giây Unix, chênh lệch tối đa 300 giây. `X-Pos-Signature` là HMAC-SHA256 dạng hex chữ thường của `timestamp + "." + rawBody` với khóa trên. Khi gửi lại phải giữ nguyên `reference`, nội dung và số tiền. Kiểm tra cả trường hợp mất phản hồi và báo lặp. Chỉ khớp khi đúng duy nhất một đơn đang mở, nội dung VietQR và số còn phải thu. Tùy chọn tự thu yêu cầu người lưu thiết lập còn quyền thanh toán. Khi có món chưa xác nhận hoặc chênh tiền sau khi trừ cọc, thu ngân cần kiểm tra và xử lý trong danh sách tiền về. Kiểm tra giọng đọc trên máy trước khi bật loa.

**Tin nhắn** dùng cổng chuyển tiếp chung, chưa gắn nhà cung cấp thực. Đặt `POS_MESSAGE_URL` cho địa chỉ HTTPS và `POS_MESSAGE_TOKEN` cho mã truy cập. Chỉ bật mẫu đã duyệt và người nhận được phép liên hệ. Cổng nhận yêu cầu POST JSON với các trường `channel`, `event`, `to`, `body`. Xác thực bằng `Authorization: Bearer …`. Cổng phải lưu `Idempotency-Key` để tránh gửi trùng và phản hồi 2xx sau khi nhận. Trạng thái đã gửi tại POS phản ánh cổng đã nhận, cần đối chiếu nhà cung cấp để biết tin đến thiết bị.

- Zalo hỗ trợ thông báo thanh toán, đặt bàn, nhận bàn và hủy đặt. SMS và email cho phép chọn người hoặc nhóm, tối đa 200 khách mỗi lần. Báo cáo chủ quán tổng hợp ngày kinh doanh trước. Các mẫu cảnh báo gồm hủy đơn, hoàn tiền, sắp hết hàng, sao lưu lỗi và lỗi hóa đơn điện tử.
- Khi không kết nối được, bán tại quầy vẫn dùng dữ liệu nội bộ. Kiểm tra hàng đợi và lịch sử gửi trước khi thử lại. Tác vụ gửi có giới hạn 144 lần thử. Khi dịch vụ khách gián đoạn, nhận món tại bàn, đối chiếu lượt đã gửi rồi mới nhập lại tại quầy.

## 20. Dịch vụ mở rộng tại quán

Bản ngày 19/12/2026 chạy trong mạng nội bộ. Trang đặt món, lịch báo cáo và đồng bộ chi nhánh cần được chủ quán bật khi dùng. Chưa nối dịch vụ ngoài, chưa kết nối trực tiếp cân hay máy in tem.

### 20.1 Tính giờ và buffet

Trong **Quản lý → Thực đơn → Tính giờ và buffet**, chọn nhóm đang bán rồi tạo dịch vụ, vé hoặc chọn combo có sẵn. Với giá mở phiên bằng 0, chỉ tiền giờ phát sinh mới tính vào giá dòng. Với combo, giá bán combo là tiền mở phiên. Đơn giá gốc áp dụng từ đầu ngày, mỗi khung mới thay giá từ giờ bắt đầu đến khung kế tiếp. Phiên đã mở giữ cấu hình cũ.

- Chạm món tính giờ để mở phiên. Bấm **Tạm dừng** lúc khách nghỉ và **Tiếp tục** khi khách dùng lại. Điện thoại khách có lượt QR đã được chấp nhận theo dõi đồng hồ của đơn đó.
- Chỉ người có đầy đủ quyền sửa giá mới được **Chỉnh giờ**. Chọn đúng đoạn chạy, sửa giờ, nhập lý do rồi lưu. Hệ thống từ chối các đoạn chồng nhau và ghi lại giờ trước và sau khi sửa.
- Đồng hồ hiển thị giá tạm tính của dịch vụ. Khi thu tiền, xác nhận dừng các phiên để tính lại toàn đơn cùng thuế, phí, ưu đãi và làm tròn. Dừng trước khi in tạm tính. Nếu khách đã trả một phần rồi mới gọi dịch vụ, vẫn có thể dừng đồng hồ để thu phần còn lại. Phiếu in gộp phần giờ cùng đơn giá để khách đối chiếu.
- Trừ phút tặng trước, làm tròn tổng số giây còn tính phí một lần lên khối kế tiếp. Phần lẻ làm tròn áp dụng đơn giá của đoạn cuối. Khi khối là 15 phút, 61 phút tính 75 phút. Combo tặng 120 phút, dùng 160 phút và làm tròn khối 15 phút thì trả thêm 45 phút.
- Với buffet, nhập số khách khi bán vé. Chọn **Gọi lượt** để thêm món thuộc nhóm trong vé rồi gửi bếp. Giới hạn tính cho cả bàn trong một lượt. Món ngoài vé thêm như món bình thường. Bàn có cảnh báo khi còn tối đa 10 phút. Hết thời hạn sẽ khóa lượt mới.
- Bếp nhận món thành phần, hóa đơn ghi tiền vé và món ngoài vé. Bật quản lý kho và khai báo định lượng cho từng món. Xem 100 dòng vé đã thanh toán gần nhất ở cuối màn hình dịch vụ. Lãi gộp phụ thuộc vào định lượng và giá vốn đã ghi sổ. Nếu thiếu giá vốn, kiểm tra công thức và hàng đợi ghi sổ.

### 20.2 Bản dịch và hóa đơn

Vào **Bản dịch**, chọn Anh, Trung, Hàn hoặc Nhật. Chọn món, nhóm, cỡ, ghi chú hoặc topping cần dịch. Gợi ý lấy từ từ điển tại máy và các tên trùng đã dịch. Kiểm tra rồi lưu. Để trống sẽ dùng tiếng Việt. Khách có thể chọn ngôn ngữ trên menu QR. Mục **In song ngữ** thêm tên món đã dịch vào phiếu tạm tính và hóa đơn. Bếp tiếp tục dùng tiếng Việt.

Cần in thử chữ Trung, Hàn và Nhật trên đúng máy in trước khi phục vụ khách. Kiểm tra tên trên cả hai khổ giấy và đối chiếu số tiền với cùng đơn khi chọn chỉ tiếng Việt.

### 20.3 Ngoại tệ

Trong **Ngoại tệ**, khai báo mã tiền ba chữ cái và số đồng Việt Nam cho một đơn vị ngoại tệ theo ngày kinh doanh. Bản ghi mới nhất trong ngày được dùng cho lần thu tiếp theo. Ngày chưa có tỷ giá thì POS không đề nghị thu loại tiền đó.

1. Chọn **Tiền mặt**, chọn mã tiền và nhập số tiền gốc khách đưa. Có thể dùng dấu phẩy hoặc dấu chấm cho phần thập phân. Không thêm dấu tách hàng nghìn.
2. Kiểm tra tiền quy đổi. Mỗi lần thu làm tròn nửa lên tới đồng Việt Nam. Tiền thừa luôn trả bằng đồng Việt Nam. Nếu tỷ giá thay đổi trong lúc nhập, mở lại đơn để xem giá mới.
3. Khi kết ca, đếm tiền đồng theo mệnh giá, sau đó đếm riêng từng ngoại tệ. Nhập lý do khi lệch. Lịch sử thanh toán giữ mã tiền, số tiền gốc và tỷ giá lúc thu.
4. Ví dụ thử với đơn 1.200.000đ và tỷ giá 25.000đ/USD. Thu 30 USD được 750.000đ. Khách đưa thêm 500.000đ và nhận lại 50.000đ. Két tăng 450.000đ tiền Việt và 30 USD.

### 20.4 Tem cân và hàng đóng gói

Vào **Tem cân và đóng gói**. Nhập tiền tố, vị trí và độ dài các trường, tính từ chữ số 1. Cấu hình mẫu dùng tiền tố `21`, vị trí 3–7 cho mã món, 8–12 cho gam và chữ số 13 để kiểm tra. Mã `12345` và trường `01350` cho khối lượng 1,350 kg. Tem mẫu ghép thành mã 2112345013503 và có giá 135.000đ với đơn giá 100.000đ/kg. Món phải bán theo kg và có mã số khớp duy nhất.

Chọn khổ tem theo milimét, lưu cấu hình trước khi in. Mở đơn rồi quét vào ô tìm món và nhấn Enter. Máy tự điền cân nặng, không cần chốt cân lần nữa. Hàng đóng gói thông thường dùng mã EAN-13 sẵn có. Trước khi dùng thiết bị thật, kiểm tra tỷ lệ in, lề trắng, khả năng quét lại và giá của một tem cân chuẩn.

### 20.5 Nhận đơn trong mạng quán

Trong **Đặt món online**, nhập giới thiệu, giờ bắt đầu và kết thúc, bật trang rồi bấm **Mở trang đặt món**. Dùng đường dẫn `/dat-mon?cn=MÃ_CHI_NHÁNH`. Chạy trên VPS thì khách mở được từ mọi nơi bằng tên miền của quán. Máy chủ đặt tại quán thì chỉ mở được trong mạng quán. Hai mốc giờ giống nhau nghĩa là nhận cả ngày. **Tạm ngưng nhận đơn mới** khi bếp quá tải.

1. Khách đặt món, chọn cỡ, topping, giờ nhận và đến lấy hoặc giao hàng. Phí giao hàng do hai bên thỏa thuận riêng. Món chờ cân và các dịch vụ chỉ bán trực tiếp tại quầy.
2. Thu ngân mở **Đơn online**, gọi số điện thoại trên yêu cầu và đọc mã sáu chữ số. Khách tự nhập trong 5 phút. Mã chỉ dùng một lần. Quán không tự động gửi SMS. Mỗi số điện thoại được tạo tối đa ba yêu cầu mỗi giờ.
3. Sau xác minh, chọn **Xác nhận và gửi bếp** hoặc nhập lý do từ chối. Hệ thống mở đơn mang về có ghi chú cách nhận. Khách tra cứu bằng số điện thoại và mã tra cứu của chính đơn. Không chia sẻ mã tra cứu với người khác. Thu tiền riêng cho từng đơn online. Hệ thống chặn ghép đơn online để khách tiếp tục theo dõi đúng đơn.
4. Khách chọn trả trước sẽ thấy mã chuyển khoản sau khi quán xác nhận nếu đã có tài khoản nhận tiền. Thu ngân đối chiếu khoản về với số tiền và mã đơn trước khi ghi nhận đã thu. Ảnh chụp QR không xác nhận đã trả tiền.
5. Cập nhật **Đã làm xong**, **Bắt đầu giao** nếu giao hàng, rồi **Đã giao xong** khi đã thanh toán.

### 20.6 Trợ lý số liệu

Chủ quán mở **Báo cáo → Trợ lý số liệu**. Chọn kỳ hoặc hỏi theo từ khóa, chẳng hạn “Doanh thu 7 ngày qua”, “Món bán chạy hôm qua”, “Hôm nay có bao nhiêu lượt khách?” hoặc “Giá trị tồn kho”. Thời gian trong câu hỏi được ưu tiên. Giá trị tồn kho tính đến cuối ngày đã chọn. Doanh thu và tiền hoàn là hai chỉ tiêu riêng.

Trợ lý tra cứu theo danh sách chỉ tiêu có sẵn. Nhật ký lưu loại câu hỏi, kỳ, người dùng và chi phí, bỏ nội dung câu hỏi. Lịch hằng ngày tổng hợp ngày bán trước, lịch tuần tổng hợp tuần trước. Kết quả gần nhất hiện trong trang trợ lý. Chi phí tại máy bằng 0. Ngưỡng cảnh báo là 80% hạn mức tháng khi đặt hạn mức dương.

### 20.7 Nhiều chi nhánh trên cùng máy chủ

- Trang Quản lý chỉ để quản trị và xem báo cáo, mở trên máy tính. Thu ngân, app Phục vụ và màn bếp chạy riêng ở từng chi nhánh bằng tài khoản nhân viên của nơi đó.
- **Chi nhánh chính**: vào **Quán → Chi nhánh → Danh sách**, tích ô **Chi nhánh chính** ở nơi muốn đặt. Lúc nào cũng có đúng một nơi được tích: tích nơi khác thì nơi cũ tự bỏ. Quán chỉ có một chi nhánh thì nơi đó là chính. Muốn tắt chi nhánh đang là chính thì tích nơi khác trước.
- **Tổng quan, Báo cáo, Sổ quỹ, Lãi lỗ** mở ra là số của **tất cả chi nhánh cộng lại** thành một kết quả, không tách từng nơi. Món, nguyên liệu, nhà cung cấp, app cùng tên gộp thành một dòng.
- **Các trang khác** mở ra là **chi nhánh chính**. Hóa đơn, hóa đơn điện tử, phiếu hoàn, đối soát app, món, khách hàng, khuyến mại, kho, người dùng, nhật ký, hàng đợi có thêm mục **Tất cả chi nhánh** để xem gộp; danh sách gộp có cột **Chi nhánh** và hiện dần, bấm **Xem thêm** để hiện tiếp. Quán chỉ có một chi nhánh thì không có gì khác trước.
- Muốn xem hoặc làm việc với nơi khác, bấm tên chi nhánh ở hàng **Chi nhánh** ngay dưới tiêu đề trang. Có từ 7 chi nhánh trở lên thì hàng này là một ô chọn, gõ tên hoặc mã để tìm. Bộ lọc chỉ có tác dụng ở trang đang mở: sang trang khác từ menu bên trái thì trang đó lại mở theo mặc định.
- Bàn, đặt bàn, khu chế biến và máy in, gọi món bằng QR, nhóm món, topping, combo, bảng giá, ngoại tệ, bản dịch, tính giờ và buffet, lịch làm việc, chấm công, bảng lương, cài đặt chung, mẫu in, vai trò, chính sách tích điểm, tin nhắn, đặt món online, tem cân, nhập thực đơn từ Excel, định lượng, phiếu kiểm kho, trợ lý số liệu là của riêng từng chi nhánh: mỗi lần làm với một nơi, không có mục xem tất cả. Xem tên đang được chọn ở hàng **Chi nhánh** trước khi lưu.
- Đang xem tất cả mà bấm thêm mới (món, khách, người dùng, phiếu thu chi), phần mềm hỏi **Thêm vào chi nhánh nào?**. Sửa một dòng thì thay đổi lưu vào chi nhánh của dòng đó. Hộp thoại thêm, sửa có ghi **Chi nhánh: …** ở đầu.
- **Hệ thống → Hàng đợi, sao lưu**: các chi nhánh chạy chung một máy chủ nên sao lưu là một; khi xem tất cả, ô nào sửa ở thẻ **Sao lưu** thì lưu cho mọi chi nhánh. Đang lọc một nơi thì chỉ lưu cho nơi đó. **Xuất dữ liệu** thì chọn một chi nhánh rồi tải file Excel của nơi đó. Cài đặt hóa đơn điện tử thì chọn chi nhánh ngay trong thẻ **Cài đặt**.
- Lọc hay xem tất cả ở trang Quản lý không ảnh hưởng máy nào đang bán. Thu ngân, quản lý ca, phục vụ, bếp đăng nhập ở chi nhánh nào thì chỉ làm việc với dữ liệu chi nhánh đó.
- **Quán → Chi nhánh → Danh sách** để thêm, sửa, bật, tắt chi nhánh. Mã chi nhánh đứng đầu số hóa đơn, tạo xong không đổi được. Chi nhánh mới chưa có thực đơn, bàn, máy in và nhân viên: lọc chi nhánh đó ở từng trang rồi khai báo, hoặc lấy thực đơn từ nơi khác bằng **Điều chuyển → Phân phối thực đơn**.
- Tắt chi nhánh thì nhân viên nơi đó bị đăng xuất và không vào được, số liệu cũ vẫn giữ. Còn đơn đang mở, ca chưa kết, tiền về chưa xử lý, hàng chuyển chưa nhận hoặc lịch hẹn sắp tới thì phần mềm chưa cho tắt và ghi rõ việc còn dở.
- **Khách hàng** có cột **Chi nhánh** khi xem tất cả, **Xuất Excel** cũng có cột này. Mở một khách của nơi nào thì trang chi tiết làm việc với đúng chi nhánh của khách đó.
- Khi tạo địa điểm, điền địa chỉ, điện thoại và mã số thuế. Kiểm tra riêng thông tin bên bán và cấu hình hóa đơn điện tử của từng nơi. Trước khi phát hành thật, đối chiếu địa chỉ trên bản thử.
- Mỗi nhân viên làm việc tại một chi nhánh. Tài khoản và hồ sơ mới thuộc chi nhánh đã chọn lúc thêm. Nhập tên đăng nhập và PIN hoặc mật khẩu để vào đúng nơi, kể cả trên app Phục vụ.
- Muốn xem số của từng nơi cạnh nhau thì bấm **So sánh chi nhánh** ở trang **Tổng quan**, hoặc vào **Quán → Chi nhánh → So sánh số liệu**. Chọn tất cả hoặc một cơ sở được quản trị trong **Xem số liệu**. Đổi ngày rồi bấm **Xem**. Chọn tối đa 366 ngày. Bấm **Làm mới** để đọc lại số liệu.
- **Doanh thu** cộng các hóa đơn hoàn tất theo giờ cắt ngày của từng cơ sở, trừ phiếu hoàn phát sinh trong kỳ. **Lịch hẹn** liệt kê khách chờ nhận bàn theo ngày khách đến, kể cả trước giờ cắt ngày. Tiền cọc hiển thị riêng với từng lịch.
- **Tồn kho** và **Nhân viên** luôn hiển thị hiện trạng. Chọn **Cộng theo mã** để cộng số lượng nguyên liệu cùng mã, tên và đơn vị giữa các kho. Với đơn chờ ghi sổ, kiểm tra lại sau khi máy chủ đã xử lý xong.
- Mỗi chi nhánh có thể đặt giờ cắt ngày riêng. Số của nhiều chi nhánh luôn tính riêng từng nơi theo giờ cắt ngày của nơi đó rồi mới cộng.
- Để chuyển người, vào **Quán → Chi nhánh → So sánh số liệu**, chọn chi nhánh nguồn ở **Xem số liệu**, mở **Nhân viên**, bấm **Chuyển**, chọn nơi nhận và vai trò nếu có tài khoản. Kết ca đang phụ trách, hoàn tất chấm công và đổi các lịch chưa làm trước. Phiên đăng nhập cũ bị thu hồi, lịch sử hóa đơn, công và lương vẫn ở cơ sở cũ. Kiểm tra mức lương, lịch làm và thiết bị chấm công tại nơi mới. Hồ sơ chưa có tài khoản cũng có thể chuyển.
- Nếu có nhãn **Cần chọn một chi nhánh**, tài khoản cũ đang được phân công ở nhiều nơi. Tổng nhân sự chỉ tính người này một lần. Admin có quyền tại tất cả cơ sở liên quan chọn **Chuyển nhân viên** từ nơi cần bỏ sang nơi giữ lại. Sau khi mọi ca cũ đã được xử lý, hệ thống gỡ các phân công khác và nhân viên đăng nhập lại được.
- Chỉ admin quản trị đủ các cơ sở của tài khoản dùng chung mới được sửa thông tin, đổi PIN, ngừng, kích hoạt hoặc mở khóa tài khoản đó.
- Đổi PIN hoặc mật khẩu của ai thì mọi máy đang đăng nhập tài khoản đó phải đăng nhập lại. Nhân viên mất điện thoại chỉ cần đổi PIN. Chủ quán tự đổi mật khẩu của mình thì máy đang dùng vẫn giữ đăng nhập.
- Nếu bật chấm công bằng QR, nhân viên quay về chi nhánh cũ phải đăng ký và được duyệt lại thiết bị. Thiết bị bị thu hồi thủ công vẫn bị chặn.
- **Phân phối thực đơn** cập nhật bản sao tại nơi nhận. Gặp mã món địa phương trùng, hệ thống dừng để kiểm tra. Xem số quy tắc bị bỏ qua nếu khu, kênh, nhóm khách hoặc mã ưu đãi chưa tương thích. Gắn máy in cho khu bếp và kiểm tra giá trước khi bán.
- **Liên kết khách** chỉ thực hiện sau khi xác minh đúng người. Tên và số điện thoại được cập nhật chung. Hai quầy cùng đổi điểm hoặc dùng thẻ thì hệ thống xử lý lần lượt trên ví chung. Số dư từng thẻ bao gồm các lần nạp và chi ở mọi nơi đã liên kết. Lịch sử giao dịch, công nợ và nhóm khách hiển thị riêng theo chi nhánh.
- **Chuyển kho** trừ tồn tại nơi gửi. Hệ thống tính cả nguyên liệu của đơn đã thu đủ đang chờ ghi sổ trước khi kiểm tra lượng có thể chuyển. Nơi nhận mở phiếu, sửa số lượng từng dòng theo thực tế rồi xác nhận. Hệ thống cộng đúng số thực nhận và giữ chênh lệch trên phiếu. Hai bên cần bật kho, thống nhất mã hàng và đơn vị.
- Bảng tổng hợp đọc trực tiếp cơ sở dữ liệu chung, kể cả khi tắt đồng bộ. Phần **Đồng bộ nội bộ** bên dưới dùng để kiểm tra các bản ghi đã nhận ở trung tâm cho ngày bắt đầu của khoảng đã chọn.
- Nếu dùng bảng nhận riêng, bật **Đồng bộ nội bộ** ở từng chi nhánh. Chọn kỳ gửi bù tối đa 366 ngày. Sau đó máy chủ rà hai ngày bán gần nhất mỗi phút. Nếu tạm giữ gói, bỏ chọn khi muốn nhận tiếp. Mỗi lượt nhận xử lý tối đa 200 gói và bỏ trùng theo chi nhánh, loại dữ liệu và mã bản ghi. Xem số gói còn chờ trước khi đối chiếu doanh thu sau hoàn với tổng các quán.
- Bản thử dùng một cơ sở dữ liệu chung và bảng nhận riêng. Chưa hỗ trợ hai máy chủ bán độc lập khi mất đường truyền giữa hai quán. Chưa kiểm tra triển khai qua Internet.

## 21. Chạy trên VPS

Mỗi quán một VPS và một tên miền, các chi nhánh dùng chung. Bộ cài này **chưa được chạy trên VPS thật**. Cài thử và chạy đủ một ngày bán (M8A.1) trước khi chuyển hẳn.

### 21.1 Chuẩn bị

- VPS riêng cho PosCRM, hệ điều hành **Ubuntu 26.04**, nên có 2 nhân và 4 GB RAM trở lên. Không cài chung với website khác.
- Tên miền của quán, ví dụ `tenquan.vn`, có bản ghi **A** trỏ về địa chỉ VPS. Bật xác thực hai bước cho tài khoản mua VPS và tài khoản mua tên miền.
- Nơi giữ bản sao lưu ngoài VPS, ví dụ Google Drive của quán. Không dùng cùng tài khoản với VPS.
- Mạng 4G dự phòng ở từng chi nhánh. Mất internet là không gọi món và thu tiền trên phần mềm được, khi đó làm theo [mục 18](#18-dự-phòng-khi-gặp-sự-cố-trong-giờ-bán).

### 21.2 Cài mới

Chép mã nguồn lên VPS, vào thư mục đó rồi chạy, thay `tenquan.vn` bằng tên miền thật:

```bash
sudo bash scripts/vps/poscrm-vps.sh cai-dat tenquan.vn
```

Bộ cài lo MySQL, chứng chỉ HTTPS tự gia hạn, tường lửa (chỉ mở SSH, 80, 443), múi giờ và dịch vụ tự chạy. Trong lúc cài có hai việc phải làm:

1. **Đặt mật khẩu chủ quán**, ít nhất 12 ký tự, có chữ hoa, chữ thường, số và ký tự đặc biệt. Các tài khoản nhân viên mẫu bị tắt ngay lúc này.
2. **Cất mã sao lưu và mã phần mềm** hiện ở cuối ra nơi khác VPS. Mất mã sao lưu là không ai mở được bản sao lưu ngoài.

Đang cài mà đứt giữa chừng thì chạy lại đúng lệnh trên. Kiểm tra tình trạng bất cứ lúc nào:

```bash
sudo poscrm trang-thai
```

### 21.3 Duyệt máy mới

Tên miền mở được từ mọi nơi, nên máy lạ biết PIN cũng không vào được khi chưa duyệt.

1. Trên máy mới, nhập tên đăng nhập và PIN. Máy hiện **mã 6 số** và chờ.
2. Quản lý chi nhánh mở **Điều hành ca → Duyệt máy** trên màn thu ngân, hoặc chủ quán mở **Hệ thống → Hàng đợi, sao lưu → Kết nối, thiết bị**.
3. Đối chiếu mã với màn hình của người đang cầm máy. Trùng thì bấm **Duyệt**, không trùng thì bấm **Từ chối**.
4. Máy mới tự báo đã duyệt, nhập lại PIN là vào. Từ lần sau không phải duyệt nữa, kể cả khi nhân viên khác dùng máy đó.

Máy đầu tiên của quán do chủ quán đăng nhập bằng mật khẩu mạnh, không cần ai duyệt. Mất điện thoại hoặc nhân viên nghỉ việc thì bấm **Thu hồi**, máy đó bị đăng xuất ngay.

### 21.4 Sao lưu ra ngoài VPS

```bash
sudo poscrm sao-luu-ngoai
```

Lệnh hỏi nơi giữ bản sao rồi gửi thử một bản. Sau đó mỗi lần sao lưu, phần mềm mã hóa bản sao ngay trên VPS rồi mới gửi đi. Đầu trang quản lý báo đỏ khi chưa khai báo nơi giữ hoặc gửi bị lỗi, báo vàng khi quá 30 giờ chưa có bản ngoài mới.

Xem các bản đang giữ ở ngoài, chạy trong thư mục phần mềm:

```bash
pnpm restore -- --ngoai
```

### 21.5 Chuyển dữ liệu từ máy đang dùng

Làm ngoài giờ bán, khi mọi ca đã kết.

1. Trên máy cũ, dừng phần mềm, sao lưu rồi ghi lại **Mã đối chiếu**:

```bash
pnpm backup
```

```bash
pnpm doi-chieu
```

2. Chép tệp `.sql.gz` vừa tạo lên VPS rồi nạp vào, thay `<tệp>` bằng đường dẫn thật:

```bash
sudo poscrm khoi-phuc <tệp>
```

3. So **Mã đối chiếu** hiện ra với máy cũ. Giống nhau là đủ số đơn, số tiền. Khác nhau thì dừng lại, máy cũ vẫn còn nguyên dữ liệu.
4. Tài khoản đi theo dữ liệu cũ. Mật khẩu chủ quán ở máy cũ còn ngắn thì đặt lại:

```bash
sudo poscrm chu-quan
```

5. Tắt hẳn phần mềm ở máy cũ, tránh bán trên hai nơi.

Mã QR dán bàn phải in lại vì địa chỉ đã đổi sang tên miền. Muốn xem tiếp ảnh chấm công cũ thì chép giá trị `APP_SECRET` trong `.env` của máy cũ sang `/opt/poscrm/.env` rồi chạy `sudo systemctl restart poscrm`.

### 21.6 Lên bản mới, quay lại bản cũ

Chép mã nguồn bản mới lên VPS vào một thư mục riêng, vào thư mục đó rồi chạy:

```bash
sudo bash scripts/vps/poscrm-vps.sh cap-nhat
```

Lệnh đóng gói xong bản mới rồi mới dừng bản đang chạy, và luôn sao lưu trước. Bản mới không chạy được thì tự quay về bản cũ. Dùng một lúc mới thấy lỗi thì quay lại bằng tay, dữ liệu bán hàng giữ nguyên:

```bash
sudo poscrm quay-lai
```

### 21.7 VPS hỏng

1. Mua VPS mới, trỏ tên miền sang địa chỉ mới, cài như [mục 21.2](#212-cài-mới).
2. Mở `/opt/poscrm/.env`, thay `BACKUP_KEY` và `APP_SECRET` bằng hai mã đã cất.
3. Chạy `sudo poscrm sao-luu-ngoai` để nối lại nơi giữ bản sao. Lệnh liệt kê các bản đang có, nhấn **Enter** để dừng ở đó.
4. Nạp bản mới nhất trước lúc hỏng:

```bash
sudo poscrm khoi-phuc ngoai:<tên bản>
```
