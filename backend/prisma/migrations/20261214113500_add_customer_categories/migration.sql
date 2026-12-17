-- AlterTable
ALTER TABLE `tenants` ADD COLUMN `customer_category_id` CHAR(36) NULL;

-- CreateTable
CREATE TABLE `customer_categories` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `description` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `customer_categories_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `tenants_customer_category_id_idx` ON `tenants`(`customer_category_id`);

-- AddForeignKey
ALTER TABLE `tenants` ADD CONSTRAINT `tenants_customer_category_id_fkey` FOREIGN KEY (`customer_category_id`) REFERENCES `customer_categories`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

