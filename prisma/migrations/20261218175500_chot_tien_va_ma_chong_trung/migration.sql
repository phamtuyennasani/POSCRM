-- Các đơn cũ giữ số tiền đã thu, không lấy cài đặt hiện tại để ghi đè dữ liệu cũ.
ALTER TABLE `orders` ADD COLUMN `pricing_snapshot` JSON NULL;

-- Mã cũ chưa có dấu vết nội dung nên không thể xác nhận đó là cùng yêu cầu.
ALTER TABLE `idempotency_keys` ADD COLUMN `request_hash` CHAR(64) NULL;
