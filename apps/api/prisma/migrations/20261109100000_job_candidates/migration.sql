-- Candidate pipeline: JobCandidate becomes what a hospital sees for a job.
-- Every existing Application gets one APPLIED JobCandidate with the same candidateCode,
-- and HireRequestItem moves from applicationId to jobCandidateId.

-- CreateEnum
CREATE TYPE "CandidateSource" AS ENUM ('APPLIED', 'RECOMMENDED');

-- CreateEnum
CREATE TYPE "CandidateStatus" AS ENUM ('PLATFORM_REVIEW', 'FORWARDED', 'SELECTED', 'HIRED', 'NOT_SELECTED', 'WITHDRAWN');

-- AlterEnum (new values are not used in this migration, so adding them inside the transaction is safe)
ALTER TYPE "NotificationType" ADD VALUE 'CANDIDATES_FORWARDED';
ALTER TYPE "NotificationType" ADD VALUE 'MORE_CANDIDATES_REQUESTED';

-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "moreCandidatesRequestedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "JobCandidate" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "facilityId" UUID NOT NULL,
    "doctorId" UUID NOT NULL,
    "source" "CandidateSource" NOT NULL,
    "applicationId" UUID,
    "candidateCode" TEXT NOT NULL,
    "anonymousJobTitle" TEXT NOT NULL,
    "anonymousSpecialtyId" UUID NOT NULL,
    "anonymousYearsOfExperience" INTEGER NOT NULL,
    "status" "CandidateStatus" NOT NULL DEFAULT 'PLATFORM_REVIEW',
    "recommendedById" UUID,
    "forwardedAt" TIMESTAMP(3),
    "forwardedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decidedById" UUID,
    "decisionNote" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JobCandidate_applicationId_key" ON "JobCandidate"("applicationId");

-- CreateIndex
CREATE UNIQUE INDEX "JobCandidate_candidateCode_key" ON "JobCandidate"("candidateCode");

-- CreateIndex
CREATE INDEX "JobCandidate_jobId_status_idx" ON "JobCandidate"("jobId", "status");

-- CreateIndex
CREATE INDEX "JobCandidate_facilityId_status_idx" ON "JobCandidate"("facilityId", "status");

-- CreateIndex
CREATE INDEX "JobCandidate_doctorId_idx" ON "JobCandidate"("doctorId");

-- CreateIndex
CREATE UNIQUE INDEX "JobCandidate_jobId_doctorId_key" ON "JobCandidate"("jobId", "doctorId");

-- CreateIndex
CREATE UNIQUE INDEX "JobCandidate_id_jobId_key" ON "JobCandidate"("id", "jobId");

