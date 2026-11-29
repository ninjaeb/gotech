-- AlterTable
ALTER TABLE `Deal` ADD COLUMN `rateCardId` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `RateCard` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `isDefault` BOOLEAN NOT NULL DEFAULT false,
    `archivedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `freelancerPercent` DECIMAL(5, 2) NOT NULL,
    `ctoFeePercent` DECIMAL(5, 2) NOT NULL,
    `warrantyPercent` DECIMAL(5, 2) NOT NULL,
    `overheadPercent` DECIMAL(5, 2) NOT NULL,
    `ctoFeeDueDays` INTEGER NOT NULL DEFAULT 30,

    INDEX `RateCard_isDefault_archivedAt_idx`(`isDefault`, `archivedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CommissionPlan` (
    `id` VARCHAR(191) NOT NULL,
    `model` ENUM('OWNER_FLAT', 'COMMISSION_ONLY', 'SALARIED') NOT NULL,
    `archivedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `CommissionPlan_model_archivedAt_idx`(`model`, `archivedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CommissionBand` (
    `id` VARCHAR(191) NOT NULL,
    `sortOrder` INTEGER NOT NULL,
    `minAmount` DECIMAL(12, 2) NOT NULL,
    `maxAmount` DECIMAL(12, 2) NULL,
    `rate` DECIMAL(5, 2) NOT NULL,
    `planId` VARCHAR(191) NOT NULL,

    INDEX `CommissionBand_planId_sortOrder_idx`(`planId`, `sortOrder`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `Deal_rateCardId_idx` ON `Deal`(`rateCardId`);

-- AddForeignKey
ALTER TABLE `CommissionBand` ADD CONSTRAINT `CommissionBand_planId_fkey` FOREIGN KEY (`planId`) REFERENCES `CommissionPlan`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Deal` ADD CONSTRAINT `Deal_rateCardId_fkey` FOREIGN KEY (`rateCardId`) REFERENCES `RateCard`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
