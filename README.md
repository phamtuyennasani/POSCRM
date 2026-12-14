# PosCRM

Phần mềm bán hàng cho nhà hàng: thu ngân, bếp, quản lý, chạy trên một máy chủ đặt tại quán, các máy tính và tablet khác mở bằng trình duyệt qua wifi của quán (không làm giao diện cho điện thoại; phục vụ có ứng dụng Flutter riêng ở Giai đoạn 7).

- Kế hoạch và nghiệp vụ: [docs/KE-HOACH.md](docs/KE-HOACH.md)
- Việc cần làm theo từng giai đoạn và tiến độ: [docs/plans/README.md](docs/plans/README.md)
- Hướng dẫn vận hành tại quán (máy chủ, địa chỉ cố định, sao lưu, khôi phục): [docs/VAN-HANH.md](docs/VAN-HANH.md)

## Cần cài trước

| Phần mềm | Phiên bản |
|---|---|
| Node.js | 26 |
| pnpm | 11 |
| MySQL | 8.4 (có sẵn lệnh `mysqldump` và `mysql` để sao lưu, khôi phục) |

## Chạy lần đầu trên máy lập trình

1. Tạo người dùng MySQL riêng cho PosCRM và ba cơ sở dữ liệu `poscrm_dev`, `poscrm_test`, `poscrm_shadow` (không dùng tài khoản root).
2. Sao chép `.env.example` thành `.env`, điền chuỗi kết nối và `APP_SECRET` (tạo bằng `openssl rand -hex 32`).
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

## Lệnh thường dùng

| Lệnh | Việc |
|---|---|
| `pnpm dev` | Chạy để lập trình, tự tải lại khi sửa code |
| `pnpm build` rồi `pnpm start` | Chạy bản chính thức tại quán (cổng 3000, mở cho cả mạng wifi) |
| `pnpm lint` | Kiểm tra quy tắc code |
| `pnpm typecheck` | Kiểm tra kiểu |
| `pnpm test` | Kiểm thử tự động (dùng `poscrm_test`, bị xóa sạch mỗi lần chạy) |
| `pnpm test:e2e` | Kiểm thử luồng trên trình duyệt (cần `pnpm dev` đang chạy, dùng dữ liệu mẫu) |
| `pnpm db:migrate` | Tạo migration mới khi đổi `prisma/schema.prisma` |
| `pnpm db:deploy` | Áp migration lên cơ sở dữ liệu |
| `pnpm backup` | Sao lưu cơ sở dữ liệu ra file nén trong `BACKUP_DIR` |
| `pnpm restore -- <file> --db <tên> --yes` | Khôi phục từ file sao lưu (ghi đè toàn bộ) |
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
| `scripts` | Sao lưu, khôi phục, đếm tiến độ |

## Quy ước quan trọng

- Tiền lưu số nguyên đồng; số lượng lưu 3 chữ số thập phân. Không dùng số thực cho tiền.
- Mọi thao tác kiểm tra quyền ở máy chủ, giao diện chỉ ẩn nút cho gọn.
- Mọi API trả JSON; lỗi có dạng `{ "error": { "code", "message", "details" } }`. Phiên dùng được qua cookie (trình duyệt) hoặc `Authorization: Bearer` (ứng dụng phục vụ Flutter ở Giai đoạn 7).
- In, hóa đơn điện tử, sao lưu chạy qua hàng đợi trong máy chủ, tự thử lại, không làm chậm thu ngân.
