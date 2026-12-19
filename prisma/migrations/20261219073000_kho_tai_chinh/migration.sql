-- AlterTable
ALTER TABLE `item_returns` ADD COLUMN `restock` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `cash_transactions` ADD COLUMN `account_id` CHAR(26) NULL,
    ADD COLUMN `include_in_profit` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `refunds` ADD COLUMN `restock` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `stock_policies` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `allow_negative` BOOLEAN NOT NULL,

    UNIQUE INDEX `stock_policies_branch_id_key`(`branch_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ingredients` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `group_name` VARCHAR(100) NOT NULL,
    `kind` VARCHAR(32) NOT NULL,
    `unit` VARCHAR(32) NOT NULL,
    `min_milli` DECIMAL(16, 0) NOT NULL,
    `max_milli` DECIMAL(16, 0) NOT NULL,
    `cost_mode` VARCHAR(32) NOT NULL,
    `unit_cost` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ingredients_branch_id_code_key`(`branch_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `unit_conversions` (
    `id` CHAR(26) NOT NULL,
    `ingredient_id` CHAR(26) NOT NULL,
    `unit` VARCHAR(32) NOT NULL,
    `factor_milli` DECIMAL(16, 0) NOT NULL,

    UNIQUE INDEX `unit_conversions_ingredient_id_unit_key`(`ingredient_id`, `unit`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recipes` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `target` VARCHAR(32) NOT NULL,
    `target_id` CHAR(26) NOT NULL,
    `ingredient_id` CHAR(26) NOT NULL,
    `qty_milli` DECIMAL(16, 0) NOT NULL,

    UNIQUE INDEX `recipes_branch_id_target_target_id_ingredient_id_key`(`branch_id`, `target`, `target_id`, `ingredient_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_movements` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `ingredient_id` CHAR(26) NOT NULL,
    `kind` VARCHAR(32) NOT NULL,
    `source_id` CHAR(26) NOT NULL,
    `source_code` VARCHAR(80) NOT NULL,
    `item_id` CHAR(26) NULL,
    `qty_milli` DECIMAL(16, 0) NOT NULL,
    `value` DECIMAL(16, 0) NOT NULL,
    `note` VARCHAR(255) NULL,
    `business_day` CHAR(10) NOT NULL,
    `created_by` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `stock_movements_ingredient_id_business_day_idx`(`ingredient_id`, `business_day`),
    INDEX `stock_movements_branch_id_source_id_idx`(`branch_id`, `source_id`),
    INDEX `stock_movements_branch_id_business_day_idx`(`branch_id`, `business_day`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_events` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `order_id` CHAR(26) NOT NULL,
    `order_code` VARCHAR(80) NOT NULL,
    `payload` JSON NOT NULL,
    `posted_at` DATETIME(3) NULL,
    `business_day` CHAR(10) NOT NULL,
    `created_by` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `stock_events_branch_id_posted_at_created_at_idx`(`branch_id`, `posted_at`, `created_at`),
    UNIQUE INDEX `stock_events_order_id_key`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `suppliers` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `phone` VARCHAR(32) NOT NULL,
    `address` VARCHAR(255) NOT NULL,
    `opening_debt` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `suppliers_branch_id_code_key`(`branch_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_orders` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `supplier_id` CHAR(26) NOT NULL,
    `draft` BOOLEAN NOT NULL DEFAULT false,
    `discount` INTEGER NOT NULL,
    `total` INTEGER NOT NULL,
    `paid` INTEGER NOT NULL,
    `account_id` CHAR(26) NULL,
    `business_day` CHAR(10) NOT NULL,
    `created_by` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `purchase_orders_branch_id_business_day_idx`(`branch_id`, `business_day`),
    UNIQUE INDEX `purchase_orders_branch_id_code_key`(`branch_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_order_items` (
    `id` CHAR(26) NOT NULL,
    `purchase_id` CHAR(26) NOT NULL,
    `ingredient_id` CHAR(26) NOT NULL,
    `unit` VARCHAR(32) NOT NULL,
    `quantity` DECIMAL(16, 0) NOT NULL,
    `qty_milli` DECIMAL(16, 0) NOT NULL,
    `price` INTEGER NOT NULL,
    `net` INTEGER NOT NULL,
    `value` INTEGER NOT NULL,

    UNIQUE INDEX `purchase_order_items_purchase_id_ingredient_id_key`(`purchase_id`, `ingredient_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_costs` (
    `id` CHAR(26) NOT NULL,
    `purchase_id` CHAR(26) NOT NULL,
    `label` VARCHAR(100) NOT NULL,
    `amount` INTEGER NOT NULL,

    INDEX `purchase_costs_purchase_id_idx`(`purchase_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_returns` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `purchase_id` CHAR(26) NOT NULL,
    `item_id` CHAR(26) NOT NULL,
    `qty_milli` DECIMAL(16, 0) NOT NULL,
    `amount` INTEGER NOT NULL,
    `value` INTEGER NOT NULL,
    `business_day` CHAR(10) NOT NULL,
    `created_by` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `purchase_returns_branch_id_business_day_idx`(`branch_id`, `business_day`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_counts` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `draft` BOOLEAN NOT NULL DEFAULT false,
    `business_day` CHAR(10) NOT NULL,
    `created_by` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `stock_counts_branch_id_business_day_idx`(`branch_id`, `business_day`),
    UNIQUE INDEX `stock_counts_branch_id_code_key`(`branch_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_count_items` (
    `id` CHAR(26) NOT NULL,
    `count_id` CHAR(26) NOT NULL,
    `ingredient_id` CHAR(26) NOT NULL,
    `actual` DECIMAL(16, 0) NOT NULL,
    `expected` DECIMAL(16, 0) NOT NULL,
    `variance_value` DECIMAL(16, 0) NOT NULL,

    UNIQUE INDEX `stock_count_items_count_id_ingredient_id_key`(`count_id`, `ingredient_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `internal_issues` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `ingredient_id` CHAR(26) NOT NULL,
    `kind` VARCHAR(32) NOT NULL,
    `reason` VARCHAR(255) NOT NULL,
    `qty_milli` DECIMAL(16, 0) NOT NULL,
    `business_day` CHAR(10) NOT NULL,
    `created_by` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `internal_issues_branch_id_business_day_idx`(`branch_id`, `business_day`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `production_orders` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `ingredient_id` CHAR(26) NOT NULL,
    `qty_milli` DECIMAL(16, 0) NOT NULL,
    `value` DECIMAL(16, 0) NOT NULL,
    `business_day` CHAR(10) NOT NULL,
    `created_by` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `production_orders_branch_id_business_day_idx`(`branch_id`, `business_day`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `production_order_items` (
    `id` CHAR(26) NOT NULL,
    `production_id` CHAR(26) NOT NULL,
    `ingredient_id` CHAR(26) NOT NULL,
    `qty_milli` DECIMAL(16, 0) NOT NULL,
    `value` DECIMAL(16, 0) NOT NULL,

    UNIQUE INDEX `production_order_items_production_id_ingredient_id_key`(`production_id`, `ingredient_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `cash_accounts` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `kind` VARCHAR(32) NOT NULL,
    `auto_kind` VARCHAR(32) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `cash_accounts_branch_id_name_key`(`branch_id`, `name`),
    UNIQUE INDEX `cash_accounts_branch_id_auto_kind_key`(`branch_id`, `auto_kind`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `cash_entries` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `account_id` CHAR(26) NOT NULL,
    `amount` INTEGER NOT NULL,
    `category` VARCHAR(100) NOT NULL,
    `source` VARCHAR(32) NOT NULL,
    `source_id` CHAR(26) NOT NULL,
    `supplier_id` CHAR(26) NULL,
    `include_in_profit` BOOLEAN NOT NULL DEFAULT false,
    `note` VARCHAR(255) NULL,
    `business_day` CHAR(10) NOT NULL,
    `created_by` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `cash_entries_branch_id_business_day_idx`(`branch_id`, `business_day`),
    INDEX `cash_entries_supplier_id_idx`(`supplier_id`),
    UNIQUE INDEX `cash_entries_branch_id_source_source_id_account_id_key`(`branch_id`, `source`, `source_id`, `account_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `cash_transfers` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `from_id` CHAR(26) NOT NULL,
    `to_id` CHAR(26) NOT NULL,
    `amount` INTEGER NOT NULL,
    `business_day` CHAR(10) NOT NULL,
    `created_by` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `cash_transfers_branch_id_business_day_idx`(`branch_id`, `business_day`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `period_locks` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `business_day` CHAR(10) NOT NULL,
    `created_by` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `period_locks_branch_id_business_day_key`(`branch_id`, `business_day`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `unit_conversions` ADD CONSTRAINT `unit_conversions_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recipes` ADD CONSTRAINT `recipes_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchase_orders` ADD CONSTRAINT `purchase_orders_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchase_order_items` ADD CONSTRAINT `purchase_order_items_purchase_id_fkey` FOREIGN KEY (`purchase_id`) REFERENCES `purchase_orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchase_costs` ADD CONSTRAINT `purchase_costs_purchase_id_fkey` FOREIGN KEY (`purchase_id`) REFERENCES `purchase_orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchase_returns` ADD CONSTRAINT `purchase_returns_purchase_id_fkey` FOREIGN KEY (`purchase_id`) REFERENCES `purchase_orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_count_items` ADD CONSTRAINT `stock_count_items_count_id_fkey` FOREIGN KEY (`count_id`) REFERENCES `stock_counts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `production_order_items` ADD CONSTRAINT `production_order_items_production_id_fkey` FOREIGN KEY (`production_id`) REFERENCES `production_orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cash_entries` ADD CONSTRAINT `cash_entries_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `cash_accounts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
