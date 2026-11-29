-- AlterTable
ALTER TABLE "DoctorProfile" ADD COLUMN     "rankId" UUID;

-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "healthcareTypeId" UUID,
ADD COLUMN     "rankId" UUID;

-- CreateTable
CREATE TABLE "ProfessionalRank" (
    "id" UUID NOT NULL,
    "healthcareTypeId" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "descriptionEn" TEXT,
    "descriptionAr" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProfessionalRank_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProfessionalRank_healthcareTypeId_isActive_sortOrder_idx" ON "ProfessionalRank"("healthcareTypeId", "isActive", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "ProfessionalRank_healthcareTypeId_slug_key" ON "ProfessionalRank"("healthcareTypeId", "slug");

-- CreateIndex
CREATE INDEX "Job_healthcareTypeId_rankId_idx" ON "Job"("healthcareTypeId", "rankId");

-- AddForeignKey
ALTER TABLE "DoctorProfile" ADD CONSTRAINT "DoctorProfile_rankId_fkey" FOREIGN KEY ("rankId") REFERENCES "ProfessionalRank"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfessionalRank" ADD CONSTRAINT "ProfessionalRank_healthcareTypeId_fkey" FOREIGN KEY ("healthcareTypeId") REFERENCES "HealthcareType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_healthcareTypeId_fkey" FOREIGN KEY ("healthcareTypeId") REFERENCES "HealthcareType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_rankId_fkey" FOREIGN KEY ("rankId") REFERENCES "ProfessionalRank"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Initial levels/ranks (create-only; re-running never overwrites admin edits)
INSERT INTO "ProfessionalRank" ("id","healthcareTypeId","slug","nameEn","nameAr","descriptionEn","sortOrder","updatedAt")
SELECT gen_random_uuid(), t."id", v.slug, v."nameEn", v."nameAr", v.descr, v.ord, CURRENT_TIMESTAMP
FROM "HealthcareType" t
JOIN (VALUES
  ('doctors','general-practitioner','General Practitioner (GP)','طبيب عام','Licensed physician without a completed specialty training programme.',1),
  ('doctors','medical-resident','Medical Resident','طبيب مقيم','Physician in a recognised residency (specialty training) programme.',2),
  ('doctors','registrar-specialist','Registrar / Specialist','طبيب نائب','Physician with specialty training completed or well advanced, working under consultant supervision.',3),
  ('doctors','senior-registrar','Senior Registrar','طبيب نائب أول','Senior specialist-in-training or specialist with extended post-qualification experience.',4),
  ('doctors','fellow','Fellow','طبيب زميل','Specialist who completed a fellowship or advanced sub-specialty training.',5),
  ('doctors','consultant','Consultant','طبيب استشاري','Senior specialist with consultant-level qualification and independent responsibility for patient care.',6),
  ('nurses','nurse-technician','Nurse Technician','فني تمريض','Nursing diploma-level practitioner.',1),
  ('nurses','nurse-specialist','Nurse Specialist','أخصائي تمريض','Nurse with a bachelor degree or higher and specialist clinical practice.',2)
) AS v(cat, slug, "nameEn", "nameAr", descr, ord) ON v.cat = t."slug"
ON CONFLICT ("healthcareTypeId","slug") DO NOTHING;

-- Legacy jobs: category only where the job's specialty belongs to exactly ONE Healthcare Type. Levels/ranks are never guessed.
UPDATE "Job" j SET "healthcareTypeId" = x."typeId"
FROM (
  SELECT st."B" AS "specialtyId", MIN(st."A"::text)::uuid AS "typeId"
  FROM "_HealthcareTypeToSpecialty" st GROUP BY st."B" HAVING COUNT(*) = 1
) x
WHERE j."specialtyId" = x."specialtyId" AND j."healthcareTypeId" IS NULL;
