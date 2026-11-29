/**
 * Clean, realistic dataset for local development (NOT for production).
 *
 *   cd apps/api && npx tsx scripts/seed-clean-realistic.ts --confirm-wipe
 *
 * 1. Wipes accounts and activity: professionals, facilities, jobs, applications, candidates, hire requests, chats,
 *    lists, change requests, subscriptions, contact messages, deletion requests, notifications, activity history and
 *    private files. Keeps: platform admin accounts, countries, cities, specialties, healthcare types, plans,
 *    reference lists, website content, settings and website images.
 * 2. Creates a small dataset where every hiring stage is represented. The hiring steps go through the real API
 *    (the API must be running on :4000), so every status is exactly what the platform produces.
 *
 * Every created account signs in with the password printed at the end.
 */
import { prisma } from "../src/lib/prisma";
import { generateSessionToken, hashPassword, hashSessionToken } from "../src/lib/security";

const API = process.env.API_BASE || "http://localhost:4000/api";
const PASSWORD = "HealthArabia@2026";
const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);

// ---------------------------------------------------------------------------
// 1. Wipe
// ---------------------------------------------------------------------------
async function wipe() {
  const tables = [
    "Message", "ConversationParticipant", "Conversation", "IdentityRelease", "HireRequestItem", "HireRequest",
    "ApplicationDocument", "ApplicationSubmission", "JobCandidate", "Application", "SavedJob", "Job", "StaffingRequest",
    "Notification", "HealthcareListMember", "HealthcareList", "HealthcareSavedSearch", "DoctorProfileChangeRequest",
    "FacilityProfileChangeRequest", "FacilitySubscription", "DoctorDocument", "DoctorEducation", "DoctorLicense",
    "DoctorExperience", "DoctorLanguage", "DoctorProfile", "Facility", "ContactSubmission", "AccountDeletionRequest", "AuditLog",
  ];
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t}"`).join(", ")} CASCADE`);
    await tx.$executeRawUnsafe(`DELETE FROM "Session" WHERE "userId" IN (SELECT id FROM "User" WHERE role <> 'PLATFORM_ADMIN' OR email LIKE 'zz\\_%')`);
    await tx.$executeRawUnsafe(`UPDATE "User" SET "reviewedById" = NULL WHERE "reviewedById" IN (SELECT id FROM "User" WHERE role <> 'PLATFORM_ADMIN' OR email LIKE 'zz\\_%')`);
    // Users are never hard-deleted on the platform (trigger User_prevent_hard_delete). For this local wipe only, the
    // trigger is switched off inside this transaction and switched back on before it commits; a failure rolls both back.
    await tx.$executeRawUnsafe(`ALTER TABLE "User" DISABLE TRIGGER "User_prevent_hard_delete"`);
    await tx.$executeRawUnsafe(`DELETE FROM "User" WHERE role <> 'PLATFORM_ADMIN'`);
    await tx.$executeRawUnsafe(`ALTER TABLE "User" ENABLE TRIGGER "User_prevent_hard_delete"`);
    // private files (CVs, photos, documents, logos); website images (CONTENT_IMAGE) are kept
    await tx.$executeRawUnsafe(`DELETE FROM "FileAsset" WHERE kind <> 'CONTENT_IMAGE'`);
  });
  console.log("wiped");
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const sessions: string[] = [];
async function sessionFor(userId: string) {
  const token = generateSessionToken();
  await prisma.session.create({ data: { userId, tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + DAY) } });
  sessions.push(token);
  return token;
}
async function call(token: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json: any = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(json)}`);
  return json;
}

const ref = {
  country: async (iso: string) => prisma.country.findFirstOrThrow({ where: { isoCode: iso } }),
  city: async (iso: string, name: string) => prisma.city.findFirstOrThrow({ where: { nameEn: name, country: { isoCode: iso } } }),
  type: async (slug: string) => prisma.healthcareType.findFirstOrThrow({ where: { slug } }),
  specialty: async (typeSlug: string, name?: string) =>
    (name && (await prisma.specialty.findFirst({ where: { nameEn: name, isActive: true, healthcareTypes: { some: { slug: typeSlug } } } }))) ||
    prisma.specialty.findFirstOrThrow({ where: { isActive: true, healthcareTypes: { some: { slug: typeSlug } } }, orderBy: { sortOrder: "asc" } }),
  employment: async (code: string) => prisma.employmentTypeOption.findFirstOrThrow({ where: { code } }),
  period: async (code: string) => prisma.salaryPeriodOption.findFirstOrThrow({ where: { code } }),
  plan: async (slug: string) => prisma.subscriptionPlan.findFirstOrThrow({ where: { slug } }),
  currency: async (code: string) => ((await prisma.currency.findFirst({ where: { code } })) ? code : "SAR"),
};

// ---------------------------------------------------------------------------
// 2. Facilities
// ---------------------------------------------------------------------------
type FacilitySpec = {
  key: string; name: string; type: "PRIVATE" | "GOVERNMENT" | "CLINIC"; iso: string; city: string; address: string;
  employees: number; officer: string; officerPhone: string; email: string; hospitalEmail: string; description: string;
  status: "APPROVED" | "PENDING_REVIEW"; plan?: string; planStatus?: "ACTIVE" | "PENDING_ACTIVATION"; listed?: boolean; registeredDaysAgo: number;
};
const FACILITIES: FacilitySpec[] = [
  {
    key: "alnoor", name: "Al Noor Specialist Hospital", type: "PRIVATE", iso: "SA", city: "Riyadh", address: "King Abdullah Road, Al Malqa, Riyadh",
    employees: 850, officer: "Mona Al-Harbi", officerPhone: "+966 55 410 2231", email: "hr@alnoor-hospital.example.com", hospitalEmail: "info@alnoor-hospital.example.com",
    description: "A 300-bed private hospital with cardiac, critical care and rehabilitation centres.", status: "APPROVED", plan: "professional", planStatus: "ACTIVE", listed: true, registeredDaysAgo: 60,
  },
  {
    key: "gulfcare", name: "Gulf Care Medical Center", type: "PRIVATE", iso: "AE", city: "Dubai", address: "Al Wasl Road, Jumeirah 1, Dubai",
    employees: 320, officer: "Rashid Al-Mansoori", officerPhone: "+971 50 318 7745", email: "careers@gulfcare.example.com", hospitalEmail: "contact@gulfcare.example.com",
    description: "A multi-specialty medical center focused on women's and children's health.", status: "APPROVED", plan: "starter", planStatus: "ACTIVE", listed: true, registeredDaysAgo: 45,
  },
  {
    key: "dohaclinic", name: "Doha Family Clinic", type: "CLINIC", iso: "QA", city: "Doha", address: "Al Sadd Street, Doha",
    employees: 40, officer: "Nadia Haddad", officerPhone: "+974 5512 8890", email: "admin@dohafamilyclinic.example.com", hospitalEmail: "hello@dohafamilyclinic.example.com",
    description: "A neighbourhood family medicine clinic with evening and weekend hours.", status: "APPROVED", plan: "starter", planStatus: "ACTIVE", listed: false, registeredDaysAgo: 20,
  },
  {
    key: "alsalam", name: "Al Salam General Hospital", type: "GOVERNMENT", iso: "KW", city: "Kuwait City", address: "Gulf Road, Sharq, Kuwait City",
    employees: 1200, officer: "Fahad Al-Ajmi", officerPhone: "+965 9966 2104", email: "recruitment@alsalam-hospital.example.com", hospitalEmail: "info@alsalam-hospital.example.com",
    description: "A general hospital serving central Kuwait, expanding its emergency department.", status: "PENDING_REVIEW", plan: "professional", planStatus: "PENDING_ACTIVATION", registeredDaysAgo: 2,
  },
];

async function createFacilities(adminId: string) {
  const out: Record<string, { userId: string; facilityId: string; name: string; token?: string }> = {};
  const hash = await hashPassword(PASSWORD);
  for (const f of FACILITIES) {
    const country = await ref.country(f.iso);
    const city = await ref.city(f.iso, f.city);
    const created = daysAgo(f.registeredDaysAgo);
    const user = await prisma.user.create({
      data: {
        email: f.hospitalEmail, passwordHash: hash, displayName: f.name, role: "FACILITY", status: f.status, createdAt: created,
        submittedForReviewAt: created, ...(f.status === "APPROVED" ? { reviewedAt: daysAgo(f.registeredDaysAgo - 1), reviewedById: adminId } : {}),
      },
    });
    const [code, ...rest] = f.officerPhone.split(" ");
    const facility = await prisma.facility.create({
      data: {
        userId: user.id, name: f.name, type: f.type, description: f.description, countryId: country.id, cityId: city.id, address: f.address,
        employeeCount: f.employees, hospitalEmail: f.hospitalEmail, officerName: f.officer, officerEmail: f.email, officerPhoneCountryCode: code, officerPhone: rest.join(" "),
        inquiryMessage: f.status === "PENDING_REVIEW" ? "We need emergency physicians and nurses for our new emergency wing opening next quarter." : null,
        slug: f.key, createdAt: created,
        ...(f.listed ? { isListedPublicly: true, publicListingEnabledAt: daysAgo(f.registeredDaysAgo - 2), publicListingEnabledById: adminId } : {}),
      },
    });
    if (f.plan) {
      const plan = await ref.plan(f.plan);
      await prisma.facilitySubscription.create({
        data: {
          facilityId: facility.id, planId: plan.id, status: f.planStatus!, priceAmount: plan.priceAmount, currencyCode: plan.currencyCode,
          billingPeriod: plan.billingPeriod, requestedAt: created,
          ...(f.planStatus === "ACTIVE"
            ? { activatedAt: daysAgo(f.registeredDaysAgo - 1), activatedById: adminId, startsAt: daysAgo(f.registeredDaysAgo - 1), paymentReference: Number(plan.priceAmount) > 0 ? `TRX-2026-${1000 + f.employees}` : null }
            : {}),
        },
      });
    }
    out[f.key] = { userId: user.id, facilityId: facility.id, name: f.name, token: f.status === "APPROVED" ? await sessionFor(user.id) : undefined };
  }
  return out;
}

// ---------------------------------------------------------------------------
// 3. Healthcare professionals
// ---------------------------------------------------------------------------
type ProSpec = {
  key: string; name: string; gender: "MALE" | "FEMALE"; type: string; specialty?: string; title: string; position: string; years: number;
  nationality: string; residence: string; prefers: string[]; status: "APPROVED" | "PENDING_REVIEW" | "REJECTED"; available?: boolean;
  degree: string; school: string; grad: number; license: [string, string]; org: string; languages: [string, "NATIVE" | "FLUENT" | "PROFESSIONAL" | "BASIC"][];
  about: string; registeredDaysAgo: number; reviewNote?: string;
};
const PROS: ProSpec[] = [
  { key: "ahmed", name: "Dr. Ahmed Hassan", gender: "MALE", type: "doctors", specialty: "Cardiology", title: "Consultant Cardiologist", position: "Consultant Cardiologist", years: 12, nationality: "EG", residence: "EG", prefers: ["SA", "AE"], status: "APPROVED",
    degree: "MD, Cardiovascular Medicine", school: "Cairo University", grad: 2012, license: ["Egyptian Medical Syndicate", "EMS-118402"], org: "Ain Shams University Hospitals", languages: [["Arabic", "NATIVE"], ["English", "FLUENT"]],
    about: "Interventional cardiologist with 12 years in cath lab and coronary care.", registeredDaysAgo: 40 },
  { key: "sara", name: "Dr. Sara Al-Qahtani", gender: "FEMALE", type: "doctors", specialty: "Cardiology", title: "Specialist Cardiologist", position: "Specialist Cardiologist", years: 8, nationality: "SA", residence: "SA", prefers: ["SA"], status: "APPROVED",
    degree: "Saudi Board in Cardiology", school: "King Saud University", grad: 2016, license: ["Saudi Commission for Health Specialties", "SCFHS-22-55671"], org: "Prince Sultan Cardiac Center", languages: [["Arabic", "NATIVE"], ["English", "FLUENT"]],
    about: "Non-invasive cardiology and echocardiography, with a focus on heart failure clinics.", registeredDaysAgo: 30 },
  { key: "omar", name: "Dr. Omar Khalil", gender: "MALE", type: "doctors", specialty: "Cardiology", title: "Consultant Cardiologist", position: "Head of Cardiology", years: 15, nationality: "JO", residence: "AE", prefers: ["AE", "QA", "SA"], status: "APPROVED",
    degree: "Jordanian Board in Internal Medicine and Cardiology", school: "University of Jordan", grad: 2009, license: ["Dubai Health Authority", "DHA-P-0098812"], org: "Mediterranean Heart Center, Dubai", languages: [["Arabic", "NATIVE"], ["English", "FLUENT"]],
    about: "Leads a cardiology department of 9 physicians. Interests: structural heart disease.", registeredDaysAgo: 25 },
  { key: "layla", name: "Dr. Layla Mansour", gender: "FEMALE", type: "doctors", specialty: "Paediatrics & ICU", title: "Specialist Paediatrician", position: "Specialist Paediatrician", years: 9, nationality: "LB", residence: "QA", prefers: ["AE", "QA"], status: "APPROVED",
    degree: "MD, Paediatrics", school: "American University of Beirut", grad: 2015, license: ["Qatar Ministry of Public Health", "QCHP-D-30417"], org: "Doha Children's Hospital", languages: [["Arabic", "NATIVE"], ["English", "FLUENT"], ["French", "PROFESSIONAL"]],
    about: "General paediatrics and paediatric emergency care.", registeredDaysAgo: 22 },
  { key: "youssef", name: "Dr. Youssef Ibrahim", gender: "MALE", type: "doctors", specialty: "Paediatrics & ICU", title: "Paediatrician", position: "Paediatric Registrar", years: 6, nationality: "EG", residence: "EG", prefers: ["AE", "KW"], status: "APPROVED",
    degree: "MSc Paediatrics", school: "Alexandria University", grad: 2018, license: ["Egyptian Medical Syndicate", "EMS-130955"], org: "Alexandria University Children's Hospital", languages: [["Arabic", "NATIVE"], ["English", "PROFESSIONAL"]],
    about: "Neonatal and general paediatric wards, PALS certified.", registeredDaysAgo: 18 },
  { key: "fatima", name: "Dr. Fatima Benali", gender: "FEMALE", type: "doctors", specialty: "General Practice", title: "General Practitioner", position: "General Practitioner", years: 5, nationality: "MA", residence: "MA", prefers: ["QA", "AE"], status: "APPROVED",
    degree: "Doctor of Medicine", school: "Mohammed V University", grad: 2019, license: ["Moroccan Medical Council", "CNOM-77120"], org: "Rabat Family Health Center", languages: [["Arabic", "NATIVE"], ["French", "FLUENT"], ["English", "PROFESSIONAL"]],
    about: "Primary care, chronic disease follow-up and women's health.", registeredDaysAgo: 12 },
  { key: "karim", name: "Dr. Karim Nasser", gender: "MALE", type: "doctors", specialty: "Family Medicine", title: "Family Medicine Specialist", position: "Family Physician", years: 10, nationality: "SY", residence: "SA", prefers: ["SA"], status: "APPROVED", available: false,
    degree: "Arab Board in Family Medicine", school: "Damascus University", grad: 2014, license: ["Saudi Commission for Health Specialties", "SCFHS-19-40233"], org: "Riyadh Primary Care Network", languages: [["Arabic", "NATIVE"], ["English", "FLUENT"]],
    about: "Currently under contract until next year; open to offers after that.", registeredDaysAgo: 35 },
  { key: "maria", name: "Maria Santos", gender: "FEMALE", type: "nurses", specialty: "Critical Care Nursing", title: "ICU Staff Nurse", position: "Senior ICU Nurse", years: 7, nationality: "PH", residence: "SA", prefers: ["SA", "AE"], status: "APPROVED",
    degree: "Bachelor of Science in Nursing", school: "University of Santo Tomas", grad: 2017, license: ["Saudi Commission for Health Specialties", "SCFHS-N-88412"], org: "King Khalid Medical City ICU", languages: [["English", "FLUENT"], ["Filipino", "NATIVE"], ["Arabic", "BASIC"]],
    about: "Adult ICU nursing, ventilator care and ECMO support.", registeredDaysAgo: 28 },
  { key: "reem", name: "Reem Al-Otaibi", gender: "FEMALE", type: "nurses", specialty: "Critical Care Nursing", title: "Staff Nurse", position: "Staff Nurse", years: 2, nationality: "SA", residence: "SA", prefers: ["SA"], status: "APPROVED",
    degree: "Bachelor of Nursing", school: "Imam Abdulrahman Bin Faisal University", grad: 2022, license: ["Saudi Commission for Health Specialties", "SCFHS-N-91205"], org: "Dammam Medical Complex", languages: [["Arabic", "NATIVE"], ["English", "PROFESSIONAL"]],
    about: "Medical-surgical ward nurse moving into critical care.", registeredDaysAgo: 15 },
  { key: "joseph", name: "Joseph Mathew", gender: "MALE", type: "nurses", specialty: "Emergency Nursing", title: "Emergency Nurse", position: "Charge Nurse, Emergency", years: 9, nationality: "IN", residence: "AE", prefers: ["AE", "SA", "QA"], status: "APPROVED",
    degree: "BSc Nursing", school: "Manipal College of Nursing", grad: 2015, license: ["Dubai Health Authority", "DHA-N-0450172"], org: "Rashid Emergency Department, Dubai", languages: [["English", "FLUENT"], ["Malayalam", "NATIVE"], ["Hindi", "PROFESSIONAL"]],
    about: "Emergency and trauma nursing, triage lead, ACLS instructor.", registeredDaysAgo: 20 },
  { key: "hana", name: "Hana Yousef", gender: "FEMALE", type: "pharmacists", title: "Clinical Pharmacist", position: "Clinical Pharmacist", years: 6, nationality: "JO", residence: "AE", prefers: ["AE"], status: "APPROVED",
    degree: "PharmD", school: "Jordan University of Science and Technology", grad: 2018, license: ["Dubai Health Authority", "DHA-PH-0233018"], org: "Medcare Hospital Pharmacy", languages: [["Arabic", "NATIVE"], ["English", "FLUENT"]],
    about: "Inpatient clinical pharmacy, antimicrobial stewardship.", registeredDaysAgo: 16 },
  { key: "tarek", name: "Tarek Saleh", gender: "MALE", type: "physiotherapy", title: "Physiotherapist", position: "Senior Physiotherapist", years: 7, nationality: "EG", residence: "SA", prefers: ["SA"], status: "APPROVED",
    degree: "Bachelor of Physical Therapy", school: "Cairo University", grad: 2017, license: ["Saudi Commission for Health Specialties", "SCFHS-PT-30981"], org: "Riyadh Rehabilitation Center", languages: [["Arabic", "NATIVE"], ["English", "FLUENT"]],
    about: "Orthopaedic and sports rehabilitation.", registeredDaysAgo: 50 },
  // New registrations waiting for review
  { key: "mahmoud", name: "Dr. Mahmoud Fathy", gender: "MALE", type: "doctors", specialty: "Orthopaedics", title: "Orthopaedic Surgeon", position: "Specialist Orthopaedic Surgeon", years: 11, nationality: "EG", residence: "EG", prefers: ["SA", "KW"], status: "PENDING_REVIEW",
    degree: "MD, Orthopaedic Surgery", school: "Mansoura University", grad: 2013, license: ["Egyptian Medical Syndicate", "EMS-109388"], org: "Mansoura University Hospital", languages: [["Arabic", "NATIVE"], ["English", "FLUENT"]],
    about: "Trauma and joint replacement surgery.", registeredDaysAgo: 1 },
  { key: "aisha", name: "Aisha Rahman", gender: "FEMALE", type: "nurses", specialty: "Dialysis Nursing", title: "Dialysis Nurse", position: "Dialysis Nurse", years: 4, nationality: "PK", residence: "AE", prefers: ["AE", "OM"], status: "PENDING_REVIEW",
    degree: "BSc Nursing", school: "Aga Khan University", grad: 2020, license: ["Ministry of Health and Prevention, UAE", "MOHAP-N-55120"], org: "Sharjah Dialysis Center", languages: [["Urdu", "NATIVE"], ["English", "FLUENT"]],
    about: "Haemodialysis unit nurse.", registeredDaysAgo: 3 },
  // Rejected registration
  { key: "samir", name: "Dr. Samir Adel", gender: "MALE", type: "doctors", specialty: "Dermatology", title: "Dermatologist", position: "Dermatologist", years: 7, nationality: "EG", residence: "EG", prefers: ["AE"], status: "REJECTED",
    degree: "MSc Dermatology", school: "Tanta University", grad: 2017, license: ["Egyptian Medical Syndicate", "EMS-125004"], org: "Private dermatology clinic", languages: [["Arabic", "NATIVE"], ["English", "PROFESSIONAL"]],
    about: "Medical and cosmetic dermatology.", registeredDaysAgo: 9, reviewNote: "The license number could not be verified with the issuing authority. Please upload a valid license certificate." },
];

async function createPros(adminId: string) {
  const out: Record<string, { userId: string; profileId: string; name: string; token: string }> = {};
  const hash = await hashPassword(PASSWORD);
  let n = 0;
  for (const p of PROS) {
    n++;
    const type = await ref.type(p.type);
    const specialty = await ref.specialty(p.type, p.specialty);
    const prefer = await Promise.all(p.prefers.map((iso) => ref.country(iso).catch(() => null)));
    const residenceCountry = await prisma.country.findFirst({ where: { isoCode: p.residence } });
    const created = daysAgo(p.registeredDaysAgo);
    const email = `${p.name.replace(/^Dr\. /, "").toLowerCase().replace(/[^a-z]+/g, ".").replace(/\.$/, "")}@example.com`;
    const user = await prisma.user.create({
      data: {
        email, mobileE164: `+9665${String(40000000 + n * 731)}`, passwordHash: hash, displayName: p.name, role: "DOCTOR", status: p.status,
        createdAt: created, submittedForReviewAt: created,
        ...(p.status !== "PENDING_REVIEW" ? { reviewedAt: daysAgo(Math.max(0, p.registeredDaysAgo - 1)), reviewedById: adminId, reviewNote: p.reviewNote ?? null } : {}),
      },
    });
    const profile = await prisma.doctorProfile.create({
      data: {
        userId: user.id, fullName: p.name, gender: p.gender, dateOfBirth: new Date(Date.UTC(2026 - 26 - p.years, (n * 3) % 12, 5 + n)),
        healthcareTypeId: type.id, primarySpecialtyId: specialty.id, jobTitle: p.title, currentPosition: p.position, yearsOfExperience: p.years,
        about: p.about, isAvailable: p.available ?? true, nationalityIso: p.nationality, residenceIso: p.residence,
        residenceCountryId: residenceCountry?.id ?? null, dataflowStatus: p.years > 6 ? "COMPLETED" : "IN_PROGRESS", createdAt: created,
        preferredCountries: { connect: prefer.filter(Boolean).map((c) => ({ id: c!.id })) },
        educations: { create: [{ degree: p.degree, institution: p.school, graduationYear: p.grad, isPrimary: true, sortOrder: 0 }] },
        licenses: { create: [{ licenseType: p.license[0], registrationNumber: p.license[1], issuingAuthority: p.license[0], expiryDate: new Date(Date.UTC(2028, n % 12, 1)) }] },
        experiences: {
          create: [
            { organization: p.org, position: p.position, startDate: new Date(Date.UTC(2026 - Math.min(p.years, 5), 0, 1)), endDate: null, responsibilities: p.about, sortOrder: 0 },
            ...(p.years > 5 ? [{ organization: `${p.school} Teaching Hospital`, position: "Resident", startDate: new Date(Date.UTC(p.grad, 6, 1)), endDate: new Date(Date.UTC(2026 - Math.min(p.years, 5), 0, 1)), sortOrder: 1 }] : []),
          ],
        },
        languages: { create: p.languages.map(([language, proficiency]) => ({ language, proficiency })) },
      },
    });
    out[p.key] = { userId: user.id, profileId: profile.id, name: p.name, token: await sessionFor(user.id) };
  }
  return out;
}

// ---------------------------------------------------------------------------
// 4. Jobs
// ---------------------------------------------------------------------------
async function createJob(facilityId: string, adminId: string, j: {
  title: string; type: string; specialty?: string; iso: string; city: string; employment: string; positions: number; minYears: number;
  salary: [number, number, string]; urgent?: boolean; description: string; requirements: string[]; responsibilities: string[]; benefits: string[];
  status: "PUBLISHED" | "PENDING_REVIEW"; postedDaysAgo: number;
}) {
  const country = await ref.country(j.iso);
  const city = await ref.city(j.iso, j.city);
  const specialty = await ref.specialty(j.type, j.specialty);
  return prisma.job.create({
    data: {
      facilityId, title: j.title, specialtyId: specialty.id, countryId: country.id, cityId: city.id,
      employmentTypeId: (await ref.employment(j.employment)).id, positions: j.positions, minYearsExperience: j.minYears,
      salaryMin: j.salary[0], salaryMax: j.salary[1], salaryCurrencyCode: await ref.currency(j.salary[2]), salaryPeriodId: (await ref.period("MONTH")).id,
      isUrgent: j.urgent ?? false, description: j.description, requirements: j.requirements, responsibilities: j.responsibilities, benefits: j.benefits,
      status: j.status, submittedAt: daysAgo(j.postedDaysAgo), createdAt: daysAgo(j.postedDaysAgo),
      ...(j.status === "PUBLISHED" ? { publishedAt: daysAgo(j.postedDaysAgo - 1), reviewedAt: daysAgo(j.postedDaysAgo - 1), reviewedById: adminId } : {}),
    },
  });
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  if (!process.argv.includes("--confirm-wipe")) throw new Error("This wipes the local data. Run with --confirm-wipe.");
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN", status: "APPROVED", NOT: { email: { startsWith: "zz_" } } }, orderBy: { createdAt: "asc" } });

  await wipe();
  const adminToken = await sessionFor(admin.id);
  const fac = await createFacilities(admin.id);
  const pro = await createPros(admin.id);
  console.log(`facilities ${Object.keys(fac).length}, professionals ${Object.keys(pro).length}`);

  const common = { benefits: ["Furnished housing or housing allowance", "Annual return flight", "Medical insurance for the family", "30 days paid leave"] };
  const cardio = await createJob(fac.alnoor.facilityId, admin.id, {
    title: "Consultant Cardiologist", type: "doctors", specialty: "Cardiology", iso: "SA", city: "Riyadh", employment: "PERMANENT", positions: 1, minYears: 10,
    salary: [42000, 55000, "SAR"], urgent: true, status: "PUBLISHED", postedDaysAgo: 14,
    description: "A leading private specialist hospital in Riyadh is expanding its cardiac centre and is looking for a consultant cardiologist to lead outpatient clinics and the coronary care unit.",
    requirements: ["Board certification in cardiology", "At least 10 years of experience, 4 as consultant", "Eligible for SCFHS classification"],
    responsibilities: ["Run cardiology clinics and inpatient rounds", "Supervise the coronary care unit", "Teach residents"], ...common,
  });
  const icu = await createJob(fac.alnoor.facilityId, admin.id, {
    title: "ICU Staff Nurse", type: "nurses", specialty: "Critical Care Nursing", iso: "SA", city: "Riyadh", employment: "CONTRACT", positions: 3, minYears: 3,
    salary: [9500, 12500, "SAR"], status: "PUBLISHED", postedDaysAgo: 10,
    description: "Registered nurses for a 24-bed adult intensive care unit.",
    requirements: ["Bachelor degree in nursing", "3 years of ICU experience", "BLS and ACLS"], responsibilities: ["Care for ventilated patients", "Medication administration and charting"], ...common,
  });
  const paed = await createJob(fac.gulfcare.facilityId, admin.id, {
    title: "Specialist Paediatrician", type: "doctors", specialty: "Paediatrics & ICU", iso: "AE", city: "Dubai", employment: "PERMANENT", positions: 1, minYears: 5,
    salary: [38000, 45000, "AED"], status: "PUBLISHED", postedDaysAgo: 12,
    description: "Gulf Care Medical Center needs a specialist paediatrician for its growing children's clinic.",
    requirements: ["Specialist qualification in paediatrics", "5 years of post-specialty experience", "DHA eligibility"], responsibilities: ["Outpatient paediatric clinic", "On-call cover for the paediatric ward"], ...common,
  });
  const gp = await createJob(fac.dohaclinic.facilityId, admin.id, {
    title: "General Practitioner", type: "doctors", specialty: "General Practice", iso: "QA", city: "Doha", employment: "PERMANENT", positions: 2, minYears: 3,
    salary: [24000, 30000, "QAR"], status: "PUBLISHED", postedDaysAgo: 3,
    description: "Family clinic looking for general practitioners for day and evening shifts.",
    requirements: ["MBBS or equivalent", "3 years in primary care"], responsibilities: ["Walk-in and booked consultations", "Chronic disease follow-up"], ...common,
  });
  await createJob(fac.gulfcare.facilityId, admin.id, {
    title: "Clinical Pharmacist", type: "pharmacists", iso: "AE", city: "Dubai", employment: "PERMANENT", positions: 1, minYears: 4,
    salary: [22000, 27000, "AED"], status: "PENDING_REVIEW", postedDaysAgo: 1,
    description: "Clinical pharmacist for inpatient wards and medication safety.",
    requirements: ["PharmD or BPharm with clinical training", "4 years of hospital pharmacy"], responsibilities: ["Ward rounds with the medical team", "Antimicrobial stewardship"], ...common,
  });
  const physio = await createJob(fac.alnoor.facilityId, admin.id, {
    title: "Physiotherapist", type: "physiotherapy", iso: "SA", city: "Riyadh", employment: "PERMANENT", positions: 1, minYears: 5,
    salary: [11000, 14000, "SAR"], status: "PUBLISHED", postedDaysAgo: 40,
    description: "Physiotherapist for the rehabilitation centre (orthopaedic and post-surgical patients).",
    requirements: ["Bachelor of Physical Therapy", "5 years of experience"], responsibilities: ["Assess and treat outpatients", "Post-operative rehabilitation"], ...common,
  });

  // ---- Hiring steps through the real API ----
  const apply = async (who: string, jobId: string, years: number) =>
    (await call(pro[who].token, "POST", `/doctor/jobs/${jobId}/apply`, { currentJobTitle: PROS.find((p) => p.key === who)!.position, yearsOfExperience: years })).applicationId as string;
  const candOf = async (applicationId: string) => (await prisma.jobCandidate.findUniqueOrThrow({ where: { applicationId } })).id;
  const candByDoctor = async (jobId: string, who: string) => (await prisma.jobCandidate.findFirstOrThrow({ where: { jobId, doctorId: pro[who].profileId } })).id;
  const forward = (ids: string[]) => call(adminToken, "POST", "/admin/candidates/forward", { candidateIds: ids });
  const recommend = (jobId: string, who: string[]) => call(adminToken, "POST", `/admin/jobs/${jobId}/candidates/recommend`, { doctorIds: who.map((w) => pro[w].profileId) });
  const hire = async (facKey: string, jobId: string, candidateIds: string[], note?: string) => {
    await call(fac[facKey].token!, "POST", "/facility/hire-requests", { jobId, candidateIds, ...(note ? { note } : {}) });
    return prisma.hireRequestItem.findMany({ where: { jobCandidateId: { in: candidateIds }, closedAt: null }, include: { identityRelease: true } });
  };

  // Physiotherapist: hired, then the job closed (finished story)
  const physioApp = await apply("tarek", physio.id, 7);
  await forward([await candOf(physioApp)]);
  const [physioItem] = await hire("alnoor", physio.id, [await candOf(physioApp)], "Strong orthopaedic background. We would like to interview.");
  // Disclosure is the admin's decision; the hospital makes an offer; only the professional answers it.
  await call(adminToken, "POST", `/admin/hire-requests/releases/${physioItem.identityRelease!.id}/approve`, { decisionNote: "Strong match for the orthopaedic unit." });
  await call(fac.alnoor.token!, "POST", `/facility/hire-requests/items/${physioItem.id}/offer`, { note: "Full-time, start 1 January, SAR 18,000 per month." });
  await call(pro.tarek.token, "POST", `/doctor/offers/${physioItem.id}/accept`);
  await call(adminToken, "POST", `/admin/hire-requests/items/${physioItem.id}/complete-placement`, { note: "Contract signed, starts next month." });
  await call(adminToken, "POST", `/admin/jobs/${physio.id}/close`);

  // ICU nurse: Maria accepted the offer, ready to be recorded as hired; Reem rejected by the platform; Joseph recommended and with the hospital
  const mariaApp = await apply("maria", icu.id, 7);
  const reemApp = await apply("reem", icu.id, 2);
  await forward([await candOf(mariaApp)]);
  await call(adminToken, "POST", `/admin/candidates/${await candOf(reemApp)}/reject`, { note: "Less than the 3 years of ICU experience required." });
  await recommend(icu.id, ["joseph"]);
  const [mariaItem] = await hire("alnoor", icu.id, [await candOf(mariaApp)]);
  await call(adminToken, "POST", `/admin/hire-requests/releases/${mariaItem.identityRelease!.id}/approve`, { decisionNote: "Hospital interview scheduled." });
  await call(fac.alnoor.token!, "POST", `/facility/hire-requests/items/${mariaItem.id}/offer`, { note: "ICU staff nurse, night rotation, housing included." });
  await call(pro.maria.token, "POST", `/doctor/offers/${mariaItem.id}/accept`);

  // Paediatrician: the hospital asked to hire Layla, waiting for the admin's disclosure decision; Youssef with the hospital
  const laylaApp = await apply("layla", paed.id, 9);
  const youssefApp = await apply("youssef", paed.id, 6);
  await forward([await candOf(laylaApp), await candOf(youssefApp)]);
  await hire("gulfcare", paed.id, [await candOf(laylaApp)], "Please share her availability for an interview next week.");

  // Cardiologist: Ahmed waiting for review; Omar sent; Sara added from the database and selected (waiting for the admin's disclosure decision);
  // the hospital then asked for more candidates
  await apply("ahmed", cardio.id, 12);
  const omarApp = await apply("omar", cardio.id, 15);
  await forward([await candOf(omarApp)]);
  await recommend(cardio.id, ["sara"]);
  await hire("alnoor", cardio.id, [await candByDoctor(cardio.id, "sara")]);
  await call(fac.alnoor.token!, "POST", `/facility/jobs/${cardio.id}/request-more-candidates`);

  // General Practitioner (Doha): live, nobody sent yet (Fatima matches it and appears in the suggestions)
  void gp;

  // ---- Talent pool list, contact messages ----
  const list = await prisma.healthcareList.create({ data: { name: "Cardiology shortlist", description: "Cardiologists ready for Saudi and UAE roles", createdById: admin.id } });
  await prisma.healthcareListMember.createMany({ data: ["ahmed", "sara", "omar"].map((k) => ({ listId: list.id, doctorId: pro[k].profileId, addedById: admin.id })) });

  const subject = await prisma.contactSubjectOption.findFirst();
  await prisma.contactSubmission.createMany({
    data: [
      { fullName: "Khalid Al-Shehri", email: "khalid.alshehri@example.com", phone: "+966 50 112 3344", subjectId: subject?.id ?? null, locale: "AR", status: "NEW", createdAt: daysAgo(1),
        message: "نحن مستشفى خاص في جدة ونحتاج 5 ممرضين عناية مركزة. ما هي خطوات التسجيل والتكلفة؟" },
      { fullName: "Priya Nair", email: "priya.nair@example.com", subjectId: subject?.id ?? null, locale: "EN", status: "NEW", createdAt: daysAgo(2),
        message: "I am a pharmacist with 5 years of experience. Do I need the DataFlow report before I can apply for jobs in the UAE?" },
      { fullName: "Hassan Mahmoud", email: "hassan.m@example.com", subjectId: subject?.id ?? null, locale: "EN", status: "RESOLVED", reviewedById: admin.id, reviewedAt: daysAgo(4), createdAt: daysAgo(6),
        internalNote: "Explained the registration steps by phone.", message: "How long does the review of my registration usually take?" },
    ],
  });

  // Remove the helper sessions created for the API calls (people sign in with the password instead)
  await prisma.session.deleteMany({ where: { tokenHash: { in: sessions.map(hashSessionToken) } } });

  const counts = {
    professionals: await prisma.doctorProfile.count(), facilities: await prisma.facility.count(), jobs: await prisma.job.count(),
    candidates: await prisma.jobCandidate.count(), hireRequests: await prisma.hireRequest.count(), contactMessages: await prisma.contactSubmission.count(),
  };
  console.log("done", JSON.stringify(counts));
  console.log(`\nAll created accounts sign in with the password: ${PASSWORD}`);
  console.log("Facility logins:", FACILITIES.map((f) => f.email).join(", "));
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
