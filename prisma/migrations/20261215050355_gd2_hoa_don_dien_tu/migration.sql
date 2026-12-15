-- AlterTable
ALTER TABLE `einvoices` ADD COLUMN `error_kind` VARCHAR(10) NULL,
    ADD COLUMN `last_attempt_at` DATETIME(3) NULL,
    ADD COLUMN `lookup_url` VARCHAR(500) NULL,
    ADD COLUMN `number` VARCHAR(20) NULL,
    ADD COLUMN `payload` JSON NULL,
    ADD COLUMN `provider_invoice_id` VARCHAR(100) NULL,
    ADD COLUMN `symbol` VARCHAR(20) NULL,
    MODIFY `status` ENUM('PENDING', 'SENDING', 'ISSUED', 'FAILED', 'CANCELLED', 'REPLACED', 'ADJUSTED') NOT NULL DEFAULT 'PENDING';

-- CreateTable
CREATE TABLE `einvoice_corrections` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `einvoice_id` CHAR(26) NOT NULL,
    `kind` ENUM('REPLACE', 'ADJUST', 'CANCEL') NOT NULL,
    `status` ENUM('PENDING', 'SENDING', 'ISSUED', 'FAILED', 'CANCELLED', 'REPLACED', 'ADJUSTED') NOT NULL DEFAULT 'PENDING',
    `reason` VARCHAR(255) NOT NULL,
    `buyer` JSON NULL,
    `lines` JSON NULL,
    `payload` JSON NULL,
    `provider_invoice_id` VARCHAR(100) NULL,
    `symbol` VARCHAR(20) NULL,
    `number` VARCHAR(20) NULL,
    `lookup_code` VARCHAR(100) NULL,
    `lookup_url` VARCHAR(500) NULL,
    `tax_authority_code` VARCHAR(100) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `error` VARCHAR(500) NULL,
    `error_kind` VARCHAR(10) NULL,
    `created_by` CHAR(26) NOT NULL,
    `approved_by` CHAR(26) NULL,
    `issued_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `einvoice_corrections_einvoice_id_idx`(`einvoice_id`),
    INDEX `einvoice_corrections_branch_id_created_at_idx`(`branch_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `connection_outages` (
    `id` CHAR(26) NOT NULL,
    `branch_id` CHAR(26) NOT NULL,
    `service` VARCHAR(30) NOT NULL,
    `started_at` DATETIME(3) NOT NULL,
    `ended_at` DATETIME(3) NULL,
    `failures` INTEGER NOT NULL DEFAULT 1,
    `last_error` VARCHAR(500) NULL,

    INDEX `connection_outages_branch_id_service_started_at_idx`(`branch_id`, `service`, `started_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `einvoice_corrections` ADD CONSTRAINT `einvoice_corrections_einvoice_id_fkey` FOREIGN KEY (`einvoice_id`) REFERENCES `einvoices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
