-- Add engagement_id and installment_schedule_id to proforma_invoices
ALTER TABLE `proforma_invoices`
  ADD COLUMN `engagement_id` CHAR(36) NULL,
  ADD COLUMN `installment_schedule_id` CHAR(36) NULL;

-- Unique constraint: one proforma per installment
ALTER TABLE `proforma_invoices`
  ADD CONSTRAINT `proforma_invoices_installment_schedule_id_key` UNIQUE (`installment_schedule_id`);

-- Indexes for the new columns
CREATE INDEX `proforma_invoices_engagement_id_idx` ON `proforma_invoices`(`engagement_id`);

-- FK: proforma_invoices -> product_engagements
ALTER TABLE `proforma_invoices`
  ADD CONSTRAINT `proforma_invoices_engagement_id_fkey`
  FOREIGN KEY (`engagement_id`) REFERENCES `product_engagements`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- FK: proforma_invoices -> installment_schedules
ALTER TABLE `proforma_invoices`
  ADD CONSTRAINT `proforma_invoices_installment_schedule_id_fkey`
  FOREIGN KEY (`installment_schedule_id`) REFERENCES `installment_schedules`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- Unique constraint: one installment number per engagement
ALTER TABLE `installment_schedules`
  ADD CONSTRAINT `installment_schedules_engagement_id_installment_number_key`
  UNIQUE (`engagement_id`, `installment_number`);
