import { prisma } from "./prisma";
import type { Prisma } from "../generated/prisma/client";

// Hospital plans: shared helpers used by the public, facility and admin routes.

export const OPEN_JOB_STATUSES = ["PENDING_REVIEW", "CHANGES_REQUESTED", "PUBLISHED"] as const;

export type PlanFeature = { en: string; ar?: string | null };

type PlanRow = {
  id: string;
  slug: string;
  nameEn: string;
  nameAr: string | null;
  taglineEn: string | null;
  taglineAr: string | null;
  priceAmount: Prisma.Decimal | number | string;
  currencyCode: string;
  billingPeriod: "MONTHLY" | "YEARLY";
  maxActiveJobs: number | null;
  features: unknown;
  isRecommended: boolean;
  currency?: { symbol: string | null } | null;
};

export function parseFeatures(value: unknown): PlanFeature[] {
  if (!Array.isArray(value)) return [];
  const out: PlanFeature[] = [];
  for (const f of value) {
    if (!f || typeof f !== "object") continue;
    const en = String((f as any).en ?? "").trim();
    if (!en) continue;
    out.push({ en, ar: (f as any).ar ? String((f as any).ar).trim() : null });
  }
  return out;
}

/** Public shape of a plan. Arabic falls back to English until an Admin enters it. */
export function planJson(p: PlanRow, locale: "EN" | "AR" = "EN") {
  const ar = locale === "AR";
  const amount = Number(p.priceAmount);
  return {
    slug: p.slug,
    name: (ar && p.nameAr) || p.nameEn,
    tagline: (ar && p.taglineAr) || p.taglineEn,
    price: { amount, currency: p.currencyCode, symbol: p.currency?.symbol ?? null, period: p.billingPeriod },
    isFree: amount === 0,
    maxActiveJobs: p.maxActiveJobs,
    features: parseFeatures(p.features).map((f) => (ar && f.ar ? f.ar : f.en)),
    isRecommended: p.isRecommended,
  };
}

/** The facility's current plan, or null when it has none. A subscription whose end date has passed is closed here. */
export async function getActiveSubscription(facilityId: string) {
  const sub = await prisma.facilitySubscription.findFirst({
    where: { facilityId, status: "ACTIVE" },
    include: { plan: { include: { currency: true } } },
  });
  if (sub?.endsAt && sub.endsAt.getTime() < Date.now()) {
    await prisma.facilitySubscription.update({ where: { id: sub.id }, data: { status: "EXPIRED", endedAt: new Date() } });
    return null;
  }
  return sub;
}

export const countOpenJobs = (facilityId: string) => prisma.job.count({ where: { facilityId, status: { in: [...OPEN_JOB_STATUSES] } } });

export type PlanCheck = { ok: true } | { ok: false; code: "PLAN_REQUIRED" | "PLAN_LIMIT_REACHED"; message: string };

/** Whether a facility may open one more job under its plan. */
export async function checkCanPostJob(facilityId: string): Promise<PlanCheck> {
  const sub = await getActiveSubscription(facilityId);
  if (!sub) {
    return { ok: false, code: "PLAN_REQUIRED", message: "Your hospital needs an active plan to post jobs. Choose a plan in your dashboard, or contact the platform team." };
  }
  const limit = sub.plan.maxActiveJobs;
  if (limit !== null) {
    const open = await countOpenJobs(facilityId);
    if (open >= limit) {
      return { ok: false, code: "PLAN_LIMIT_REACHED", message: `Your ${sub.plan.nameEn} plan allows ${limit} open job${limit === 1 ? "" : "s"} and you have ${open}. Close a job or upgrade your plan to post more.` };
    }
  }
  return { ok: true };
}

export const slugifyPlan = (name: string) => name.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
