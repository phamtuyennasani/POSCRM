# Hướng dẫn vận hành tại quán

Tài liệu cho người cài đặt và chủ quán. Viết cho máy chủ đặt tại quán, các máy khác (máy tính thu ngân, tablet) mở bằng trình duyệt qua wifi của quán. Phần mềm web không làm giao diện cho điện thoại; phục vụ dùng điện thoại sẽ có ứng dụng riêng ở Giai đoạn 7.

## 1. Máy chủ

- Một máy tính để bàn hoặc mini PC luôn bật trong giờ bán, cắm dây mạng vào bộ phát wifi (không dùng wifi cho máy chủ).
- Cài Node.js 26, pnpm 11, MySQL 8.4 theo [README.md](../README.md).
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

```bash
pnpm start
```

- Cho phần mềm tự chạy khi bật máy: dùng trình quản lý dịch vụ của hệ điều hành (Windows: Task Scheduler hoặc NSSM; macOS: launchd; Linux: systemd) chạy lệnh `pnpm start` trong thư mục PosCRM. Việc này làm cùng bạn ở buổi cài đặt tại quán.
- Tắt chế độ ngủ của máy chủ.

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
4. Trên tablet, thêm vào màn hình chính để mở nhanh: Chrome chọn "Thêm vào màn hình chính"; Safari trên iPad chọn Chia sẻ → "Thêm vào MH chính".

Không mở được thì kiểm tra lần lượt:

- Máy đó có đúng wifi của quán không (không phải wifi khách hoặc 4G).
- Mở `http://<địa chỉ máy chủ>:3000/api/health` trên chính máy chủ: thấy `"status":"ok"` là phần mềm đang chạy.
- Tường lửa của máy chủ đã cho phép cổng 3000 trong mạng nội bộ chưa.

## 4. Kiểm tra sức khỏe

Địa chỉ `http://<địa chỉ máy chủ>:3000/api/health` trả về tình trạng máy chủ, cơ sở dữ liệu và hàng đợi (số việc đang chờ, đang thử lại, bị lỗi). Không cần đăng nhập, không lộ dữ liệu bán hàng.

Trong phần mềm: **Quản lý → Hệ thống → Hàng đợi, sao lưu** xem việc in, hóa đơn điện tử, sao lưu; việc bị lỗi bấm **Chạy lại** sau khi đã sửa nguyên nhân.

## 5. Sao lưu

- Phần mềm tự sao lưu mỗi ngày bán hàng một lần, ngay sau giờ cắt ngày (mặc định 04:00) nếu máy chủ đang bật; nếu máy tắt qua đêm thì sao lưu ngay khi bật lại.
- File lưu ở thư mục `BACKUP_DIR` trong `.env`, giữ 30 bản gần nhất. Nên để thư mục này trên ổ cứng ngoài hoặc ổ khác với ổ chứa MySQL.
- Sao lưu thủ công: trong phần mềm bấm **Sao lưu ngay**, hoặc trên máy chủ chạy:

```bash
pnpm backup
```

- Mỗi tuần nên chép một bản sao lưu ra chỗ khác (USB, Google Drive).

## 6. Khôi phục

Khôi phục **ghi đè toàn bộ** dữ liệu của cơ sở dữ liệu đích. Chỉ làm khi máy chủ hỏng hoặc dữ liệu bị mất, và báo cho mọi người ngừng bán trong lúc khôi phục.

1. Dừng phần mềm (`pnpm start` đang chạy).
2. Chọn file sao lưu mới nhất còn tốt trong `BACKUP_DIR` (tên file có ngày giờ).
3. Nên thử khôi phục vào một cơ sở dữ liệu trống trước để kiểm tra, ví dụ `poscrm_thu`:

```bash
pnpm restore -- backups/<tên file>.sql.gz --db poscrm_thu --yes
```

4. Khôi phục thật vào cơ sở dữ liệu chính (tên trong `DATABASE_URL` của `.env`):

```bash
pnpm restore -- backups/<tên file>.sql.gz --db <tên cơ sở dữ liệu chính> --yes
```

5. Chạy lại phần mềm, đăng nhập, xem đơn và báo cáo ngày gần nhất có đủ không.

Thiếu `--yes` thì lệnh từ chối chạy, để tránh gõ nhầm.

## 7. Máy in

- Máy in nhiệt nối mạng (cổng 9100) nên đặt địa chỉ cố định giống máy chủ (mục 2).
- Khai báo ở **Quản lý → Quán → Khu chế biến, máy in**, bấm **In thử** để kiểm tra dấu tiếng Việt và khổ giấy.
- Máy in mất kết nối: phiếu nằm chờ trong hàng đợi và tự in lại khi máy in có mạng, không in trùng. Khu chế biến có máy in dự phòng thì từ lần thử thứ hai phiếu chuyển sang máy dự phòng.
- Chưa có máy in thật: máy in có địa chỉ `file` sẽ in ra file ảnh trong thư mục `PRINT_DRY_RUN_DIR` để xem thử.

## 8. Mất internet

Phần mềm chạy trong mạng wifi của quán nên mất internet vẫn bán, in, thu tiền mặt bình thường. Các việc cần internet (hóa đơn điện tử, kiểm tra chuyển khoản) nằm chờ trong hàng đợi và tự gửi khi có mạng lại.
