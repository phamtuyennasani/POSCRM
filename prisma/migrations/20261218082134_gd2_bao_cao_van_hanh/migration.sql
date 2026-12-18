-- AlterTable
ALTER TABLE `orders` ADD COLUMN `first_provisional_at` DATETIME(3) NULL;

-- CreateIndex
CREATE INDEX `order_items_cancelled_at_idx` ON `order_items`(`cancelled_at`);

-- CreateIndex
CREATE INDEX `orders_branch_id_completed_at_idx` ON `orders`(`branch_id`, `completed_at`);

-- Đơn đã in tạm tính từ trước: lấy lần in đầu tiên trong nhật ký thao tác
UPDATE `orders` o
JOIN (
    SELECT `entity_id`, MIN(`created_at`) AS `first_at`
    FROM `audit_logs`
    WHERE `entity_type` = 'order' AND `action` = 'order.provisional' AND `entity_id` IS NOT NULL
    GROUP BY `entity_id`
) a ON a.`entity_id` = o.`id`
SET o.`first_provisional_at` = a.`first_at`;

UPDATE `orders` SET `first_provisional_at` = `provisional_at`
WHERE `first_provisional_at` IS NULL AND `provisional_at` IS NOT NULL;
