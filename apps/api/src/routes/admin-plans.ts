import { Router, type Request, type Response } from "express";
import { prisma } from "../lib/prisma";
import { recordAdminContentChange } from "../lib/admin-audit";
import { requirePlatformAdmin } from "./admin-accounts";
import { parseFeatures, slugifyPlan } from "../lib/plans";
import type { Prisma } from "../generated/prisma/client";

// Admin management of hospital plans and their subscriptions. Plans are never deleted (subscriptions refer to them):
// they are edited or made inactive. A price change never changes a subscription that already exists (its price is copied).
export const adminPlansRouter = Router();
export const adminSubscriptionsRouter = Router();
adminPlansRouter.use(requirePlatformAdmin);
adminSubscriptionsRouter.use(requirePlatformAdmin);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const adminId = (req: Request) => ((req as any).adminUser as { id: string }).id;
const fail = (res: Response, status: number, code: string, message: string, extra: Record<string, unknown> = {}) => res.status(status).json({ status: "error", code, message, ...extra });

const text = (v: unknown, max: number): string | null | undefined => {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "string") throw new Error("text");
  const t = v.trim();
  if (t.length > max) throw new Error("text");
  return t || null;
};

const planRow = (p: any, subscribers = 0) => ({
  id: p.id,
  slug: p.slug,
  nameEn: p.nameEn,
  nameAr: p.nameAr,
  taglineEn: p.taglineEn,
  taglineAr: p.taglineAr,
  priceAmount: Number(p.priceAmount),
  currencyCode: p.currencyCode,
  billingPeriod: p.billingPeriod,
  maxActiveJobs: p.maxActiveJobs,
  features: parseFeatures(p.features),
  isActive: p.isActive,
  isPublic: p.isPublic,
  isRecommended: p.isRecommended,
  sortOrder: p.sortOrder,
  isFree: Number(p.priceAmount) === 0,
  subscribers,
});

type Parsed = Partial<{ nameEn: string; nameAr: string | null; taglineEn: string | null; taglineAr: string | null; priceAmount: number; currencyCode: string; billingPeriod: "MONTHLY" | "YEARLY"; maxActiveJobs: number | null; features: { en: string; ar: string | null }[]; isActive: boolean; isPublic: boolean; isRecommended: boolean; sortOrder: number }>;

async function parsePlan(b: any, creating: boolean): Promise<{ data: Parsed } | { error: string; code: string }> {
  const data: Parsed = {};
  try {
    const nameEn = text(b.nameEn, 80);
    if (creating && !nameEn) return { error: "Enter the plan name in English.", code: "INVALID_NAME" };
    if (nameEn !== undefined) {
      if (!nameEn) return { error: "Enter the plan name in English.", code: "INVALID_NAME" };
      data.nameEn = nameEn;
    }
    for (const [key, max] of [["nameAr", 80], ["taglineEn", 160], ["taglineAr", 160]] as const) {
      const v = text(b[key], max);
      if (v !== undefined) data[key] = v;
    }
  } catch {
    return { error: "A name or description is too long.", code: "INVALID_TEXT" };
  }
  if (b.priceAmount !== undefined) {
    const n = Number(b.priceAmount);
    if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return { error: "Enter a price between 0 and 1,000,000 (0 makes the plan free).", code: "INVALID_PRICE" };
    data.priceAmount = Math.round(n * 100) / 100;
  } else if (creating) return { error: "Enter a price (0 for a free plan).", code: "INVALID_PRICE" };
  if (b.currencyCode !== undefined) {
    const code = String(b.currencyCode).toUpperCase();
    if (!(await prisma.currency.findFirst({ where: { code, isActive: true } }))) return { error: "Choose an available currency.", code: "INVALID_CURRENCY" };
    data.currencyCode = code;
  }
  if (b.billingPeriod !== undefined) {
    if (b.billingPeriod !== "MONTHLY" && b.billingPeriod !== "YEARLY") return { error: "Billing period must be monthly or yearly.", code: "INVALID_PERIOD" };
    data.billingPeriod = b.billingPeriod;
  }
  if (b.maxActiveJobs !== undefined) {
    if (b.maxActiveJobs === null || b.maxActiveJobs === "") data.maxActiveJobs = null;
    else if (!Number.isInteger(b.maxActiveJobs) || b.maxActiveJobs < 1 || b.maxActiveJobs > 10000) return { error: "Open jobs must be a whole number from 1 to 10,000, or empty for unlimited.", code: "INVALID_LIMIT" };
    else data.maxActiveJobs = b.maxActiveJobs;
  }
  if (b.features !== undefined) {
    if (!Array.isArray(b.features) || b.features.length > 12) return { error: "A plan can list up to 12 features.", code: "INVALID_FEATURES" };
    const features = parseFeatures(b.features);
    if (features.length !== b.features.length || features.some((f) => f.en.length > 160 || (f.ar ?? "").length > 160)) return { error: "Each feature needs English text of up to 160 characters.", code: "INVALID_FEATURES" };
    data.features = features.map((f) => ({ en: f.en, ar: f.ar ?? null }));
  }
  for (const key of ["isActive", "isPublic", "isRecommended"] as const) {
    if (b[key] !== undefined) {
      if (typeof b[key] !== "boolean") return { error: "Active, public and recommended must be true or false.", code: "INVALID_INPUT" };
      data[key] = b[key];
    }
  }
  if (b.sortOrder !== undefined) {
    if (!Number.isInteger(b.sortOrder)) return { error: "Order must be a whole number.", code: "INVALID_INPUT" };
    data.sortOrder = b.sortOrder;
  }
  return { data };
}

