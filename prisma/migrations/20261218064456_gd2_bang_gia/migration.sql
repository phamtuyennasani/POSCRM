-- AlterTable
ALTER TABLE `order_items` ADD COLUMN `listed_price` INTEGER NULL,
    ADD COLUMN `price_list_id` CHAR(26) NULL;

-- AlterTable
ALTER TABLE `orders` ADD COLUMN `channel_id` CHAR(26) NULL,
    ADD COLUMN `price_list_id` CHAR(26) NULL,
    ADD COLUMN `price_list_mode` ENUM('AUTO', 'CHOSEN', 'FIXED') NOT NULL DEFAULT 'AUTO';

-- CreateTable
CREATE TABLE `sales_channels` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `kind` ENUM('DINE_IN', 'TAKEAWAY', 'APP') NOT NULL DEFAULT 'APP',
    `name` VARCHAR(100) NOT NULL,
    `commission_bp` INTEGER NOT NULL DEFAULT 0,
    `fee_per_order` INTEGER NOT NULL DEFAULT 0,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `system_key` VARCHAR(20) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `sales_channels_branch_id_system_key_key`(`branch_id`, `system_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `price_lists` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `date_from` CHAR(10) NULL,
    `date_to` CHAR(10) NULL,
    `weekdays` JSON NOT NULL,
    `time_from` CHAR(5) NULL,
    `time_to` CHAR(5) NULL,
    `area_ids` JSON NOT NULL,
    `channel_ids` JSON NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    INDEX `price_lists_branch_id_idx`(`branch_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `price_list_items` (
    `id` CHAR(26) NOT NULL,
    `price_list_id` CHAR(26) NOT NULL,
    `product_id` CHAR(26) NOT NULL,
    `target_id` CHAR(26) NOT NULL,
    `price` INTEGER NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `price_list_items_product_id_idx`(`product_id`),
    UNIQUE INDEX `price_list_items_price_list_id_target_id_key`(`price_list_id`, `target_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `sales_channels` ADD CONSTRAINT `sales_channels_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `price_lists` ADD CONSTRAINT `price_lists_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `price_list_items` ADD CONSTRAINT `price_list_items_price_list_id_fkey` FOREIGN KEY (`price_list_id`) REFERENCES `price_lists`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `price_list_items` ADD CONSTRAINT `price_list_items_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
