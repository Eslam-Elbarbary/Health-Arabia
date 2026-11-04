import { Router, type Request, type Response } from "express";
import { prisma } from "../lib/prisma";
import { requireFacility } from "./facility";
import { countOpenJobs, getActiveSubscription, planJson } from "../lib/plans";

// A hospital's own plan: see it, see usage, and ask to change it. A change to the free plan takes effect at once (when the
// open jobs fit its limit); a change to a paid plan waits for an Admin to confirm payment.
export const facilitySubscriptionRouter = Router();
facilitySubscriptionRouter.use(requireFacility);

const facilityIdOf = async (req: Request) => (await prisma.facility.findUnique({ where: { userId: (req as any).facilityUser.id }, select: { id: true } }))?.id ?? null;
const subJson = (s: { id: string; status: string; priceAmount: unknown; currencyCode: string; billingPeriod: string; requestedAt: Date; activatedAt: Date | null; startsAt: Date | null; endsAt: Date | null; note: string | null; plan: any }) => ({
  id: s.id,
  status: s.status,
  plan: planJson(s.plan),
  price: { amount: Number(s.priceAmount), currency: s.currencyCode, period: s.billingPeriod },
  requestedAt: s.requestedAt,
  activatedAt: s.activatedAt,
  startsAt: s.startsAt,
  endsAt: s.endsAt,
  note: s.note,
});

facilitySubscriptionRouter.get("/", async (req: Request, res: Response) => {
  const facilityId = await facilityIdOf(req);
  if (!facilityId) return void res.status(404).json({ status: "error", message: "Facility record not found." });
  const [active, pending, open, plans, last] = await Promise.all([
    getActiveSubscription(facilityId),
    prisma.facilitySubscription.findFirst({ where: { facilityId, status: "PENDING_ACTIVATION" }, include: { plan: { include: { currency: true } } } }),
    countOpenJobs(facilityId),
    prisma.subscriptionPlan.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { priceAmount: "asc" }], include: { currency: { select: { symbol: true } } } }),
    prisma.facilitySubscription.findFirst({ where: { facilityId, status: { in: ["REJECTED", "CANCELLED", "EXPIRED"] } }, orderBy: { updatedAt: "desc" }, include: { plan: { include: { currency: true } } } }),
  ]);
  res.json({
    status: "success",
    current: active ? subJson(active) : null,
    pending: pending ? subJson(pending) : null,
    // The most recent ended or declined subscription, so a hospital can see why it has no active plan
    lastEnded: !active && last ? subJson(last) : null,
    usage: { openJobs: open, limit: active?.plan.maxActiveJobs ?? null },
    plans: plans.map((p) => planJson(p)),
  });
});

facilitySubscriptionRouter.post("/change", async (req: Request, res: Response) => {
  try {
    const facilityId = await facilityIdOf(req);
    if (!facilityId) return void res.status(404).json({ status: "error", message: "Facility record not found." });
    const slug = typeof req.body?.planSlug === "string" ? req.body.planSlug.trim() : "";
    const plan = await prisma.subscriptionPlan.findFirst({ where: { slug, isActive: true }, include: { currency: true } });
    if (!plan) return void res.status(400).json({ status: "error", code: "INVALID_PLAN", message: "This plan is not available." });
    const active = await getActiveSubscription(facilityId);
    if (active?.planId === plan.id) return void res.status(409).json({ status: "error", code: "SAME_PLAN", message: "You are already on this plan." });
    const isFree = Number(plan.priceAmount) === 0;
    const price = { priceAmount: plan.priceAmount, currencyCode: plan.currencyCode, billingPeriod: plan.billingPeriod };
    const actor = (req as any).facilityUser.id as string;

    if (isFree) {
      const open = await countOpenJobs(facilityId);
      if (plan.maxActiveJobs !== null && open > plan.maxActiveJobs) {
        return void res.status(409).json({ status: "error", code: "PLAN_LIMIT_REACHED", message: `You have ${open} open jobs and the ${plan.nameEn} plan allows ${plan.maxActiveJobs}. Close some jobs first.` });
      }
      await prisma.$transaction(async (tx) => {
        await tx.facilitySubscription.updateMany({ where: { facilityId, status: { in: ["ACTIVE", "PENDING_ACTIVATION"] } }, data: { status: "CANCELLED", endedAt: new Date() } });
        const sub = await tx.facilitySubscription.create({ data: { facilityId, planId: plan.id, status: "ACTIVE", ...price, activatedAt: new Date(), startsAt: new Date(), note: "Switched to the free plan by the hospital" } });
        await tx.auditLog.create({ data: { actorId: actor, action: "SUBSCRIPTION_SWITCHED_TO_FREE", entityType: "FacilitySubscription", entityId: sub.id, metadata: { facilityId, plan: plan.slug } } });
      });
      return void res.json({ status: "success", activated: true, message: `You are now on the ${plan.nameEn} plan.` });
    }

    await prisma.$transaction(async (tx) => {
      await tx.facilitySubscription.updateMany({ where: { facilityId, status: "PENDING_ACTIVATION" }, data: { status: "CANCELLED", endedAt: new Date(), note: "Replaced by a newer request" } });
      const sub = await tx.facilitySubscription.create({ data: { facilityId, planId: plan.id, status: "PENDING_ACTIVATION", ...price } });
      await tx.auditLog.create({ data: { actorId: actor, action: "SUBSCRIPTION_REQUESTED", entityType: "FacilitySubscription", entityId: sub.id, metadata: { facilityId, plan: plan.slug } } });
    });
    res.status(201).json({ status: "success", activated: false, message: `Your request for the ${plan.nameEn} plan was sent. The platform team will confirm it and activate the plan.` });
  } catch (error) {
    console.error("Plan change failed:", error);
    res.status(500).json({ status: "error", message: "Failed to change the plan." });
  }
});

facilitySubscriptionRouter.delete("/pending", async (req: Request, res: Response) => {
  const facilityId = await facilityIdOf(req);
  if (!facilityId) return void res.status(404).json({ status: "error", message: "Facility record not found." });
  const result = await prisma.facilitySubscription.updateMany({ where: { facilityId, status: "PENDING_ACTIVATION" }, data: { status: "CANCELLED", endedAt: new Date(), note: "Request withdrawn by the hospital" } });
  if (result.count === 0) return void res.status(404).json({ status: "error", code: "NOT_FOUND", message: "There is no pending plan request." });
  res.json({ status: "success" });
});
