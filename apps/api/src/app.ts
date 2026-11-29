import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type ErrorRequestHandler, Router } from "express";
import { env } from "./config/env";
import { authRouter } from "./routes/auth";
import { passwordResetRouter } from "./routes/password-reset";
import { requestLogger, logger } from "./lib/logger";
import { healthRouter } from "./routes/health";
import { publicAboutRouter } from "./routes/public-about";
import { publicContactRouter } from "./routes/public-contact";
import { publicCountriesRouter } from "./routes/public-countries";
import { publicFaqsRouter } from "./routes/public-faqs";
import { publicHomeRouter } from "./routes/public-home";
import { publicHospitalsRouter } from "./routes/public-hospitals";
import { publicJobsRouter } from "./routes/public-jobs";
import { publicCitiesRouter } from "./routes/public-cities";
import { publicHealthcareRouter } from "./routes/public-healthcare";
import { adminAccountsRouter } from "./routes/admin-accounts";
import { adminHealthcareRouter } from "./routes/admin-healthcare";
import { adminSpecialtiesRouter } from "./routes/admin-specialties";
import { adminRanksRouter } from "./routes/admin-ranks";
import { adminCountryGalleryRouter } from "./routes/admin-country-gallery";
import { adminHeroSlidesRouter } from "./routes/admin-hero-slides";
import { adminPlansRouter, adminSubscriptionsRouter } from "./routes/admin-plans";
import { publicPlansRouter } from "./routes/public-plans";
import { facilitySubscriptionRouter } from "./routes/facility-subscription";
import { adminFacilityChangesRouter } from "./routes/admin-facility-changes";
import { adminDoctorChangesRouter } from "./routes/admin-doctor-changes";
import { adminJobsRouter } from "./routes/admin-jobs";
import { adminHireRequestsRouter } from "./routes/admin-hire-requests";
import { adminHiringRouter } from "./routes/admin-hiring";
import { adminRecruitmentRouter } from "./routes/admin-recruitment";
import { adminApplicationsRouter } from "./routes/admin-applications";
import { adminJobCandidatesRouter, adminCandidatesRouter } from "./routes/admin-candidates";
import { adminPlatformRouter } from "./routes/admin-platform";
import { adminDeletionRequestsRouter } from "./routes/admin-deletion-requests";
import { adminSettingsRouter } from "./routes/admin-settings";
import { publicSiteRouter } from "./routes/public-site";
import { adminContentRouter } from "./routes/admin-content";
import { conversationsRouter } from "./routes/conversations";
import { doctorRouter } from "./routes/doctor";
import { facilityRouter } from "./routes/facility";
import { accountRouter } from "./routes/account";
import { filesRouter } from "./routes/files";
import { staffingRequestsRouter } from "./routes/staffing-requests";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(requestLogger);
  app.set("trust proxy", env.trustProxy);
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });
  app.use(cors({ origin: env.corsOrigins, credentials: true }));
  // Cookie-authenticated state changes must come from an allowed browser origin. Requests without an
  // Origin header (server-to-server, curl) are not browser CSRF vectors and are not affected.
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && !["GET", "HEAD", "OPTIONS"].includes(req.method) && env.corsOrigins.length > 0 && !env.corsOrigins.includes(origin)) {
      res.status(403).json({ status: "error", message: "Request origin is not allowed.", code: "ORIGIN_NOT_ALLOWED" });
      return;
    }
    next();
  });
  app.use(cookieParser());
  app.use(express.json({ limit: "25mb" }));

  const api = Router();
  api.use("/health", healthRouter);
  api.use("/auth/password-reset", passwordResetRouter);
  api.use("/auth", authRouter);
  api.use("/files", filesRouter);
  api.use("/admin/accounts", adminAccountsRouter);
  api.use("/admin/healthcare", adminHealthcareRouter);
  api.use("/admin/specialties", adminSpecialtiesRouter);
  api.use("/admin/ranks", adminRanksRouter);
  api.use("/admin/plans", adminPlansRouter);
  api.use("/admin/subscriptions", adminSubscriptionsRouter);
  api.use("/admin/facility-changes", adminFacilityChangesRouter);
  api.use("/admin/doctor-changes", adminDoctorChangesRouter);
  api.use("/admin/jobs/:jobId", adminJobCandidatesRouter);
  api.use("/admin/candidates", adminCandidatesRouter);
  api.use("/admin/jobs", adminJobsRouter);
  api.use("/admin/hire-requests", adminHireRequestsRouter);
  api.use("/admin/hiring", adminHiringRouter);
  api.use("/admin/recruitment", adminRecruitmentRouter);
  api.use("/admin/applications", adminApplicationsRouter);
  api.use("/admin/content/countries", adminCountryGalleryRouter);
  api.use("/admin/content/hero-slides", adminHeroSlidesRouter);
  api.use("/admin/content", adminContentRouter);
  api.use("/admin/deletion-requests", adminDeletionRequestsRouter);
  api.use("/admin/settings", adminSettingsRouter);
  api.use("/admin", adminPlatformRouter);
  api.use("/conversations", conversationsRouter);
  api.use("/doctor", doctorRouter);
  api.use("/facility/subscription", facilitySubscriptionRouter);
  api.use("/facility", facilityRouter);
  api.use("/account", accountRouter);
  api.use("/staffing-requests", staffingRequestsRouter);
  api.use("/public/staffing-requests", staffingRequestsRouter);
  api.use("/public/site", publicSiteRouter);
  api.use("/public/home", publicHomeRouter);
  api.use("/public/about", publicAboutRouter);
  api.use("/public/countries", publicCountriesRouter);
  api.use("/public/cities", publicCitiesRouter);
  api.use("/public/healthcare", publicHealthcareRouter);
  api.use("/public/plans", publicPlansRouter);
  api.use("/public/hospitals", publicHospitalsRouter);
  api.use("/public/faqs", publicFaqsRouter);
  api.use("/public/contact", publicContactRouter);
  api.use("/public/jobs", publicJobsRouter);
  app.use("/api", api);

  app.use((_req, res) => {
    res.status(404).json({ status: "error", message: "Not found" });
  });

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    // Client errors raised by the body parser (malformed JSON, payload too large) are not server faults
    const status = Number(err?.status ?? err?.statusCode);
    if (status >= 400 && status < 500) {
      res.status(status).json({ status: "error", message: status === 413 ? "Request body is too large." : "Invalid request." });
      return;
    }
    logger.error("unhandled_error", { requestId: (res.locals as { requestId?: string }).requestId, err });
    res.status(500).json({ status: "error", message: "Internal server error" });
  };
  app.use(errorHandler);

  return app;
}
