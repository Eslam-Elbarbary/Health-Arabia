-- AlterTable
ALTER TABLE "ApplicationSubmission" ADD COLUMN     "rankId" UUID;

-- AddForeignKey
ALTER TABLE "ApplicationSubmission" ADD CONSTRAINT "ApplicationSubmission_rankId_fkey" FOREIGN KEY ("rankId") REFERENCES "ProfessionalRank"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

