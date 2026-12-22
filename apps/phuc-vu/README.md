# PosCRM Phục vụ

Ứng dụng Flutter cho nhân viên phục vụ dùng điện thoại hoặc máy tính bảng, qua wifi của quán hay 4G đều được. Bản 0.3.0 dùng chung đơn, chi nhánh, thực đơn, bảng giá, bếp và máy in với POS. Nhân viên đăng nhập bằng tài khoản **Phục vụ**. Việc thu tiền thực hiện tại quầy.

## Bắt đầu với mã nguồn

Dùng [Flutter 3.50.3 stable](https://docs.flutter.dev/release/release-notes) kèm Dart 3.14.3 theo [tệp phiên bản](.fvmrc). Có thể dùng FVM hoặc chọn trực tiếp SDK trong IDE. Thư mục chạy lệnh là `apps/phuc-vu`. Nếu dùng FVM, chạy `fvm install` rồi thay `flutter` và `dart` trong các lệnh sau bằng `fvm flutter` và `fvm dart`.

```sh
flutter --version
flutter pub get --enforce-lockfile
dart format --output=none --set-exit-if-changed lib test tool
flutter analyze --no-pub
flutter test --no-pub --concurrency=1
```

Bộ kiểm thử dùng Dart và Flutter Test. Có thể chạy trên máy không có trình giả lập, máy chủ POS hoặc MySQL. Lần cài đầu cần tải SDK và các thư viện. Lưu cùng mã nguồn cả `pubspec.yaml`, `pubspec.lock`, `.fvmrc` và thư mục Android, iOS. Dữ liệu máy phát triển như `local.properties`, khóa ký ứng dụng, tài khoản và PIN nằm ngoài mã nguồn.

### Android

APK thử dành cho Android ARM64 từ API 24. Dùng Java 21, Android SDK 36 và NDK 28.2.13676358. Gradle Wrapper 9.5.0 được kiểm tra bằng SHA-256. Android Gradle Plugin 9.3.1 và Kotlin 2.4.20 cấu hình tại [settings.gradle.kts](android/settings.gradle.kts). Trên Windows, Kotlin tắt biên dịch tăng dần để hỗ trợ trường hợp thư viện Pub và dự án ở hai ổ khác nhau.

```sh
flutter build apk --debug --no-pub --target-platform android-arm64
```

APK thử nằm tại `build/app/outputs/flutter-apk/app-debug.apk`. Muốn dựng cho nhiều kiến trúc, bỏ tham số `--target-platform android-arm64`. Bản debug dùng cho thử nội bộ. Khi phát hành, bên sở hữu ứng dụng cấu hình khóa ký riêng cho `release` trong [build.gradle.kts](android/app/build.gradle.kts). Mã gói Android là `vn.poscrm.phuc_vu`.

### iOS

Dùng macOS và Xcode. Mở `ios/Runner.xcworkspace`, chọn đội ký cho Runner và kiểm tra Keychain Sharing, quyền mạng cục bộ cùng định danh `vn.poscrm.phucVu`. Dự án yêu cầu iOS 15 trở lên do phiên bản image_picker_ios đang khóa trong pubspec.lock. Chạy `flutter build ios --debug --no-codesign` để kiểm tra biên dịch trên máy Mac. Chạy thiết bị thật cần ký bằng tài khoản phát triển.

## Kết nối với quán

Nhân viên chỉ nhập **tên đăng nhập và PIN**. Tài khoản thuộc chi nhánh nào thì vào chi nhánh đó. Ứng dụng không có ô nhập địa chỉ máy chủ.

1. **Địa chỉ quán gắn sẵn lúc đóng gói.** Mỗi quán một bản cài với tên miền của quán đó. Bản phát hành thiếu `POS_URL` thì màn đăng nhập báo chưa gắn máy chủ của quán.

   ```sh
   flutter build apk --release --dart-define=POS_URL=https://tenquan.vn
   ```

   ```sh
   flutter build ipa --release --dart-define=POS_URL=https://tenquan.vn
   ```

2. **Khi lập trình**, bản debug mặc định dùng `http://10.0.2.2:3000`, là máy chủ trên chính máy tính nhìn từ máy ảo Android. Trình giả lập iPhone cần `flutter run --dart-define=POS_URL=http://127.0.0.1:3000`. Điện thoại thật trong mạng nội bộ cần `POS_URL=http://<địa chỉ máy tính>:3000`. HTTP chỉ được chấp nhận với địa chỉ nội bộ, xem [serverAddress](lib/core/session.dart).
3. **Máy mới phải được duyệt một lần** khi quán chạy trên VPS. Ứng dụng hiện mã 6 số và chờ. Quản lý mở **Điều hành ca → Duyệt máy** trên màn thu ngân, đối chiếu mã rồi bấm **Duyệt**. Ứng dụng tự mở lại ô PIN.
4. **Mất kết nối** thì màn đăng nhập báo "Chưa kết nối được máy chủ quán" kèm nút **Thử lại**. Phiên và địa chỉ lưu từ bản cũ trỏ tới máy chủ khác sẽ tự bị bỏ.

## Quy trình phục vụ

- **Phòng bàn** hỗ trợ tìm không dấu, lọc khu vực, bàn trống, bàn có khách và bàn của tôi. Máy có chiều rộng từ 820 điểm ảnh logic sẽ hiện phòng bàn và đơn cạnh nhau. Điện thoại dùng nút quay lại để trở về danh sách.
- **Gọi món** cho phép chạm để thêm nhanh, chọn cỡ, topping, combo, khối lượng ước tính, ghi chú, ưu tiên hoặc mang đi. Món theo thời gian và vé buffet được xử lý tại quầy.
- **Xem nháp** mở giỏ cục bộ. **Thêm vào đơn** lưu các dòng chưa gửi lên POS. Có thể sửa số lượng, ghi chú hoặc bỏ món ở bước này. **Gửi bếp** hiển thị danh sách tất cả dòng chưa gửi của đơn để nhân viên xác nhận.
- **Thông báo** chia nhóm khách gọi, món chờ mang ra và món hết. Lượt gọi món QR cho phép giữ từng món, nhập lý do cho dòng từ chối, rồi chuyển bếp các dòng đã giữ. Lượt khách gọi tính tiền qua QR cần báo thu ngân trước khi đánh dấu đã hỗ trợ.
- **Đã mang ra** cho phép ghi nhận từng phần. **Trả món** áp dụng cho số lượng đã mang của món thông thường, cần chọn nhập kho hoặc ghi hao hụt. Món chờ cân phải được nhập cân thực tế ở POS hoặc bếp.
- **Thao tác bàn** hỗ trợ chuyển đơn sang một hay nhiều bàn trống, ghép thêm bàn trống, gộp nhiều đơn và tách món sang hóa đơn khác. Món thường chọn số lượng; combo, món theo cân và dịch vụ tách nguyên dòng. Máy chủ kiểm tra quyền, phiên bản, tiền cọc và tình trạng bàn.
- **In tạm tính** có hiệu lực sau khi đã xử lý các món nháp. Tổng, tiền đã trả, tiền cọc và số còn phải trả lấy từ POS. Tạm tính không xác nhận thu tiền.

- **Khách đặt bàn** nằm trong menu lọc của màn Bàn, hiển thị giờ đến, số khách, tiền cọc, ghi chú và món đặt trước trong chi nhánh. Với phiếu chưa xếp bàn, chọn một bàn trống rồi nhấn **Khách đã tới · nhận bàn**. Nếu bàn đã xếp đang bận, nhờ quầy đổi bàn. Món đặt trước vào đơn nháp. Chọn **Khách muốn chọn lại món** để giữ danh sách cũ trong ghi chú và chọn món mới. POS tự tính cọc khi thanh toán.
- **Ghi chú bàn** mở khi chạm vào thẻ ghi chú hoặc menu dấu ba chấm của đơn. Khi bếp báo hết, chọn **Đổi món** trên dòng chưa làm xong, chưa mang ra. Món đã gửi bếp cần người có quyền duyệt xác nhận. Thao tác thay cả dòng. Nếu món mới không hợp lệ, máy chủ giữ nguyên dòng cũ. Nếu thành công, kiểm tra món mới trong nháp rồi gửi bếp.
- **Gọi thanh toán** hiện khi đơn tại bàn đã chốt món và nhập đủ cân. Chọn hình thức khách muốn trả và nhu cầu hóa đơn công ty. Người gửi chỉ hủy được lúc quầy chưa nhận. Khi mở thanh toán, thu ngân kiểm tra phương thức, thông tin công ty và số tiền thực nhận. Gọi thanh toán không tạo khoản thu.
- **Thông báo** gồm cả phản hồi thanh toán. Chuông đếm mục chưa đọc, tách theo máy chủ, nhân viên và chi nhánh trên từng thiết bị. Mở chuông để đánh dấu các mục hiện có. Trên tablet, thanh bên luôn có Bàn, Thông báo và Tài khoản. Chọn **Gọi món** để đặt thực đơn bên trái đơn hiện tại.
- **Tài khoản** chứa công tắc giữ màn hình sáng và nút đăng xuất. Khi máy chủ bật chấm công, chọn **Chấm công QR**, quét mã tại quán, nhập PIN, chọn ca và chụp ảnh. Thiết bị mới cần được duyệt trước lần chấm đầu.

### Đối chiếu giao diện Figma

Giao diện Phục vụ theo [trang thiết kế điện thoại và tablet](https://www.figma.com/design/fOf6eJVZVWxO1b30PQvDJk/PosCRM?node-id=12-377), dùng font Be Vietnam Pro và icon SVG lưu trong `assets/`. Điện thoại dùng thanh điều hướng đáy; từ 820 điểm ảnh logic dùng thanh bên và đơn ở cột phải. Hộp chọn món hiện từ đáy trên điện thoại và ở giữa trên tablet.

Chạy `POS_DESIGN_CAPTURE=1 flutter test --no-pub test/design_test.dart --concurrency=1` để kiểm tra thao tác và xuất ảnh vào `build/design-review/`. Bộ dữ liệu giả lập bao gồm bàn, gọi món QR, chọn cỡ, mở bàn, đăng nhập PIN, cỡ 320×640 với chữ tăng 30% và tablet 1180×820. Ảnh kiểm tra được tạo cục bộ, không dùng làm giao diện trong app.

### Tương thích máy chủ và phân quyền

Ứng dụng 0.3.0 cần máy chủ có migration `20261220120000_yeu_cau_thanh_toan`. Khi nâng từ 0.2, áp dụng bản vá máy chủ đính kèm trên mã tương ứng, chạy `pnpm exec prisma migrate deploy`, `pnpm exec prisma generate` rồi dựng lại POS. Bản dự án đã chứa thay đổi này chỉ cần triển khai theo quy trình hiện tại.

| Đường dẫn | Nghiệp vụ |
| --- | --- |
| `GET`, `POST /api/waiter/reservations` | Liệt kê phiếu còn chờ và nhận bàn. Chỉ phục vụ tại chi nhánh hiện tại. |
| `GET`, `POST /api/waiter/order` | Xem người duyệt, sửa ghi chú, thay dòng hết món. Gửi `X-Approval` với món đã báo bếp. |
| `POST /api/pos/payment-requests` | Phục vụ tạo hoặc hủy. Quầy có quyền thanh toán nhận yêu cầu. Một đơn chỉ có một yêu cầu đang xử lý. |
| `GET /api/pos/notices` | Thông báo từ bếp và các phản hồi thanh toán trong 24 giờ của người gửi. |
| `POST /api/clock` | Quét mã, tra lịch và xác nhận mốc giờ bằng khóa thiết bị, PIN và ảnh mới. |

Chấm công mặc định tắt bằng `POS_QR_ATTENDANCE_ENABLED=false`. Sau khi đổi cấu hình, khởi động lại máy chủ và đăng nhập lại. Chỉ bật khi quán chọn dùng chức năng và đã cấu hình chấm công, liên kết nhân viên, lịch làm việc cùng quyền duyệt thiết bị. iPhone cần Secure Enclave. Android dùng Android Keystore. Máy quét chỉ đọc phần mã thuộc chi nhánh đăng nhập, mọi lệnh gửi về địa chỉ POS đã cấu hình. Ứng dụng không lưu PIN hoặc ảnh vào hồ sơ. Ảnh tạm được xóa sau khi đọc. Khi triển khai, dùng địa chỉ HTTPS tin cậy để bảo vệ dữ liệu khi truyền.

## Bản đồ mã nguồn

| Vị trí | Phần cần sửa khi mở rộng |
| --- | --- |
| [main.dart](lib/main.dart) | Khởi động, tiếng Việt, giao diện chung và phạm vi Riverpod riêng cho từng lần đăng nhập |
| [api_paths.dart](lib/core/network/api_paths.dart) | Tất cả đường dẫn REST và SSE, gồm cả mã đơn và mã dòng được mã hóa |
| [pos_client.dart](lib/core/network/pos_client.dart) | [Dio](https://pub.dev/packages/dio), thời gian chờ, tiêu đề ứng dụng, Bearer, mã chống trùng, chuyển hướng và sự kiện |
| [json.dart](lib/core/network/json.dart) | Đọc dữ liệu, lỗi nghiệp vụ và thông báo an toàn cho người dùng |
| [auth](lib/features/auth/) | Kiểm tra máy chủ, đăng nhập, khôi phục, hết hạn và xóa phiên |
| [dining_repository.dart](lib/features/dining/dining_repository.dart) | Các lệnh đọc và ghi nghiệp vụ, ánh xạ dữ liệu máy chủ sang mô hình Dart |
| [providers.dart](lib/features/dining/providers.dart) | [Flutter Riverpod](https://pub.dev/packages/flutter_riverpod), dữ liệu theo phiên, làm mới khi có SSE và khóa thao tác trùng |
| [menu](lib/features/menu/) | Tìm kiếm, giá dự kiến, tùy chọn, mô hình nháp và bộ điều khiển lưu nháp |
| [orders](lib/features/orders/) | Chi tiết đơn, giao món, kiểm đồ và thao tác bàn |
| [attendance](lib/features/attendance/) | Giao thức chấm công, [mobile_scanner](https://pub.dev/packages/mobile_scanner), [image_picker](https://pub.dev/packages/image_picker) và khóa thiết bị qua MethodChannel |
| [test](test/) | Kiểm thử mô hình, Dio giả lập, phiên, mất mạng và giao diện |
| [tool/verify_api.dart](tool/verify_api.dart) | Kiểm thử tích hợp qua API thật trong môi trường dùng một lần |

### Thêm hoặc thay đổi API

1. Kiểm tra hợp đồng trong [API máy chủ](../../src/app/api/) và phân quyền tại máy chủ. Thêm đường dẫn ở `ApiPaths`. Đặt kiểu dữ liệu và hàm đọc JSON trong thư mục nghiệp vụ.
2. Tạo phương thức ở repository. Đưa `version` của đơn vào các thao tác sửa. Chỉ dùng lại cùng `Idempotency-Key` khi nội dung và mục đích yêu cầu không đổi.
3. Khai báo provider có `dependencies` phù hợp nếu đọc dữ liệu thuộc phiên. Gọi lệnh ghi qua `perform` từ thao tác của người dùng. Tránh tạo lệnh ghi trong `build()`. Widget không tự tạo Dio, URL, tiêu đề xác thực hay tự quyết định quyền.
4. Bổ sung phản hồi mẫu trong [support.dart](test/support.dart) và kiểm thử thành công, lỗi nghiệp vụ, mất kết nối. Khi nâng cấp SDK, cập nhật `.fvmrc`, ràng buộc SDK, Gradle và lockfile cùng đợt. Dùng `flutter pub outdated` để xem các thay đổi rồi chạy lại toàn bộ kiểm thử và bản dựng.

### Phiên, mất mạng và xung đột

- Ứng dụng xác minh `WAITER`, đích `/phuc-vu`, phiên `app.` và thời hạn. Tên đăng nhập, PIN và mật khẩu không được ghi vào kho phiên. `flutter_secure_storage` lưu địa chỉ máy chủ, mã phiên và hạn dùng. Khi mở app, máy chủ xác nhận lại phiên và chi nhánh.
- Khi hết hạn, máy chủ trả 401 hoặc gửi sự kiện thu hồi, app hủy phạm vi dữ liệu của phiên và quay lại đăng nhập. Lỗi 403 của nghiệp vụ không tự đăng xuất. Khi ngắt mạng, SSE nối lại với thời gian chờ tăng dần đến 15 giây.
- Nháp lưu riêng theo máy chủ, chi nhánh, nhân viên và đơn. Khi chưa biết POS đã nhận chưa, app giữ nguyên nội dung, phiên bản cùng mã yêu cầu. Mở **Xem nháp** rồi chọn **Thử gửi lại**. Xung đột phiên bản sẽ làm mới đơn, giữ nháp và chờ nhân viên kiểm tra.
- Các lệnh nghiệp vụ cần máy chủ. Mất mạng khi đã có thực đơn vẫn có thể lưu nháp. Không tự gửi bếp khi kết nối lại. Sau khi thu ngân thay đổi đơn, kiểm tra lại các dòng trước khi xác nhận.

## Kiểm thử tích hợp có ghi dữ liệu

[verify_api.dart](tool/verify_api.dart) mở bàn, thêm món, gửi bếp, chuyển, tách, ghép, trả món và tạo lệnh in. Dùng POS trỏ tới **MySQL thử nghiệm riêng**, dữ liệu mẫu, ca đang mở, phương thức chuyển khoản, một người duyệt, ít nhất ba bàn trống, một món thường và một tài khoản Phục vụ. Tắt kết nối thiết bị in thật của môi trường này. Kiểm tra đúng cơ sở dữ liệu trước khi chạy. Cổng khác không bảo đảm máy chủ dùng cơ sở dữ liệu khác.

Truyền `POS_TEST_URL` dạng `http://127.0.0.1:3376`, `POS_TEST_USERNAME`, `POS_TEST_PIN` và `POS_TEST_WRITE=YES` qua môi trường của tiến trình thử. Sau đó chạy `dart tool/verify_api.dart`. Công cụ chỉ nhận loopback IPv4, từ chối cổng 3000. Tùy chọn `POS_TEST_QR_ID` trỏ tới một lượt gọi QR thử đang chờ, gồm hai dòng trên một đơn mở chưa có nháp. Kịch bản gửi hai yêu cầu duyệt đồng thời, giữ dòng đầu và từ chối dòng sau. Hủy dữ liệu thử sau khi kiểm tra.

### Kịch bản kiểm tra khi bàn giao

Trong kho PosCRM có đủ các phụ thuộc, dùng `E2E_BASE_URL` trỏ đến POS thử rồi chạy `pnpm exec playwright test tests/e2e/phuc-vu.spec.ts --project=may-tinh --trace=off`. Chạy trong môi trường cô lập có dữ liệu demo, bàn trống, quyền duyệt hợp lệ và chuyển khoản được bật. Có hai bài cần dữ liệu riêng.

- Đặt `POS_TEST_QR_ID` bằng mã lượt gọi món đang chờ, liên kết tới đơn mở. Bài thử cho thu ngân và phục vụ xác nhận cùng lúc. Dùng một lượt QR mới cho mỗi lần thử.
- Đặt `POS_TEST_SCHEDULE` bằng mã ca hiện tại của phục vụ mẫu trong cơ sở dữ liệu thử. Ca chưa chấm, còn ít nhất hai phút. Chỉ bật chấm công trên máy thử, dùng tài khoản chủ quán thử để duyệt thiết bị. Bài thử dùng khóa P-256 tạm và hai ảnh JPEG tổng hợp, chờ sang phút kế tiếp trước khi ra ca. Bỏ hai biến trên để bỏ qua hai bài cần dữ liệu riêng.

Kiểm tra lại trên thiết bị thực theo [kế hoạch giai đoạn 7](../../docs/plans/GD7-ung-dung-phuc-vu-flutter.md). Ngoài camera, cần thử giữ màn hình sáng, thao tác một tay, thu hồi quyền camera, đóng mở ứng dụng, ngắt Wi-Fi giữa lúc gửi món, đo độ trễ bếp và kiểm tra phiếu in.
