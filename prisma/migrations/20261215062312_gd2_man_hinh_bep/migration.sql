-- AlterTable
ALTER TABLE `order_items` ADD COLUMN `ready_at` DATETIME(3) NULL,
    ADD COLUMN `ready_qty` DECIMAL(10, 3) NOT NULL DEFAULT 0,
    ADD COLUMN `reminded_at` DATETIME(3) NULL,
    ADD COLUMN `started_at` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `products` ADD COLUMN `kitchen_hidden` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `sold_out_at` DATETIME(3) NULL,
    ADD COLUMN `sold_out_by` CHAR(26) NULL;
