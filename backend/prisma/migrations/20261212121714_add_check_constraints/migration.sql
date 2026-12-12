-- CHECK constraints Prisma cannot declare (Schema v2, section 6.1).
-- Applied only to columns without cascading foreign-key actions.

-- Subscriptions
ALTER TABLE `subscriptions`
  ADD CONSTRAINT `chk_subscriptions_dates` CHECK (`agreement_end` > `agreement_start`),
  ADD CONSTRAINT `chk_subscriptions_counts` CHECK (`agreed_student_count` >= 0 AND `current_student_count` >= 0),
  ADD CONSTRAINT `chk_subscriptions_rate` CHECK (`rate_per_student` >= 0);

ALTER TABLE `subscription_count_changes`
  ADD CONSTRAINT `chk_count_changes_counts` CHECK (`previous_count` >= 0 AND `new_count` >= 0);

-- Plans and rates
ALTER TABLE `billing_plans`
  ADD CONSTRAINT `chk_plans_amounts` CHECK (`default_rate` >= 0 AND `due_days` >= 0),
  ADD CONSTRAINT `chk_plans_gst` CHECK (`gst_rate` IS NULL OR (`gst_rate` >= 0 AND `gst_rate` <= 100));

ALTER TABLE `billing_rates`
  ADD CONSTRAINT `chk_rates_amount` CHECK (`rate_per_student` >= 0),
  ADD CONSTRAINT `chk_rates_dates` CHECK (`effective_to` IS NULL OR `effective_to` >= `effective_from`);

-- Proforma
ALTER TABLE `proforma_invoices`
  ADD CONSTRAINT `chk_proforma_amounts` CHECK (
    `gross_amount` >= 0 AND `discount_amount` >= 0 AND `taxable_amount` >= 0
    AND `tax_amount` >= 0 AND `estimated_total` >= 0),
  ADD CONSTRAINT `chk_proforma_period` CHECK (`period_end` >= `period_start`);

-- Final invoices
ALTER TABLE `invoices`
  ADD CONSTRAINT `chk_invoices_amounts` CHECK (
    `gross_amount` >= 0 AND `discount_amount` >= 0 AND `taxable_amount` >= 0
    AND `cgst_amount` >= 0 AND `sgst_amount` >= 0 AND `igst_amount` >= 0
    AND `total_amount` >= 0 AND `amount_paid` >= 0 AND `amount_credited` >= 0
    AND `credit_applied` >= 0),
  ADD CONSTRAINT `chk_invoices_period` CHECK (`period_end` >= `period_start`);

ALTER TABLE `invoice_schools`
  ADD CONSTRAINT `chk_invoice_schools_amounts` CHECK (
    `student_count` >= 0 AND `rate_per_student` >= 0 AND `gross_amount` >= 0
    AND `discount_amount` >= 0 AND `taxable_amount` >= 0 AND `cgst_amount` >= 0
    AND `sgst_amount` >= 0 AND `igst_amount` >= 0 AND `total_amount` >= 0);

ALTER TABLE `credit_notes`
  ADD CONSTRAINT `chk_credit_notes_amounts` CHECK (
    `amount` >= 0 AND `cgst_amount` >= 0 AND `sgst_amount` >= 0
    AND `igst_amount` >= 0 AND `tax_amount` >= 0);

-- Payments
ALTER TABLE `payments`
  ADD CONSTRAINT `chk_payments_amounts` CHECK (
    `amount_submitted` >= 0 AND (`amount_verified` IS NULL OR `amount_verified` >= 0));

ALTER TABLE `payment_allocations`
  ADD CONSTRAINT `chk_allocations_amount` CHECK (`amount` >= 0);

ALTER TABLE `receipts`
  ADD CONSTRAINT `chk_receipts_amount` CHECK (`amount_received` >= 0);

ALTER TABLE `receipt_items`
  ADD CONSTRAINT `chk_receipt_items_amounts` CHECK (`amount` >= 0 AND `balance_after` >= 0);

-- Discounts: percentage must be 0-100; fixed amount must be non-negative.
-- (discount_approvals has cascading FKs on proforma_id / proforma_school_id only;
--  `value` and `discount_type` are not FK columns, so a CHECK is allowed.)
ALTER TABLE `discount_approvals`
  ADD CONSTRAINT `chk_discount_value` CHECK (
    `value` >= 0 AND (`discount_type` <> 'PERCENTAGE' OR `value` <= 100)),
  ADD CONSTRAINT `chk_discount_computed` CHECK (`computed_amount` >= 0);

-- Numbering
ALTER TABLE `number_sequences`
  ADD CONSTRAINT `chk_sequences_value` CHECK (`last_value` >= 0);