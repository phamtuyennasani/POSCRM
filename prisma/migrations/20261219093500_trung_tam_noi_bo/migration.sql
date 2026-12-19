-- CreateTable
CREATE TABLE `hub_records` (
    `branch_id` CHAR(26) NOT NULL,
    `ref` VARCHAR(140) NOT NULL,
    `day` CHAR(10) NOT NULL,
    `kind` VARCHAR(20) NOT NULL,
    `payload` JSON NOT NULL,
    `received_at` DATETIME(3) NOT NULL,

    INDEX `hub_records_branch_id_day_kind_idx`(`branch_id`, `day`, `kind`),
    PRIMARY KEY (`branch_id`, `ref`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
