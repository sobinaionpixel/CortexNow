-- ============================================================
-- Move all pricing / commercial terms from BillingPlan to
-- ProductEngagement. BillingPlan becomes a pure catalog
-- (identity + description only).
-- ============================================================

-- Step 1: Add new commercial columns to product_engagements
ALTER TABLE product_engagements
  ADD COLUMN plan_id CHAR(36) NOT NULL DEFAULT '' AFTER tenant_id,
  MODIFY COLUMN billing_option_id CHAR(36) NULL,
  ADD COLUMN pricing_basis VARCHAR(50) NOT NULL DEFAULT 'FIXED_AMOUNT' AFTER billing_option_id,
  ADD COLUMN unit_description VARCHAR(100) NULL AFTER pricing_basis,
  ADD COLUMN charge_type ENUM('ONE_TIME','INSTALLMENT','RECURRING','CUSTOM') NOT NULL DEFAULT 'ONE_TIME' AFTER unit_description,
  ADD COLUMN billing_cycle ENUM('ONE_TIME','MONTHLY','QUARTERLY','HALF_YEARLY','ANNUAL','CUSTOM') NULL AFTER charge_type,
  ADD COLUMN custom_interval_months INT NULL AFTER billing_cycle,
  ADD COLUMN due_days INT NOT NULL DEFAULT 15 AFTER agreed_gst_rate;

-- Step 2: Backfill plan_id and charge_type from the existing billing option link
UPDATE product_engagements pe
JOIN billing_options bo ON bo.id = pe.billing_option_id
SET pe.plan_id = bo.plan_id,
    pe.charge_type = bo.charge_type,
    pe.billing_cycle = bo.billing_cycle;

-- Step 3: Add FK from product_engagements.plan_id -> billing_plans.id
ALTER TABLE product_engagements
  ADD CONSTRAINT fk_pe_plan FOREIGN KEY (plan_id) REFERENCES billing_plans(id);

-- Step 4: Remove pricing columns from billing_plans.
-- The CHECK constraints from 20261212121714_add_check_constraints reference
-- default_rate, due_days and gst_rate; MySQL refuses the drop (error 3959)
-- until they are removed.
ALTER TABLE billing_plans
  DROP CHECK chk_plans_amounts,
  DROP CHECK chk_plans_gst;

ALTER TABLE billing_plans
  DROP COLUMN pricing_basis,
  DROP COLUMN unit_description,
  DROP COLUMN charge_type,
  DROP COLUMN billing_cycle,
  DROP COLUMN custom_interval_months,
  DROP COLUMN default_rate,
  DROP COLUMN gst_rate,
  DROP COLUMN due_days;
