-- CreateTable
CREATE TABLE `admin_users` (
    `id` CHAR(36) NOT NULL,
    `email` VARCHAR(255) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `role` ENUM('SUPER_ADMIN') NOT NULL DEFAULT 'SUPER_ADMIN',
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `mfa_secret` VARCHAR(512) NULL,
    `mfa_enabled` BOOLEAN NOT NULL DEFAULT false,
    `failed_login_count` INTEGER NOT NULL DEFAULT 0,
    `locked_until` DATETIME(3) NULL,
    `last_login_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `admin_users_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `admin_sessions` (
    `id` CHAR(36) NOT NULL,
    `admin_user_id` CHAR(36) NOT NULL,
    `refresh_token_hash` CHAR(64) NOT NULL,
    `ip_address` VARCHAR(45) NULL,
    `user_agent` VARCHAR(500) NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `admin_sessions_refresh_token_hash_key`(`refresh_token_hash`),
    INDEX `admin_sessions_admin_user_id_idx`(`admin_user_id`),
    INDEX `admin_sessions_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `password_reset_tokens` (
    `id` CHAR(36) NOT NULL,
    `admin_user_id` CHAR(36) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `password_reset_tokens_token_hash_key`(`token_hash`),
    INDEX `password_reset_tokens_admin_user_id_idx`(`admin_user_id`),
    INDEX `password_reset_tokens_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `billing_accounts` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(30) NOT NULL,
    `account_type` ENUM('SINGLE_SCHOOL', 'SCHOOL_GROUP') NOT NULL,
    `name` VARCHAR(200) NOT NULL,
    `legal_name` VARCHAR(200) NULL,
    `status` ENUM('ACTIVE', 'SUSPENDED', 'CLOSED') NOT NULL DEFAULT 'ACTIVE',
    `billing_mode` ENUM('PER_SCHOOL', 'CONSOLIDATED') NOT NULL DEFAULT 'PER_SCHOOL',
    `address_line1` VARCHAR(255) NULL,
    `address_line2` VARCHAR(255) NULL,
    `city` VARCHAR(100) NULL,
    `state` VARCHAR(100) NULL,
    `state_code` VARCHAR(2) NULL,
    `postal_code` VARCHAR(10) NULL,
    `country` VARCHAR(2) NOT NULL DEFAULT 'IN',
    `gstin` VARCHAR(15) NULL,
    `pan` VARCHAR(10) NULL,
    `cortex_reference` VARCHAR(100) NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `billing_accounts_code_key`(`code`),
    INDEX `billing_accounts_status_idx`(`status`),
    INDEX `billing_accounts_account_type_idx`(`account_type`),
    INDEX `billing_accounts_name_idx`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tenants` (
    `id` CHAR(36) NOT NULL,
    `billing_account_id` CHAR(36) NOT NULL,
    `billed_separately` BOOLEAN NOT NULL DEFAULT false,
    `code` VARCHAR(30) NOT NULL,
    `name` VARCHAR(200) NOT NULL,
    `legal_name` VARCHAR(200) NULL,
    `status` ENUM('ACTIVE', 'SUSPENDED', 'CLOSED') NOT NULL DEFAULT 'ACTIVE',
    `address_line1` VARCHAR(255) NULL,
    `address_line2` VARCHAR(255) NULL,
    `city` VARCHAR(100) NULL,
    `state` VARCHAR(100) NULL,
    `state_code` VARCHAR(2) NULL,
    `postal_code` VARCHAR(10) NULL,
    `country` VARCHAR(2) NOT NULL DEFAULT 'IN',
    `gstin` VARCHAR(15) NULL,
    `pan` VARCHAR(10) NULL,
    `cortex_reference` VARCHAR(100) NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `tenants_code_key`(`code`),
    INDEX `tenants_billing_account_id_idx`(`billing_account_id`),
    INDEX `tenants_status_idx`(`status`),
    INDEX `tenants_name_idx`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tenant_contacts` (
    `id` CHAR(36) NOT NULL,
    `billing_account_id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NULL,
    `name` VARCHAR(150) NOT NULL,
    `email` VARCHAR(255) NOT NULL,
    `phone` VARCHAR(20) NULL,
    `designation` VARCHAR(100) NULL,
    `is_primary` BOOLEAN NOT NULL DEFAULT false,
    `receives_invoices` BOOLEAN NOT NULL DEFAULT true,
    `receives_receipts` BOOLEAN NOT NULL DEFAULT true,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `tenant_contacts_billing_account_id_idx`(`billing_account_id`),
    INDEX `tenant_contacts_tenant_id_idx`(`tenant_id`),
    INDEX `tenant_contacts_email_idx`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `billing_plans` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(30) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `description` TEXT NULL,
    `billing_cycle` ENUM('MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL') NOT NULL DEFAULT 'MONTHLY',
    `default_rate` DECIMAL(10, 2) NOT NULL,
    `currency` VARCHAR(3) NOT NULL DEFAULT 'INR',
    `due_days` INTEGER NOT NULL DEFAULT 15,
    `sac_code` VARCHAR(10) NULL,
    `gst_rate` DECIMAL(5, 2) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `billing_plans_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `billing_rates` (
    `id` CHAR(36) NOT NULL,
    `plan_id` CHAR(36) NOT NULL,
    `billing_account_id` CHAR(36) NULL,
    `tenant_id` CHAR(36) NULL,
    `rate_per_student` DECIMAL(10, 2) NOT NULL,
    `effective_from` DATE NOT NULL,
    `effective_to` DATE NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `billing_rates_plan_id_effective_from_idx`(`plan_id`, `effective_from`),
    INDEX `billing_rates_billing_account_id_effective_from_idx`(`billing_account_id`, `effective_from`),
    INDEX `billing_rates_tenant_id_effective_from_idx`(`tenant_id`, `effective_from`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `subscriptions` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `plan_id` CHAR(36) NOT NULL,
    `agreement_reference` VARCHAR(100) NULL,
    `agreement_start` DATE NOT NULL,
    `agreement_end` DATE NOT NULL,
    `billing_cycle` ENUM('MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL') NOT NULL DEFAULT 'MONTHLY',
    `agreed_student_count` INTEGER NOT NULL,
    `current_student_count` INTEGER NOT NULL,
    `rate_per_student` DECIMAL(10, 2) NOT NULL,
    `status` ENUM('DRAFT', 'ACTIVE', 'PAUSED', 'EXPIRED', 'CANCELLED') NOT NULL DEFAULT 'DRAFT',
    `active_key` CHAR(36) NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `subscriptions_active_key_key`(`active_key`),
    INDEX `subscriptions_tenant_id_status_idx`(`tenant_id`, `status`),
    INDEX `subscriptions_agreement_end_idx`(`agreement_end`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `subscription_count_changes` (
    `id` CHAR(36) NOT NULL,
    `subscription_id` CHAR(36) NOT NULL,
    `billing_period` VARCHAR(7) NULL,
    `period_start` DATE NULL,
    `applies_to` ENUM('THIS_PERIOD', 'ONGOING') NOT NULL DEFAULT 'THIS_PERIOD',
    `previous_count` INTEGER NOT NULL,
    `new_count` INTEGER NOT NULL,
    `reason` VARCHAR(500) NOT NULL,
    `changed_by_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `subscription_count_changes_subscription_id_created_at_idx`(`subscription_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `proforma_invoices` (
    `id` CHAR(36) NOT NULL,
    `proforma_number` VARCHAR(40) NOT NULL,
    `billing_account_id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NULL,
    `billing_scope` ENUM('SINGLE_SCHOOL', 'CONSOLIDATED') NOT NULL,
    `billing_period` VARCHAR(7) NOT NULL,
    `period_start` DATE NOT NULL,
    `period_end` DATE NOT NULL,
    `status` ENUM('DRAFT', 'GENERATED', 'CONFIRMED', 'CONVERTED', 'SUPERSEDED', 'CANCELLED') NOT NULL DEFAULT 'DRAFT',
    `gross_amount` DECIMAL(12, 2) NOT NULL,
    `discount_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `taxable_amount` DECIMAL(12, 2) NOT NULL,
    `tax_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `estimated_total` DECIMAL(12, 2) NOT NULL,
    `currency` VARCHAR(3) NOT NULL DEFAULT 'INR',
    `watermark_text` VARCHAR(100) NOT NULL DEFAULT 'PROFORMA - NOT A TAX INVOICE',
    `notes` TEXT NULL,
    `pdf_file_id` CHAR(36) NULL,
    `created_by_id` CHAR(36) NOT NULL,
    `confirmed_by_id` CHAR(36) NULL,
    `confirmed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `proforma_invoices_proforma_number_key`(`proforma_number`),
    UNIQUE INDEX `proforma_invoices_pdf_file_id_key`(`pdf_file_id`),
    INDEX `proforma_invoices_billing_account_id_billing_period_idx`(`billing_account_id`, `billing_period`),
    INDEX `proforma_invoices_tenant_id_period_start_idx`(`tenant_id`, `period_start`),
    INDEX `proforma_invoices_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `proforma_schools` (
    `id` CHAR(36) NOT NULL,
    `proforma_id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `subscription_id` CHAR(36) NOT NULL,
    `student_count` INTEGER NOT NULL,
    `rate_per_student` DECIMAL(10, 2) NOT NULL,
    `gross_amount` DECIMAL(12, 2) NOT NULL,
    `discount_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `taxable_amount` DECIMAL(12, 2) NOT NULL,
    `tax_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `total_amount` DECIMAL(12, 2) NOT NULL,
    `active_key` VARCHAR(80) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `proforma_schools_active_key_key`(`active_key`),
    INDEX `proforma_schools_proforma_id_idx`(`proforma_id`),
    INDEX `proforma_schools_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `proforma_items` (
    `id` CHAR(36) NOT NULL,
    `proforma_id` CHAR(36) NOT NULL,
    `proforma_school_id` CHAR(36) NULL,
    `item_type` ENUM('SUBSCRIPTION', 'DISCOUNT', 'ADJUSTMENT', 'TAX') NOT NULL,
    `description` VARCHAR(300) NOT NULL,
    `quantity` DECIMAL(12, 2) NOT NULL DEFAULT 1,
    `unit_price` DECIMAL(12, 2) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,

    INDEX `proforma_items_proforma_id_idx`(`proforma_id`),
    INDEX `proforma_items_proforma_school_id_idx`(`proforma_school_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `discount_approvals` (
    `id` CHAR(36) NOT NULL,
    `proforma_id` CHAR(36) NOT NULL,
    `proforma_school_id` CHAR(36) NULL,
    `discount_type` ENUM('PERCENTAGE', 'FIXED_AMOUNT') NOT NULL,
    `value` DECIMAL(12, 2) NOT NULL,
    `computed_amount` DECIMAL(12, 2) NOT NULL,
    `reason` VARCHAR(500) NOT NULL,
    `status` ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `requested_by_id` CHAR(36) NOT NULL,
    `decided_by_id` CHAR(36) NULL,
    `decided_at` DATETIME(3) NULL,
    `decision_note` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `discount_approvals_proforma_id_idx`(`proforma_id`),
    INDEX `discount_approvals_proforma_school_id_idx`(`proforma_school_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invoices` (
    `id` CHAR(36) NOT NULL,
    `invoice_number` VARCHAR(16) NULL,
    `billing_account_id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NULL,
    `billing_scope` ENUM('SINGLE_SCHOOL', 'CONSOLIDATED') NOT NULL,
    `proforma_id` CHAR(36) NOT NULL,
    `billing_period` VARCHAR(7) NOT NULL,
    `period_start` DATE NOT NULL,
    `period_end` DATE NOT NULL,
    `status` ENUM('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED') NOT NULL DEFAULT 'DRAFT',
    `issue_date` DATE NULL,
    `due_date` DATE NULL,
    `gross_amount` DECIMAL(12, 2) NOT NULL,
    `discount_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `taxable_amount` DECIMAL(12, 2) NOT NULL,
    `cgst_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `sgst_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `igst_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `total_amount` DECIMAL(12, 2) NOT NULL,
    `currency` VARCHAR(3) NOT NULL DEFAULT 'INR',
    `amount_paid` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `amount_credited` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `credit_applied` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `balance_due` DECIMAL(12, 2) NOT NULL,
    `bill_to_name_snapshot` VARCHAR(200) NOT NULL,
    `bill_to_gstin_snapshot` VARCHAR(15) NULL,
    `billing_address_snapshot` JSON NULL,
    `seller_snapshot` JSON NOT NULL,
    `place_of_supply` VARCHAR(2) NULL,
    `sac_code` VARCHAR(10) NULL,
    `tax_reviewed_at` DATETIME(3) NULL,
    `tax_review_note` VARCHAR(500) NULL,
    `pdf_file_id` CHAR(36) NULL,
    `issued_by_id` CHAR(36) NULL,
    `issued_at` DATETIME(3) NULL,
    `cancelled_at` DATETIME(3) NULL,
    `cancel_reason` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `invoices_invoice_number_key`(`invoice_number`),
    UNIQUE INDEX `invoices_proforma_id_key`(`proforma_id`),
    UNIQUE INDEX `invoices_pdf_file_id_key`(`pdf_file_id`),
    INDEX `invoices_billing_account_id_billing_period_idx`(`billing_account_id`, `billing_period`),
    INDEX `invoices_tenant_id_period_start_idx`(`tenant_id`, `period_start`),
    INDEX `invoices_status_due_date_idx`(`status`, `due_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invoice_schools` (
    `id` CHAR(36) NOT NULL,
    `invoice_id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `subscription_id` CHAR(36) NOT NULL,
    `school_name_snapshot` VARCHAR(200) NOT NULL,
    `period_start` DATE NOT NULL,
    `period_end` DATE NOT NULL,
    `student_count` INTEGER NOT NULL,
    `rate_per_student` DECIMAL(10, 2) NOT NULL,
    `gross_amount` DECIMAL(12, 2) NOT NULL,
    `discount_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `taxable_amount` DECIMAL(12, 2) NOT NULL,
    `cgst_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `sgst_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `igst_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `total_amount` DECIMAL(12, 2) NOT NULL,
    `active_key` VARCHAR(80) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `invoice_schools_active_key_key`(`active_key`),
    INDEX `invoice_schools_invoice_id_idx`(`invoice_id`),
    INDEX `invoice_schools_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invoice_items` (
    `id` CHAR(36) NOT NULL,
    `invoice_id` CHAR(36) NOT NULL,
    `invoice_school_id` CHAR(36) NULL,
    `item_type` ENUM('SUBSCRIPTION', 'DISCOUNT', 'ADJUSTMENT', 'TAX') NOT NULL,
    `description` VARCHAR(300) NOT NULL,
    `quantity` DECIMAL(12, 2) NOT NULL DEFAULT 1,
    `unit_price` DECIMAL(12, 2) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `tax_rate` DECIMAL(5, 2) NULL,
    `sac_code` VARCHAR(10) NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,

    INDEX `invoice_items_invoice_id_idx`(`invoice_id`),
    INDEX `invoice_items_invoice_school_id_idx`(`invoice_school_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `credit_notes` (
    `id` CHAR(36) NOT NULL,
    `credit_note_number` VARCHAR(40) NOT NULL,
    `billing_account_id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NULL,
    `invoice_id` CHAR(36) NOT NULL,
    `invoice_school_id` CHAR(36) NULL,
    `status` ENUM('DRAFT', 'ISSUED', 'CANCELLED') NOT NULL DEFAULT 'DRAFT',
    `amount` DECIMAL(12, 2) NOT NULL,
    `cgst_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `sgst_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `igst_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `tax_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `reason` VARCHAR(500) NOT NULL,
    `pdf_file_id` CHAR(36) NULL,
    `issued_by_id` CHAR(36) NULL,
    `issued_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `credit_notes_credit_note_number_key`(`credit_note_number`),
    UNIQUE INDEX `credit_notes_pdf_file_id_key`(`pdf_file_id`),
    INDEX `credit_notes_invoice_id_idx`(`invoice_id`),
    INDEX `credit_notes_billing_account_id_idx`(`billing_account_id`),
    INDEX `credit_notes_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payment_methods` (
    `id` CHAR(36) NOT NULL,
    `type` ENUM('UPI_QR', 'BANK_TRANSFER') NOT NULL,
    `label` VARCHAR(100) NOT NULL,
    `account_name` VARCHAR(150) NULL,
    `bank_name` VARCHAR(150) NULL,
    `account_number` VARCHAR(40) NULL,
    `ifsc_code` VARCHAR(11) NULL,
    `branch` VARCHAR(150) NULL,
    `upi_id` VARCHAR(100) NULL,
    `qr_file_id` CHAR(36) NULL,
    `instructions` TEXT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payment_methods_qr_file_id_key`(`qr_file_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payments` (
    `id` CHAR(36) NOT NULL,
    `billing_account_id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NULL,
    `invoice_id` CHAR(36) NULL,
    `payment_method_id` CHAR(36) NULL,
    `status` ENUM('SUBMITTED', 'UNDER_VERIFICATION', 'APPROVED', 'REJECTED', 'REVERSED') NOT NULL DEFAULT 'SUBMITTED',
    `amount_submitted` DECIMAL(12, 2) NOT NULL,
    `amount_verified` DECIMAL(12, 2) NULL,
    `payment_date` DATE NOT NULL,
    `transaction_ref` VARCHAR(100) NOT NULL,
    `payer_name` VARCHAR(150) NULL,
    `payer_note` VARCHAR(500) NULL,
    `proof_file_id` CHAR(36) NULL,
    `is_duplicate_ref` BOOLEAN NOT NULL DEFAULT false,
    `has_amount_mismatch` BOOLEAN NOT NULL DEFAULT false,
    `approved_ref_key` VARCHAR(150) NULL,
    `idempotency_key` VARCHAR(100) NULL,
    `submitted_ip` VARCHAR(45) NULL,
    `submitted_via_token_id` CHAR(36) NULL,
    `submitted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payments_proof_file_id_key`(`proof_file_id`),
    UNIQUE INDEX `payments_approved_ref_key_key`(`approved_ref_key`),
    UNIQUE INDEX `payments_idempotency_key_key`(`idempotency_key`),
    INDEX `payments_billing_account_id_status_idx`(`billing_account_id`, `status`),
    INDEX `payments_invoice_id_status_idx`(`invoice_id`, `status`),
    INDEX `payments_tenant_id_idx`(`tenant_id`),
    INDEX `payments_transaction_ref_idx`(`transaction_ref`),
    INDEX `payments_status_submitted_at_idx`(`status`, `submitted_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payment_verifications` (
    `id` CHAR(36) NOT NULL,
    `payment_id` CHAR(36) NOT NULL,
    `decision` ENUM('APPROVED', 'REJECTED', 'REVERSED') NOT NULL,
    `verified_amount` DECIMAL(12, 2) NULL,
    `bank_credit_date` DATE NULL,
    `bank_reference` VARCHAR(100) NULL,
    `notes` VARCHAR(1000) NULL,
    `reviewed_by_id` CHAR(36) NOT NULL,
    `reviewed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `payment_verifications_payment_id_idx`(`payment_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payment_allocations` (
    `id` CHAR(36) NOT NULL,
    `payment_id` CHAR(36) NOT NULL,
    `invoice_id` CHAR(36) NOT NULL,
    `invoice_school_id` CHAR(36) NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `active_key` VARCHAR(120) NULL,
    `reversed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payment_allocations_active_key_key`(`active_key`),
    INDEX `payment_allocations_payment_id_idx`(`payment_id`),
    INDEX `payment_allocations_invoice_id_idx`(`invoice_id`),
    INDEX `payment_allocations_invoice_school_id_idx`(`invoice_school_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `account_credit_entries` (
    `id` CHAR(36) NOT NULL,
    `billing_account_id` CHAR(36) NOT NULL,
    `entry_type` ENUM('EXCESS_PAYMENT', 'CREDIT_NOTE', 'APPLIED', 'REVERSAL', 'REFUND') NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `payment_id` CHAR(36) NULL,
    `credit_note_id` CHAR(36) NULL,
    `invoice_id` CHAR(36) NULL,
    `notes` VARCHAR(500) NULL,
    `created_by_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `account_credit_entries_billing_account_id_created_at_idx`(`billing_account_id`, `created_at`),
    INDEX `account_credit_entries_payment_id_idx`(`payment_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `receipts` (
    `id` CHAR(36) NOT NULL,
    `receipt_number` VARCHAR(40) NOT NULL,
    `billing_account_id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NULL,
    `payment_id` CHAR(36) NOT NULL,
    `active_payment_key` CHAR(36) NULL,
    `amount_received` DECIMAL(12, 2) NOT NULL,
    `receipt_date` DATE NOT NULL,
    `pdf_file_id` CHAR(36) NULL,
    `issued_by_id` CHAR(36) NOT NULL,
    `issued_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `voided_at` DATETIME(3) NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `receipts_receipt_number_key`(`receipt_number`),
    UNIQUE INDEX `receipts_active_payment_key_key`(`active_payment_key`),
    UNIQUE INDEX `receipts_pdf_file_id_key`(`pdf_file_id`),
    INDEX `receipts_billing_account_id_idx`(`billing_account_id`),
    INDEX `receipts_tenant_id_idx`(`tenant_id`),
    INDEX `receipts_payment_id_idx`(`payment_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `receipt_items` (
    `id` CHAR(36) NOT NULL,
    `receipt_id` CHAR(36) NOT NULL,
    `invoice_id` CHAR(36) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `balance_after` DECIMAL(12, 2) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `receipt_items_receipt_id_idx`(`receipt_id`),
    INDEX `receipt_items_invoice_id_idx`(`invoice_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invoice_access_tokens` (
    `id` CHAR(36) NOT NULL,
    `billing_account_id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NULL,
    `invoice_id` CHAR(36) NULL,
    `scope` ENUM('INVOICE', 'ACCOUNT_STATEMENT') NOT NULL DEFAULT 'INVOICE',
    `token_hash` CHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `last_used_at` DATETIME(3) NULL,
    `use_count` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `invoice_access_tokens_token_hash_key`(`token_hash`),
    INDEX `invoice_access_tokens_billing_account_id_idx`(`billing_account_id`),
    INDEX `invoice_access_tokens_invoice_id_idx`(`invoice_id`),
    INDEX `invoice_access_tokens_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stored_files` (
    `id` CHAR(36) NOT NULL,
    `kind` ENUM('PROFORMA_PDF', 'INVOICE_PDF', 'RECEIPT_PDF', 'CREDIT_NOTE_PDF', 'PAYMENT_PROOF', 'UPI_QR_IMAGE', 'OTHER') NOT NULL,
    `billing_account_id` CHAR(36) NULL,
    `tenant_id` CHAR(36) NULL,
    `bucket` VARCHAR(100) NOT NULL,
    `object_key` VARCHAR(500) NOT NULL,
    `file_name` VARCHAR(255) NOT NULL,
    `mime_type` VARCHAR(100) NOT NULL,
    `size_bytes` INTEGER NOT NULL,
    `sha256` CHAR(64) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `stored_files_object_key_key`(`object_key`),
    INDEX `stored_files_kind_idx`(`kind`),
    INDEX `stored_files_billing_account_id_idx`(`billing_account_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `email_logs` (
    `id` CHAR(36) NOT NULL,
    `billing_account_id` CHAR(36) NULL,
    `tenant_id` CHAR(36) NULL,
    `type` ENUM('PROFORMA', 'INVOICE', 'RECEIPT', 'CREDIT_NOTE', 'REMINDER', 'OTHER') NOT NULL,
    `proforma_id` CHAR(36) NULL,
    `invoice_id` CHAR(36) NULL,
    `receipt_id` CHAR(36) NULL,
    `credit_note_id` CHAR(36) NULL,
    `to_email` VARCHAR(255) NOT NULL,
    `cc_emails` VARCHAR(1000) NULL,
    `subject` VARCHAR(300) NOT NULL,
    `status` ENUM('QUEUED', 'SENT', 'FAILED', 'BOUNCED') NOT NULL DEFAULT 'QUEUED',
    `provider_message_id` VARCHAR(255) NULL,
    `error_message` VARCHAR(1000) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `dedupe_key` VARCHAR(190) NULL,
    `next_retry_at` DATETIME(3) NULL,
    `sent_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `email_logs_dedupe_key_key`(`dedupe_key`),
    INDEX `email_logs_billing_account_id_idx`(`billing_account_id`),
    INDEX `email_logs_invoice_id_idx`(`invoice_id`),
    INDEX `email_logs_status_created_at_idx`(`status`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `actor_id` CHAR(36) NULL,
    `actor_type` VARCHAR(20) NOT NULL,
    `actor_token_id` CHAR(36) NULL,
    `action` VARCHAR(100) NOT NULL,
    `entity_type` VARCHAR(50) NOT NULL,
    `entity_id` VARCHAR(36) NOT NULL,
    `billing_account_id` CHAR(36) NULL,
    `tenant_id` CHAR(36) NULL,
    `before` JSON NULL,
    `after` JSON NULL,
    `reason` VARCHAR(500) NULL,
    `ip_address` VARCHAR(45) NULL,
    `user_agent` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_logs_entity_type_entity_id_idx`(`entity_type`, `entity_id`),
    INDEX `audit_logs_billing_account_id_created_at_idx`(`billing_account_id`, `created_at`),
    INDEX `audit_logs_tenant_id_created_at_idx`(`tenant_id`, `created_at`),
    INDEX `audit_logs_actor_id_created_at_idx`(`actor_id`, `created_at`),
    INDEX `audit_logs_action_idx`(`action`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `number_sequences` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `type` ENUM('PROFORMA', 'INVOICE', 'RECEIPT', 'CREDIT_NOTE') NOT NULL,
    `scope_key` VARCHAR(20) NOT NULL,
    `last_value` INTEGER NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `number_sequences_type_scope_key_key`(`type`, `scope_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `settings` (
    `key` VARCHAR(100) NOT NULL,
    `value` JSON NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `admin_sessions` ADD CONSTRAINT `admin_sessions_admin_user_id_fkey` FOREIGN KEY (`admin_user_id`) REFERENCES `admin_users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `password_reset_tokens` ADD CONSTRAINT `password_reset_tokens_admin_user_id_fkey` FOREIGN KEY (`admin_user_id`) REFERENCES `admin_users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tenants` ADD CONSTRAINT `tenants_billing_account_id_fkey` FOREIGN KEY (`billing_account_id`) REFERENCES `billing_accounts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tenant_contacts` ADD CONSTRAINT `tenant_contacts_billing_account_id_fkey` FOREIGN KEY (`billing_account_id`) REFERENCES `billing_accounts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tenant_contacts` ADD CONSTRAINT `tenant_contacts_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `billing_rates` ADD CONSTRAINT `billing_rates_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `billing_plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `billing_rates` ADD CONSTRAINT `billing_rates_billing_account_id_fkey` FOREIGN KEY (`billing_account_id`) REFERENCES `billing_accounts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `billing_rates` ADD CONSTRAINT `billing_rates_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `billing_plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscription_count_changes` ADD CONSTRAINT `subscription_count_changes_subscription_id_fkey` FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscription_count_changes` ADD CONSTRAINT `subscription_count_changes_changed_by_id_fkey` FOREIGN KEY (`changed_by_id`) REFERENCES `admin_users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `proforma_invoices` ADD CONSTRAINT `proforma_invoices_billing_account_id_fkey` FOREIGN KEY (`billing_account_id`) REFERENCES `billing_accounts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `proforma_invoices` ADD CONSTRAINT `proforma_invoices_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `proforma_invoices` ADD CONSTRAINT `proforma_invoices_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `admin_users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `proforma_invoices` ADD CONSTRAINT `proforma_invoices_confirmed_by_id_fkey` FOREIGN KEY (`confirmed_by_id`) REFERENCES `admin_users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `proforma_invoices` ADD CONSTRAINT `proforma_invoices_pdf_file_id_fkey` FOREIGN KEY (`pdf_file_id`) REFERENCES `stored_files`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `proforma_schools` ADD CONSTRAINT `proforma_schools_proforma_id_fkey` FOREIGN KEY (`proforma_id`) REFERENCES `proforma_invoices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `proforma_schools` ADD CONSTRAINT `proforma_schools_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `proforma_schools` ADD CONSTRAINT `proforma_schools_subscription_id_fkey` FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `proforma_items` ADD CONSTRAINT `proforma_items_proforma_id_fkey` FOREIGN KEY (`proforma_id`) REFERENCES `proforma_invoices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `proforma_items` ADD CONSTRAINT `proforma_items_proforma_school_id_fkey` FOREIGN KEY (`proforma_school_id`) REFERENCES `proforma_schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `discount_approvals` ADD CONSTRAINT `discount_approvals_proforma_id_fkey` FOREIGN KEY (`proforma_id`) REFERENCES `proforma_invoices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `discount_approvals` ADD CONSTRAINT `discount_approvals_proforma_school_id_fkey` FOREIGN KEY (`proforma_school_id`) REFERENCES `proforma_schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `discount_approvals` ADD CONSTRAINT `discount_approvals_requested_by_id_fkey` FOREIGN KEY (`requested_by_id`) REFERENCES `admin_users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `discount_approvals` ADD CONSTRAINT `discount_approvals_decided_by_id_fkey` FOREIGN KEY (`decided_by_id`) REFERENCES `admin_users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_billing_account_id_fkey` FOREIGN KEY (`billing_account_id`) REFERENCES `billing_accounts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_proforma_id_fkey` FOREIGN KEY (`proforma_id`) REFERENCES `proforma_invoices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_issued_by_id_fkey` FOREIGN KEY (`issued_by_id`) REFERENCES `admin_users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_pdf_file_id_fkey` FOREIGN KEY (`pdf_file_id`) REFERENCES `stored_files`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoice_schools` ADD CONSTRAINT `invoice_schools_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoice_schools` ADD CONSTRAINT `invoice_schools_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoice_schools` ADD CONSTRAINT `invoice_schools_subscription_id_fkey` FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoice_items` ADD CONSTRAINT `invoice_items_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoice_items` ADD CONSTRAINT `invoice_items_invoice_school_id_fkey` FOREIGN KEY (`invoice_school_id`) REFERENCES `invoice_schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `credit_notes` ADD CONSTRAINT `credit_notes_billing_account_id_fkey` FOREIGN KEY (`billing_account_id`) REFERENCES `billing_accounts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `credit_notes` ADD CONSTRAINT `credit_notes_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `credit_notes` ADD CONSTRAINT `credit_notes_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `credit_notes` ADD CONSTRAINT `credit_notes_invoice_school_id_fkey` FOREIGN KEY (`invoice_school_id`) REFERENCES `invoice_schools`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `credit_notes` ADD CONSTRAINT `credit_notes_issued_by_id_fkey` FOREIGN KEY (`issued_by_id`) REFERENCES `admin_users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `credit_notes` ADD CONSTRAINT `credit_notes_pdf_file_id_fkey` FOREIGN KEY (`pdf_file_id`) REFERENCES `stored_files`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payment_methods` ADD CONSTRAINT `payment_methods_qr_file_id_fkey` FOREIGN KEY (`qr_file_id`) REFERENCES `stored_files`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_billing_account_id_fkey` FOREIGN KEY (`billing_account_id`) REFERENCES `billing_accounts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_payment_method_id_fkey` FOREIGN KEY (`payment_method_id`) REFERENCES `payment_methods`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_proof_file_id_fkey` FOREIGN KEY (`proof_file_id`) REFERENCES `stored_files`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_submitted_via_token_id_fkey` FOREIGN KEY (`submitted_via_token_id`) REFERENCES `invoice_access_tokens`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payment_verifications` ADD CONSTRAINT `payment_verifications_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payment_verifications` ADD CONSTRAINT `payment_verifications_reviewed_by_id_fkey` FOREIGN KEY (`reviewed_by_id`) REFERENCES `admin_users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payment_allocations` ADD CONSTRAINT `payment_allocations_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payment_allocations` ADD CONSTRAINT `payment_allocations_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payment_allocations` ADD CONSTRAINT `payment_allocations_invoice_school_id_fkey` FOREIGN KEY (`invoice_school_id`) REFERENCES `invoice_schools`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `account_credit_entries` ADD CONSTRAINT `account_credit_entries_billing_account_id_fkey` FOREIGN KEY (`billing_account_id`) REFERENCES `billing_accounts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `account_credit_entries` ADD CONSTRAINT `account_credit_entries_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `account_credit_entries` ADD CONSTRAINT `account_credit_entries_credit_note_id_fkey` FOREIGN KEY (`credit_note_id`) REFERENCES `credit_notes`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `account_credit_entries` ADD CONSTRAINT `account_credit_entries_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `account_credit_entries` ADD CONSTRAINT `account_credit_entries_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `admin_users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `receipts` ADD CONSTRAINT `receipts_billing_account_id_fkey` FOREIGN KEY (`billing_account_id`) REFERENCES `billing_accounts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `receipts` ADD CONSTRAINT `receipts_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `receipts` ADD CONSTRAINT `receipts_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `receipts` ADD CONSTRAINT `receipts_issued_by_id_fkey` FOREIGN KEY (`issued_by_id`) REFERENCES `admin_users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `receipts` ADD CONSTRAINT `receipts_pdf_file_id_fkey` FOREIGN KEY (`pdf_file_id`) REFERENCES `stored_files`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `receipt_items` ADD CONSTRAINT `receipt_items_receipt_id_fkey` FOREIGN KEY (`receipt_id`) REFERENCES `receipts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `receipt_items` ADD CONSTRAINT `receipt_items_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoice_access_tokens` ADD CONSTRAINT `invoice_access_tokens_billing_account_id_fkey` FOREIGN KEY (`billing_account_id`) REFERENCES `billing_accounts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoice_access_tokens` ADD CONSTRAINT `invoice_access_tokens_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoice_access_tokens` ADD CONSTRAINT `invoice_access_tokens_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stored_files` ADD CONSTRAINT `stored_files_billing_account_id_fkey` FOREIGN KEY (`billing_account_id`) REFERENCES `billing_accounts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stored_files` ADD CONSTRAINT `stored_files_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `email_logs` ADD CONSTRAINT `email_logs_billing_account_id_fkey` FOREIGN KEY (`billing_account_id`) REFERENCES `billing_accounts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `email_logs` ADD CONSTRAINT `email_logs_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `email_logs` ADD CONSTRAINT `email_logs_proforma_id_fkey` FOREIGN KEY (`proforma_id`) REFERENCES `proforma_invoices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `email_logs` ADD CONSTRAINT `email_logs_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `email_logs` ADD CONSTRAINT `email_logs_receipt_id_fkey` FOREIGN KEY (`receipt_id`) REFERENCES `receipts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `email_logs` ADD CONSTRAINT `email_logs_credit_note_id_fkey` FOREIGN KEY (`credit_note_id`) REFERENCES `credit_notes`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_actor_id_fkey` FOREIGN KEY (`actor_id`) REFERENCES `admin_users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_actor_token_id_fkey` FOREIGN KEY (`actor_token_id`) REFERENCES `invoice_access_tokens`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_billing_account_id_fkey` FOREIGN KEY (`billing_account_id`) REFERENCES `billing_accounts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
