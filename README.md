# PosCRM

Phần mềm bán hàng cho nhà hàng: thu ngân, bếp, quản lý, chạy trên một máy chủ đặt tại quán, các máy tính và tablet khác mở bằng trình duyệt qua wifi của quán (không làm giao diện cho điện thoại; phục vụ có ứng dụng Flutter riêng ở Giai đoạn 7). Từ 22/12/2026 chuyển hướng sang mỗi quán một VPS riêng, xem [Giai đoạn 8](docs/plans/GD8-vps-tram-in.md); chưa đưa bản hiện tại lên internet trước khi xong chặng 8A.

- Kế hoạch và nghiệp vụ: [docs/KE-HOACH.md](docs/KE-HOACH.md)
- Việc cần làm theo từng giai đoạn và tiến độ: [docs/plans/README.md](docs/plans/README.md)
- Hướng dẫn vận hành tại quán (máy chủ, địa chỉ cố định, sao lưu, khôi phục): [docs/VAN-HANH.md](docs/VAN-HANH.md)
- Cài trên VPS bằng tên miền riêng của quán: [docs/VAN-HANH.md, mục 21](docs/VAN-HANH.md#21-chạy-trên-vps)

## Cần cài trước

| Phần mềm | Phiên bản |
|---|---|
| Node.js | 26 |
| pnpm | 11 |
| MySQL | 8.4 (có sẵn lệnh `mysqldump` và `mysql` để sao lưu, khôi phục) |

## Chạy lần đầu trên máy lập trình

1. Tạo người dùng MySQL riêng cho PosCRM và ba cơ sở dữ liệu `poscrm_dev`, `poscrm_test`, `poscrm_shadow` (không dùng tài khoản root).
2. Sao chép `.env.example` thành `.env`. Điền tên cơ sở dữ liệu, tài khoản, mật khẩu và cổng MySQL của máy. Mẫu bên dưới dùng cổng mặc định của MySQL.

   ```dotenv
   DB_CONNECTION=mysql
   DB_HOST=localhost
   DB_PORT=3306
   DB_DATABASE=poscrm_dev
   DB_USERNAME=poscrm
   DB_PASSWORD=
   ```

   - Nhập mật khẩu vào `DB_PASSWORD` mà không cần mã hóa URL. Dùng dấu nháy đôi khi có khoảng trắng hoặc `#`. Trong tệp `.env`, viết `\$` cho dấu `$`. Có thể để trống khi tài khoản không có mật khẩu.
   - Đặt `DB_TEST_DATABASE=poscrm_test` và `DB_SHADOW_DATABASE=poscrm_shadow` trên máy phát triển. Cả hai dùng chung máy chủ và tài khoản với dữ liệu chính.
   - Đặt `APP_SECRET` bằng chuỗi bí mật riêng (tạo bằng `openssl rand -hex 32`). Nếu máy chủ chưa có `mysql` và `mysqldump` trong `PATH`, đặt `MYSQL_BIN_DIR` trỏ tới thư mục chứa cả hai chương trình.
   - Khi chuyển cấu hình cũ, bỏ các dòng `DATABASE_URL`, `TEST_DATABASE_URL` và `SHADOW_DATABASE_URL` sau khi điền các trường mới. Nếu có, URL cũ vẫn được ưu tiên để các bản triển khai trước tiếp tục chạy. Khởi động lại ứng dụng sau khi sửa `.env`.
3. Cài thư viện, tạo bảng, nạp dữ liệu mẫu:

```bash
pnpm install
```

```bash
pnpm db:deploy
```

```bash
pnpm db:seed
```

4. Chạy:

```bash
pnpm dev
```

Mở `http://localhost:3000`. Máy khác trong cùng wifi mở `http://<địa chỉ IP máy này>:3000`.

Tài khoản mẫu (chỉ để thử trên máy lập trình) ghi ở đầu file [prisma/seed.ts](prisma/seed.ts). Đổi hết PIN và mật khẩu trước khi dùng thật.

## Kiểm thử trên dữ liệu riêng

- `pnpm test` xóa dữ liệu trong `poscrm_test`. Bài khôi phục tạo lại `poscrm_shadow` trên cùng máy chủ. Chỉ dùng hai cơ sở dữ liệu dành riêng cho kiểm thử.
- Trước khi chạy `pnpm test:e2e`, đặt `DB_DATABASE` trên máy chủ thử thành tên cơ sở dữ liệu riêng (ví dụ `poscrm_review`) đã chạy `pnpm db:deploy`, rồi chạy `pnpm db:seed -- --demo` để có thực đơn và bàn mẫu. Không cần tạo giao dịch trước.
- Playwright dùng máy chủ tại `E2E_BASE_URL` (mặc định `http://localhost:3000`) và ghi giao dịch vào đó. Chỉ chạy với dữ liệu mẫu, máy in thử và nhà cung cấp hóa đơn điện tử tắt hoặc giả lập.
- [ten-mien.spec.ts](tests/e2e/ten-mien.spec.ts) thử đường vào bằng tên miền. Bài này tự bỏ qua nếu máy chủ thử và lệnh chạy bài không cùng đặt `POS_STAFF_HOST=quan.localhost` và `POS_EDGE_SECRET` (ít nhất 32 ký tự).

## Lệnh thường dùng

| Lệnh | Việc |
|---|---|
| `pnpm dev` | Chạy để lập trình, tự tải lại khi sửa code |
| `pnpm build` rồi `pnpm start` | Chạy bản chính thức tại quán (cổng 3000, mở cho cả mạng wifi) |
| `pnpm lint` | Kiểm tra quy tắc code |
| `pnpm typecheck` | Kiểm tra kiểu |
| `pnpm test` | Kiểm thử tự động với cơ sở dữ liệu riêng |
| `pnpm test:e2e` | Kiểm thử trên Chrome với dữ liệu mẫu, tự chạy `pnpm dev` nếu cần |
| `pnpm db:generate` | Tạo lại Prisma Client sau khi cập nhật schema |
| `pnpm db:migrate` | Tạo migration mới khi đổi `prisma/schema.prisma` |
| `pnpm db:deploy` | Áp migration lên cơ sở dữ liệu |
| `pnpm backup` | Sao lưu cơ sở dữ liệu ra file nén trong `BACKUP_DIR` |
| `pnpm restore -- <file> --db <tên> --yes` | Khôi phục từ file sao lưu (ghi đè toàn bộ) |
| `pnpm restore -- --ngoai` | Xem các bản sao lưu đang giữ ngoài VPS |
| `pnpm doi-chieu` | In số đơn, số tiền và mã đối chiếu để so hai máy khi chuyển dữ liệu |
| `pnpm tram-in:dong-goi` | Đóng gói và ký bộ cài [Trạm in Windows](apps/tram-in/README.md), cần Rust 1.99 |
| `pnpm tram-in:dong-goi-mac` | Đóng gói và ký bộ cài Trạm in cho Mac chip Apple, chạy trên máy Mac |
| `pnpm tram-in:test` | Kiểm thử Trạm in |
| `sudo bash scripts/vps/poscrm-vps.sh cai-dat <tên miền>` | Cài mới trên VPS Ubuntu 26.04 |
| `bash scripts/tien-do.sh` | Đếm tiến độ từ các ô đánh dấu trong kế hoạch |

## Cấu trúc thư mục

| Thư mục | Chứa gì |
|---|---|
| `src/app` | Màn hình (`dang-nhap`, `thu-ngan`, `bep`, `quan-ly`) và API (`src/app/api`) |
| `src/modules/<nghiệp vụ>` | Quy tắc nghiệp vụ: đăng nhập, quyền, nhật ký, cài đặt, hàng đợi, in, hóa đơn điện tử... |
| `src/server` | Kiểm tra phiên, quyền, duyệt bằng PIN quản lý; khung API trả lỗi dạng JSON |
| `src/lib` | Dùng chung: tiền (số nguyên đồng), số lượng, mã ULID, ngày bán hàng, định dạng kiểu Việt Nam |
| `src/components` | Thành phần giao diện dùng chung theo bộ thiết kế Figma |
| `prisma` | Cấu trúc cơ sở dữ liệu, migration, dữ liệu mẫu |
| `tests/unit`, `tests/db`, `tests/e2e` | Kiểm thử đơn vị, kiểm thử có cơ sở dữ liệu, kiểm thử luồng |
| `scripts` | Sao lưu, khôi phục, cài trên VPS, đếm tiến độ |

## Quy ước quan trọng

- Tiền lưu số nguyên đồng; số lượng lưu 3 chữ số thập phân. Không dùng số thực cho tiền.
- Mọi thao tác kiểm tra quyền ở máy chủ, giao diện chỉ ẩn nút cho gọn.
- Mọi API trả JSON; lỗi có dạng `{ "error": { "code", "message", "details" } }`. Phiên dùng được qua cookie (trình duyệt) hoặc `Authorization: Bearer` (ứng dụng phục vụ Flutter ở Giai đoạn 7).
- In, hóa đơn điện tử, sao lưu chạy qua hàng đợi trong máy chủ, tự thử lại, không làm chậm thu ngân.
