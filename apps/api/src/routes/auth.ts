import { Router, type Request, type Response } from "express";
import { prisma } from "../lib/prisma";
import { generateSessionToken, hashPassword, hashSessionToken, verifyPassword } from "../lib/security";
import {
  DATAFLOW_STATUSES,
  MAX_CERTIFICATES,
  MAX_DATAFLOW_DOCUMENTS,
  MAX_LIST_ENTRIES,
  RegistrationInputError,
  claimUploadedFile,
  cleanText,
  parseDateInput,
  type DataflowStatusInput,
} from "../lib/healthcare-registration";
import { passwordPolicyError } from "../lib/password-policy";
import { findWorldCountry, legacyCountryIdForIso } from "../lib/world-countries";
import { loginRateLimiter, registrationRateLimiter, resetLoginRateLimit } from "../lib/rate-limit";

export const authRouter = Router();

export const SESSION_COOKIE_NAME = "ha_session";
// Platform admin sessions use their own cookie. Cookies are not port-scoped, so the
// website (:3000) and dashboard (:5173) share one cookie jar on the same host; a shared
// name let an admin sign-in/sign-out replace or clear a doctor's/facility's web session.
export const ADMIN_SESSION_COOKIE_NAME = "ha_admin_session";
const SESSION_TTL_DAYS = 14;

type SessionCookieName = typeof SESSION_COOKIE_NAME | typeof ADMIN_SESSION_COOKIE_NAME;

