/**
 * QA flows: public content, registration, authentication, account approval, subscriptions, password, suspension.
 * ISOLATED API + scratch DB only:  DATABASE_URL=<scratch> API_BASE=http://localhost:4300/api npx tsx test-qa-flows.ts
 * Fixtures: "ZZ QA TEST" accounts with @example.invalid emails (users cannot be deleted; reruns use a new suffix).
 */
import { prisma } from "./src/lib/prisma";
import { generateSessionToken, hashSessionToken } from "./src/lib/security";

const API = process.env.API_BASE ?? "http://localhost:4300/api";
const RUN = Date.now().toString().slice(-7);
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF").toString("base64");
let pass = 0, fail = 0;
const check = (name: string, ok: boolean, extra = "") => { (ok ? pass++ : fail++); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + extra}`); };

async function http(method: string, path: string, body?: unknown, cookie?: string) {
  const res = await fetch(API + path, { method, headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  const setCookie = res.headers.getSetCookie?.().map((c) => c.split(";")[0]).join("; ") || "";
  return { status: res.status, json, cookie: setCookie };
}
const upload = (kind: string, mimeType: string, base64Data: string, filename: string) => http("POST", "/files/upload-private", { kind, mimeType, base64Data, filename });
async function adminCookie() {
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" } });
  const token = generateSessionToken();
  await prisma.session.create({ data: { userId: admin.id, tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + 3600_000) } });
  return `ha_admin_session=${token}`;
}

async function main() {
  // ---------- Public content is API-driven ----------
  for (const p of ["/public/home", "/public/about", "/public/faqs", "/public/plans", "/public/hospitals", "/public/countries", "/public/jobs", "/public/site", "/public/healthcare/options"]) {
    const r = await http("GET", p);
    check(`public ${p} -> 200 JSON`, r.status === 200 && r.json !== null, String(r.status));
  }
  const plans = (await http("GET", "/public/plans")).json;
  const planList = plans.plans ?? plans;
  check("plans come from the database (>= 2, with prices)", Array.isArray(planList) && planList.length >= 2);
  const price = (p: any) => Number(p.priceAmount ?? p.price ?? 0);
  const freeSlug = planList.find((p: any) => price(p) === 0)?.slug ?? "starter";
  const paidSlug = planList.find((p: any) => price(p) > 0)?.slug ?? "professional";

  // ---------- Doctor registration ----------
  const opts = (await http("GET", "/public/healthcare/options")).json;
  const type = opts.healthcareTypes[0].value;
  const specialty = opts.specialties.find((s: any) => s.healthcareTypes.includes(type)).value;
  const photo = await upload("PROFILE_PHOTO", "image/png", PNG, "p.png");
  const cv = await upload("CV", "application/pdf", PDF, "cv.pdf");
  const cert = await upload("CERTIFICATE", "application/pdf", PDF, "c.pdf");
  check("registration uploads accepted (photo, CV, certificate)", !!photo.json?.file?.id && !!cv.json?.file?.id && !!cert.json?.file?.id, JSON.stringify([photo.status, cv.status, cert.status]));
  check("upload with wrong bytes (text named .png) rejected", (await upload("PROFILE_PHOTO", "image/png", Buffer.from("not an image").toString("base64"), "x.png")).status === 400);
  check("upload of a script type rejected", (await upload("CV", "text/html", Buffer.from("<script>").toString("base64"), "x.html")).status === 400);

  const mobile = `+9665${RUN}0`.slice(0, 13);
  const docEmail = `zz-qa-doctor-${RUN}@example.invalid`;
  const docBody = () => ({
    fullName: "ZZ QA TEST Doctor", mobileE164: mobile, email: docEmail, password: "QaPass#12345", dateOfBirth: "1985-05-05", gender: "MALE",
    nationality: "EG", residenceCountry: "SA", photoAssetId: photo.json?.file?.id, healthcareType: type, jobTitle: "Specialist", primarySpecialty: specialty,
    additionalSpecialties: [], about: "ZZ QA TEST profile", yearsOfExperience: 8, currentPosition: "Specialist",
    preferredCountries: ["Saudi Arabia"], educations: [{ degree: "MBBS", institution: "ZZ University", graduationYear: 2008, isPrimary: true }],
    licenses: [], experiences: [], certificates: [{ title: "ZZ cert", issuer: "ZZ", issueDate: "2020-01-01", fileAssetId: cert.json?.file?.id }],
    dataflowStatus: "NOT_STARTED", dataflowDocuments: [], cvAssetId: cv.json?.file?.id,
  });
  const noPw = await http("POST", "/auth/register/doctor", { ...docBody(), password: "123" });
  check("doctor registration: weak password rejected (400)", noPw.status === 400, JSON.stringify(noPw.json));
  const noCv = await http("POST", "/auth/register/doctor", { ...docBody(), cvAssetId: undefined });
  check("doctor registration: missing CV rejected (400)", noCv.status === 400 && noCv.json?.code === "MISSING_CV");
  const reg = await http("POST", "/auth/register/doctor", docBody());
  check("doctor registers (201)", reg.status === 201 || reg.status === 200, JSON.stringify(reg.json)?.slice(0, 200));
  const dup = await http("POST", "/auth/register/doctor", docBody());
  check("duplicate mobile rejected (409)", dup.status === 409, JSON.stringify(dup.json)?.slice(0, 120));
  const user = await prisma.user.findFirst({ where: { email: docEmail }, include: { doctorProfile: true } });
  check("doctor account starts PENDING_REVIEW with a profile", user?.status === "PENDING_REVIEW" && !!user.doctorProfile);

  // ---------- Doctor authentication ----------
  check("doctor login with wrong password -> 401", (await http("POST", "/auth/login/doctor", { identifier: docEmail, password: "wrong-password" })).status === 401);
  check("doctor login with unknown account -> 401 (same answer)", (await http("POST", "/auth/login/doctor", { identifier: "nobody@example.invalid", password: "x" })).status === 401);
  let dl = await http("POST", "/auth/login/doctor", { identifier: docEmail, password: "QaPass#12345" });
  check("pending doctor can sign in", dl.status === 200, JSON.stringify(dl.json)?.slice(0, 150));
  const docCookie = dl.cookie;
  const me = await http("GET", "/auth/me", undefined, docCookie);
  check("/auth/me returns the doctor", me.status === 200 && !!me.json?.user);
  const adminCall = await http("GET", "/admin/accounts", undefined, docCookie);
  check("doctor session cannot open admin API", adminCall.status === 401 || adminCall.status === 403);
  check("doctor login by mobile number works", (await http("POST", "/auth/login/doctor", { identifier: mobile, password: "QaPass#12345" })).status === 200);

  // ---------- Admin approval, suspension ----------
  const ac = await adminCookie();
  const approve = await http("POST", `/admin/accounts/${user!.id}/approve`, {}, ac);
  check("admin approves the doctor", approve.status === 200, JSON.stringify(approve.json)?.slice(0, 150));
  check("doctor is APPROVED", (await prisma.user.findUniqueOrThrow({ where: { id: user!.id } })).status === "APPROVED");
  const susp = await http("POST", `/admin/accounts/${user!.id}/suspend`, { reason: "ZZ QA suspend test" }, ac);
  check("admin suspends the doctor", susp.status === 200, JSON.stringify(susp.json)?.slice(0, 120));
  const blocked = await http("POST", "/auth/login/doctor", { identifier: docEmail, password: "QaPass#12345" });
  check("suspended doctor cannot sign in", blocked.status === 403 || blocked.status === 401, String(blocked.status));
  check("suspended doctor's old session stops working", (await http("GET", "/auth/me", undefined, docCookie)).json?.user == null);
  check("admin unsuspends the doctor", (await http("POST", `/admin/accounts/${user!.id}/unsuspend`, { reason: "ZZ QA lift suspension" }, ac)).status === 200);
  dl = await http("POST", "/auth/login/doctor", { identifier: docEmail, password: "QaPass#12345" });
  check("approved doctor signs in again", dl.status === 200);
  const dcookie = dl.cookie;

  // ---------- Password change + logout ----------
  check("change password: wrong current -> 400", (await http("POST", "/account/change-password", { currentPassword: "nope", newPassword: "NewQa#12345", confirmNewPassword: "NewQa#12345" }, dcookie)).status === 400);
  check("change password: mismatch -> 400", (await http("POST", "/account/change-password", { currentPassword: "QaPass#12345", newPassword: "NewQa#12345", confirmNewPassword: "other" }, dcookie)).status === 400);
  check("change password works", (await http("POST", "/account/change-password", { currentPassword: "QaPass#12345", newPassword: "NewQa#12345", confirmNewPassword: "NewQa#12345" }, dcookie)).status === 200);
  const oldPw = await http("POST", "/auth/login/doctor", { identifier: docEmail, password: "QaPass#12345" });
  const newPw = await http("POST", "/auth/login/doctor", { identifier: docEmail, password: "NewQa#12345" });
  check("old password rejected, new accepted", oldPw.status === 401 && newPw.status === 200);
  await http("POST", "/auth/logout", {}, dcookie);
  check("logout ends the session", (await http("GET", "/auth/me", undefined, dcookie)).json?.user == null);
  check("account settings readable", (await http("GET", "/account/settings", undefined, newPw.cookie)).status === 200);

  // ---------- Hospital registration, approval, subscriptions ----------
  const logo = await upload("FACILITY_LOGO", "image/png", PNG, "logo.png");
  const hospEmail = `zz-qa-hospital-${RUN}@example.invalid`; // the hospital email is the login; the officer email is contact only
  const city = (await prisma.city.findFirst({ select: { id: true } }))?.id;
  const facBody = (over: object = {}) => ({
    planSlug: freeSlug, name: `ZZ QA TEST Hospital ${RUN}`, description: "ZZ QA TEST hospital", cityId: city, address: "ZZ street", locationUrl: "https://maps.example.invalid/zz", employeeCount: "120",
    hospitalEmail: hospEmail, password: "QaPass#12345", confirmPassword: "QaPass#12345", officerName: "ZZ Officer", officerEmail: `zz-qa-officer-${RUN}@example.invalid`,
    officerPhone: "500000000", officerPhoneCountryCode: "+966", organizationType: "PRIVATE", logoAssetId: logo.json?.file?.id, ...over,
  });
  check("hospital registration: bad plan rejected", (await http("POST", "/auth/register/facility", facBody({ planSlug: "no-such-plan" }))).status === 400);
  check("hospital registration: password mismatch rejected", (await http("POST", "/auth/register/facility", facBody({ confirmPassword: "different" }))).status === 400);
  const freg = await http("POST", "/auth/register/facility", facBody());
  check("hospital registers", freg.status === 201 || freg.status === 200, JSON.stringify(freg.json)?.slice(0, 250));
  check("duplicate hospital email rejected", (await http("POST", "/auth/register/facility", facBody())).status === 409);
  const fuser = await prisma.user.findFirst({ where: { email: hospEmail }, include: { facility: true } });
  check("hospital starts PENDING_REVIEW with a facility record", fuser?.status === "PENDING_REVIEW" && !!fuser.facility);
  const fl0 = await http("POST", "/auth/login/facility", { email: hospEmail, password: "QaPass#12345" });
  check("the recruitment officer email is stored as a contact field, not a login", fuser!.facility!.officerEmail === `zz-qa-officer-${RUN}@example.invalid` && (await http("POST", "/auth/login/facility", { email: `zz-qa-officer-${RUN}@example.invalid`, password: "QaPass#12345" })).status === 401);
  check("pending hospital can sign in", fl0.status === 200, JSON.stringify(fl0.json)?.slice(0, 120));
  check("doctor cannot sign in through the hospital login", (await http("POST", "/auth/login/facility", { email: docEmail, password: "NewQa#12345" })).status === 401);
  check("admin approves the hospital", (await http("POST", `/admin/accounts/${fuser!.id}/approve`, {}, ac)).status === 200);
  const fcookie = (await http("POST", "/auth/login/facility", { email: hospEmail, password: "QaPass#12345" })).cookie;
  const fid = fuser!.facility!.id;
  const sub0 = await http("GET", "/facility/subscription", undefined, fcookie);
  check("hospital subscription readable (plan from registration)", sub0.status === 200, JSON.stringify(sub0.json)?.slice(0, 150));
  check("same plan again -> 409", (await http("POST", "/facility/subscription/change", { planSlug: freeSlug }, fcookie)).status === 409);
  check("invalid plan -> 400", (await http("POST", "/facility/subscription/change", { planSlug: "nope" }, fcookie)).status === 400);
  const req = await http("POST", "/facility/subscription/change", { planSlug: paidSlug }, fcookie);
  check("paid plan request -> 201 pending activation", req.status === 201 && req.json?.activated === false, JSON.stringify(req.json)?.slice(0, 150));
  const pending = await prisma.facilitySubscription.findFirstOrThrow({ where: { facilityId: fid, status: "PENDING_ACTIVATION" } });
  check("hospital cannot activate its own plan", [401, 403].includes((await http("POST", `/admin/subscriptions/${pending.id}/activate`, {}, fcookie)).status));
  check("admin lists subscriptions", (await http("GET", "/admin/subscriptions", undefined, ac)).status === 200);
  check("paid plan needs a payment reference (400)", (await http("POST", `/admin/subscriptions/${pending.id}/activate`, {}, ac)).status === 400);
  check("admin activates the paid plan with a payment reference", (await http("POST", `/admin/subscriptions/${pending.id}/activate`, { paymentReference: "ZZ-QA-REF-1" }, ac)).status === 200);
  const activeNow = await prisma.facilitySubscription.findFirstOrThrow({ where: { facilityId: fid, status: "ACTIVE" }, include: { plan: true } });
  check("exactly one ACTIVE plan, the paid one", activeNow.plan.slug === paidSlug && (await prisma.facilitySubscription.count({ where: { facilityId: fid, status: "ACTIVE" } })) === 1);
  const back = await http("POST", "/facility/subscription/change", { planSlug: freeSlug }, fcookie);
  check("switch to free plan activates immediately", back.status === 200 && back.json?.activated === true, JSON.stringify(back.json)?.slice(0, 150));
  const req2 = await http("POST", "/facility/subscription/change", { planSlug: paidSlug }, fcookie);
  check("second paid request, then hospital withdraws it", req2.status === 201 && (await http("DELETE", "/facility/subscription/pending", undefined, fcookie)).status === 200);
  const req3 = await http("POST", "/facility/subscription/change", { planSlug: paidSlug }, fcookie);
  const pend3 = await prisma.facilitySubscription.findFirstOrThrow({ where: { facilityId: fid, status: "PENDING_ACTIVATION" } });
  const rej0 = await http("POST", `/admin/subscriptions/${pend3.id}/reject`, {}, ac);
  const rej1 = await http("POST", `/admin/subscriptions/${pend3.id}/reject`, { reason: "ZZ QA reject" }, ac);
  check("admin rejects a request: no reason -> 400, with reason -> 200", req3.status === 201 && rej0.status === 400 && rej1.status === 200);
  check("subscription changes are audited", (await prisma.auditLog.count({ where: { entityType: "FacilitySubscription", entityId: { in: [pending.id, pend3.id] } } })) >= 2);

  // ---------- Hospital dashboard + account deletion request ----------
  check("hospital job list readable", (await http("GET", "/facility/jobs", undefined, fcookie)).status === 200);
  const deletion = await http("POST", "/account/delete-request", { reason: "ZZ QA test" }, newPw.cookie);
  check("account deletion request is recorded (not an instant delete)", deletion.status === 200 || deletion.status === 201, JSON.stringify(deletion.json)?.slice(0, 120));
  check("account row is kept after a deletion request", (await prisma.user.findUnique({ where: { id: user!.id } }))?.status === "APPROVED");
  console.log(`\n${pass} passed, ${fail} failed`);
}
main().catch((e) => { console.error(e); fail++; }).finally(async () => { await prisma.$disconnect(); process.exit(fail ? 1 : 0); });
