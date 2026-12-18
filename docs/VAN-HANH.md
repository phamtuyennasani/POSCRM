# Hướng dẫn vận hành tại quán

**Dành cho thu ngân, phục vụ và bếp.** [In hướng dẫn ca bán hàng trên một trang A4](../output/pdf/huong-dan-ca.pdf) hoặc [mở bản HTML](HUONG-DAN-CA.html). Tờ hướng dẫn đi từ mở ca đến bàn giao, kèm cách kiểm tra khi chưa rõ đã thu tiền hay chưa.

Tài liệu cho người cài đặt và chủ quán. Viết cho máy chủ đặt tại quán, các máy khác (máy tính thu ngân, tablet) mở bằng trình duyệt qua wifi của quán. Phần mềm web không làm giao diện cho điện thoại; phục vụ dùng điện thoại sẽ có ứng dụng riêng ở Giai đoạn 7.

## 1. Máy chủ

- Một máy tính để bàn hoặc mini PC luôn bật trong giờ bán, cắm dây mạng vào bộ phát wifi (không dùng wifi cho máy chủ).
- Cài Node.js 26, pnpm 11, MySQL 8.4 theo [README.md](../README.md). Cho MySQL tự chạy khi bật máy (macOS: `brew services start mysql`; Windows: bộ cài MySQL đã tạo dịch vụ; Linux: `sudo systemctl enable mysql`).
- Tạo người dùng MySQL `poscrm` có quyền trên hai cơ sở dữ liệu: `poscrm` (dữ liệu chính) và `poscrm_thu` (để thử khôi phục). Đăng nhập MySQL bằng tài khoản root rồi chạy, thay `<mật khẩu>`:

```sql
CREATE USER 'poscrm'@'127.0.0.1' IDENTIFIED BY '<mật khẩu>';
GRANT ALL PRIVILEGES ON `poscrm`.* TO 'poscrm'@'127.0.0.1';
GRANT ALL PRIVILEGES ON `poscrm_thu`.* TO 'poscrm'@'127.0.0.1';
```

- Trong `.env`: `DATABASE_URL` trỏ tới `poscrm`, `BACKUP_DIR` là thư mục sao lưu trên máy chủ (đường dẫn đầy đủ).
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
4. Trong phần mềm vào **Hệ thống → Hàng đợi, sao lưu → Kết nối, thiết bị**, bấm **Dùng … cho các thiết bị** ở đúng địa chỉ này. Từ đó nếu máy chủ bị đổi địa chỉ, đầu trang quản lý báo để đặt lại trên bộ phát wifi.

Nếu bộ phát không có mục này, đặt địa chỉ tĩnh ngay trên máy chủ, chọn số nằm ngoài dải địa chỉ bộ phát tự cấp.

## 3. Mở phần mềm từ máy khác

1. Máy tính thu ngân, tablet kết nối cùng wifi của quán.
2. Mở trình duyệt (Chrome hoặc Safari), gõ `http://<địa chỉ máy chủ>:3000`, ví dụ `http://192.168.1.10:3000`. Tablet có thể quét mã QR ở **Hệ thống → Hàng đợi, sao lưu → Kết nối, thiết bị**.
3. Lần đầu trên mỗi máy: bấm **Đặt tên thiết bị** ở màn đăng nhập (ví dụ "Quầy thu ngân", "Tablet tầng 2"). Tên này hiện trong nhật ký thao tác.
4. Thêm biểu tượng PosCRM để mở nhanh, không phải gõ lại địa chỉ (cách làm cho từng loại máy có ở trang Kết nối, thiết bị):
   - iPad: Safari → Chia sẻ → "Thêm vào MH chính".
   - Tablet Android: Chrome → menu ⋮ → "Thêm vào màn hình chính".
   - Máy tính: Chrome → menu ⋮ → "Truyền, lưu và chia sẻ" → "Tạo lối tắt…" → chọn "Mở dưới dạng cửa sổ"; Edge → menu … → "Ứng dụng" → "Cài đặt trang này dưới dạng ứng dụng".

Không mở được thì kiểm tra lần lượt:

- Máy đó có đúng wifi của quán không (không phải wifi khách hoặc 4G).
- Mở `http://<địa chỉ máy chủ>:3000/api/health` trên chính máy chủ: thấy `"status":"ok"` là phần mềm đang chạy.
- Tường lửa của máy chủ đã cho phép cổng 3000 trong mạng nội bộ chưa.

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