-- AddForeignKey
ALTER TABLE "JobCandidate" ADD CONSTRAINT "JobCandidate_jobId_facilityId_fkey" FOREIGN KEY ("jobId", "facilityId") REFERENCES "Job"("id", "facilityId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobCandidate" ADD CONSTRAINT "JobCandidate_facilityId_fkey" FOREIGN KEY ("facilityId") REFERENCES "Facility"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobCandidate" ADD CONSTRAINT "JobCandidate_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "DoctorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobCandidate" ADD CONSTRAINT "JobCandidate_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobCandidate" ADD CONSTRAINT "JobCandidate_anonymousSpecialtyId_fkey" FOREIGN KEY ("anonymousSpecialtyId") REFERENCES "Specialty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobCandidate" ADD CONSTRAINT "JobCandidate_recommendedById_fkey" FOREIGN KEY ("recommendedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobCandidate" ADD CONSTRAINT "JobCandidate_forwardedById_fkey" FOREIGN KEY ("forwardedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobCandidate" ADD CONSTRAINT "JobCandidate_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: one APPLIED candidate per application. Hospitals already saw these rows,
-- so open ones become FORWARDED with forwardedAt = submittedAt.
INSERT INTO "JobCandidate" (
    "id", "jobId", "facilityId", "doctorId", "source", "applicationId", "candidateCode",
    "anonymousJobTitle", "anonymousSpecialtyId", "anonymousYearsOfExperience",
    "status", "forwardedAt", "closedAt", "createdAt", "updatedAt"
)
SELECT
    gen_random_uuid(),
    a."jobId",
    j."facilityId",
    a."doctorId",
    'APPLIED'::"CandidateSource",
    a."id",
    a."candidateCode",
    a."anonymousJobTitle",
    a."anonymousSpecialtyId",
    a."anonymousYearsOfExperience",
    (CASE a."status"::text
        WHEN 'SUBMITTED' THEN 'FORWARDED'
        WHEN 'UNDER_REVIEW' THEN 'FORWARDED'
        WHEN 'HIRE_REQUESTED' THEN 'SELECTED'
        WHEN 'HIRED' THEN 'HIRED'
        WHEN 'NOT_SELECTED' THEN 'NOT_SELECTED'
        WHEN 'WITHDRAWN' THEN 'WITHDRAWN'
    END)::"CandidateStatus",
    a."submittedAt",
    CASE
        WHEN a."status"::text = 'WITHDRAWN' THEN COALESCE(a."withdrawnAt", a."updatedAt")
        WHEN a."status"::text IN ('HIRED', 'NOT_SELECTED') THEN a."updatedAt"
        ELSE NULL
    END,
    a."submittedAt",
    a."updatedAt"
FROM "Application" a
JOIN "Job" j ON j."id" = a."jobId";

-- AlterTable: add the new item column as nullable, fill it, then require it.
ALTER TABLE "HireRequestItem" ADD COLUMN "jobCandidateId" UUID;

UPDATE "HireRequestItem" i
SET "jobCandidateId" = c."id"
FROM "JobCandidate" c
WHERE c."applicationId" = i."applicationId";

-- Check: every item must resolve a candidate before the column becomes NOT NULL.
DO $$
DECLARE
    orphan_items INTEGER;
BEGIN
    SELECT count(*) INTO orphan_items FROM "HireRequestItem" WHERE "jobCandidateId" IS NULL;
    IF orphan_items > 0 THEN
        RAISE EXCEPTION 'JobCandidate backfill left % hire request items without a candidate', orphan_items;
    END IF;
END;
$$;

ALTER TABLE "HireRequestItem" ALTER COLUMN "jobCandidateId" SET NOT NULL;

-- DropForeignKey
ALTER TABLE "HireRequestItem" DROP CONSTRAINT "HireRequestItem_applicationId_jobId_fkey";

-- DropIndex
DROP INDEX "HireRequestItem_applicationId_idx";

-- DropIndex
DROP INDEX "HireRequestItem_hireRequestId_applicationId_key";

-- DropIndex (one open item per application)
DROP INDEX "HireRequestItem_one_open_per_application";

-- CreateIndex (one open item per candidate; partial index kept out of schema diffing)
CREATE UNIQUE INDEX "HireRequestItem_one_open_per_candidate" ON "HireRequestItem"("jobCandidateId") WHERE ("closedAt" IS NULL);

-- CreateIndex
CREATE INDEX "HireRequestItem_jobCandidateId_idx" ON "HireRequestItem"("jobCandidateId");

-- CreateIndex
CREATE UNIQUE INDEX "HireRequestItem_hireRequestId_jobCandidateId_key" ON "HireRequestItem"("hireRequestId", "jobCandidateId");

-- AddForeignKey
ALTER TABLE "HireRequestItem" ADD CONSTRAINT "HireRequestItem_jobCandidateId_jobId_fkey" FOREIGN KEY ("jobCandidateId", "jobId") REFERENCES "JobCandidate"("id", "jobId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "HireRequestItem" DROP COLUMN "applicationId";

-- Check: abort unless every application has a candidate.
DO $$
DECLARE
    app_count INTEGER;
    cand_count INTEGER;
BEGIN
    SELECT count(*) INTO app_count FROM "Application";
    SELECT count(*) INTO cand_count FROM "JobCandidate";
    IF cand_count <> app_count THEN
        RAISE EXCEPTION 'JobCandidate backfill mismatch: % candidates for % applications', cand_count, app_count;
    END IF;
END;
$$;
