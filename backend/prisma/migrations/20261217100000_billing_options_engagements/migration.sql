-- Add INSTALLMENT to ChargeType enum
ALTER TABLE `billing_plans` MODIFY COLUMN `charge_type` ENUM('ONE_TIME', 'INSTALLMENT', 'RECURRING') NOT NULL DEFAULT 'RECURRING';

-- CreateTable: billing_options
CREATE TABLE `billing_options` (
    `id` CHAR(36) NOT NULL,
    `plan_id` CHAR(36) NOT NULL,
    `charge_type` ENUM('ONE_TIME', 'INSTALLMENT', 'RECURRING') NOT NULL,
    `installment_count` INTEGER NULL,
    `installment_frequency` ENUM('MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'CUSTOM') NULL,
    `installment_interval_months` INTEGER NULL,
    `billing_cycle` ENUM('MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'CUSTOM') NULL,
    `subscription_duration_months` INTEGER NULL,
    `custom_interval_months` INTEGER NULL,
    `rate` DECIMAL(14, 2) NULL,
    `gst_rate` DECIMAL(5, 2) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `notes` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `billing_options_plan_id_idx`(`plan_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: product_engagements
CREATE TABLE `product_engagements` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NULL,
    `billing_option_id` CHAR(36) NOT NULL,
    `agreed_rate` DECIMAL(14, 2) NOT NULL,
    `agreed_gst_rate` DECIMAL(5, 2) NULL,
    `quantity` INTEGER NOT NULL DEFAULT 1,
    `status` ENUM('ACTIVE', 'COMPLETED', 'CANCELLED', 'SUSPENDED') NOT NULL DEFAULT 'ACTIVE',
    `start_date` DATE NOT NULL,
    `end_date` DATE NULL,
    `notes` VARCHAR(500) NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `product_engagements_tenant_id_idx`(`tenant_id`),
    INDEX `product_engagements_billing_option_id_idx`(`billing_option_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: installment_schedules
CREATE TABLE `installment_schedules` (
    `id` CHAR(36) NOT NULL,
    `engagement_id` CHAR(36) NOT NULL,
    `installment_number` INTEGER NOT NULL,
    `due_date` DATE NOT NULL,
    `amount` DECIMAL(14, 2) NOT NULL,
    `status` ENUM('PENDING', 'PAID', 'OVERDUE', 'WAIVED') NOT NULL DEFAULT 'PENDING',
    `paid_at` DATETIME(3) NULL,
    `paid_amount` DECIMAL(14, 2) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `installment_schedules_engagement_id_idx`(`engagement_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey: billing_options -> billing_plans
ALTER TABLE `billing_options` ADD CONSTRAINT `billing_options_plan_id_fkey`
    FOREIGN KEY (`plan_id`) REFERENCES `billing_plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey: product_engagements -> tenants
ALTER TABLE `product_engagements` ADD CONSTRAINT `product_engagements_tenant_id_fkey`
    FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey: product_engagements -> billing_options
ALTER TABLE `product_engagements` ADD CONSTRAINT `product_engagements_billing_option_id_fkey`
    FOREIGN KEY (`billing_option_id`) REFERENCES `billing_options`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey: installment_schedules -> product_engagements
ALTER TABLE `installment_schedules` ADD CONSTRAINT `installment_schedules_engagement_id_fkey`
    FOREIGN KEY (`engagement_id`) REFERENCES `product_engagements`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