- Mỗi tháng nên mang một bản ra khỏi quán (USB khác, Google Drive) phòng cháy, mất trộm.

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

5. Chạy lại dịch vụ, đăng nhập, xem đơn và báo cáo ngày gần nhất có đủ không.

Lệnh khôi phục tự làm các việc an toàn: kiểm tra file trọn vẹn (file bị cắt giữa chừng bị từ chối, dữ liệu đang có không bị đụng); tạo cơ sở dữ liệu nếu máy mới chưa có; ghi đè cơ sở dữ liệu chính thì sao lưu dữ liệu đang có trước thành file `..._truoc-khoi-phuc.sql.gz`; khôi phục xong in số đơn, số ca, giờ đơn mới nhất để đối chiếu. Thiếu `--yes` thì lệnh từ chối chạy, để tránh gõ nhầm.

Phải thử khôi phục thật sang một máy khác ít nhất một lần trước khi dùng chính thức.

## 7. Máy in

- Máy in nhiệt nối mạng (cổng 9100) nên đặt địa chỉ cố định giống máy chủ (mục 2).
- Khai báo ở **Quản lý → Quán → Khu chế biến, máy in**, bấm **In thử** để kiểm tra dấu tiếng Việt và khổ giấy.
- Máy in mất kết nối: phiếu nằm chờ trong hàng đợi và tự in lại khi máy in có mạng, không in trùng. Khu chế biến có máy in dự phòng thì từ lần thử thứ hai phiếu chuyển sang máy dự phòng.
- Chưa có máy in thật: máy in có địa chỉ `file` sẽ in ra file ảnh trong thư mục `PRINT_DRY_RUN_DIR` để xem thử.

## 8. Mất internet

Phần mềm chạy trong mạng wifi của quán nên mất internet vẫn bán, in, thu tiền mặt bình thường. Các việc cần internet (hóa đơn điện tử, kiểm tra chuyển khoản) nằm chờ trong hàng đợi và tự gửi khi có mạng lại.

## 9. Hóa đơn điện tử

Bật ở **Quản lý → Bán hàng → Hóa đơn điện tử → Cài đặt** (người có quyền hệ thống). Trước khi bật cần khai báo tên, địa chỉ, mã số thuế của quán ở **Cài đặt chung**.

- Nhà cung cấp "Thử nghiệm" chỉ để tập: hóa đơn không gửi cơ quan thuế. Có chế độ giả lập mất mạng và lỗi dữ liệu để tập xử lý. Khi có tài khoản thật, nhà cung cấp thật được thêm vào danh sách này.
- Đang tắt: hóa đơn của đơn đã thu vẫn lưu ở trạng thái "chờ gửi". Bật lên thì phần mềm gửi ngay mọi hóa đơn đang chờ.
- Mất internet: hóa đơn giữ "chờ gửi", tự gửi lại trong 7 ngày; có mạng lại thì gửi ngay. Trang Hóa đơn điện tử có "Nhật ký mất kết nối" ghi giờ bắt đầu, giờ có lại, số lần gửi lỗi, dùng làm chứng cứ khi gửi trễ.
- Lỗi dữ liệu (ví dụ mã số thuế người mua sai): hóa đơn dừng ở "Lỗi dữ liệu" và báo ở đầu trang quản lý. Bấm vào hóa đơn, sửa thông tin (nút "Tra cứu" điền tên, địa chỉ theo mã số thuế), bấm "Phát hành lại". Nhiều hóa đơn cùng lỗi (ví dụ quên mã số thuế của quán) thì sửa nguyên nhân rồi chọn nhiều dòng, bấm "Phát hành lại" một lần.
- Hạn gửi theo cài đặt ("trong ngày lập" hoặc "ngày làm việc tiếp theo"); sắp quá hạn báo vàng, quá hạn báo đỏ ở đầu trang quản lý.
- Sai sót sau khi phát hành: "Điều chỉnh" (sửa thông tin người mua), "Thay thế" (lập hóa đơn mới thay hóa đơn sai), "Hủy" (chỉ khi nhà cung cấp cho phép). Cần quyền hoàn tiền và ghi lý do; vai trò "cần PIN quản lý" thì nhập PIN.