function setSessionCookie(res: Response, token: string, name: SessionCookieName = SESSION_COOKIE_NAME) {
  res.cookie(name, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

function clearSessionCookie(res: Response, name: SessionCookieName = SESSION_COOKIE_NAME) {
  res.clearCookie(name, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

/**
 * Resolve the session token for a request.
 * - An explicit `Authorization: Bearer` header wins (the dashboard always sends one).
 * - `prefer: "user"` (default) reads the website session cookie before the admin cookie.
 * - `prefer: "admin"` reads the admin cookie first (admin-only routes, dashboard file links).
 */
export function getSessionToken(
  req: Request,
  prefer: "user" | "admin" | "admin-only" = "user"
): { token: string; cookie: SessionCookieName | null } | null {
  const bearer = req.headers.authorization?.replace(/^Bearer\s+/, "").trim();
  if (bearer) {
    return { token: bearer, cookie: null };
  }
  // "admin-only" is what the dashboard uses: it never reads (or signs out) the website session
  const order: SessionCookieName[] =
    prefer === "admin-only"
      ? [ADMIN_SESSION_COOKIE_NAME]
      : prefer === "admin"
        ? [ADMIN_SESSION_COOKIE_NAME, SESSION_COOKIE_NAME]
        : [SESSION_COOKIE_NAME, ADMIN_SESSION_COOKIE_NAME];
  for (const name of order) {
    const value = req.cookies?.[name];
    if (value && typeof value === "string") {
      return { token: value, cookie: name };
    }
  }
  return null;
}

export async function getAuthenticatedUser(req: Request, prefer: "user" | "admin" = "user") {
  const token = getSessionToken(req, prefer)?.token;
  if (!token) {
    return null;
  }
  const tokenHash = hashSessionToken(token);
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: {
      user: {
        include: {
          doctorProfile: { select: { fullName: true, jobTitle: true } },
          facility: { select: { name: true, officerName: true } },
        },
      },
    },
  });
  if (!session || session.revokedAt || session.expiresAt < new Date()) {
    return null;
  }
  const user = session.user;
  if (user.status === "REJECTED" || user.status === "SUSPENDED" || user.status === "DEACTIVATED") {
    return null;
  }
  return user;
}

// ---------------------------------------------------------------------------
// POST /api/auth/login/doctor
// Accepts mobile number or email + password. Role must be DOCTOR.
// ---------------------------------------------------------------------------
authRouter.post("/login/doctor", loginRateLimiter, async (req: Request, res: Response) => {
  const { identifier, password } = req.body ?? {};

  if (!identifier || typeof identifier !== "string" || !password || typeof password !== "string") {
    res.status(400).json({
      status: "error",
      message: "Please enter your email or mobile number and password.",
      code: "INVALID_INPUT",
    });
    return;
  }

  const cleanIdentifier = identifier.trim();
  const isEmail = cleanIdentifier.includes("@");
  const emailQuery = isEmail ? cleanIdentifier.toLowerCase() : undefined;
  const mobileQuery = !isEmail ? cleanIdentifier : undefined;

  // Search by email or mobileE164 for DOCTOR role
  const user = await prisma.user.findFirst({
    where: {
      role: "DOCTOR",
      OR: [
        ...(emailQuery ? [{ email: emailQuery }] : []),
        ...(mobileQuery ? [{ mobileE164: mobileQuery }] : []),
      ],
    },
    include: {
      doctorProfile: {
        select: {
          fullName: true,
          jobTitle: true,
        },
      },
    },
  });

  if (!user) {
    res.status(401).json({
      status: "error",
      message: "Invalid credentials. Please verify your details and try again.",
      code: "INVALID_CREDENTIALS",
    });
    return;
  }

  // Account status check
  // - APPROVED: full access
  // - PENDING_REVIEW: permitted, access review-status experience only
  // - DRAFT: incomplete registration
  // - REJECTED, SUSPENDED, DEACTIVATED: rejected login
  if (user.status === "REJECTED" || user.status === "SUSPENDED" || user.status === "DEACTIVATED") {
    res.status(403).json({
      status: "error",
      message: `Your account is ${user.status.toLowerCase()}. Please contact support.`,
      code: `ACCOUNT_${user.status}`,
    });
    return;
  }

  if (user.status === "DRAFT") {
    res.status(403).json({
      status: "error",
      message: "Account registration is not complete. Please finish onboarding.",
      code: "ACCOUNT_DRAFT",
    });
    return;
  }

  const passwordValid = await verifyPassword(password, user.passwordHash);
  if (!passwordValid) {
    res.status(401).json({
      status: "error",
      message: "Invalid credentials. Please verify your details and try again.",
      code: "INVALID_CREDENTIALS",
    });
    return;
  }

  resetLoginRateLimit(req);

  // Create opaque session
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  await prisma.session.create({
    data: {
      userId: user.id,
      tokenHash,
      expiresAt,
      lastUsedAt: new Date(),
    },
  });

  setSessionCookie(res, rawToken);

  res.json({
    status: "success",
    message: "Login successful.",
    user: {
      id: user.id,
      email: user.email,
      mobileE164: user.mobileE164,
      displayName: user.doctorProfile?.fullName ?? user.displayName,
      role: user.role,
      status: user.status,
      isPendingReview: user.status === "PENDING_REVIEW",
    },
  });
});

// ---------------------------------------------------------------------------
// POST /api/auth/login/facility
// Accepts recruitment officer's email + password. Role must be FACILITY.
// ---------------------------------------------------------------------------
authRouter.post("/login/facility", loginRateLimiter, async (req: Request, res: Response) => {
  const { email, password } = req.body ?? {};

  if (!email || typeof email !== "string" || !password || typeof password !== "string") {
    res.status(400).json({
      status: "error",
      message: "Please enter your institutional email and password.",
      code: "INVALID_INPUT",
    });
    return;
  }

  const cleanEmail = email.trim().toLowerCase();

  const user = await prisma.user.findFirst({
    where: {
      email: cleanEmail,
      role: "FACILITY",
    },
    include: {
      facility: {
        select: {
          name: true,
          officerName: true,
        },
      },
    },
  });

  if (!user) {
    res.status(401).json({
      status: "error",
      message: "Invalid credentials. Please verify your details and try again.",
      code: "INVALID_CREDENTIALS",
    });
    return;
  }

  if (user.status === "REJECTED" || user.status === "SUSPENDED" || user.status === "DEACTIVATED") {
    res.status(403).json({
      status: "error",
      message: `Your institution account is ${user.status.toLowerCase()}. Please contact support.`,
      code: `ACCOUNT_${user.status}`,
    });
    return;
  }

  if (user.status === "DRAFT") {
    res.status(403).json({
      status: "error",
      message: "Facility registration is not complete. Please finish onboarding.",
      code: "ACCOUNT_DRAFT",
    });
    return;
  }

  const passwordValid = await verifyPassword(password, user.passwordHash);
  if (!passwordValid) {
    res.status(401).json({
      status: "error",
      message: "Invalid credentials. Please verify your details and try again.",
      code: "INVALID_CREDENTIALS",
    });
    return;
  }

  resetLoginRateLimit(req);

  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  await prisma.session.create({
    data: {
      userId: user.id,
      tokenHash,
      expiresAt,
      lastUsedAt: new Date(),
    },
  });

  setSessionCookie(res, rawToken);

  res.json({
    status: "success",
    message: "Login successful.",
    user: {
      id: user.id,
      email: user.email,
      displayName: user.facility?.name ?? user.displayName,
      role: user.role,
      status: user.status,
      isPendingReview: user.status === "PENDING_REVIEW",
    },
  });
});

// ---------------------------------------------------------------------------
// POST /api/auth/login/admin
// Accepts administrator email + password. Role must be PLATFORM_ADMIN.
// ---------------------------------------------------------------------------
authRouter.post("/login/admin", loginRateLimiter, async (req: Request, res: Response) => {
  const { email, password } = req.body ?? {};

  if (!email || typeof email !== "string" || !password || typeof password !== "string") {
    res.status(400).json({
      status: "error",
      message: "Please enter your administrator email and password.",
      code: "INVALID_INPUT",
    });
    return;
  }

  const cleanEmail = email.trim().toLowerCase();

  const user = await prisma.user.findFirst({
    where: {
      email: cleanEmail,
      role: "PLATFORM_ADMIN",
    },
  });

  if (!user) {
    res.status(401).json({
      status: "error",
      message: "Invalid administrator credentials.",
      code: "INVALID_CREDENTIALS",
    });
    return;
  }

  if (user.status !== "APPROVED") {
    res.status(403).json({
      status: "error",
      message: `Administrator account is ${user.status.toLowerCase()}. Access denied.`,
      code: `ACCOUNT_${user.status}`,
    });
    return;
  }

  const passwordValid = await verifyPassword(password, user.passwordHash);
  if (!passwordValid) {
    res.status(401).json({
      status: "error",
      message: "Invalid administrator credentials.",
      code: "INVALID_CREDENTIALS",
    });
    return;
  }

  resetLoginRateLimit(req);

  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  await prisma.session.create({
    data: {
      userId: user.id,
      tokenHash,
      expiresAt,
      lastUsedAt: new Date(),
    },
  });

  setSessionCookie(res, rawToken, ADMIN_SESSION_COOKIE_NAME);

  res.json({
    status: "success",
    message: "Administrator login successful.",
    token: rawToken,
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName ?? "Platform Administrator",
      role: user.role,
      status: user.status,
    },
  });
});

// ---------------------------------------------------------------------------
// GET /api/auth/me
// Returns current authenticated user and session status
// ---------------------------------------------------------------------------
authRouter.get("/me", async (req: Request, res: Response) => {
  const resolved = getSessionToken(req, req.query.scope === "admin" ? "admin-only" : "user");

  if (!resolved) {
    res.status(401).json({ status: "error", message: "Not authenticated", user: null });
    return;
  }

  const { token, cookie: usedCookie } = resolved;
  const clearUsedCookie = () => {
    if (usedCookie) clearSessionCookie(res, usedCookie);
  };
  const tokenHash = hashSessionToken(token);

  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: {
      user: {
        include: {
          doctorProfile: { select: { fullName: true, jobTitle: true, photoId: true } },
          facility: { select: { name: true, officerName: true, logoId: true } },
        },
      },
    },
  });

  if (!session || session.revokedAt || session.expiresAt < new Date()) {
    clearUsedCookie();
    res.status(401).json({ status: "error", message: "Session expired or revoked", user: null });
    return;
  }

  const user = session.user;

  // Reject active session if account became rejected, suspended or deactivated
  if (user.status === "REJECTED" || user.status === "SUSPENDED" || user.status === "DEACTIVATED") {
    clearUsedCookie();
    res.status(403).json({
      status: "error",
      message: `Account is ${user.status.toLowerCase()}`,
      user: null,
    });
    return;
  }

  // Update lastUsedAt asynchronously
  prisma.session
    .update({
      where: { id: session.id },
      data: { lastUsedAt: new Date() },
    })
    .catch(() => {});

  const displayName =
    user.role === "DOCTOR"
      ? (user.doctorProfile?.fullName ?? user.displayName)
      : user.role === "FACILITY"
      ? (user.facility?.name ?? user.displayName)
      : (user.displayName ?? "Platform Administrator");

  // Only the approved (live) photo/logo; pending change-request uploads are never exposed here
  const avatarFileId =
    user.role === "DOCTOR" ? user.doctorProfile?.photoId : user.role === "FACILITY" ? user.facility?.logoId : null;

  res.json({
    status: "success",
    user: {
      id: user.id,
      email: user.email,
      mobileE164: user.mobileE164,
      displayName,
      role: user.role,
      status: user.status,
      isPendingReview: user.status === "PENDING_REVIEW",
      avatarUrl: avatarFileId ? `/api/files/${avatarFileId}/download` : null,
    },
  });
});