// ---------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------
adminPlansRouter.get("/", async (_req, res) => {
  const [plans, counts, currencies] = await Promise.all([
    prisma.subscriptionPlan.findMany({ orderBy: [{ sortOrder: "asc" }, { priceAmount: "asc" }] }),
    prisma.facilitySubscription.groupBy({ by: ["planId"], where: { status: "ACTIVE" }, _count: { _all: true } }),
    prisma.currency.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { code: true, nameEn: true, symbol: true } }),
  ]);
  const byPlan = new Map(counts.map((c) => [c.planId, c._count._all]));
  res.json({ status: "success", currencies, data: plans.map((p) => planRow(p, byPlan.get(p.id) ?? 0)) });
});

adminPlansRouter.post("/", async (req, res) => {
  try {
    const parsed = await parsePlan(req.body ?? {}, true);
    if ("error" in parsed) return fail(res, 400, parsed.code, parsed.error);
    const slug = slugifyPlan(parsed.data.nameEn!);
    if (!slug) return fail(res, 400, "INVALID_NAME", "The name must contain letters or numbers.");
    if (await prisma.subscriptionPlan.findFirst({ where: { OR: [{ slug }, { nameEn: { equals: parsed.data.nameEn!, mode: "insensitive" } }] } })) return fail(res, 409, "NAME_EXISTS", "A plan with this name already exists.");
    const last = await prisma.subscriptionPlan.findFirst({ orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
    const created = await prisma.$transaction(async (tx) => {
      if (parsed.data.isRecommended) await tx.subscriptionPlan.updateMany({ data: { isRecommended: false } });
      const plan = await tx.subscriptionPlan.create({ data: { slug, sortOrder: (last?.sortOrder ?? 0) + 1, ...(parsed.data as any) } });
      await recordAdminContentChange(tx, { actorId: adminId(req), action: "SUBSCRIPTION_PLAN_CREATED", entityType: "SubscriptionPlan", entityId: plan.id, changedFields: Object.keys(parsed.data), extra: { slug } });
      return plan;
    });
    res.status(201).json({ status: "success", plan: planRow(created) });
  } catch (error) {
    console.error("Create plan failed:", error);
    fail(res, 500, "SERVER_ERROR", "Failed to create the plan.");
  }
});

adminPlansRouter.patch("/:id", async (req, res) => {
  try {
    const id = String(req.params.id);
    if (!UUID.test(id)) return fail(res, 404, "NOT_FOUND", "Plan not found.");
    const existing = await prisma.subscriptionPlan.findUnique({ where: { id } });
    if (!existing) return fail(res, 404, "NOT_FOUND", "Plan not found.");
    const parsed = await parsePlan(req.body ?? {}, false);
    if ("error" in parsed) return fail(res, 400, parsed.code, parsed.error);
    const data = parsed.data;
    if (data.nameEn && data.nameEn !== existing.nameEn && (await prisma.subscriptionPlan.findFirst({ where: { id: { not: id }, nameEn: { equals: data.nameEn, mode: "insensitive" } } }))) {
      return fail(res, 409, "NAME_EXISTS", "Another plan already has this name.");
    }
    if (data.isActive === false && existing.isActive) {
      const otherActive = await prisma.subscriptionPlan.count({ where: { id: { not: id }, isActive: true } });
      if (otherActive === 0) return fail(res, 409, "LAST_ACTIVE", "At least one plan must stay active so new hospitals can register.");
    }
    const changed = Object.keys(data).filter((k) => JSON.stringify((data as any)[k]) !== JSON.stringify(k === "priceAmount" ? Number((existing as any)[k]) : (existing as any)[k]));
    if (!changed.length) return res.json({ status: "success", changed: false, plan: planRow(existing) });
    const updated = await prisma.$transaction(async (tx) => {
      if (data.isRecommended) await tx.subscriptionPlan.updateMany({ where: { id: { not: id } }, data: { isRecommended: false } });
      const plan = await tx.subscriptionPlan.update({ where: { id }, data: data as Prisma.SubscriptionPlanUpdateInput });
      await recordAdminContentChange(tx, { actorId: adminId(req), action: "SUBSCRIPTION_PLAN_UPDATED", entityType: "SubscriptionPlan", entityId: id, changedFields: changed, extra: { slug: existing.slug, ...(changed.includes("priceAmount") ? { previousPrice: Number(existing.priceAmount), newPrice: data.priceAmount } : {}) } });
      return plan;
    });
    res.json({ status: "success", changed: true, plan: planRow(updated) });
  } catch (error) {
    console.error("Update plan failed:", error);
    fail(res, 500, "SERVER_ERROR", "Failed to update the plan.");
  }
});

// ---------------------------------------------------------------------------
// Subscriptions (requests from hospitals, activation after payment, direct assignment)
// ---------------------------------------------------------------------------
const subInclude = {
  plan: { select: { slug: true, nameEn: true, maxActiveJobs: true } },
  facility: { select: { id: true, name: true, user: { select: { id: true, status: true } } } },
  activatedBy: { select: { displayName: true, email: true } },
} as const;
const subRow = (s: any) => ({
  id: s.id,
  status: s.status,
  facility: { id: s.facility.id, name: s.facility.name, accountId: s.facility.user.id, accountStatus: s.facility.user.status },
  plan: { slug: s.plan.slug, name: s.plan.nameEn, maxActiveJobs: s.plan.maxActiveJobs },
  price: { amount: Number(s.priceAmount), currency: s.currencyCode, period: s.billingPeriod },
  requestedAt: s.requestedAt,
  activatedAt: s.activatedAt,
  activatedBy: s.activatedBy ? s.activatedBy.displayName ?? s.activatedBy.email : null,
  startsAt: s.startsAt,
  endsAt: s.endsAt,
  endedAt: s.endedAt,
  paymentReference: s.paymentReference,
  note: s.note,
});

adminSubscriptionsRouter.get("/", async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status.toUpperCase() : "PENDING_ACTIVATION";
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  const page = Math.max(1, parseInt(String(req.query.page), 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit), 10) || 20));
  const where: Prisma.FacilitySubscriptionWhereInput = {
    ...(status !== "ALL" && ["PENDING_ACTIVATION", "ACTIVE", "EXPIRED", "CANCELLED", "REJECTED"].includes(status) ? { status: status as any } : {}),
    ...(q ? { facility: { name: { contains: q, mode: "insensitive" } } } : {}),
    ...(typeof req.query.planId === "string" && UUID.test(req.query.planId) ? { planId: req.query.planId } : {}),
  };
  const [rows, total, grouped] = await Promise.all([
    prisma.facilitySubscription.findMany({ where, orderBy: [{ requestedAt: "desc" }], skip: (page - 1) * limit, take: limit, include: subInclude }),
    prisma.facilitySubscription.count({ where }),
    // Tab counts follow the plan filter (when given) but not the status filter
    prisma.facilitySubscription.groupBy({ by: ["status"], where: where.planId ? { planId: where.planId } : {}, _count: { _all: true } }),
  ]);
  const counts: Record<string, number> = { PENDING_ACTIVATION: 0, ACTIVE: 0, EXPIRED: 0, CANCELLED: 0, REJECTED: 0 };
  for (const g of grouped) counts[g.status] = g._count._all;
  res.json({ status: "success", data: rows.map(subRow), meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)), counts } });
});

