CREATE TABLE `print_agents` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `code_hash` CHAR(64) NULL,
    `code_expires_at` DATETIME(3) NULL,
    `key_hash` CHAR(64) NULL,
    `computer` VARCHAR(100) NULL,
    `version` VARCHAR(40) NULL,
    `devices` JSON NULL,
    `scan_requested_at` DATETIME(3) NULL,
    `scanned_at` DATETIME(3) NULL,
    `online` BOOLEAN NOT NULL DEFAULT false,
    `paired_at` DATETIME(3) NULL,
    `last_seen_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `print_agents_code_hash_key`(`code_hash`),
    UNIQUE INDEX `print_agents_key_hash_key`(`key_hash`),
    INDEX `print_agents_branch_id_idx`(`branch_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `print_agents`
    ADD CONSTRAINT `print_agents_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `printers`
    ADD COLUMN `via` VARCHAR(10) NOT NULL DEFAULT 'server',
    ADD COLUMN `agent_id` CHAR(26) NULL,
    ADD COLUMN `windows_name` VARCHAR(255) NULL,
    ADD INDEX `printers_agent_id_fkey` (`agent_id`),
    ADD CONSTRAINT `printers_agent_id_fkey` FOREIGN KEY (`agent_id`) REFERENCES `print_agents`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `outbox_jobs`
    MODIFY `status` ENUM('PENDING', 'RUNNING', 'RETRYING', 'DONE', 'FAILED', 'WAITING', 'SENT', 'HELD') NOT NULL DEFAULT 'PENDING',
    ADD COLUMN `printer_id` CHAR(26) NULL,
    ADD COLUMN `round` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `released_at` DATETIME(3) NULL,
    ADD COLUMN `maybe_printed_by` CHAR(26) NULL,
    ADD INDEX `outbox_jobs_printer_id_status_idx` (`printer_id`, `status`);
