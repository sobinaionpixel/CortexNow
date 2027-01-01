-- Local catch-up migration: schema changes from main commits b1e77e5 and 51571be
-- (role, tenant links, feature and page-permission tables) that shipped without a migration.
-- Additions only: nothing existing is dropped or altered destructively.

-- AlterTable
ALTER TABLE `admin_users` ADD COLUMN `client_tenant_id` CHAR(36) NULL,
    ADD COLUMN `tenant_id` CHAR(36) NULL,
    MODIFY `role` ENUM('SUPER_ADMIN', 'BUSINESS_OWNER') NOT NULL DEFAULT 'SUPER_ADMIN';
-- CreateTable
CREATE TABLE `ClientTenant` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(200) NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `status` ENUM('ACTIVE', 'SUSPENDED', 'CLOSED') NOT NULL DEFAULT 'ACTIVE',
    `plan_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ClientTenant_code_key`(`code`),
    INDEX `ClientTenant_plan_id_idx`(`plan_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ClientTenantFeature` (
    `id` CHAR(36) NOT NULL,
    `client_tenant_id` CHAR(36) NOT NULL,
    `feature_id` CHAR(36) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,

    UNIQUE INDEX `ClientTenantFeature_client_tenant_id_feature_id_key`(`client_tenant_id`, `feature_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Feature` (
    `id` CHAR(36) NOT NULL,
    `key` VARCHAR(80) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `description` VARCHAR(255) NULL,

    UNIQUE INDEX `Feature_key_key`(`key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `TenantFeature` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `feature_id` CHAR(36) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `adminUserId` CHAR(36) NULL,

    INDEX `TenantFeature_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `TenantFeature_tenant_id_feature_id_key`(`tenant_id`, `feature_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Page` (
    `id` CHAR(36) NOT NULL,
    `key` VARCHAR(80) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `route` VARCHAR(255) NOT NULL,
    `section` VARCHAR(100) NOT NULL,

    UNIQUE INDEX `Page_key_key`(`key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `RoleTemplate` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `name` VARCHAR(150) NOT NULL,

    INDEX `RoleTemplate_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `RoleTemplate_tenant_id_name_key`(`tenant_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `RolePagePermission` (
    `id` CHAR(36) NOT NULL,
    `role_template_id` CHAR(36) NOT NULL,
    `page_id` CHAR(36) NOT NULL,
    `can_view` BOOLEAN NOT NULL DEFAULT false,

    INDEX `RolePagePermission_role_template_id_idx`(`role_template_id`),
    UNIQUE INDEX `RolePagePermission_role_template_id_page_id_key`(`role_template_id`, `page_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `admin_users` ADD CONSTRAINT `admin_users_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `admin_users` ADD CONSTRAINT `admin_users_client_tenant_id_fkey` FOREIGN KEY (`client_tenant_id`) REFERENCES `ClientTenant`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ClientTenant` ADD CONSTRAINT `ClientTenant_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `billing_plans`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ClientTenantFeature` ADD CONSTRAINT `ClientTenantFeature_client_tenant_id_fkey` FOREIGN KEY (`client_tenant_id`) REFERENCES `ClientTenant`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ClientTenantFeature` ADD CONSTRAINT `ClientTenantFeature_feature_id_fkey` FOREIGN KEY (`feature_id`) REFERENCES `Feature`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TenantFeature` ADD CONSTRAINT `TenantFeature_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TenantFeature` ADD CONSTRAINT `TenantFeature_feature_id_fkey` FOREIGN KEY (`feature_id`) REFERENCES `Feature`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TenantFeature` ADD CONSTRAINT `TenantFeature_adminUserId_fkey` FOREIGN KEY (`adminUserId`) REFERENCES `admin_users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RoleTemplate` ADD CONSTRAINT `RoleTemplate_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RolePagePermission` ADD CONSTRAINT `RolePagePermission_role_template_id_fkey` FOREIGN KEY (`role_template_id`) REFERENCES `RoleTemplate`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RolePagePermission` ADD CONSTRAINT `RolePagePermission_page_id_fkey` FOREIGN KEY (`page_id`) REFERENCES `Page`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
