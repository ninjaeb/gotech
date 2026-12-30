-- CreateTable
CREATE TABLE `PaymentVoucher` (
    `id` VARCHAR(191) NOT NULL,
    `number` VARCHAR(191) NOT NULL,
    `status` ENUM('ISSUED', 'VOID') NOT NULL DEFAULT 'ISSUED',
    `voucherDate` DATE NOT NULL,
    `payeeName` VARCHAR(191) NOT NULL,
    `payeeIcNo` VARCHAR(191) NULL,
    `payeeRole` VARCHAR(191) NULL,
    `payeeBankName` VARCHAR(191) NULL,
    `payeeBankAccountNo` VARCHAR(191) NULL,
    `payeeBankAccountName` VARCHAR(191) NULL,
    `paymentMethod` VARCHAR(191) NOT NULL DEFAULT 'Bank transfer',
    `transferDate` DATE NULL,
    `bankReference` VARCHAR(191) NULL,
    `total` DECIMAL(12, 2) NOT NULL,
    `notes` TEXT NULL,
    `voidReason` TEXT NULL,
    `voidedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `contactId` VARCHAR(191) NULL,
    `freelancerId` VARCHAR(191) NULL,
    `createdById` VARCHAR(191) NULL,

    UNIQUE INDEX `PaymentVoucher_number_key`(`number`),
    INDEX `PaymentVoucher_voucherDate_idx`(`voucherDate`),
    INDEX `PaymentVoucher_payeeName_idx`(`payeeName`),
    INDEX `PaymentVoucher_status_idx`(`status`),
    INDEX `PaymentVoucher_contactId_idx`(`contactId`),
    INDEX `PaymentVoucher_freelancerId_idx`(`freelancerId`),
    INDEX `PaymentVoucher_createdById_idx`(`createdById`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PaymentVoucherItem` (
    `id` VARCHAR(191) NOT NULL,
    `position` INTEGER NOT NULL,
    `description` TEXT NOT NULL,
    `projectOrClient` VARCHAR(191) NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `voucherId` VARCHAR(191) NOT NULL,

    INDEX `PaymentVoucherItem_voucherId_idx`(`voucherId`),
    INDEX `PaymentVoucherItem_projectOrClient_idx`(`projectOrClient`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PaymentVoucherAttachment` (
    `id` VARCHAR(191) NOT NULL,
    `fileName` VARCHAR(191) NOT NULL,
    `mimeType` VARCHAR(191) NOT NULL,
    `size` INTEGER NOT NULL,
    `data` LONGTEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `voucherId` VARCHAR(191) NOT NULL,

    INDEX `PaymentVoucherAttachment_voucherId_idx`(`voucherId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `PaymentVoucher` ADD CONSTRAINT `PaymentVoucher_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `Contact`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PaymentVoucher` ADD CONSTRAINT `PaymentVoucher_freelancerId_fkey` FOREIGN KEY (`freelancerId`) REFERENCES `Freelancer`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PaymentVoucher` ADD CONSTRAINT `PaymentVoucher_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PaymentVoucherItem` ADD CONSTRAINT `PaymentVoucherItem_voucherId_fkey` FOREIGN KEY (`voucherId`) REFERENCES `PaymentVoucher`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PaymentVoucherAttachment` ADD CONSTRAINT `PaymentVoucherAttachment_voucherId_fkey` FOREIGN KEY (`voucherId`) REFERENCES `PaymentVoucher`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

