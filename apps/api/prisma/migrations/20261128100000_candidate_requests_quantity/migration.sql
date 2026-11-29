-- T-05: quantity-based "more candidates" requests. PREPARED, NOT APPLIED to the main DB.
-- Apply only after approval + pg_dump backup (see CLAUDE.md). The API detects the table at runtime and
-- falls back to the date-only request (Job.moreCandidatesRequestedAt) while it is missing.

-- CreateTable
CREATE TABLE "CandidateRequest" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "facilityId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "CandidateRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CandidateRequest_jobId_createdAt_idx" ON "CandidateRequest"("jobId", "createdAt");

-- CreateIndex
CREATE INDEX "CandidateRequest_facilityId_idx" ON "CandidateRequest"("facilityId");

-- AddForeignKey
ALTER TABLE "CandidateRequest" ADD CONSTRAINT "CandidateRequest_jobId_facilityId_fkey" FOREIGN KEY ("jobId", "facilityId") REFERENCES "Job"("id", "facilityId") ON DELETE CASCADE ON UPDATE CASCADE;


-- Quantity bounds (also validated by the API).
ALTER TABLE "CandidateRequest" ADD CONSTRAINT "CandidateRequest_quantity_check" CHECK ("quantity" BETWEEN 1 AND 50);
