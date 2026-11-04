-- CreateEnum
CREATE TYPE "BillingPeriod" AS ENUM ('MONTHLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('PENDING_ACTIVATION', 'ACTIVE', 'EXPIRED', 'CANCELLED', 'REJECTED');

-- CreateTable
CREATE TABLE "SubscriptionPlan" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT,
    "taglineEn" TEXT,
    "taglineAr" TEXT,
    "priceAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "currencyCode" CHAR(3) NOT NULL DEFAULT 'SAR',
    "billingPeriod" "BillingPeriod" NOT NULL DEFAULT 'MONTHLY',
    "maxActiveJobs" INTEGER,
    "features" JSONB NOT NULL DEFAULT '[]',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "isRecommended" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubscriptionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FacilitySubscription" (
    "id" UUID NOT NULL,
    "facilityId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'PENDING_ACTIVATION',
    "priceAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "currencyCode" CHAR(3) NOT NULL DEFAULT 'SAR',
    "billingPeriod" "BillingPeriod" NOT NULL DEFAULT 'MONTHLY',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedAt" TIMESTAMP(3),
    "activatedById" UUID,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "paymentReference" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FacilitySubscription_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionPlan_slug_key" ON "SubscriptionPlan"("slug");

-- CreateIndex
CREATE INDEX "FacilitySubscription_facilityId_status_idx" ON "FacilitySubscription"("facilityId", "status");

-- CreateIndex
CREATE INDEX "FacilitySubscription_status_requestedAt_idx" ON "FacilitySubscription"("status", "requestedAt");

-- AddForeignKey
ALTER TABLE "SubscriptionPlan" ADD CONSTRAINT "SubscriptionPlan_currencyCode_fkey" FOREIGN KEY ("currencyCode") REFERENCES "Currency"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FacilitySubscription" ADD CONSTRAINT "FacilitySubscription_facilityId_fkey" FOREIGN KEY ("facilityId") REFERENCES "Facility"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FacilitySubscription" ADD CONSTRAINT "FacilitySubscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SubscriptionPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FacilitySubscription" ADD CONSTRAINT "FacilitySubscription_activatedById_fkey" FOREIGN KEY ("activatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- At most one ACTIVE and one PENDING_ACTIVATION subscription per facility
CREATE UNIQUE INDEX "FacilitySubscription_one_active" ON "FacilitySubscription" ("facilityId") WHERE "status" = 'ACTIVE';
CREATE UNIQUE INDEX "FacilitySubscription_one_pending" ON "FacilitySubscription" ("facilityId") WHERE "status" = 'PENDING_ACTIVATION';

-- Starting plans (proposal for the client to review and edit in the dashboard; idempotent)
INSERT INTO "SubscriptionPlan" ("id", "slug", "nameEn", "nameAr", "taglineEn", "taglineAr", "priceAmount", "currencyCode", "billingPeriod", "maxActiveJobs", "features", "isActive", "isPublic", "isRecommended", "sortOrder", "updatedAt") VALUES
  (gen_random_uuid(), 'starter', 'Starter', 'الباقة الأساسية', 'Try the platform at no cost', 'جرّب المنصة بدون أي تكلفة', 0, 'SAR', 'MONTHLY', 1,
   '[{"en":"1 active job posting at a time","ar":"إعلان وظيفة نشط واحد في كل مرة"},{"en":"Every posting reviewed by the platform before it goes live","ar":"مراجعة كل إعلان من المنصة قبل نشره"},{"en":"Anonymous candidate applications","ar":"طلبات تقديم من مرشحين بهوية مخفية"},{"en":"Standard email support","ar":"دعم عبر البريد الإلكتروني"}]'::jsonb,
   true, true, false, 0, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'professional', 'Professional', 'الباقة الاحترافية', 'For hospitals hiring regularly', 'للمستشفيات التي توظّف بشكل منتظم', 990, 'SAR', 'MONTHLY', 8,
   '[{"en":"Up to 8 active job postings","ar":"حتى 8 إعلانات وظائف نشطة"},{"en":"Priority review of your job postings","ar":"أولوية في مراجعة إعلاناتك"},{"en":"Hire requests for one, several or all applicants","ar":"طلبات توظيف لمتقدم واحد أو عدة متقدمين أو الجميع"},{"en":"Listing in the public Hospitals directory","ar":"ظهور في دليل المستشفيات العام"},{"en":"Priority support","ar":"دعم ذو أولوية"}]'::jsonb,
   true, true, true, 1, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'enterprise', 'Enterprise', 'باقة المؤسسات', 'For large hospital groups and networks', 'للمجموعات والشبكات الطبية الكبيرة', 2490, 'SAR', 'MONTHLY', NULL,
   '[{"en":"Unlimited active job postings","ar":"إعلانات وظائف نشطة بلا حد"},{"en":"Priority review of your job postings","ar":"أولوية في مراجعة إعلاناتك"},{"en":"Dedicated account manager","ar":"مدير حساب مخصص"},{"en":"Help with onboarding and shortlisting","ar":"مساعدة في الإعداد وفرز المرشحين"},{"en":"Listing in the public Hospitals directory","ar":"ظهور في دليل المستشفيات العام"}]'::jsonb,
   true, true, false, 2, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;

-- Facilities that already exist keep working: they start on the free Starter plan
INSERT INTO "FacilitySubscription" ("id", "facilityId", "planId", "status", "priceAmount", "currencyCode", "billingPeriod", "requestedAt", "activatedAt", "startsAt", "note", "updatedAt")
SELECT gen_random_uuid(), f."id", p."id", 'ACTIVE', 0, 'SAR', 'MONTHLY', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'Existing facility moved to the free Starter plan when plans were introduced', CURRENT_TIMESTAMP
FROM "Facility" f CROSS JOIN "SubscriptionPlan" p
WHERE p."slug" = 'starter' AND NOT EXISTS (SELECT 1 FROM "FacilitySubscription" s WHERE s."facilityId" = f."id");
