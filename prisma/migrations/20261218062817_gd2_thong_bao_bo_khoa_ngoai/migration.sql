-- DropForeignKey
ALTER TABLE `notifications` DROP FOREIGN KEY `notifications_order_id_fkey`;

-- DropIndex
DROP INDEX `notifications_order_id_idx` ON `notifications`;

-- CreateIndex
CREATE INDEX `order_items_split_from_id_idx` ON `order_items`(`split_from_id`);
