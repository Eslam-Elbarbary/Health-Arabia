-- CreateEnum
CREATE TYPE "DataflowStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "ProfessionalDocumentType" AS ENUM ('CERTIFICATE', 'DATAFLOW');

-- AlterTable
ALTER TABLE "DoctorProfile" ADD COLUMN     "dataflowStatus" "DataflowStatus" NOT NULL DEFAULT 'NOT_STARTED',
ADD COLUMN     "healthcareTypeId" UUID;

-- CreateTable
CREATE TABLE "HealthcareType" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HealthcareType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DoctorDocument" (
    "id" UUID NOT NULL,
    "doctorId" UUID NOT NULL,
    "type" "ProfessionalDocumentType" NOT NULL,
    "title" TEXT NOT NULL,
    "issuer" TEXT,
    "issueDate" DATE,
    "expiryDate" DATE,
    "fileId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DoctorDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HealthcareType_slug_key" ON "HealthcareType"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "DoctorDocument_fileId_key" ON "DoctorDocument"("fileId");

-- CreateIndex
CREATE INDEX "DoctorDocument_doctorId_type_idx" ON "DoctorDocument"("doctorId", "type");

-- AddForeignKey
ALTER TABLE "DoctorProfile" ADD CONSTRAINT "DoctorProfile_healthcareTypeId_fkey" FOREIGN KEY ("healthcareTypeId") REFERENCES "HealthcareType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoctorDocument" ADD CONSTRAINT "DoctorDocument_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "DoctorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoctorDocument" ADD CONSTRAINT "DoctorDocument_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "FileAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Healthcare Types: the eight categories from the client brief (idempotent; Arabic names are not yet supplied)
INSERT INTO "HealthcareType" ("id", "slug", "nameEn", "sortOrder", "updatedAt") VALUES
  (gen_random_uuid(), 'doctors', 'Doctors', 0, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nurses', 'Nurses', 1, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'physiotherapy', 'Physiotherapy', 2, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dentistry', 'Dentistry', 3, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'laboratories', 'Laboratories', 4, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'radiology-technicians', 'Radiology Technicians', 5, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'pharmacy-technicians', 'Pharmacy Technicians', 6, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'pharmacists', 'Pharmacists', 7, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;

-- Every profile created before this migration came from the doctor-only registration flow
UPDATE "DoctorProfile"
SET "healthcareTypeId" = (SELECT "id" FROM "HealthcareType" WHERE "slug" = 'doctors')
WHERE "healthcareTypeId" IS NULL;
