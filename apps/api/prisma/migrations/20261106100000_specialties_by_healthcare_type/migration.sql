-- CreateTable
CREATE TABLE "_HealthcareTypeToSpecialty" (
    "A" UUID NOT NULL,
    "B" UUID NOT NULL,

    CONSTRAINT "_HealthcareTypeToSpecialty_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "_HealthcareTypeToSpecialty_B_index" ON "_HealthcareTypeToSpecialty"("B");

-- AddForeignKey
ALTER TABLE "_HealthcareTypeToSpecialty" ADD CONSTRAINT "_HealthcareTypeToSpecialty_A_fkey" FOREIGN KEY ("A") REFERENCES "HealthcareType"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_HealthcareTypeToSpecialty" ADD CONSTRAINT "_HealthcareTypeToSpecialty_B_fkey" FOREIGN KEY ("B") REFERENCES "Specialty"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- The specialties that existed before this migration are medical (doctor) specialties: offer them to Doctors, as before
INSERT INTO "_HealthcareTypeToSpecialty" ("A", "B")
SELECT ht."id", s."id" FROM "HealthcareType" ht CROSS JOIN "Specialty" s WHERE ht."slug" = 'doctors'
ON CONFLICT DO NOTHING;
