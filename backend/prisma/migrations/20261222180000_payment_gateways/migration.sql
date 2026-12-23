-- AlterTable
ALTER TABLE `payments` ADD COLUMN `source` ENUM('MANUAL', 'GATEWAY') NOT NULL DEFAULT 'MANUAL';

-- CreateTable
CREATE TABLE `payment_gateways` (
    `id` CHAR(36) NOT NULL,
    `provider` VARCHAR(30) NOT NULL,
    `display_name` VARCHAR(100) NOT NULL,
    `mode` ENUM('TEST', 'LIVE') NOT NULL DEFAULT 'TEST',
    `is_active` BOOLEAN NOT NULL DEFAULT false,
    `key_id` VARCHAR(255) NOT NULL,
    `key_secret_enc` TEXT NOT NULL,
    `webhook_secret_enc` TEXT NULL,
    `last_tested_at` DATETIME(3) NULL,
    `last_test_ok` BOOLEAN NULL,
    `last_test_message` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `gateway_payment_attempts` (
    `id` CHAR(36) NOT NULL,
    `gateway_id` CHAR(36) NOT NULL,
    `invoice_id` CHAR(36) NOT NULL,
    `status` ENUM('CREATED', 'PROCESSING', 'PAID', 'NEEDS_REVIEW', 'FAILED', 'EXPIRED') NOT NULL DEFAULT 'CREATED',
    `amount` DECIMAL(12, 2) NOT NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'INR',
    `gateway_order_id` VARCHAR(100) NOT NULL,
    `gateway_payment_id` VARCHAR(100) NULL,
    `checkout_url` VARCHAR(500) NOT NULL,
    `method` VARCHAR(40) NULL,
    `amount_paid` DECIMAL(12, 2) NULL,
    `failure_reason` VARCHAR(500) NULL,
    `payment_id` CHAR(36) NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `paid_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `gateway_payment_attempts_gateway_order_id_key`(`gateway_order_id`),
    UNIQUE INDEX `gateway_payment_attempts_gateway_payment_id_key`(`gateway_payment_id`),
    UNIQUE INDEX `gateway_payment_attempts_payment_id_key`(`payment_id`),
    INDEX `gateway_payment_attempts_invoice_id_status_idx`(`invoice_id`, `status`),
    INDEX `gateway_payment_attempts_status_created_at_idx`(`status`, `created_at`),
    INDEX `gateway_payment_attempts_gateway_id_idx`(`gateway_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `gateway_webhook_events` (
    `id` CHAR(36) NOT NULL,
    `gateway_id` CHAR(36) NULL,
    `provider` VARCHAR(30) NOT NULL,
    `provider_event_id` VARCHAR(150) NOT NULL,
    `event_type` VARCHAR(80) NOT NULL,
    `signature_valid` BOOLEAN NOT NULL,
    `payload` JSON NOT NULL,
    `processed_at` DATETIME(3) NULL,
    `processing_error` VARCHAR(1000) NULL,
    `received_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `gateway_webhook_events_gateway_id_idx`(`gateway_id`),
    UNIQUE INDEX `gateway_webhook_events_provider_provider_event_id_key`(`provider`, `provider_event_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `gateway_payment_attempts` ADD CONSTRAINT `gateway_payment_attempts_gateway_id_fkey` FOREIGN KEY (`gateway_id`) REFERENCES `payment_gateways`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `gateway_payment_attempts` ADD CONSTRAINT `gateway_payment_attempts_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `gateway_payment_attempts` ADD CONSTRAINT `gateway_payment_attempts_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `gateway_webhook_events` ADD CONSTRAINT `gateway_webhook_events_gateway_id_fkey` FOREIGN KEY (`gateway_id`) REFERENCES `payment_gateways`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

