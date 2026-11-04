import { Router } from "express";
import { prisma } from "../lib/prisma";
import { planJson } from "../lib/plans";

// Public Plans page data. Registration for healthcare professionals is free; hospitals and clinics work on the platform under a plan.
export const publicPlansRouter = Router();

publicPlansRouter.get("/", async (req, res) => {
  const locale = String(req.query.locale ?? "en").toLowerCase() === "ar" ? "AR" : "EN";
  const plans = await prisma.subscriptionPlan.findMany({
    where: { isActive: true, isPublic: true },
    orderBy: [{ sortOrder: "asc" }, { priceAmount: "asc" }],
    include: { currency: { select: { symbol: true } } },
  });
  res.set("Cache-Control", "public, max-age=60");
  res.json({ locale, plans: plans.map((p) => planJson(p, locale)) });
});
