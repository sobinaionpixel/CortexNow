-- Add notes column to installment_schedules for CUSTOM payment milestones
ALTER TABLE installment_schedules ADD COLUMN notes VARCHAR(300) NULL AFTER paid_amount;
