-- Category is the single classification field for catalog items.
-- Preserve existing sell type values when category was not set before dropping the duplicate field.
UPDATE `billing_plans`
SET `category_label` = `sell_type`
WHERE (`category_label` IS NULL OR `category_label` = '')
  AND `sell_type` IS NOT NULL
  AND `sell_type` <> '';

ALTER TABLE `billing_plans` DROP COLUMN `sell_type`;
