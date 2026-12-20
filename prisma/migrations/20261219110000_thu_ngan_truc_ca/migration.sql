ALTER TABLE `sessions`
    ADD COLUMN `duty_cashier_id` CHAR(26) NULL,
    ADD COLUMN `duty_locked_at` DATETIME(3) NULL,
    ADD INDEX `sessions_duty_cashier_id_idx` (`duty_cashier_id`);
