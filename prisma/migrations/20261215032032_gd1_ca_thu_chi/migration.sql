-- AlterTable
ALTER TABLE `payments` ADD COLUMN `void_shift_id` CHAR(26) NULL;

-- CreateTable
CREATE TABLE `shifts` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `code` VARCHAR(20) NOT NULL,
    `business_day` CHAR(10) NOT NULL,
    `day_index` INTEGER NOT NULL,
    `status` ENUM('OPEN', 'CLOSED') NOT NULL DEFAULT 'OPEN',
    `open_slot` INTEGER NULL,
    `opened_by` CHAR(26) NOT NULL,
    `opened_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `opening_cash` INTEGER NOT NULL,
    `opening_note` VARCHAR(255) NULL,
    `closed_by` CHAR(26) NULL,
    `closed_at` DATETIME(3) NULL,
    `expected_cash` INTEGER NULL,
    `counted_cash` INTEGER NULL,
    `difference` INTEGER NULL,
    `diff_reason` VARCHAR(255) NULL,
    `cash_count` JSON NULL,
    `card_check` JSON NULL,
    `summary` JSON NULL,
    `print_count` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `shifts_branch_id_business_day_idx`(`branch_id`, `business_day`),
    INDEX `shifts_branch_id_opened_at_idx`(`branch_id`, `opened_at`),
    UNIQUE INDEX `shifts_branch_id_open_slot_key`(`branch_id`, `open_slot`),
    UNIQUE INDEX `shifts_branch_id_code_key`(`branch_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `cash_transactions` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `shift_id` CHAR(26) NOT NULL,
    `code` VARCHAR(20) NOT NULL,
    `kind` ENUM('IN', 'OUT') NOT NULL,
    `category` VARCHAR(80) NOT NULL,
    `amount` INTEGER NOT NULL,
    `person` VARCHAR(100) NULL,
    `note` VARCHAR(255) NULL,
    `business_day` CHAR(10) NOT NULL,
    `created_by` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `voided_at` DATETIME(3) NULL,
    `voided_by` CHAR(26) NULL,
    `void_approved_by` CHAR(26) NULL,
    `void_reason` VARCHAR(255) NULL,

    INDEX `cash_transactions_shift_id_idx`(`shift_id`),
    INDEX `cash_transactions_branch_id_business_day_idx`(`branch_id`, `business_day`),
    UNIQUE INDEX `cash_transactions_branch_id_code_key`(`branch_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `orders_shift_id_idx` ON `orders`(`shift_id`);

-- CreateIndex
CREATE INDEX `payments_void_shift_id_idx` ON `payments`(`void_shift_id`);

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_shift_id_fkey` FOREIGN KEY (`shift_id`) REFERENCES `shifts`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shifts` ADD CONSTRAINT `shifts_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cash_transactions` ADD CONSTRAINT `cash_transactions_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cash_transactions` ADD CONSTRAINT `cash_transactions_shift_id_fkey` FOREIGN KEY (`shift_id`) REFERENCES `shifts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