adminSubscriptionsRouter.get("/facility/:facilityId", async (req, res) => {
  const id = String(req.params.facilityId);
  if (!UUID.test(id)) return fail(res, 404, "NOT_FOUND", "Hospital not found.");
  const rows = await prisma.facilitySubscription.findMany({ where: { facilityId: id }, orderBy: { requestedAt: "desc" }, take: 20, include: subInclude });
  res.json({ status: "success", data: rows.map(subRow) });
});

function parseDate(v: unknown): Date | null | "invalid" {
  if (v === undefined || v === null || v === "") return null;
  const d = new Date(String(v));
  return isNaN(d.getTime()) ? "invalid" : d;
}

async function activate(req: Request, res: Response, args: { facilityId: string; planId: string; subscriptionId?: string }) {
  const b = req.body ?? {};
  const startsAt = parseDate(b.startsAt) ?? new Date();
  const endsAt = parseDate(b.endsAt);
  if (startsAt === "invalid" || endsAt === "invalid") return fail(res, 400, "INVALID_DATE", "Enter valid dates.");
  if (endsAt && endsAt.getTime() <= startsAt.getTime()) return fail(res, 400, "INVALID_DATE", "The end date must be after the start date.");
  let reference: string | null | undefined, note: string | null | undefined;
  try {
    reference = text(b.paymentReference, 120);
    note = text(b.note, 500);
  } catch {
    return fail(res, 400, "INVALID_TEXT", "The reference or note is too long.");
  }
  const plan = await prisma.subscriptionPlan.findUnique({ where: { id: args.planId } });
  if (!plan) return fail(res, 404, "NOT_FOUND", "Plan not found.");
  const paid = Number(args.subscriptionId ? (await prisma.facilitySubscription.findUnique({ where: { id: args.subscriptionId }, select: { priceAmount: true } }))?.priceAmount ?? plan.priceAmount : plan.priceAmount) > 0;
  if (paid && !reference) return fail(res, 400, "MISSING_REFERENCE", "Enter the payment reference (for example the transfer or invoice number) to activate a paid plan.");
  const result = await prisma.$transaction(async (tx) => {
    await tx.facilitySubscription.updateMany({ where: { facilityId: args.facilityId, status: "ACTIVE", ...(args.subscriptionId ? { id: { not: args.subscriptionId } } : {}) }, data: { status: "EXPIRED", endedAt: new Date() } });
    if (!args.subscriptionId) await tx.facilitySubscription.updateMany({ where: { facilityId: args.facilityId, status: "PENDING_ACTIVATION" }, data: { status: "CANCELLED", endedAt: new Date(), note: "Replaced by an Admin assignment" } });
    const data = { status: "ACTIVE" as const, activatedAt: new Date(), activatedById: adminId(req), startsAt, endsAt, paymentReference: reference ?? null, ...(note !== undefined ? { note } : {}) };
    const sub = args.subscriptionId
      ? await tx.facilitySubscription.update({ where: { id: args.subscriptionId }, data, include: subInclude })
      : await tx.facilitySubscription.create({ data: { facilityId: args.facilityId, planId: plan.id, priceAmount: plan.priceAmount, currencyCode: plan.currencyCode, billingPeriod: plan.billingPeriod, ...data }, include: subInclude });
    await tx.auditLog.create({ data: { actorId: adminId(req), action: "SUBSCRIPTION_ACTIVATED", entityType: "FacilitySubscription", entityId: sub.id, metadata: { facilityId: args.facilityId, plan: plan.slug, paymentReference: reference ?? null, direct: !args.subscriptionId } } });
    return sub;
  });
  res.json({ status: "success", subscription: subRow(result) });
}