## 10. Hoàn tiền

Khách trả lại món sau khi đã thanh toán: vào **Quản lý → Bán hàng → Hóa đơn và ca**, bấm vào hóa đơn, bấm **Hoàn tiền**.

- Chọn món, số lượng (món theo cân nhập số kg), khoản thu khác, hoặc bấm "Hoàn toàn bộ phần còn lại". Số tiền do phần mềm tính theo tiền khách thực trả của từng món (đã trừ giảm giá), không gõ tay.
- Chọn hình thức hoàn (mặc định hình thức khách đã trả), chọn hoặc ghi lý do. Thu ngân cần quản lý nhập PIN (khi vai trò thu ngân được đặt "cần PIN quản lý" cho quyền hoàn tiền).
- Phải có ca đang mở. Tiền mặt: phần mềm in phiếu hoàn, mở két, tiền mặt lý thuyết của ca giảm đúng số hoàn. Chuyển khoản, thẻ: quán tự chuyển trả hoặc hoàn trên máy POS, phần mềm chỉ ghi nhận.
- Hóa đơn gốc giữ nguyên. Báo cáo ngày, ca lập phiếu có thêm "Hoàn tiền" và "Doanh thu thuần".
- Phiếu hoàn không hủy được. Lập nhầm thì lập phiếu thu trong ca để cân két, ghi rõ lý do.
- Hóa đơn điện tử: phần mềm tự gửi hóa đơn điều chỉnh giảm (hoặc hủy, khi hoàn toàn bộ ngay lần đầu). Hóa đơn gốc chưa phát hành thì gửi sau khi phát hành xong. Theo dõi ở cột "Hóa đơn điện tử" của trang **Phiếu hoàn tiền**.
- Danh sách, in lại phiếu, xuất Excel ở **Quản lý → Bán hàng → Phiếu hoàn tiền**.

## 11. Màn hình bếp

Tablet ngang, tivi hoặc máy tính đặt ở bếp mở địa chỉ máy chủ, đăng nhập bằng người dùng vai trò **Bếp** (chủ quán, quản lý mở từ nút **Mở màn bếp** ở trang Quản lý). Màn bếp không tự khóa.

- Lần đầu trên mỗi thiết bị: bấm biểu tượng bánh răng, đặt tên màn, chọn khu chế biến màn này hiện (ví dụ chỉ "Bếp nóng"), cỡ chữ, hai ngưỡng đồng hồ, kiểu chuông, rồi **Lưu cài đặt**. Cài đặt lưu trên chính thiết bị đó.
- Mỗi lần mở màn bếp phải chạm vào màn một lần (hoặc bấm **Bật chuông**) thì chuông mới kêu: trình duyệt chặn âm thanh tự phát.
- Giữ màn hình sáng chỉ chạy khi trình duyệt hỗ trợ; tablet nên tắt chế độ tự khóa màn hình trong cài đặt máy.
- Bấm ô vuông bên trái món: chờ → đang làm → xong. Món nhiều phần bấm **Xong 1 suất**. Bấm nhầm thì bấm lại món đã xong. Món theo cân phải nhập số cân trước khi báo xong.
- Cột **Chờ mang ra**: phục vụ mang món ra thì bấm **Đã mang ra**. Thu ngân thấy trạng thái từng món ngay trên đơn.
- **Báo hết món**: chọn món, chọn tự mở lại đầu ngày mới hoặc giữ tới khi mở lại. Thu ngân không gọi thêm được món đó tới khi mở lại.
- **Ẩn món khỏi màn bếp** (bia lon, nước suối...): ở trang cài đặt màn bếp, cần quản lý nhập PIN; áp dụng cho mọi màn bếp.
- Mất wifi: màn bếp báo "Mất kết nối máy chủ quán" và tự nối lại; phiếu bếp in vẫn chạy ở máy in của từng khu.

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

Mở két khi không thu tiền, ví dụ đổi tiền lẻ: trên màn thu ngân bấm tên ca → **Mở két**, chọn lý do, quản lý nhập PIN. Lấy tiền ra hoặc bỏ tiền vào thì lập **Phiếu thu, phiếu chi** để tiền mặt lý thuyết vẫn đúng.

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

### Tính tiền

