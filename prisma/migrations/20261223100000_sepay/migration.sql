-- Thêm SePay (5.6.9): mỗi chi nhánh có một dòng cho mỗi cổng báo tiền về. Kết nối Pay2S đã lưu giữ nguyên.
ALTER TABLE `pay2s_links` DROP FOREIGN KEY `pay2s_links_branch_id_fkey`;
RENAME TABLE `pay2s_links` TO `gateway_links`;
ALTER TABLE `gateway_links`
    ADD COLUMN `provider` VARCHAR(10) NOT NULL DEFAULT 'PAY2S' AFTER `branch_id`,
    ADD COLUMN `for_qr` BOOLEAN NOT NULL DEFAULT false AFTER `auto_pay`,
    ADD COLUMN `secret` VARCHAR(800) NULL AFTER `token_hash`,
    DROP PRIMARY KEY,
    ADD PRIMARY KEY (`branch_id`, `provider`),
    RENAME INDEX `pay2s_links_bank_bin_account_no_idx` TO `gateway_links_bank_bin_account_no_idx`;
ALTER TABLE `gateway_links` ALTER COLUMN `provider` DROP DEFAULT;
UPDATE `gateway_links` SET `for_qr` = true;
ALTER TABLE `gateway_links` ADD CONSTRAINT `gateway_links_branch_id_fkey`
    FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hai cổng cùng báo một lần chuyển tiền: khoản tiền chỉ có một dòng, giữ mã giao dịch của cả hai cổng.
ALTER TABLE `bank_credits` ADD COLUMN `second_id` VARCHAR(120) NULL AFTER `external_id`;
CREATE UNIQUE INDEX `bank_credits_second_id_key` ON `bank_credits`(`second_id`);
