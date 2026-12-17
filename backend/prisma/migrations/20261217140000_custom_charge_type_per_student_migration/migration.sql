-- Add CUSTOM to ChargeType enum
ALTER TABLE billing_plans MODIFY COLUMN charge_type ENUM('ONE_TIME','INSTALLMENT','RECURRING','CUSTOM') NOT NULL DEFAULT 'RECURRING';
ALTER TABLE billing_options MODIFY COLUMN charge_type ENUM('ONE_TIME','INSTALLMENT','RECURRING','CUSTOM') NOT NULL;

-- Migrate PER_STUDENT pricing basis to PER_UNIT (data migration)
UPDATE billing_plans SET pricing_basis = 'PER_UNIT' WHERE pricing_basis = 'PER_STUDENT';
