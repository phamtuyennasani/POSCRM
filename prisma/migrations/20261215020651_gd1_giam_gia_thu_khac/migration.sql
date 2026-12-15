-- AlterTable
ALTER TABLE `cancel_reasons` MODIFY `kind` ENUM('ITEM', 'ORDER', 'DISCOUNT') NOT NULL DEFAULT 'ITEM';

-- AlterTable
ALTER TABLE `order_items` ADD COLUMN `discount_approved_by` CHAR(26) NULL,
    ADD COLUMN `discount_by` CHAR(26) NULL,
    ADD COLUMN `discount_rate` INTEGER NULL,
    ADD COLUMN `original_price` INTEGER NULL,
    ADD COLUMN `price_reason` VARCHAR(255) NULL;

-- CreateTable
CREATE TABLE `order_discounts` (
    `id` CHAR(26) NOT NULL,
    `order_id` CHAR(26) NOT NULL,
    `type` ENUM('PERCENT', 'AMOUNT') NOT NULL,
    `value` INTEGER NOT NULL,
    `amount` INTEGER NOT NULL DEFAULT 0,
    `reason` VARCHAR(255) NOT NULL,
    `created_by` CHAR(26) NULL,
    `approved_by` CHAR(26) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `order_discounts_order_id_key`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `surcharges` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `type` ENUM('PERCENT', 'AMOUNT') NOT NULL,
    `value` INTEGER NOT NULL,
    `tax_rate` ENUM('DEFAULT', 'R10', 'R8', 'R5', 'R0', 'EXEMPT') NOT NULL DEFAULT 'DEFAULT',
    `auto_apply` BOOLEAN NOT NULL DEFAULT false,
    `order_types` JSON NOT NULL,
    `area_ids` JSON NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    INDEX `surcharges_branch_id_idx`(`branch_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `order_surcharges` (
    `id` CHAR(26) NOT NULL,
    `order_id` CHAR(26) NOT NULL,
    `surcharge_id` CHAR(26) NULL,
    `name` VARCHAR(100) NOT NULL,
    `type` ENUM('PERCENT', 'AMOUNT') NOT NULL,
    `value` INTEGER NOT NULL,
    `tax_rate_bp` INTEGER NULL,
    `amount` INTEGER NOT NULL DEFAULT 0,
    `auto` BOOLEAN NOT NULL DEFAULT false,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `created_by` CHAR(26) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `order_surcharges_order_id_surcharge_id_key`(`order_id`, `surcharge_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `order_discounts` ADD CONSTRAINT `order_discounts_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `surcharges` ADD CONSTRAINT `surcharges_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_surcharges` ADD CONSTRAINT `order_surcharges_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
