-- AlterTable
ALTER TABLE `subscription_count_changes` ADD COLUMN `decided_at` DATETIME(3) NULL,
    ADD COLUMN `decided_by_id` CHAR(36) NULL,
    ADD COLUMN `decision_note` VARCHAR(500) NULL,
    ADD COLUMN `status` ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING';

-- AddForeignKey
ALTER TABLE `subscription_count_changes` ADD CONSTRAINT `subscription_count_changes_decided_by_id_fkey` FOREIGN KEY (`decided_by_id`) REFERENCES `admin_users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
