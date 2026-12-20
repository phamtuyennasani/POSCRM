CREATE TABLE `payment_requests` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `order_id` CHAR(26) NOT NULL,
    `active_order_id` CHAR(26) NULL,
    `requested_by` CHAR(26) NOT NULL,
    `method` VARCHAR(10) NOT NULL,
    `invoice` BOOLEAN NOT NULL DEFAULT false,
    `status` VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `accepted_at` DATETIME(3) NULL,
    `accepted_by` CHAR(26) NULL,
    `closed_at` DATETIME(3) NULL,
    UNIQUE INDEX `payment_requests_active_order_id_key`(`active_order_id`),
    INDEX `payment_requests_branch_id_requested_by_created_at_idx`(`branch_id`, `requested_by`, `created_at`),
    INDEX `payment_requests_order_id_idx`(`order_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `payment_requests_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
