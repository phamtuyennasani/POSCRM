CREATE TABLE `login_devices` (
    `id` CHAR(26) NOT NULL,
    `key_hash` CHAR(64) NOT NULL,
    `kind` VARCHAR(10) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `user_id` CHAR(26) NOT NULL,
    `state` VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    `requested_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `decided_at` DATETIME(3) NULL,
    `decided_by` VARCHAR(100) NULL,
    `last_login_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `login_devices_key_hash_key`(`key_hash`),
    INDEX `login_devices_branch_id_state_idx`(`branch_id`, `state`),
    INDEX `login_devices_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `login_devices`
    ADD CONSTRAINT `login_devices_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `login_devices_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `sessions`
    ADD COLUMN `device_id` CHAR(26) NULL,
    ADD INDEX `sessions_device_id_idx` (`device_id`),
    ADD CONSTRAINT `sessions_device_id_fkey` FOREIGN KEY (`device_id`) REFERENCES `login_devices`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
