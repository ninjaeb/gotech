-- AlterTable
ALTER TABLE `Contact` ADD COLUMN `businessCardFrontUrl` LONGTEXT NULL,
    ADD COLUMN `businessCardBackUrl` LONGTEXT NULL;

-- AlterTable
ALTER TABLE `PartnerContact` ADD COLUMN `businessCardFrontUrl` LONGTEXT NULL,
    ADD COLUMN `businessCardBackUrl` LONGTEXT NULL;
