"use client";

import React from "react";
import type { FacilityCandidate } from "./FacilityData";
import s from "./facility.module.css";

export type Tone = "green" | "blue" | "amber" | "red" | "gray";

export function Badge({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={`${s.badge} ${s[`tone-${tone}`]}`}>{children}</span>;
}

export const JOB_STATUS: Record<string, { label: string; tone: Tone }> = {
  PUBLISHED: { label: "Live", tone: "green" },
  PENDING_REVIEW: { label: "In review", tone: "blue" },
  CHANGES_REQUESTED: { label: "Needs changes", tone: "amber" },
  REJECTED: { label: "Rejected", tone: "red" },
  CLOSED: { label: "Closed", tone: "gray" },
  DRAFT: { label: "Draft", tone: "gray" },
};

export function JobStatus({ status }: { status: string }) {
  const s0 = JOB_STATUS[status] ?? { label: status, tone: "gray" as Tone };
  return <Badge tone={s0.tone}>{s0.label}</Badge>;
}

/** Where a candidate is in the hiring flow, in plain words. */
// Built from the API-derived stage (Recruitment V2), never from raw statuses.
export function candidateStage(c: FacilityCandidate): { label: string; tone: Tone } {
  switch (c.stage) {
    case "COMPLETED":
      return c.outcome === "HIRED" ? { label: "Hired", tone: "green" } : { label: "Closed", tone: "gray" };
    case "OFFER":
      if (c.offerStatus === "ACCEPTED") return { label: "Offer accepted · Health Arabia records the hire", tone: "green" };
      if (c.offerStatus === "DECLINED") return { label: "Offer declined", tone: "red" };
      return { label: "Offer sent · waiting for candidate", tone: "amber" };
    case "DISCUSSION":
      if (!c.permissions.doctorIdentityVisible) return { label: "Waiting for Health Arabia", tone: "amber" };
      if (c.availableActions.includes("MAKE_OFFER")) return { label: c.offerStatus === "WITHDRAWN" ? "Offer withdrawn · ready for an offer" : "Ready for an offer", tone: "green" };
      return { label: "Profile shared", tone: "green" };
    default:
      return c.waitingFor === "HOSPITAL" ? { label: "New · your decision", tone: "blue" } : { label: "New", tone: "blue" };
  }
}

export function Empty({ title, text, action }: { title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className={s.empty}>
      <div className={s.emptyTitle}>{title}</div>
      {text && <p className={s.emptyText}>{text}</p>}
      {action}
    </div>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: Array<{ key: T; label: string; count?: number }>;
  value: T;
  onChange: (k: T) => void;
}) {
  return (
    <div className={s.tabs} role="tablist">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={value === t.key}
          className={`${s.tab} ${value === t.key ? s.tabActive : ""}`}
          onClick={() => onChange(t.key)}
        >
          {t.label}
          {t.count !== undefined && <span className={s.tabCount}>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—";

export function timeAgo(iso: string) {
  const h = Math.round((Date.now() - new Date(iso).getTime()) / 3600000);
  if (h < 1) return "Just now";
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "Yesterday" : d < 30 ? `${d} days ago` : fmtDate(iso);
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={s.skeleton} />
      ))}
    </>
  );
}
