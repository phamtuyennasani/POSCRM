-- AlterTable
ALTER TABLE `products` ADD COLUMN `service_config` JSON NULL;

-- AlterTable
ALTER TABLE `shifts` ADD COLUMN `foreign_count` JSON NULL;

-- CreateTable
CREATE TABLE `time_sessions` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `item_id` CHAR(26) NOT NULL,
    `policy` JSON NOT NULL,
    `spans` JSON NOT NULL,
    `running` BOOLEAN NOT NULL DEFAULT true,

    UNIQUE INDEX `time_sessions_item_id_key`(`item_id`),
    INDEX `time_sessions_branch_id_running_idx`(`branch_id`, `running`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `time_session_segments` (
    `id` CHAR(26) NOT NULL,
    `session_id` CHAR(26) NOT NULL,
    `start_at` DATETIME(3) NOT NULL,
    `end_at` DATETIME(3) NOT NULL,
    `seconds` INTEGER NOT NULL,
    `billed_seconds` INTEGER NOT NULL,
    `hourly` INTEGER NOT NULL,
    `amount` INTEGER NOT NULL,

    INDEX `time_session_segments_session_id_start_at_idx`(`session_id`, `start_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `buffet_tickets` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `item_id` CHAR(26) NOT NULL,
    `seats` INTEGER NOT NULL,
    `policy` JSON NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `buffet_tickets_item_id_key`(`item_id`),
    INDEX `buffet_tickets_branch_id_expires_at_idx`(`branch_id`, `expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `buffet_rounds` (
    `id` CHAR(26) NOT NULL,
    `ticket_id` CHAR(26) NOT NULL,
    `items` JSON NOT NULL,
    `user_id` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `buffet_rounds_ticket_id_created_at_idx`(`ticket_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `extension_settings` (
    `branch_id` CHAR(26) NOT NULL,
    `name` VARCHAR(32) NOT NULL,
    `value` JSON NOT NULL,

    PRIMARY KEY (`branch_id`, `name`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `translations` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `target_id` CHAR(26) NOT NULL,
    `lang` CHAR(2) NOT NULL,
    `name` VARCHAR(300) NOT NULL,
    `description` TEXT NULL,

    INDEX `translations_branch_id_lang_idx`(`branch_id`, `lang`),
    UNIQUE INDEX `translations_branch_id_target_id_lang_key`(`branch_id`, `target_id`, `lang`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `currencies` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `code` CHAR(3) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,

    UNIQUE INDEX `currencies_branch_id_code_key`(`branch_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `exchange_rates` (
    `id` CHAR(26) NOT NULL,
    `currency_id` CHAR(26) NOT NULL,
    `rate` DECIMAL(18, 6) NOT NULL,
    `day` CHAR(10) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `user_id` CHAR(26) NOT NULL,

    INDEX `exchange_rates_currency_id_day_created_at_idx`(`currency_id`, `day`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `barcode_formats` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `prefix` VARCHAR(8) NOT NULL,
    `layout` JSON NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,

    UNIQUE INDEX `barcode_formats_branch_id_prefix_key`(`branch_id`, `prefix`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `label_templates` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `layout` JSON NOT NULL,

    UNIQUE INDEX `label_templates_branch_id_key`(`branch_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `online_orders` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `phone` VARCHAR(20) NOT NULL,
    `status` VARCHAR(20) NOT NULL,
    `requested_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `pickup_at` DATETIME(3) NOT NULL,
    `payload` JSON NOT NULL,
    `reason` VARCHAR(200) NULL,
    `order_id` CHAR(26) NULL,

    UNIQUE INDEX `online_orders_token_hash_key`(`token_hash`),
    UNIQUE INDEX `online_orders_order_id_key`(`order_id`),
    INDEX `online_orders_branch_id_status_requested_at_idx`(`branch_id`, `status`, `requested_at`),
    INDEX `online_orders_branch_id_phone_idx`(`branch_id`, `phone`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `assistant_conversations` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `user_id` CHAR(26) NOT NULL,
    `topic` VARCHAR(32) NOT NULL,
    `date_from` CHAR(10) NOT NULL,
    `date_to` CHAR(10) NOT NULL,
    `cost` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `assistant_conversations_branch_id_user_id_created_at_idx`(`branch_id`, `user_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sync_logs` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `ref` VARCHAR(140) NOT NULL,
    `payload` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `sent_at` DATETIME(3) NULL,

    INDEX `sync_logs_branch_id_sent_at_idx`(`branch_id`, `sent_at`),
    UNIQUE INDEX `sync_logs_branch_id_ref_key`(`branch_id`, `ref`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_transfers` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `destination` CHAR(26) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `received_at` DATETIME(3) NULL,

    INDEX `stock_transfers_branch_id_created_at_idx`(`branch_id`, `created_at`),
    INDEX `stock_transfers_destination_received_at_idx`(`destination`, `received_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_transfer_items` (
    `id` CHAR(26) NOT NULL,
    `transfer_id` CHAR(26) NOT NULL,
    `ingredient_id` CHAR(26) NOT NULL,
    `code` VARCHAR(64) NOT NULL,
    `unit` VARCHAR(30) NOT NULL,
    `sent` INTEGER NOT NULL,
    `received` INTEGER NULL,
    `value` INTEGER NOT NULL,

    UNIQUE INDEX `stock_transfer_items_transfer_id_ingredient_id_key`(`transfer_id`, `ingredient_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `time_sessions` ADD CONSTRAINT `time_sessions_item_id_fkey` FOREIGN KEY (`item_id`) REFERENCES `order_items`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `time_session_segments` ADD CONSTRAINT `time_session_segments_session_id_fkey` FOREIGN KEY (`session_id`) REFERENCES `time_sessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `buffet_tickets` ADD CONSTRAINT `buffet_tickets_item_id_fkey` FOREIGN KEY (`item_id`) REFERENCES `order_items`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `buffet_rounds` ADD CONSTRAINT `buffet_rounds_ticket_id_fkey` FOREIGN KEY (`ticket_id`) REFERENCES `buffet_tickets`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exchange_rates` ADD CONSTRAINT `exchange_rates_currency_id_fkey` FOREIGN KEY (`currency_id`) REFERENCES `currencies`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_transfer_items` ADD CONSTRAINT `stock_transfer_items_transfer_id_fkey` FOREIGN KEY (`transfer_id`) REFERENCES `stock_transfers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