// ---------------------------------------------------------------------------
// POST /api/auth/logout
// Revokes current session and clears session cookie
// ---------------------------------------------------------------------------
authRouter.post("/logout", async (req: Request, res: Response) => {
  const adminScope = req.query.scope === "admin";
  const resolved = getSessionToken(req, adminScope ? "admin-only" : "user");

  if (resolved) {
    const tokenHash = hashSessionToken(resolved.token);
    await prisma.session
      .updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      })
      .catch(() => {});
  }

  // Clear only the cookie that carried this session, so signing out of the dashboard
  // does not sign the same browser out of the website (and vice versa).
  if (!adminScope && (!resolved || resolved.cookie === SESSION_COOKIE_NAME)) {
    clearSessionCookie(res, SESSION_COOKIE_NAME);
  }
  if (!resolved || resolved.cookie === ADMIN_SESSION_COOKIE_NAME || req.cookies?.[ADMIN_SESSION_COOKIE_NAME] === resolved.token) {
    clearSessionCookie(res, ADMIN_SESSION_COOKIE_NAME);
  }
  res.json({ status: "success", message: "Logged out successfully" });
});

// ---------------------------------------------------------------------------
// POST /api/auth/register/doctor
// Multi-step healthcare professional registration (all eight Healthcare Types; the account role stays DOCTOR)
// - mobileE164 is required and unique login identifier
// - email is optional (if provided, must be unique)
// - password hashed with Argon2id
// - status set to PENDING_REVIEW
// - handles private photo, private CV, educations, licenses, experiences
// ---------------------------------------------------------------------------
authRouter.post("/register/doctor", registrationRateLimiter, async (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    // Uploads made from a browser that has a session are owned by that user; they may still be claimed here
    const uploaderId = (await getAuthenticatedUser(req))?.id ?? null;
    const {
      fullName,
      mobileE164,
      email,
      password,
      dateOfBirth,
      gender,
      nationality,
      residenceCountry,
      photoAssetId,
      healthcareType,
      rank,
      jobTitle,
      primarySpecialty,
      otherSpecialty,
      additionalSpecialties,
      about,
      yearsOfExperience,
      currentPosition,
      preferredCountries,
      educations,
      licenses,
      experiences,
      certificates,
      dataflowStatus,
      dataflowDocuments,
      cvAssetId,
    } = body;

    const fail = (message: string, code: string, field?: string) => {
      res.status(400).json({ status: "error", message, code, ...(field ? { field } : {}) });
    };

    // 1. Required fields
    if (!fullName || typeof fullName !== "string" || !fullName.trim()) {
      return fail("Full name is required as shown in passport.", "MISSING_FULL_NAME", "fullName");
    }
    if (!mobileE164 || typeof mobileE164 !== "string" || !mobileE164.trim()) {
      return fail("Mobile phone number is required as your primary login identifier.", "MISSING_PHONE_NUMBER", "mobileE164");
    }
    if (passwordPolicyError(password)) {
      return fail(passwordPolicyError(password) as string, "INVALID_PASSWORD", "password");
    }
    if (!healthcareType || typeof healthcareType !== "string") {
      return fail("Please choose your Healthcare Type.", "MISSING_HEALTHCARE_TYPE", "healthcareType");
    }
    const typeRecord = await prisma.healthcareType.findFirst({ where: { slug: healthcareType.trim().toLowerCase(), isActive: true } });
    if (!typeRecord) {
      return fail("This Healthcare Type is not available.", "INVALID_HEALTHCARE_TYPE", "healthcareType");
    }

    // Level/rank of the chosen category (admin managed). Required whenever the category has active levels.
    const activeRanks = await prisma.professionalRank.findMany({ where: { healthcareTypeId: typeRecord.id, isActive: true }, select: { id: true, slug: true } });
    let rankRecord: { id: string } | null = null;
    if (activeRanks.length > 0) {
      const wanted = typeof rank === "string" ? rank.trim().toLowerCase() : "";
      if (!wanted) return fail("Please choose your professional level.", "MISSING_RANK", "rank");
      rankRecord = activeRanks.find((r) => r.slug === wanted || r.id === wanted) ?? null;
      if (!rankRecord) return fail("This level is not available for the selected category.", "INVALID_RANK", "rank");
    } else if (typeof rank === "string" && rank.trim()) {
      return fail("This level is not available for the selected category.", "INVALID_RANK", "rank");
    }

    const validEducations = (Array.isArray(educations) ? educations : []).filter(
      (e: any) => e && typeof e.degree === "string" && e.degree.trim() && typeof e.institution === "string" && e.institution.trim(),
    );
    if (validEducations.length === 0) {
      return fail("Add at least one qualification (degree and institution).", "MISSING_QUALIFICATION", "educations");
    }

    // 2. Specialty (separate from Healthcare Type). Required for Doctors, as in the original doctor flow; optional otherwise.
    const specialtyLookup = async (name: unknown) => {
      if (typeof name !== "string" || !name.trim()) return null;
      // Only specialties offered to the chosen Healthcare Type are accepted
      return prisma.specialty.findFirst({
        where: {
          isActive: true,
          healthcareTypes: { some: { id: typeRecord.id } },
          OR: [{ slug: name.trim().toLowerCase() }, { nameEn: { equals: name.trim(), mode: "insensitive" } }],
        },
      });
    };
    const primarySpecialtyRecord = await specialtyLookup(primarySpecialty);
    if (typeof primarySpecialty === "string" && primarySpecialty.trim() && !primarySpecialtyRecord) {
      return fail("This specialty is not available for the selected Healthcare Type.", "INVALID_SPECIALTY", "primarySpecialty");
    }
    // A specialty is required: picked from the list, or typed when it is not listed
    const typedSpecialty = typeof otherSpecialty === "string" ? otherSpecialty.trim().slice(0, 120) : "";
    if (!primarySpecialtyRecord && !typedSpecialty) {
      return fail("Please choose your specialty, or type it if it is not listed.", "MISSING_SPECIALTY", "primarySpecialty");
    }

    // Required profile fields (the registration form marks them with a star)
    const blank = (v: unknown) => typeof v !== "string" || !v.trim();
    if (blank(email)) return fail("Email is required.", "MISSING_EMAIL", "email");
    if (blank(dateOfBirth)) return fail("Date of birth is required.", "MISSING_DATE_OF_BIRTH", "dateOfBirth");
    if (blank(gender)) return fail("Gender is required.", "MISSING_GENDER", "gender");
    if (blank(nationality)) return fail("Nationality is required.", "MISSING_NATIONALITY", "nationality");
    if (blank(residenceCountry)) return fail("Country of residence is required.", "MISSING_RESIDENCE", "residenceCountry");
    if (blank(photoAssetId)) return fail("A profile photograph is required.", "MISSING_PHOTO", "photo");
    if (blank(jobTitle)) return fail("Job title is required.", "MISSING_JOB_TITLE", "jobTitle");
    if (blank(about)) return fail("Please write a short summary about you.", "MISSING_ABOUT", "about");
    if (yearsOfExperience === undefined || yearsOfExperience === null || yearsOfExperience === "") {
      return fail("Years of experience is required.", "MISSING_YEARS", "yearsOfExperience");
    }
    if (blank(currentPosition)) return fail("Current position is required.", "MISSING_POSITION", "currentPosition");
    if (!Array.isArray(preferredCountries) || preferredCountries.length === 0) {
      return fail("Choose at least one preferred country.", "MISSING_PREFERRED_COUNTRIES", "preferredCountries");
    }
    if (!Array.isArray(certificates) || certificates.length === 0) {
      return fail("Add at least one certificate.", "MISSING_CERTIFICATE", "certificates");
    }
    if (blank(cvAssetId)) return fail("Your CV is required.", "MISSING_CV", "cv");
    const additionalSpecialtyIds: string[] = [];
    if (Array.isArray(additionalSpecialties)) {
      for (const name of additionalSpecialties.slice(0, MAX_LIST_ENTRIES)) {
        const record = await specialtyLookup(name);
        if (!record) return fail("One of the additional specialties is not available for the selected Healthcare Type.", "INVALID_SPECIALTY", "additionalSpecialties");
        if (record.id !== primarySpecialtyRecord?.id && !additionalSpecialtyIds.includes(record.id)) additionalSpecialtyIds.push(record.id);
      }
    }

    // 3. DataFlow status
    const dataflow = dataflowStatus === undefined || dataflowStatus === null || dataflowStatus === "" ? "NOT_STARTED" : dataflowStatus;
    if (!DATAFLOW_STATUSES.includes(dataflow as DataflowStatusInput)) {
      return fail("DataFlow status is not valid.", "INVALID_DATAFLOW_STATUS", "dataflowStatus");
    }
    const certificateList: any[] = Array.isArray(certificates) ? certificates : [];
    const dataflowDocumentList: any[] = Array.isArray(dataflowDocuments) ? dataflowDocuments : [];
    if (certificateList.length > MAX_CERTIFICATES || dataflowDocumentList.length > MAX_DATAFLOW_DOCUMENTS) {
      return fail("Too many documents attached.", "TOO_MANY_DOCUMENTS", "certificates");
    }
    if (gender !== undefined && gender !== null && gender !== "" && gender !== "MALE" && gender !== "FEMALE") {
      return fail("Gender is not valid.", "INVALID_GENDER", "gender");
    }

    // Clean and normalize
    const cleanPhone = mobileE164.trim().replace(/\s+/g, "");
    const cleanEmail = email && typeof email === "string" && email.trim() ? email.trim().toLowerCase() : null;

    // 4. Uniqueness of the login identifiers
    if (await prisma.user.findFirst({ where: { mobileE164: cleanPhone } })) {
      res.status(409).json({
        status: "error",
        message: "This mobile phone number is already registered. Please sign in instead.",
        code: "PHONE_EXISTS",
      });
      return;
    }
    if (cleanEmail && (await prisma.user.findFirst({ where: { email: cleanEmail } }))) {
      res.status(409).json({
        status: "error",
        message: "This email address is already registered. Please sign in instead.",
        code: "EMAIL_EXISTS",
      });
      return;
    }

    // 5. Country lookups (residence, nationality, preferred destinations)
    const countryLookup = async (name: unknown) => {
      if (typeof name !== "string" || !name.trim()) return null;
      return prisma.country.findFirst({
        where: {
          OR: [
            { slug: name.toLowerCase().trim().replace(/\s+/g, "-") },
            { nameEn: { equals: name.trim(), mode: "insensitive" } },
            { isoCode: name.trim().toUpperCase() },
          ],
        },
      });
    };
    // Residence and nationality accept any country (WorldCountry); an unknown value is rejected, never dropped
    const residenceWorld = await findWorldCountry(residenceCountry);
    if (typeof residenceCountry === "string" && residenceCountry.trim() && !residenceWorld) {
      return fail("Country of residence is not valid.", "INVALID_COUNTRY", "residenceCountry");
    }
    const nationalityWorld = await findWorldCountry(nationality);
    if (typeof nationality === "string" && nationality.trim() && !nationalityWorld) {
      return fail("Nationality is not valid.", "INVALID_COUNTRY", "nationality");
    }
    const residenceCountryId = await legacyCountryIdForIso(residenceWorld?.isoCode);
    const nationalityId = await legacyCountryIdForIso(nationalityWorld?.isoCode);
    const preferredCountryIds: string[] = [];
    if (Array.isArray(preferredCountries)) {
      for (const name of preferredCountries.slice(0, MAX_LIST_ENTRIES)) {
        const match = await countryLookup(name);
        if (match && !preferredCountryIds.includes(match.id)) preferredCountryIds.push(match.id);
      }
    }

    // 6. Dates (strict: a value that is not a real date is rejected, not dropped)
    const parsedDob = parseDateInput(dateOfBirth, "Date of birth");
    if (parsedDob && (parsedDob.getTime() > Date.now() || parsedDob.getUTCFullYear() < 1900)) {
      return fail("Date of birth is not valid.", "INVALID_DATE", "dateOfBirth");
    }

    const passwordHash = await hashPassword(password);

    // 7. Create the account and profile in one transaction; it starts in PENDING_REVIEW
    const result = await prisma.$transaction(async (tx) => {
      const newUser = await tx.user.create({
        data: {
          mobileE164: cleanPhone,
          email: cleanEmail,
          passwordHash,
          displayName: fullName.trim(),
          role: "DOCTOR",
          status: "PENDING_REVIEW",
          submittedForReviewAt: new Date(),
        },
      });

      let photoId: string | null = null;
      if (photoAssetId) photoId = (await claimUploadedFile(tx, photoAssetId, ["PROFILE_PHOTO"], newUser.id, "profile photo", uploaderId)).id;
      let cvId: string | null = null;
      if (cvAssetId) cvId = (await claimUploadedFile(tx, cvAssetId, ["CV"], newUser.id, "CV", uploaderId)).id;

      const years =
        typeof yearsOfExperience === "number"
          ? yearsOfExperience
          : yearsOfExperience
            ? parseInt(String(yearsOfExperience), 10) || null
            : null;

      const newProfile = await tx.doctorProfile.create({
        data: {
          userId: newUser.id,
          fullName: fullName.trim(),
          dateOfBirth: parsedDob,
          gender: gender === "MALE" || gender === "FEMALE" ? gender : null,
          nationalityId,
          residenceCountryId,
          nationalityIso: nationalityWorld?.isoCode ?? null,
          residenceIso: residenceWorld?.isoCode ?? null,
          healthcareTypeId: typeRecord.id,
          rankId: rankRecord?.id ?? null,
          primarySpecialtyId: primarySpecialtyRecord?.id ?? null,
          otherSpecialty: typedSpecialty || null,
          jobTitle: cleanText(jobTitle, 200),
          about: cleanText(about, 4000),
          yearsOfExperience: years !== null && years >= 0 && years <= 70 ? years : null,
          currentPosition: cleanText(currentPosition, 200),
          dataflowStatus: dataflow as DataflowStatusInput,
          photoId,
          cvId,
          preferredCountries: preferredCountryIds.length ? { connect: preferredCountryIds.map((id) => ({ id })) } : undefined,
          additionalSpecialties: additionalSpecialtyIds.length ? { connect: additionalSpecialtyIds.map((id) => ({ id })) } : undefined,
        },
      });

      for (let i = 0; i < validEducations.length && i < MAX_LIST_ENTRIES; i++) {
        const edu = validEducations[i];
        const graduationYear = edu.graduationYear ? parseInt(String(edu.graduationYear), 10) : NaN;
        await tx.doctorEducation.create({
          data: {
            doctorId: newProfile.id,
            degree: String(edu.degree).trim().slice(0, 200),
            institution: String(edu.institution).trim().slice(0, 200),
            graduationYear: Number.isFinite(graduationYear) ? graduationYear : null,
            isPrimary: Boolean(edu.isPrimary || i === 0),
            sortOrder: i,
          },
        });
      }

      const licenseList: any[] = Array.isArray(licenses) ? licenses : [];
      for (const lic of licenseList.slice(0, MAX_LIST_ENTRIES)) {
        if (lic && lic.licenseType && lic.registrationNumber && lic.issuingAuthority) {
          await tx.doctorLicense.create({
            data: {
              doctorId: newProfile.id,
              licenseType: String(lic.licenseType).trim().slice(0, 200),
              registrationNumber: String(lic.registrationNumber).trim().slice(0, 100),
              issuingAuthority: String(lic.issuingAuthority).trim().slice(0, 200),
              expiryDate: parseDateInput(lic.expiryDate, "License expiry date"),
            },
          });
        }
      }

      const experienceList: any[] = Array.isArray(experiences) ? experiences : [];
      for (let i = 0; i < experienceList.length && i < MAX_LIST_ENTRIES; i++) {
        const exp = experienceList[i];
        if (exp && exp.organization && exp.position) {
          const start = parseDateInput(exp.startDate, "Experience start date");
          if (!start) throw new RegistrationInputError("Each work experience needs a start date.", "MISSING_DATE", "experiences");
          const end = parseDateInput(exp.endDate, "Experience end date");
          if (end && end.getTime() < start.getTime()) {
            throw new RegistrationInputError("An experience end date cannot be before its start date.", "INVALID_DATE", "experiences");
          }
          await tx.doctorExperience.create({
            data: {
              doctorId: newProfile.id,
              organization: String(exp.organization).trim().slice(0, 200),
              position: String(exp.position).trim().slice(0, 200),
              startDate: start,
              endDate: end,
              responsibilities: cleanText(exp.responsibilities, 2000),
              sortOrder: i,
            },
          });
        }
      }

      // Private certificates and DataFlow documents (each file is claimed once; owner = the new account only)
      for (const cert of certificateList) {
        const title = cleanText(cert?.title, 200);
        if (!title) throw new RegistrationInputError("Each certificate needs a title.", "MISSING_CERTIFICATE_TITLE", "certificates");
        const file = await claimUploadedFile(tx, cert?.fileAssetId, ["CERTIFICATE"], newUser.id, "certificate", uploaderId);
        await tx.doctorDocument.create({
          data: {
            doctorId: newProfile.id,
            type: "CERTIFICATE",
            title,
            issuer: cleanText(cert?.issuer, 200),
            issueDate: parseDateInput(cert?.issueDate, "Certificate issue date"),
            expiryDate: parseDateInput(cert?.expiryDate, "Certificate expiry date"),
            fileId: file.id,
          },
        });
      }
      for (const doc of dataflowDocumentList) {
        const file = await claimUploadedFile(tx, doc?.fileAssetId, ["SUPPORTING_DOCUMENT", "CERTIFICATE"], newUser.id, "DataFlow document", uploaderId);
        await tx.doctorDocument.create({
          data: {
            doctorId: newProfile.id,
            type: "DATAFLOW",
            title: cleanText(doc?.title, 200) ?? file.originalName.slice(0, 200),
            issuer: cleanText(doc?.issuer, 200),
            issueDate: parseDateInput(doc?.issueDate, "DataFlow issue date"),
            fileId: file.id,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          actorId: newUser.id,
          action: "PROFESSIONAL_REGISTRATION_SUBMITTED",
          entityType: "User",
          entityId: newUser.id,
          metadata: {
            healthcareType: typeRecord.slug,
            dataflowStatus: dataflow,
            certificates: certificateList.length,
            dataflowDocuments: dataflowDocumentList.length,
            hasCv: Boolean(cvId),
          },
        },
      });

      return { user: newUser, profile: newProfile };
    });

    res.status(201).json({
      status: "success",
      message: "Healthcare profile registered successfully and is now pending review.",
      user: {
        id: result.user.id,
        mobileE164: result.user.mobileE164,
        email: result.user.email,
        displayName: result.user.displayName,
        role: result.user.role,
        status: result.user.status,
        healthcareType: typeRecord.slug,
      },
    });
  } catch (error: any) {
    if (error instanceof RegistrationInputError) {
      res.status(400).json({ status: "error", message: error.message, code: error.code, ...(error.field ? { field: error.field } : {}) });
      return;
    }
    if (error?.code === "P2002") {
      res.status(409).json({ status: "error", message: "This mobile number or email is already registered. Please sign in instead.", code: "ACCOUNT_EXISTS" });
      return;
    }
    console.error("Doctor registration error:", error);
    res.status(500).json({
      status: "error",
      message: "An unexpected error occurred during registration. Please try again.",
    });
  }
});

