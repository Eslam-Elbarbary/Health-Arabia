import type { PublicPlan } from "@/lib/public-content";

type Price = PublicPlan["price"];

export const periodLabel = (period: Price["period"]) => (period === "YEARLY" ? "year" : "month");

/** "SAR 990" (the currency code, so the price is never ambiguous). */
export const priceText = (price: Price) => `${price.currency} ${price.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

export const jobLimitText = (max: number | null) =>
  max === null ? "Unlimited open jobs" : max === 1 ? "1 open job at a time" : `Up to ${max} open jobs`;

export type SubscriptionInfo = {
  id: string;
  status: "PENDING_ACTIVATION" | "ACTIVE" | "EXPIRED" | "CANCELLED" | "REJECTED";
  plan: PublicPlan;
  price: { amount: number; currency: string; period: "MONTHLY" | "YEARLY" };
  requestedAt: string;
  activatedAt: string | null;
  startsAt: string | null;
  endsAt: string | null;
  note: string | null;
};

export type SubscriptionOverview = {
  current: SubscriptionInfo | null;
  pending: SubscriptionInfo | null;
  lastEnded: SubscriptionInfo | null;
  usage: { openJobs: number; limit: number | null };
  plans: PublicPlan[];
};