adminSubscriptionsRouter.post("/:id/activate", async (req, res) => {
  try {
    const id = String(req.params.id);
    if (!UUID.test(id)) return fail(res, 404, "NOT_FOUND", "Subscription not found.");
    const sub = await prisma.facilitySubscription.findUnique({ where: { id } });
    if (!sub) return fail(res, 404, "NOT_FOUND", "Subscription not found.");
    if (sub.status !== "PENDING_ACTIVATION") return fail(res, 409, "INVALID_STATUS", "Only a pending request can be activated.");
    await activate(req, res, { facilityId: sub.facilityId, planId: sub.planId, subscriptionId: id });
  } catch (error) {
    console.error("Activate subscription failed:", error);
    fail(res, 500, "SERVER_ERROR", "Failed to activate the plan.");
  }
});

adminSubscriptionsRouter.post("/assign", async (req, res) => {
  try {
    const { facilityId, planId } = req.body ?? {};
    if (typeof facilityId !== "string" || !UUID.test(facilityId) || typeof planId !== "string" || !UUID.test(planId)) return fail(res, 400, "INVALID_INPUT", "Choose a hospital and a plan.");
    if (!(await prisma.facility.findUnique({ where: { id: facilityId }, select: { id: true } }))) return fail(res, 404, "NOT_FOUND", "Hospital not found.");
    await activate(req, res, { facilityId, planId });
  } catch (error) {
    console.error("Assign plan failed:", error);
    fail(res, 500, "SERVER_ERROR", "Failed to assign the plan.");
  }
});

