-- Keeps the system-issued receipt number when an admin renumbers a receipt.
ALTER TABLE `receipts` ADD COLUMN `original_receipt_number` VARCHAR(40) NULL;
