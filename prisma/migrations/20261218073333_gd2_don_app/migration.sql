-- AlterTable
ALTER TABLE `orders` ADD COLUMN `app_order_code` VARCHAR(50) NULL,
    ADD COLUMN `channel_name` VARCHAR(100) NULL,
    ADD COLUMN `commission_bp` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `fee_per_order` INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE `app_receivables` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `channel_id` CHAR(26) NOT NULL,
    `order_id` CHAR(26) NOT NULL,
    `refund_id` CHAR(26) NULL,
    `business_day` CHAR(10) NOT NULL,
    `amount` INTEGER NOT NULL,
    `commission` INTEGER NOT NULL,
    `fee` INTEGER NOT NULL,
    `net` INTEGER NOT NULL,
    `receipt_id` CHAR(26) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `app_receivables_refund_id_key`(`refund_id`),
    INDEX `app_receivables_branch_id_business_day_idx`(`branch_id`, `business_day`),
    INDEX `app_receivables_channel_id_receipt_id_idx`(`channel_id`, `receipt_id`),
    INDEX `app_receivables_order_id_idx`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `app_receipts` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `code` VARCHAR(20) NOT NULL,
    `channel_id` CHAR(26) NOT NULL,
    `day_from` CHAR(10) NOT NULL,
    `day_to` CHAR(10) NOT NULL,
    `received_day` CHAR(10) NOT NULL,
    `line_count` INTEGER NOT NULL,
    `expected` INTEGER NOT NULL,
    `received` INTEGER NOT NULL,
    `note` VARCHAR(255) NULL,
    `created_by` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `voided_at` DATETIME(3) NULL,
    `voided_by` CHAR(26) NULL,
    `void_reason` VARCHAR(255) NULL,

    INDEX `app_receipts_branch_id_received_day_idx`(`branch_id`, `received_day`),
    UNIQUE INDEX `app_receipts_branch_id_code_key`(`branch_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `orders_channel_id_app_order_code_idx` ON `orders`(`channel_id`, `app_order_code`);

-- AddForeignKey
ALTER TABLE `app_receivables` ADD CONSTRAINT `app_receivables_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `app_receivables` ADD CONSTRAINT `app_receivables_channel_id_fkey` FOREIGN KEY (`channel_id`) REFERENCES `sales_channels`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `app_receivables` ADD CONSTRAINT `app_receivables_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `app_receivables` ADD CONSTRAINT `app_receivables_refund_id_fkey` FOREIGN KEY (`refund_id`) REFERENCES `refunds`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `app_receivables` ADD CONSTRAINT `app_receivables_receipt_id_fkey` FOREIGN KEY (`receipt_id`) REFERENCES `app_receipts`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `app_receipts` ADD CONSTRAINT `app_receipts_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `app_receipts` ADD CONSTRAINT `app_receipts_channel_id_fkey` FOREIGN KEY (`channel_id`) REFERENCES `sales_channels`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