// ---------------------------------------------------------------------------
// POST /api/auth/register/facility
// Onboarding wizard for Hospital / Clinic registration
// ---------------------------------------------------------------------------
authRouter.post("/register/facility", registrationRateLimiter, async (req: Request, res: Response) => {
  try {
    const {
      planSlug,
      name,
      description,
      cityId,
      city,
      address,
      locationUrl,
      employeeCount,
      hospitalEmail,
      password,
      confirmPassword,
      officerName,
      officerEmail,
      officerPhone,
      officerPhoneCountryCode,
      organizationType,
      message,
      logoAssetId,
    } = req.body ?? {};

    // 1. Validate required fields
    if (!name || typeof name !== "string" || !name.trim()) {
      res.status(400).json({
        status: "error",
        message: "Hospital or Clinic name is required.",
        code: "MISSING_NAME",
      });
      return;
    }

    // Hospital information: every field is required.
    const blank = (v: unknown) => typeof v !== "string" || !v.trim();
    const hospitalMissing: Array<[boolean, string, string]> = [
      [blank(logoAssetId), "Hospital logo is required.", "MISSING_LOGO"],
      [blank(description), "Hospital details are required.", "MISSING_DESCRIPTION"],
      [blank(cityId) && blank(city), "City is required.", "MISSING_CITY"],
      [blank(locationUrl) || !/^https?:\/\/\S+$/i.test(String(locationUrl).trim()), "A valid location URL is required.", "INVALID_LOCATION_URL"],
      [blank(address), "Location details are required.", "MISSING_ADDRESS"],
      [blank(String(employeeCount ?? "")) || !/^\d+$/.test(String(employeeCount).trim()), "Number of employees is required.", "MISSING_EMPLOYEE_COUNT"],
      [blank(organizationType), "Organization type is required.", "MISSING_ORGANIZATION_TYPE"],
      [blank(hospitalEmail) ||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(hospitalEmail).trim()), "A valid hospital email is required.", "INVALID_HOSPITAL_EMAIL"],
    ];
    const firstMissing = hospitalMissing.find(([bad]) => bad);
    if (firstMissing) {
      res.status(400).json({ status: "error", message: firstMissing[1], code: firstMissing[2] });
      return;
    }

    if (!officerName || typeof officerName !== "string" || !officerName.trim()) {
      res.status(400).json({
        status: "error",
        message: "Recruitment officer name is required.",
        code: "MISSING_OFFICER_NAME",
      });
      return;
    }

    // The hospital's own email is the login of the account. The recruitment officer's email is a separate contact
    // field (display and contact only): it is never a login.
    const cleanEmail = String(hospitalEmail).trim().toLowerCase();
    if (!officerEmail || typeof officerEmail !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(officerEmail.trim())) {
      res.status(400).json({
        status: "error",
        message: "A valid recruitment officer email is required.",
        code: "INVALID_OFFICER_EMAIL",
        field: "officerEmail",
      });
      return;
    }
    const cleanOfficerEmail = officerEmail.trim().toLowerCase();
    if (cleanOfficerEmail === cleanEmail) {
      res.status(400).json({ status: "error", message: "The recruitment officer email must be different from the hospital email.", code: "SAME_EMAIL", field: "officerEmail" });
      return;
    }

    if (!officerPhone || typeof officerPhone !== "string" || !officerPhone.trim()) {
      res.status(400).json({
        status: "error",
        message: "Recruitment officer phone number is required.",
        code: "MISSING_PHONE",
      });
      return;
    }

    // 2. Validate password
    if (passwordPolicyError(password)) {
      res.status(400).json({
        status: "error",
        message: passwordPolicyError(password),
        code: "WEAK_PASSWORD",
      });
      return;
    }

    if (confirmPassword && password !== confirmPassword) {
      res.status(400).json({
        status: "error",
        message: "Passwords do not match.",
        code: "PASSWORD_MISMATCH",
      });
      return;
    }

    // 3. Uniqueness check on officer email (login identifier)
    const existingUser = await prisma.user.findFirst({
      where: { email: cleanEmail },
    });
    if (existingUser) {
      res.status(409).json({
        status: "error",
        message: "This email address is already registered. Please log in or use a different email.",
        code: "EMAIL_ALREADY_EXISTS",
      });
      return;
    }

    // 4. Hash password with Argon2id
    const passwordHash = await hashPassword(password);

    // 5. Generate facility slug
    const baseSlug = name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const randomSuffix = Math.random().toString(36).substring(2, 6);
    const slug = `${baseSlug || "facility"}-${randomSuffix}`;

    // 6. Map organization type to FacilityType enum
    const validTypes = ["GOVERNMENT", "MILITARY", "UNIVERSITY", "PRIVATE", "CLINIC", "OTHER"];
    let facilityType = null;
    if (organizationType && typeof organizationType === "string") {
      const upper = organizationType.trim().toUpperCase();
      if (validTypes.includes(upper)) {
        facilityType = upper;
      }
    }

    // 7. Parse employee count
    let parsedEmployeeCount: number | null = null;
    if (typeof employeeCount === "number") {
      parsedEmployeeCount = employeeCount;
    } else if (employeeCount && typeof employeeCount === "string") {
      const parsed = parseInt(employeeCount.replace(/[^0-9]/g, ""), 10);
      if (!isNaN(parsed)) parsedEmployeeCount = parsed;
    }

    // 8. Institutional Hospital Email (strictly separated from recruitment officer login email)
    const cleanHospitalEmail = hospitalEmail && typeof hospitalEmail === "string" && hospitalEmail.includes("@")
      ? hospitalEmail.trim().toLowerCase()
      : null;

    // 9. Resolve managed City relation (Facility.cityId -> City.id)
    const targetCityInput = cityId || (typeof city === "string" ? city.trim() : null);
    let validCityId: string | null = null;
    let facilityCountryId: string | null = null;

    if (targetCityInput) {
      const cityRecord = await prisma.city.findFirst({
        where: {
          OR: [
            // The id column is a UUID: matching a city name against it made the whole request fail with a 500
            ...(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetCityInput) ? [{ id: targetCityInput }] : []),
            { nameEn: { equals: targetCityInput, mode: "insensitive" } },
            { nameAr: { equals: targetCityInput, mode: "insensitive" } },
          ],
        },
        select: { id: true, countryId: true },
      });
      if (cityRecord) {
        validCityId = cityRecord.id;
        facilityCountryId = cityRecord.countryId;
      }
    }

    // Plan: the hospital picks a plan (defaults to the free one). Free plans are active at once; a paid plan waits for the
    // platform team to confirm payment. The account itself is still reviewed before the hospital can do anything.
    const chosenPlan =
      typeof planSlug === "string" && planSlug.trim()
        ? await prisma.subscriptionPlan.findFirst({ where: { slug: planSlug.trim(), isActive: true } })
        : await prisma.subscriptionPlan.findFirst({ where: { isActive: true, priceAmount: 0 }, orderBy: { sortOrder: "asc" } });
    if (!chosenPlan) {
      res.status(400).json({ status: "error", code: "INVALID_PLAN", message: "Please choose one of the available plans.", field: "planSlug" });
      return;
    }

    // 10. Execute transaction: User (role: FACILITY, status: PENDING_REVIEW) + Facility
    const result = await prisma.$transaction(async (tx) => {
      const newUser = await tx.user.create({
        data: {
          role: "FACILITY",
          status: "PENDING_REVIEW",
          email: cleanEmail,
          displayName: name.trim(),
          passwordHash,
          submittedForReviewAt: new Date(),
        },
      });

      // Link logo file asset if provided (keeping it PRIVATE)
      if (logoAssetId && typeof logoAssetId === "string") {
        await tx.fileAsset.update({
          where: { id: logoAssetId },
          data: { ownerId: newUser.id },
        }).catch(() => {});
      }

      const newFacility = await tx.facility.create({
        data: {
          userId: newUser.id,
          name: name.trim(),
          officerName: officerName.trim(),
          officerEmail: cleanOfficerEmail,
          officerPhoneCountryCode: officerPhoneCountryCode ? String(officerPhoneCountryCode).trim() : null,
          officerPhone: String(officerPhone).trim(),
          type: facilityType as any,
          description: description && typeof description === "string" ? description.trim() : null,
          cityId: validCityId,
          countryId: facilityCountryId,
          address: address && typeof address === "string" ? address.trim() : null,
          locationUrl: locationUrl && typeof locationUrl === "string" ? locationUrl.trim() : null,
          employeeCount: parsedEmployeeCount,
          hospitalEmail: cleanHospitalEmail,
          inquiryMessage: message && typeof message === "string" ? message.trim() : null,
          logoId: logoAssetId && typeof logoAssetId === "string" ? logoAssetId : null,
          slug,
          isListedPublicly: false, // strictly false until platform approval
        },
      });

      const isFreePlan = Number(chosenPlan.priceAmount) === 0;
      await tx.facilitySubscription.create({
        data: {
          facilityId: newFacility.id,
          planId: chosenPlan.id,
          status: isFreePlan ? "ACTIVE" : "PENDING_ACTIVATION",
          priceAmount: chosenPlan.priceAmount,
          currencyCode: chosenPlan.currencyCode,
          billingPeriod: chosenPlan.billingPeriod,
          ...(isFreePlan ? { activatedAt: new Date(), startsAt: new Date() } : {}),
        },
      });

      return { user: newUser, facility: newFacility };
    });

    res.status(201).json({
      status: "success",
      message: "Facility registration submitted successfully and is now pending platform review.",
      facility: {
        id: result.facility.id,
        name: result.facility.name,
        officerName: result.facility.officerName,
        email: result.user.email,
        status: result.user.status,
        plan: { slug: chosenPlan.slug, name: chosenPlan.nameEn, isFree: Number(chosenPlan.priceAmount) === 0 },
      },
    });
  } catch (error) {
    console.error("Facility registration error:", error);
    res.status(500).json({
      status: "error",
      message: "An unexpected error occurred during facility registration. Please try again.",
    });
  }
});


