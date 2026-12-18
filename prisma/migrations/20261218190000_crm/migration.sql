-- AlterTable
ALTER TABLE `orders` ADD COLUMN `benefits` JSON NULL,
    ADD COLUMN `loyalty_snapshot` JSON NULL,
    ADD COLUMN `promotion_choice` JSON NULL;

-- AlterTable
ALTER TABLE `price_lists` ADD COLUMN `customer_group_ids` JSON NULL;

-- AlterTable
ALTER TABLE `payment_methods` MODIFY `kind` ENUM('POINTS', 'DEBT', 'PREPAID', 'DEPOSIT', 'CASH', 'BANK', 'CARD', 'APP') NOT NULL;

-- AlterTable
ALTER TABLE `payments` MODIFY `kind` ENUM('POINTS', 'DEBT', 'PREPAID', 'DEPOSIT', 'CASH', 'BANK', 'CARD', 'APP') NOT NULL;

-- AlterTable
ALTER TABLE `customers` ADD COLUMN `address` VARCHAR(255) NULL,
    ADD COLUMN `birthday` CHAR(10) NULL,
    ADD COLUMN `company` VARCHAR(191) NULL,
    ADD COLUMN `debt_limit` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `email` VARCHAR(191) NULL,
    ADD COLUMN `gender` VARCHAR(20) NULL,
    ADD COLUMN `tax_code` VARCHAR(30) NULL;

-- AlterTable
ALTER TABLE `refunds` MODIFY `kind` ENUM('POINTS', 'DEBT', 'PREPAID', 'DEPOSIT', 'CASH', 'BANK', 'CARD', 'APP') NOT NULL;

