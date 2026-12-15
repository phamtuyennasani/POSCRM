-- CreateTable
CREATE TABLE `refunds` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `code` VARCHAR(20) NOT NULL,
    `order_id` CHAR(26) NOT NULL,
    `shift_id` CHAR(26) NOT NULL,
    `business_day` CHAR(10) NOT NULL,
    `method_id` CHAR(26) NOT NULL,
    `kind` ENUM('CASH', 'BANK', 'CARD', 'APP') NOT NULL,
    `method_name` VARCHAR(100) NOT NULL,
    `amount` INTEGER NOT NULL,
    `full` BOOLEAN NOT NULL DEFAULT false,
    `reason` VARCHAR(255) NOT NULL,
    `einvoice_correction_id` CHAR(26) NULL,
    `created_by` CHAR(26) NOT NULL,
    `approved_by` CHAR(26) NULL,
    `print_count` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `refunds_einvoice_correction_id_key`(`einvoice_correction_id`),
    INDEX `refunds_order_id_idx`(`order_id`),
    INDEX `refunds_shift_id_idx`(`shift_id`),
    INDEX `refunds_branch_id_business_day_idx`(`branch_id`, `business_day`),
    UNIQUE INDEX `refunds_branch_id_code_key`(`branch_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `refund_items` (
    `id` CHAR(26) NOT NULL,
    `refund_id` CHAR(26) NOT NULL,
    `kind` ENUM('ITEM', 'SURCHARGE', 'ROUNDING') NOT NULL,
    `order_item_id` CHAR(26) NULL,
    `order_surcharge_id` CHAR(26) NULL,
    `name` VARCHAR(200) NOT NULL,
    `unit` VARCHAR(20) NOT NULL DEFAULT '',
    `quantity` DECIMAL(10, 3) NOT NULL,
    `amount` INTEGER NOT NULL,
    `tax_rate_bp` INTEGER NULL,

    INDEX `refund_items_refund_id_idx`(`refund_id`),
    INDEX `refund_items_order_item_id_idx`(`order_item_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_shift_id_fkey` FOREIGN KEY (`shift_id`) REFERENCES `shifts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_einvoice_correction_id_fkey` FOREIGN KEY (`einvoice_correction_id`) REFERENCES `einvoice_corrections`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refund_items` ADD CONSTRAINT `refund_items_refund_id_fkey` FOREIGN KEY (`refund_id`) REFERENCES `refunds`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
