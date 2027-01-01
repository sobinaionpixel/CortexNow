-- Developer admin: a role template per client, and per-admin page and feature
-- permissions. Matches the schema change in "updated new developer-admin",
-- which came without a migration. Adds only; nothing is removed.

-- AlterTable
ALTER TABLE `admin_users` ADD COLUMN `role_template_id` CHAR(36) NULL;

-- AlterTable
ALTER TABLE `RoleTemplate` ADD COLUMN `client_tenant_id` CHAR(36) NULL,
    MODIFY `tenant_id` CHAR(36) NULL;

-- CreateTable
CREATE TABLE `AdminPagePermission` (
    `id` CHAR(36) NOT NULL,
    `admin_user_id` CHAR(36) NOT NULL,
    `page_id` CHAR(36) NOT NULL,
    `can_view` BOOLEAN NOT NULL DEFAULT false,

    UNIQUE INDEX `AdminPagePermission_admin_user_id_page_id_key`(`admin_user_id`, `page_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AdminFeaturePermission` (
    `id` CHAR(36) NOT NULL,
    `admin_user_id` CHAR(36) NOT NULL,
    `feature_id` CHAR(36) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,

    UNIQUE INDEX `AdminFeaturePermission_admin_user_id_feature_id_key`(`admin_user_id`, `feature_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `RoleTemplate_client_tenant_id_idx` ON `RoleTemplate`(`client_tenant_id`);

-- AddForeignKey
ALTER TABLE `admin_users` ADD CONSTRAINT `admin_users_role_template_id_fkey` FOREIGN KEY (`role_template_id`) REFERENCES `RoleTemplate`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RoleTemplate` ADD CONSTRAINT `RoleTemplate_client_tenant_id_fkey` FOREIGN KEY (`client_tenant_id`) REFERENCES `ClientTenant`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AdminPagePermission` ADD CONSTRAINT `AdminPagePermission_admin_user_id_fkey` FOREIGN KEY (`admin_user_id`) REFERENCES `admin_users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AdminPagePermission` ADD CONSTRAINT `AdminPagePermission_page_id_fkey` FOREIGN KEY (`page_id`) REFERENCES `Page`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AdminFeaturePermission` ADD CONSTRAINT `AdminFeaturePermission_admin_user_id_fkey` FOREIGN KEY (`admin_user_id`) REFERENCES `admin_users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AdminFeaturePermission` ADD CONSTRAINT `AdminFeaturePermission_feature_id_fkey` FOREIGN KEY (`feature_id`) REFERENCES `Feature`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
