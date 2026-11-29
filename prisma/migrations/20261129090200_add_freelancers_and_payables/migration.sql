-- CreateTable
CREATE TABLE `Freelancer` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NULL,
    `phone` VARCHAR(191) NULL,
    `skillTags` VARCHAR(191) NULL,
    `payoutMethod` VARCHAR(191) NULL,
    `bankName` VARCHAR(191) NULL,
    `bankAccountNo` VARCHAR(191) NULL,
    `bankAccountName` VARCHAR(191) NULL,
    `notes` TEXT NULL,
    `archivedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Freelancer_archivedAt_idx`(`archivedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ProjectAllocation` (
    `id` VARCHAR(191) NOT NULL,
    `allocatedDealValue` DECIMAL(12, 2) NOT NULL,
    `freelancerBudget` DECIMAL(12, 2) NOT NULL,
    `ctoFeeAmount` DECIMAL(12, 2) NOT NULL,
    `salesCommissionAmount` DECIMAL(12, 2) NOT NULL,
    `warrantyAmount` DECIMAL(12, 2) NOT NULL,
    `overheadAmount` DECIMAL(12, 2) NOT NULL,
    `netProfitAmount` DECIMAL(12, 2) NOT NULL,
    `allocatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `projectId` VARCHAR(191) NOT NULL,
    `rateCardId` VARCHAR(191) NOT NULL,
    `commissionPlanId` VARCHAR(191) NULL,

    UNIQUE INDEX `ProjectAllocation_projectId_key`(`projectId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Payable` (
    `id` VARCHAR(191) NOT NULL,
    `layer` ENUM('FREELANCER', 'CTO_FEE', 'SALES_COMMISSION', 'WARRANTY', 'OVERHEAD') NOT NULL,
    `status` ENUM('PENDING', 'DUE', 'HELD', 'PAID', 'VOID') NOT NULL DEFAULT 'PENDING',
    `label` VARCHAR(191) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `dueDate` DATETIME(3) NULL,
    `paidAt` DATETIME(3) NULL,
    `paidAmount` DECIMAL(12, 2) NULL,
    `payoutReference` VARCHAR(191) NULL,
    `note` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `projectId` VARCHAR(191) NOT NULL,
    `freelancerId` VARCHAR(191) NULL,
    `freelancerStage` ENUM('DEPOSIT', 'MIDPOINT', 'BALANCE') NULL,
    `payeeId` VARCHAR(191) NULL,

    INDEX `Payable_projectId_idx`(`projectId`),
    INDEX `Payable_status_dueDate_idx`(`status`, `dueDate`),
    INDEX `Payable_payeeId_idx`(`payeeId`),
    INDEX `Payable_freelancerId_idx`(`freelancerId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ProjectAllocation` ADD CONSTRAINT `ProjectAllocation_projectId_fkey` FOREIGN KEY (`projectId`) REFERENCES `Project`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ProjectAllocation` ADD CONSTRAINT `ProjectAllocation_rateCardId_fkey` FOREIGN KEY (`rateCardId`) REFERENCES `RateCard`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ProjectAllocation` ADD CONSTRAINT `ProjectAllocation_commissionPlanId_fkey` FOREIGN KEY (`commissionPlanId`) REFERENCES `CommissionPlan`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Payable` ADD CONSTRAINT `Payable_projectId_fkey` FOREIGN KEY (`projectId`) REFERENCES `Project`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Payable` ADD CONSTRAINT `Payable_freelancerId_fkey` FOREIGN KEY (`freelancerId`) REFERENCES `Freelancer`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Payable` ADD CONSTRAINT `Payable_payeeId_fkey` FOREIGN KEY (`payeeId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
