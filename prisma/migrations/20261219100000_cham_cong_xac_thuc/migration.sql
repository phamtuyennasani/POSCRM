-- CreateTable
CREATE TABLE `clock_devices` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `employee_id` CHAR(26) NOT NULL,
    `fingerprint` CHAR(64) NOT NULL,
    `state` VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `clock_devices_branch_id_employee_id_state_idx`(`branch_id`, `employee_id`, `state`),
    UNIQUE INDEX `clock_devices_branch_id_fingerprint_key`(`branch_id`, `fingerprint`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `clock_proofs` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `schedule_id` CHAR(26) NOT NULL,
    `device_id` CHAR(26) NOT NULL,
    `action` VARCHAR(3) NOT NULL,
    `qr_slot` INTEGER NOT NULL,
    `captured_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expires_at` DATETIME(3) NOT NULL,
    `photo_hash` CHAR(64) NULL,
    `photo` MEDIUMBLOB NULL,

    INDEX `clock_proofs_expires_at_idx`(`expires_at`),
    UNIQUE INDEX `clock_proofs_schedule_id_action_key`(`schedule_id`, `action`),
    UNIQUE INDEX `clock_proofs_device_id_qr_slot_key`(`device_id`, `qr_slot`),
    UNIQUE INDEX `clock_proofs_branch_id_photo_hash_key`(`branch_id`, `photo_hash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `clock_devices` ADD CONSTRAINT `clock_devices_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `clock_proofs` ADD CONSTRAINT `clock_proofs_schedule_id_fkey` FOREIGN KEY (`schedule_id`) REFERENCES `schedules`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `clock_proofs` ADD CONSTRAINT `clock_proofs_device_id_fkey` FOREIGN KEY (`device_id`) REFERENCES `clock_devices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
