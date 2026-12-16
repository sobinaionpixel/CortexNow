-- Refine catalog pricing and allow one-time proformas without subscriptions.
ALTER TABLE `proforma_items` MODIFY `item_type` ENUM('SUBSCRIPTION','CATALOG_ITEM','DISCOUNT','ADJUSTMENT','TAX') NOT NULL;
ALTER TABLE `invoice_items` MODIFY `item_type` ENUM('SUBSCRIPTION','CATALOG_ITEM','DISCOUNT','ADJUSTMENT','TAX') NOT NULL;

ALTER TABLE `billing_plans`
  ADD COLUMN `pricing_basis` VARCHAR(50) NOT NULL DEFAULT 'FIXED_AMOUNT';

ALTER TABLE `subscriptions`
  ADD COLUMN `custom_interval_months` INT NULL;

ALTER TABLE `proforma_invoices`
  ADD COLUMN `plan_id` CHAR(36) NULL;

ALTER TABLE `proforma_invoices`
  ADD CONSTRAINT `proforma_invoices_plan_id_fkey`
  FOREIGN KEY (`plan_id`) REFERENCES `billing_plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX `proforma_invoices_plan_id_idx` ON `proforma_invoices`(`plan_id`);
