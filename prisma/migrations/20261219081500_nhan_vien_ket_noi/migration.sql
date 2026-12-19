-- CreateTable
CREATE TABLE `employees` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `user_id` CHAR(26) NULL,
    `name` VARCHAR(120) NOT NULL,
    `title` VARCHAR(100) NOT NULL,
    `joined` CHAR(10) NOT NULL,
    `left_on` CHAR(10) NULL,

    INDEX `employees_branch_id_joined_idx`(`branch_id`, `joined`),
    UNIQUE INDEX `employees_branch_id_user_id_key`(`branch_id`, `user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `work_shifts` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `start` INTEGER NOT NULL,
    `end` INTEGER NOT NULL,
    `window` INTEGER NOT NULL DEFAULT 60,
    `break_min` INTEGER NOT NULL DEFAULT 0,

    UNIQUE INDEX `work_shifts_branch_id_name_key`(`branch_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `schedules` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `employee_id` CHAR(26) NOT NULL,
    `shift_id` CHAR(26) NOT NULL,
    `day` CHAR(10) NOT NULL,

    INDEX `schedules_branch_id_day_idx`(`branch_id`, `day`),
    UNIQUE INDEX `schedules_employee_id_day_shift_id_key`(`employee_id`, `day`, `shift_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `timesheets` (
    `schedule_id` CHAR(26) NOT NULL,
    `status` VARCHAR(12) NOT NULL,
    `arrived` INTEGER NULL,
    `departed` INTEGER NULL,
    `violation` VARCHAR(120) NOT NULL DEFAULT '',
    `fine` INTEGER NOT NULL DEFAULT 0,
    `source` VARCHAR(12) NOT NULL,
    `recorded_by` CHAR(26) NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`schedule_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `commissions` (
    `id` CHAR(26) NOT NULL,
    `employee_id` CHAR(26) NOT NULL,
    `effective` CHAR(10) NOT NULL,
    `basis` VARCHAR(10) NOT NULL,
    `rate` INTEGER NOT NULL,
    `overtime_bp` INTEGER NOT NULL,
    `extra` INTEGER NOT NULL,
    `deduction` INTEGER NOT NULL,
    `bonus_bp` INTEGER NOT NULL,
    `targets` JSON NOT NULL,

    UNIQUE INDEX `commissions_employee_id_effective_key`(`employee_id`, `effective`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payrolls` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `start` CHAR(10) NOT NULL,
    `end` CHAR(10) NOT NULL,
    `status` VARCHAR(12) NOT NULL,
    `created_by` CHAR(26) NOT NULL,
    `locked_at` DATETIME(3) NULL,

    UNIQUE INDEX `payrolls_branch_id_start_end_key`(`branch_id`, `start`, `end`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payroll_items` (
    `id` CHAR(26) NOT NULL,
    `payroll_id` CHAR(26) NOT NULL,
    `employee_id` CHAR(26) NOT NULL,
    `summary` JSON NOT NULL,
    `net` INTEGER NOT NULL,
    `advance` INTEGER NOT NULL DEFAULT 0,
    `voucher_id` CHAR(26) NULL,
    `paid_at` DATETIME(3) NULL,

    UNIQUE INDEX `payroll_items_payroll_id_employee_id_key`(`payroll_id`, `employee_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `wage_advances` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `employee_id` CHAR(26) NOT NULL,
    `day` CHAR(10) NOT NULL,
    `amount` INTEGER NOT NULL,
    `voucher_id` CHAR(26) NOT NULL,

    UNIQUE INDEX `wage_advances_voucher_id_key`(`voucher_id`),
    INDEX `wage_advances_branch_id_day_idx`(`branch_id`, `day`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `guest_policies` (
    `branch_id` CHAR(26) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `auto_send` BOOLEAN NOT NULL DEFAULT false,
    `auto_pay` BOOLEAN NOT NULL DEFAULT false,
    `voice` BOOLEAN NOT NULL DEFAULT false,
    `booking` BOOLEAN NOT NULL DEFAULT false,
    `invoice` BOOLEAN NOT NULL DEFAULT false,
    `radius` INTEGER NOT NULL DEFAULT 0,
    `lat` DOUBLE NULL,
    `lng` DOUBLE NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,
    `hidden` JSON NOT NULL,
    `operator_id` CHAR(26) NOT NULL,

    PRIMARY KEY (`branch_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `qr_order_requests` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `table_id` CHAR(26) NOT NULL,
    `table_name` VARCHAR(160) NOT NULL,
    `order_id` CHAR(26) NULL,
    `token_hash` CHAR(64) NOT NULL,
    `kind` VARCHAR(12) NOT NULL,
    `status` VARCHAR(16) NOT NULL,
    `lines` JSON NOT NULL,
    `prepaid` BOOLEAN NOT NULL DEFAULT false,
    `expires_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `resolved_by` CHAR(26) NULL,

    UNIQUE INDEX `qr_order_requests_token_hash_key`(`token_hash`),
    INDEX `qr_order_requests_branch_id_status_expires_at_idx`(`branch_id`, `status`, `expires_at`),
    INDEX `qr_order_requests_order_id_idx`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `guest_forms` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `kind` VARCHAR(12) NOT NULL,
    `order_id` CHAR(26) NULL,
    `token_hash` CHAR(64) NOT NULL,
    `payload` JSON NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `used_at` DATETIME(3) NULL,
    `status` VARCHAR(16) NOT NULL,

    UNIQUE INDEX `guest_forms_token_hash_key`(`token_hash`),
    INDEX `guest_forms_branch_id_status_idx`(`branch_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bank_credits` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `reference` VARCHAR(100) NOT NULL,
    `memo` VARCHAR(160) NOT NULL,
    `amount` INTEGER NOT NULL,
    `order_id` CHAR(26) NULL,
    `payment_id` CHAR(26) NULL,
    `status` VARCHAR(16) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `bank_credits_payment_id_key`(`payment_id`),
    INDEX `bank_credits_branch_id_status_idx`(`branch_id`, `status`),
    UNIQUE INDEX `bank_credits_branch_id_reference_key`(`branch_id`, `reference`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `message_templates` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `channel` VARCHAR(10) NOT NULL,
    `event` VARCHAR(32) NOT NULL,
    `body` VARCHAR(1500) NOT NULL,
    `destination` VARCHAR(200) NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,

    UNIQUE INDEX `message_templates_branch_id_channel_event_key`(`branch_id`, `channel`, `event`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `message_logs` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `dedupe_key` CHAR(64) NOT NULL,
    `channel` VARCHAR(10) NOT NULL,
    `event` VARCHAR(32) NOT NULL,
    `destination` VARCHAR(200) NOT NULL,
    `body` VARCHAR(2000) NOT NULL,
    `sent_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `message_logs_dedupe_key_key`(`dedupe_key`),
    INDEX `message_logs_branch_id_created_at_idx`(`branch_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `schedules` ADD CONSTRAINT `schedules_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `schedules` ADD CONSTRAINT `schedules_shift_id_fkey` FOREIGN KEY (`shift_id`) REFERENCES `work_shifts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `timesheets` ADD CONSTRAINT `timesheets_schedule_id_fkey` FOREIGN KEY (`schedule_id`) REFERENCES `schedules`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `commissions` ADD CONSTRAINT `commissions_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payroll_items` ADD CONSTRAINT `payroll_items_payroll_id_fkey` FOREIGN KEY (`payroll_id`) REFERENCES `payrolls`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payroll_items` ADD CONSTRAINT `payroll_items_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
