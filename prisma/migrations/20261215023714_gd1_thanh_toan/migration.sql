-- CreateTable
CREATE TABLE `payment_methods` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `kind` ENUM('CASH', 'BANK', 'CARD', 'APP') NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `config` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payment_methods_branch_id_kind_key`(`branch_id`, `kind`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payments` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `order_id` CHAR(26) NOT NULL,
    `method_id` CHAR(26) NOT NULL,
    `kind` ENUM('CASH', 'BANK', 'CARD', 'APP') NOT NULL,
    `method_name` VARCHAR(100) NOT NULL,
    `amount` INTEGER NOT NULL,
    `received` INTEGER NULL,
    `change` INTEGER NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'VND',
    `original_amount` INTEGER NULL,
    `exchange_rate` DECIMAL(18, 6) NULL,
    `reference` VARCHAR(100) NULL,
    `card_type` VARCHAR(30) NULL,
    `card_last4` CHAR(4) NULL,
    `terminal` VARCHAR(100) NULL,
    `split_index` INTEGER NULL,
    `split_count` INTEGER NULL,
    `shift_id` CHAR(26) NULL,
    `business_day` CHAR(10) NOT NULL,
    `created_by` CHAR(26) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `voided_at` DATETIME(3) NULL,
    `voided_by` CHAR(26) NULL,
    `void_approved_by` CHAR(26) NULL,
    `void_reason` VARCHAR(255) NULL,

    INDEX `payments_order_id_idx`(`order_id`),
    INDEX `payments_branch_id_business_day_idx`(`branch_id`, `business_day`),
    INDEX `payments_shift_id_idx`(`shift_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `customers` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(20) NOT NULL,
    `note` VARCHAR(255) NULL,
    `created_by` CHAR(26) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `customers_branch_id_phone_key`(`branch_id`, `phone`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `einvoices` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `order_id` CHAR(26) NOT NULL,
    `status` ENUM('PENDING', 'SENDING', 'ISSUED', 'FAILED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `provider` VARCHAR(50) NULL,
    `lookup_code` VARCHAR(100) NULL,
    `tax_authority_code` VARCHAR(100) NULL,
    `buyer_tax_code` VARCHAR(20) NULL,
    `buyer_company` VARCHAR(255) NULL,
    `buyer_address` VARCHAR(255) NULL,
    `buyer_email` VARCHAR(191) NULL,
    `buyer_name` VARCHAR(191) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `error` VARCHAR(500) NULL,
    `issued_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `einvoices_order_id_key`(`order_id`),
    INDEX `einvoices_branch_id_status_idx`(`branch_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Cột customer_id có từ trước khi có bảng khách hàng: bỏ các giá trị không trỏ tới khách nào
UPDATE `orders` SET `customer_id` = NULL WHERE `customer_id` IS NOT NULL;

-- AddForeignKey
ALTER TABLE `orders` ADD CONSTRAINT `orders_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payment_methods` ADD CONSTRAINT `payment_methods_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_method_id_fkey` FOREIGN KEY (`method_id`) REFERENCES `payment_methods`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `customers` ADD CONSTRAINT `customers_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `einvoices` ADD CONSTRAINT `einvoices_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `einvoices` ADD CONSTRAINT `einvoices_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
