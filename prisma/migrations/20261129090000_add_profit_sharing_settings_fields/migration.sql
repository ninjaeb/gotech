-- AlterTable
ALTER TABLE `Settings` ADD COLUMN `profitSharingCtoUserId` VARCHAR(191) NULL,
    ADD COLUMN `profitSharingDefaultSalesModel` ENUM('OWNER_FLAT', 'COMMISSION_ONLY', 'SALARIED') NOT NULL DEFAULT 'COMMISSION_ONLY';

-- AlterTable
ALTER TABLE `User` ADD COLUMN `salesCommissionModel` ENUM('OWNER_FLAT', 'COMMISSION_ONLY', 'SALARIED') NULL;

-- AddForeignKey
ALTER TABLE `Settings` ADD CONSTRAINT `Settings_profitSharingCtoUserId_fkey` FOREIGN KEY (`profitSharingCtoUserId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
