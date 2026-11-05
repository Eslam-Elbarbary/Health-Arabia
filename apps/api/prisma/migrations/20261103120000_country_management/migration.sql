-- Phase 3: Admin country management.
-- Additive only: new nullable columns and booleans with defaults; no existing data is changed
-- except the backfill below, which keeps the current public Countries page exactly as it is.

-- AlterTable
ALTER TABLE "Country" ADD COLUMN     "currencyAr" TEXT,
ADD COLUMN     "currencyEn" TEXT,
ADD COLUMN     "populationAr" TEXT,
ADD COLUMN     "populationEn" TEXT,
ADD COLUMN     "showInDirectory" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable: existing guide sections stay visible
ALTER TABLE "CountryGuideSection" ADD COLUMN     "isPublished" BOOLEAN NOT NULL DEFAULT true;

-- Backfill: the Countries page previously listed countries that were available and in the GCC list.
-- Directory visibility is now its own setting, starting from that same set.
UPDATE "Country" SET "showInDirectory" = true WHERE "isActive" = true AND "isGcc" = true;
