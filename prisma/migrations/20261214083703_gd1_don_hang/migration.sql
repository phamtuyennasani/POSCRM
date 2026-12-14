-- CreateTable
CREATE TABLE `orders` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `code` VARCHAR(30) NOT NULL,
    `type` ENUM('DINE_IN', 'TAKEAWAY', 'DELIVERY') NOT NULL DEFAULT 'DINE_IN',
    `status` ENUM('OPEN', 'COMPLETED', 'CANCELLED', 'MERGED') NOT NULL DEFAULT 'OPEN',
    `payment_status` ENUM('UNPAID', 'PARTIAL', 'PAID') NOT NULL DEFAULT 'UNPAID',
    `business_day` CHAR(10) NOT NULL,
    `guest_count` INTEGER NOT NULL DEFAULT 1,
    `note` VARCHAR(500) NULL,
    `queue_number` INTEGER NULL,
    `staff_id` CHAR(26) NULL,
    `created_by` CHAR(26) NULL,
    `customer_id` CHAR(26) NULL,
    `items_total` INTEGER NOT NULL DEFAULT 0,
    `order_discount` INTEGER NOT NULL DEFAULT 0,
    `surcharge_total` INTEGER NOT NULL DEFAULT 0,
    `tax_total` INTEGER NOT NULL DEFAULT 0,
    `tax_added` INTEGER NOT NULL DEFAULT 0,
    `rounding` INTEGER NOT NULL DEFAULT 0,
    `total` INTEGER NOT NULL DEFAULT 0,
    `paid_total` INTEGER NOT NULL DEFAULT 0,
    `provisional_count` INTEGER NOT NULL DEFAULT 0,
    `provisional_at` DATETIME(3) NULL,
    `merged_into_id` CHAR(26) NULL,
    `cancel_reason` VARCHAR(255) NULL,
    `cancelled_by` CHAR(26) NULL,
    `cancelled_at` DATETIME(3) NULL,
    `completed_at` DATETIME(3) NULL,
    `shift_id` CHAR(26) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `opened_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `orders_branch_id_status_idx`(`branch_id`, `status`),
    INDEX `orders_branch_id_business_day_idx`(`branch_id`, `business_day`),
    UNIQUE INDEX `orders_branch_id_code_key`(`branch_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `order_tables` (
    `id` CHAR(26) NOT NULL,
    `order_id` CHAR(26) NOT NULL,
    `table_id` CHAR(26) NOT NULL,
    `joined_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `released_at` DATETIME(3) NULL,

    INDEX `order_tables_order_id_idx`(`order_id`),
    INDEX `order_tables_table_id_released_at_idx`(`table_id`, `released_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `order_items` (
    `id` CHAR(26) NOT NULL,
    `order_id` CHAR(26) NOT NULL,
    `product_id` CHAR(26) NULL,
    `variant_id` CHAR(26) NULL,
    `parent_id` CHAR(26) NULL,
    `split_from_id` CHAR(26) NULL,
    `name` VARCHAR(200) NOT NULL,
    `unit` VARCHAR(20) NOT NULL DEFAULT 'phần',
    `unit_price` INTEGER NOT NULL,
    `quantity` DECIMAL(10, 3) NOT NULL,
    `by_weight` BOOLEAN NOT NULL DEFAULT false,
    `pending_weight` BOOLEAN NOT NULL DEFAULT false,
    `modifier_total` INTEGER NOT NULL DEFAULT 0,
    `discount` INTEGER NOT NULL DEFAULT 0,
    `discount_reason` VARCHAR(255) NULL,
    `amount` INTEGER NOT NULL DEFAULT 0,
    `tax_rate_code` VARCHAR(10) NOT NULL DEFAULT 'DEFAULT',
    `tax_rate_bp` INTEGER NULL,
    `station_id` CHAR(26) NULL,
    `note` VARCHAR(255) NULL,
    `priority` BOOLEAN NOT NULL DEFAULT false,
    `takeaway` BOOLEAN NOT NULL DEFAULT false,
    `status` ENUM('PENDING_CONFIRM', 'DRAFT', 'SENT', 'PREPARING', 'READY', 'SERVED', 'CANCELLED') NOT NULL DEFAULT 'DRAFT',
    `source` ENUM('CASHIER', 'WAITER', 'QR') NOT NULL DEFAULT 'CASHIER',
    `kitchen_ticket_id` CHAR(26) NULL,
    `sent_at` DATETIME(3) NULL,
    `served_qty` DECIMAL(10, 3) NOT NULL DEFAULT 0,
    `returned_qty` DECIMAL(10, 3) NOT NULL DEFAULT 0,
    `cancel_reason` VARCHAR(255) NULL,
    `cancelled_by` CHAR(26) NULL,
    `cancel_approved_by` CHAR(26) NULL,
    `cancelled_at` DATETIME(3) NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `created_by` CHAR(26) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `order_items_order_id_status_idx`(`order_id`, `status`),
    INDEX `order_items_parent_id_idx`(`parent_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `order_item_modifiers` (
    `id` CHAR(26) NOT NULL,
    `item_id` CHAR(26) NOT NULL,
    `modifier_id` CHAR(26) NULL,
    `group_name` VARCHAR(100) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `price` INTEGER NOT NULL DEFAULT 0,
    `quantity` INTEGER NOT NULL DEFAULT 1,

    INDEX `order_item_modifiers_item_id_idx`(`item_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `kitchen_tickets` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `order_id` CHAR(26) NOT NULL,
    `station_id` CHAR(26) NULL,
    `kind` ENUM('ORDER', 'CANCEL', 'REMIND', 'NOTICE') NOT NULL DEFAULT 'ORDER',
    `batch` INTEGER NOT NULL DEFAULT 1,
    `lines` JSON NOT NULL,
    `print_job_id` CHAR(26) NULL,
    `created_by` CHAR(26) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `kitchen_tickets_order_id_idx`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `cancel_reasons` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `kind` ENUM('ITEM', 'ORDER') NOT NULL DEFAULT 'ITEM',
    `text` VARCHAR(150) NOT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `default_order_items` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `product_id` CHAR(26) NOT NULL,
    `variant_id` CHAR(26) NULL,
    `quantity` DECIMAL(10, 3) NOT NULL DEFAULT 1,
    `per_guest` BOOLEAN NOT NULL DEFAULT false,
    `order_types` JSON NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `item_returns` (
    `id` CHAR(26) NOT NULL,
    `order_id` CHAR(26) NOT NULL,
    `item_id` CHAR(26) NOT NULL,
    `quantity` DECIMAL(10, 3) NOT NULL,
    `reason` VARCHAR(255) NULL,
    `created_by` CHAR(26) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `item_returns_order_id_idx`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `idempotency_keys` (
    `key` VARCHAR(100) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `scope` VARCHAR(50) NOT NULL,
    `response` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idempotency_keys_created_at_idx`(`created_at`),
    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `orders` ADD CONSTRAINT `orders_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_tables` ADD CONSTRAINT `order_tables_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_tables` ADD CONSTRAINT `order_tables_table_id_fkey` FOREIGN KEY (`table_id`) REFERENCES `tables`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `order_items`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_kitchen_ticket_id_fkey` FOREIGN KEY (`kitchen_ticket_id`) REFERENCES `kitchen_tickets`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_item_modifiers` ADD CONSTRAINT `order_item_modifiers_item_id_fkey` FOREIGN KEY (`item_id`) REFERENCES `order_items`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `kitchen_tickets` ADD CONSTRAINT `kitchen_tickets_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `kitchen_tickets` ADD CONSTRAINT `kitchen_tickets_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cancel_reasons` ADD CONSTRAINT `cancel_reasons_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `default_order_items` ADD CONSTRAINT `default_order_items_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `item_returns` ADD CONSTRAINT `item_returns_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