- **Khuyến mại** cho phép tạo hoặc sao chép chương trình. Với mã, nhập từng dòng, tạo theo mẫu có ký tự X hoặc nhập tệp Excel có tiêu đề và mã ở cột A. Ở màn thanh toán chọn **Khuyến mại, mã giảm giá** để nhập mã, đổi món được giảm hoặc bỏ ưu đãi. Nếu món tặng chưa có, chọn món rồi bấm **Thêm phần còn thiếu vào đơn**. Kiểm tra món khách thực sự gọi trước khi gửi bếp.
- Chốt mã, lượt và ngân sách khi bắt đầu thu tiền. Hủy hết các khoản đã thu trên đơn mở để đổi ưu đãi. Khi tách hoặc ghép, đối chiếu lại từng đơn. Khi hoàn món, phần mềm lấy tiền thực trả theo món. Bấm tên chương trình để xem các hóa đơn đã dùng, tiền giảm và doanh thu sau hoàn.
- Với khách đã gắn, chọn **Điểm, thẻ trả trước, ghi nợ**. Hệ thống kiểm tra số dư và hạn mức ngay khi thu. Mặc định đơn giảm giá vẫn tích điểm, đơn trả bằng điểm không tích thêm. Tiền trả bằng điểm và ghi nợ không vào số tiền tích điểm. Hoàn tiền sẽ tính lại điểm đã cộng theo tỷ lệ lúc bán.
- Trên đơn đang mở, hủy khoản thu bằng điểm, thẻ hoặc ghi nợ sẽ ghi bút toán ngược vào sổ tương ứng. Với đơn đã hoàn tất, **Hoàn tiền** dùng hình thức chi trả trên phiếu hoàn. Phần mềm tính lại điểm đã tích, không tự nạp lại thẻ, trả lại điểm đã đổi hoặc xóa nợ. Kiểm tra sổ khách và cách trả tiền trước khi xác nhận để tránh hoàn hai lần.
- Tại **Phòng bàn → Thu nợ, thẻ trả trước**, chọn khách và nghiệp vụ để bán thẻ, nạp thẻ hoặc thu nợ bằng tiền mặt. Mỗi lần lập một phiếu thu. Đối chiếu phiếu và sổ của khách. Bán và nạp thẻ là tiền nhận trước. Doanh thu bán hàng chỉ ghi nhận khi hoàn tất đơn dùng thẻ.

### Từ đặt bàn đến thanh toán

1. Mở **Đặt bàn → + Phiếu đặt**. Tìm khách hoặc thêm nhanh, chọn giờ, thời lượng, số người, món trước và tiền cọc. Bỏ trống bàn để vào **Chờ xếp bàn**. Lịch có chế độ ngày, tuần và danh sách. Kéo phiếu để xếp bàn hoặc bấm **Đổi giờ, đổi bàn**.
2. Chỉ chọn chuyển khoản sau khi đối chiếu giao dịch ngân hàng. Cọc bổ sung dùng cùng hình thức với lần đầu. Có thể in phiếu qua trình duyệt. Sơ đồ thu ngân nhắc trong 30 phút trước giờ đến và khi quá giờ.
3. Bấm **Nhận bàn**. Đơn mở với khách và các món ở trạng thái nháp. Nếu món hết hoặc cần chọn cỡ, sau khi nhận bàn báo lỗi, chọn **Nhận bàn và chọn lại món tại quầy**. Đọc danh sách trong ghi chú, nhập lại món và kiểm tra với khách trước khi gửi bếp.
4. Kiểm tra ưu đãi trước khi bấm **Trừ tiền cọc**. Tạm tính và mã QR đã trừ cọc đang giữ. Ví dụ đơn 25.000đ được giảm 2.500đ và đã cọc 10.000đ thì chỉ thu thêm **12.500đ**. Nếu cọc lớn hơn tiền đơn, hoàn phần dư. Chuyển khoản hoàn tiền do nhân viên thực hiện ngoài ứng dụng.
5. Nếu nhận nhầm, hủy đơn chưa thu tiền để trả phiếu về lịch cùng tiền cọc. Khi hủy phiếu, nhập lý do và phần giữ lại. Phần còn lại trả khách. Kiểm tra phiếu thu chi tiền mặt trong ca và phần cọc giữ lại ở báo cáo khách hàng.