-- CreateTable
CREATE TABLE `crm_policies` (
    `branch_id` CHAR(26) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `earn_every` INTEGER NOT NULL DEFAULT 10000,
    `redeem_value` INTEGER NOT NULL DEFAULT 1000,
    `min_points` INTEGER NOT NULL DEFAULT 50,
    `max_percent` INTEGER NOT NULL DEFAULT 50,
    `earn_discount` BOOLEAN NOT NULL DEFAULT true,
    `earn_redeemed` BOOLEAN NOT NULL DEFAULT false,
    `debt_enabled` BOOLEAN NOT NULL DEFAULT false,

    PRIMARY KEY (`branch_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `customer_tiers` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `threshold` INTEGER NOT NULL,
    `discount_bp` INTEGER NOT NULL,
    `benefit` VARCHAR(255) NOT NULL,

    UNIQUE INDEX `customer_tiers_branch_id_threshold_key`(`branch_id`, `threshold`),
    UNIQUE INDEX `customer_tiers_branch_id_name_key`(`branch_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `customer_groups` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `conditions` JSON NULL,

    UNIQUE INDEX `customer_groups_branch_id_name_key`(`branch_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `customer_memberships` (
    `branch_id` CHAR(26) NOT NULL,
    `customer_id` CHAR(26) NOT NULL,
    `group_id` CHAR(26) NOT NULL,

    PRIMARY KEY (`customer_id`, `group_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `prepaid_cards` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `customer_id` CHAR(26) NOT NULL,
    `code` VARCHAR(50) NOT NULL,

    INDEX `prepaid_cards_customer_id_idx`(`customer_id`),
    UNIQUE INDEX `prepaid_cards_branch_id_code_key`(`branch_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `point_transactions` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `customer_id` CHAR(26) NOT NULL,
    `order_id` CHAR(26) NULL,
    `payment_id` CHAR(26) NULL,
    `voucher_id` CHAR(26) NULL,
    `amount` INTEGER NOT NULL,
    `reason` VARCHAR(255) NOT NULL,
    `kind` VARCHAR(20) NOT NULL,
    `created_by` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `point_transactions_voucher_id_key`(`voucher_id`),
    INDEX `point_transactions_branch_id_customer_id_created_at_idx`(`branch_id`, `customer_id`, `created_at`),
    INDEX `point_transactions_order_id_idx`(`order_id`),
    UNIQUE INDEX `point_transactions_payment_id_kind_key`(`payment_id`, `kind`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `customer_debts` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `customer_id` CHAR(26) NOT NULL,
    `order_id` CHAR(26) NULL,
    `payment_id` CHAR(26) NULL,
    `voucher_id` CHAR(26) NULL,
    `amount` INTEGER NOT NULL,
    `reason` VARCHAR(255) NOT NULL,
    `kind` VARCHAR(20) NOT NULL,
    `created_by` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `customer_debts_voucher_id_key`(`voucher_id`),
    INDEX `customer_debts_branch_id_customer_id_created_at_idx`(`branch_id`, `customer_id`, `created_at`),
    INDEX `customer_debts_order_id_idx`(`order_id`),
    UNIQUE INDEX `customer_debts_payment_id_kind_key`(`payment_id`, `kind`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `prepaid_transactions` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `customer_id` CHAR(26) NOT NULL,
    `card_id` CHAR(26) NOT NULL,
    `order_id` CHAR(26) NULL,
    `payment_id` CHAR(26) NULL,
    `voucher_id` CHAR(26) NULL,
    `amount` INTEGER NOT NULL,
    `reason` VARCHAR(255) NOT NULL,
    `kind` VARCHAR(20) NOT NULL,
    `created_by` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `prepaid_transactions_voucher_id_key`(`voucher_id`),
    INDEX `prepaid_transactions_branch_id_customer_id_created_at_idx`(`branch_id`, `customer_id`, `created_at`),
    INDEX `prepaid_transactions_order_id_idx`(`order_id`),
    UNIQUE INDEX `prepaid_transactions_payment_id_kind_key`(`payment_id`, `kind`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `promotions` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `budget` INTEGER NOT NULL DEFAULT 0,
    `per_customer` INTEGER NOT NULL DEFAULT 0,
    `stack` BOOLEAN NOT NULL DEFAULT false,
    `coded` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `promotions_branch_id_active_idx`(`branch_id`, `active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `promotion_rules` (
    `promotion_id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `config` JSON NOT NULL,

    PRIMARY KEY (`promotion_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `promotion_codes` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `promotion_id` CHAR(26) NOT NULL,
    `code` VARCHAR(64) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,

    UNIQUE INDEX `promotion_codes_branch_id_code_key`(`branch_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `promotion_usages` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `promotion_id` CHAR(26) NOT NULL,
    `code_id` CHAR(26) NULL,
    `order_id` CHAR(26) NOT NULL,
    `customer_id` CHAR(26) NULL,
    `amount` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `promotion_usages_code_id_key`(`code_id`),
    INDEX `promotion_usages_promotion_id_customer_id_idx`(`promotion_id`, `customer_id`),
    UNIQUE INDEX `promotion_usages_order_id_promotion_id_key`(`order_id`, `promotion_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `reservations` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `customer_id` CHAR(26) NOT NULL,
    `table_id` CHAR(26) NULL,
    `guests` INTEGER NOT NULL,
    `start_at` DATETIME(3) NOT NULL,
    `end_at` DATETIME(3) NOT NULL,
    `note` VARCHAR(255) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'BOOKED',
    `order_id` CHAR(26) NULL,
    `created_by` CHAR(26) NOT NULL,

    UNIQUE INDEX `reservations_order_id_key`(`order_id`),
    INDEX `reservations_branch_id_status_start_at_idx`(`branch_id`, `status`, `start_at`),
    INDEX `reservations_table_id_start_at_idx`(`table_id`, `start_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `reservation_items` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `reservation_id` CHAR(26) NOT NULL,
    `product_id` CHAR(26) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `quantity` INTEGER NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `reservation_deposits` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `reservation_id` CHAR(26) NOT NULL,
    `amount` INTEGER NOT NULL,
    `kind` VARCHAR(16) NOT NULL,
    `method` VARCHAR(16) NOT NULL,
    `voucher_id` CHAR(26) NULL,
    `shift_id` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_by` CHAR(26) NOT NULL,

    UNIQUE INDEX `reservation_deposits_voucher_id_key`(`voucher_id`),
    INDEX `reservation_deposits_branch_id_created_at_idx`(`branch_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `customer_memberships` ADD CONSTRAINT `customer_memberships_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `customer_memberships` ADD CONSTRAINT `customer_memberships_group_id_fkey` FOREIGN KEY (`group_id`) REFERENCES `customer_groups`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `prepaid_cards` ADD CONSTRAINT `prepaid_cards_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `point_transactions` ADD CONSTRAINT `point_transactions_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `customer_debts` ADD CONSTRAINT `customer_debts_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `prepaid_transactions` ADD CONSTRAINT `prepaid_transactions_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `prepaid_transactions` ADD CONSTRAINT `prepaid_transactions_card_id_fkey` FOREIGN KEY (`card_id`) REFERENCES `prepaid_cards`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `promotion_rules` ADD CONSTRAINT `promotion_rules_promotion_id_fkey` FOREIGN KEY (`promotion_id`) REFERENCES `promotions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `promotion_codes` ADD CONSTRAINT `promotion_codes_promotion_id_fkey` FOREIGN KEY (`promotion_id`) REFERENCES `promotions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `promotion_usages` ADD CONSTRAINT `promotion_usages_promotion_id_fkey` FOREIGN KEY (`promotion_id`) REFERENCES `promotions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `promotion_usages` ADD CONSTRAINT `promotion_usages_code_id_fkey` FOREIGN KEY (`code_id`) REFERENCES `promotion_codes`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `promotion_usages` ADD CONSTRAINT `promotion_usages_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reservations` ADD CONSTRAINT `reservations_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reservations` ADD CONSTRAINT `reservations_table_id_fkey` FOREIGN KEY (`table_id`) REFERENCES `tables`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reservations` ADD CONSTRAINT `reservations_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reservation_items` ADD CONSTRAINT `reservation_items_reservation_id_fkey` FOREIGN KEY (`reservation_id`) REFERENCES `reservations`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reservation_deposits` ADD CONSTRAINT `reservation_deposits_reservation_id_fkey` FOREIGN KEY (`reservation_id`) REFERENCES `reservations`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
