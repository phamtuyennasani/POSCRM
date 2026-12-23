-- Pay2S (5.6.6): kết nối theo chi nhánh và thông tin xử lý khoản tiền về. Dữ liệu cũ giữ nguyên.
ALTER TABLE `bank_credits`
    MODIFY `memo` VARCHAR(500) NOT NULL,
    ADD COLUMN `source` VARCHAR(10) NOT NULL DEFAULT 'CREDIT',
    ADD COLUMN `external_id` VARCHAR(120) NULL,
    ADD COLUMN `bank_ref` VARCHAR(100) NULL,
    ADD COLUMN `account_no` VARCHAR(40) NULL,
    ADD COLUMN `applied` INTEGER NULL,
    ADD COLUMN `reason` VARCHAR(16) NULL,
    ADD COLUMN `note` VARCHAR(255) NULL,
    ADD COLUMN `handled_by` CHAR(26) NULL,
    ADD COLUMN `handled_at` DATETIME(3) NULL;

CREATE UNIQUE INDEX `bank_credits_external_id_key` ON `bank_credits`(`external_id`);
CREATE INDEX `bank_credits_order_id_idx` ON `bank_credits`(`order_id`);
CREATE INDEX `bank_credits_account_no_bank_ref_idx` ON `bank_credits`(`account_no`, `bank_ref`);

-- Khoản đã thu trước đây luôn bằng đúng số tiền về.
UPDATE `bank_credits` SET `applied` = `amount` WHERE `payment_id` IS NOT NULL;

CREATE TABLE `pay2s_links` (
    `branch_id` CHAR(26) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `auto_pay` BOOLEAN NOT NULL DEFAULT true,
    `token_hash` CHAR(64) NULL,
    `token_at` DATETIME(3) NULL,
    `bank_bin` CHAR(6) NOT NULL,
    `bank_name` VARCHAR(100) NOT NULL,
    `account_no` VARCHAR(40) NOT NULL,
    `account_name` VARCHAR(100) NOT NULL,
    `operator_id` CHAR(26) NOT NULL,
    `last_at` DATETIME(3) NULL,
    `last_note` VARCHAR(255) NULL,
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `pay2s_links_bank_bin_account_no_idx`(`bank_bin`, `account_no`),
    PRIMARY KEY (`branch_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `pay2s_links` ADD CONSTRAINT `pay2s_links_branch_id_fkey`
    FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
