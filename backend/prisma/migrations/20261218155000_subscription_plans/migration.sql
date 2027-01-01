-- The SubscriptionPlan model, ProductEngagement.subscriptionPlanId and
-- ProformaInvoice.previousVersionData were added to schema.prisma without a
-- migration. Runs before 20261218160000_subscription_plan_installment_count,
-- which adds installment_count to this table.

CREATE TABLE `subscription_plans` (
    `id` CHAR(36) NOT NULL,
    `plan_id` CHAR(36) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `description` TEXT NULL,
    `pricing_basis` VARCHAR(30) NOT NULL DEFAULT 'FIXED_AMOUNT',
    `billing_cycle` ENUM('ONE_TIME', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'CUSTOM') NOT NULL,
    `custom_interval_months` INTEGER NULL,
    `base_rate` DECIMAL(14, 2) NOT NULL,
    `gst_rate` DECIMAL(5, 2) NULL,
    `due_days` INTEGER NOT NULL DEFAULT 15,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `subscription_plans_plan_id_idx`(`plan_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `subscription_plans`
  ADD CONSTRAINT `subscription_plans_plan_id_fkey`
    FOREIGN KEY (`plan_id`) REFERENCES `billing_plans`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `product_engagements`
  ADD COLUMN `subscription_plan_id` CHAR(36) NULL,
  ADD INDEX `product_engagements_subscription_plan_id_idx`(`subscription_plan_id`),
  ADD CONSTRAINT `product_engagements_subscription_plan_id_fkey`
    FOREIGN KEY (`subscription_plan_id`) REFERENCES `subscription_plans`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `proforma_invoices`
  ADD COLUMN `previous_version_data` JSON NULL;