async function closeSub(req: Request, res: Response, from: "PENDING_ACTIVATION" | "ACTIVE", to: "REJECTED" | "CANCELLED", action: string) {
  const id = String(req.params.id);
  if (!UUID.test(id)) return fail(res, 404, "NOT_FOUND", "Subscription not found.");
  const sub = await prisma.facilitySubscription.findUnique({ where: { id } });
  if (!sub) return fail(res, 404, "NOT_FOUND", "Subscription not found.");
  if (sub.status !== from) return fail(res, 409, "INVALID_STATUS", from === "PENDING_ACTIVATION" ? "Only a pending request can be declined." : "Only an active plan can be cancelled.");
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  if (reason.length < 3 || reason.length > 500) return fail(res, 400, "MISSING_REASON", "Enter a reason (3 to 500 characters).");
  await prisma.$transaction(async (tx) => {
    await tx.facilitySubscription.update({ where: { id }, data: { status: to, endedAt: new Date(), note: reason, activatedById: adminId(req) } });
    await tx.auditLog.create({ data: { actorId: adminId(req), action, entityType: "FacilitySubscription", entityId: id, metadata: { facilityId: sub.facilityId, reason } } });
  });
  res.json({ status: "success" });
}
adminSubscriptionsRouter.post("/:id/reject", (req, res) => closeSub(req, res, "PENDING_ACTIVATION", "REJECTED", "SUBSCRIPTION_REJECTED").catch((e) => { console.error(e); fail(res, 500, "SERVER_ERROR", "Failed to decline the request."); }));
adminSubscriptionsRouter.post("/:id/cancel", (req, res) => closeSub(req, res, "ACTIVE", "CANCELLED", "SUBSCRIPTION_CANCELLED").catch((e) => { console.error(e); fail(res, 500, "SERVER_ERROR", "Failed to cancel the plan."); }));
