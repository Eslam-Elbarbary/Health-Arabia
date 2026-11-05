"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Crown1 } from "iconsax-react";
import { ChangePlanDialog } from "./ChangePlanDialog";
import { jobLimitText, periodLabel, priceText, type SubscriptionOverview } from "./plan-format";
import styles from "./plans.module.css";

// "Your plan" panel on the facility dashboard: current plan, open-job usage, pending request and plan changes.
export function FacilityPlanPanel() {
  const [data, setData] = useState<SubscriptionOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [filled, setFilled] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/facility/subscription", { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || "Unable to load your plan.");
      setData(json as SubscriptionOverview);
      setError(null);
    } catch (err: any) {
      setError(err.message || "Unable to load your plan.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // animate the usage meter after the first paint
  useEffect(() => {
    if (!data) return;
    const id = requestAnimationFrame(() => setFilled(true));
    return () => cancelAnimationFrame(id);
  }, [data]);

  const withdraw = async () => {
    setWithdrawing(true);
    try {
      const res = await fetch("/api/facility/subscription/pending", { method: "DELETE", credentials: "include" });
      if (res.ok) {
        setNotice("Your plan request was withdrawn.");
        await load();
      } else {
        const json = await res.json().catch(() => ({}));
        setError(json.message || "Unable to withdraw the request.");
      }
    } finally {
      setWithdrawing(false);
    }
  };

  if (error && !data) {
    return (
      <section className={styles.panel} aria-label="Your plan">
        <h2 className={styles.panelTitle}>
          <Crown1 size={22} color="currentColor" variant="Bold" /> Your plan
        </h2>
        <p className={styles.errorText} role="alert">{error}</p>
        <div className={styles.panelActions}>
          <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={load}>
            Try again
          </button>
        </div>
      </section>
    );
  }

  if (!data) {
    return (
      <section className={styles.panel} aria-label="Your plan" aria-busy="true">
        <div className={styles.skeleton} />
      </section>
    );
  }

  const { current, pending, lastEnded, usage } = data;
  const limit = usage.limit;
  const ratio = limit ? Math.min(1, usage.openJobs / limit) : 0;
  const full = limit !== null && usage.openJobs >= limit;

  return (
    <section className={styles.panel} aria-label="Your plan" data-reveal>
      <div className={styles.panelHead}>
        <h2 className={styles.panelTitle}>
          <Crown1 size={22} color="currentColor" variant="Bold" /> Your plan
        </h2>
        {current ? (
          <span className={`${styles.badge} ${styles.badgeActive}`}>Active</span>
        ) : pending ? (
          <span className={`${styles.badge} ${styles.badgePending}`}>Waiting for activation</span>
        ) : (
          <span className={`${styles.badge} ${styles.badgeNone}`}>No active plan</span>
        )}
      </div>

      {notice ? <p className={styles.notice} role="status">{notice}</p> : null}

      {current ? (
        <div className={styles.panelBody}>
          <div>
            <div className={styles.planLine}>
              <span className={styles.planNameBig}>{current.plan.name}</span>
              <span className={styles.planPrice}>
                {current.price.amount === 0 ? "Free" : `${priceText({ ...current.plan.price, ...current.price, symbol: null })} / ${periodLabel(current.price.period)}`}
              </span>
            </div>
            <p className={styles.usageHint} style={{ marginTop: 6 }}>
              {jobLimitText(current.plan.maxActiveJobs)}
              {current.endsAt ? ` · renews or ends ${new Date(current.endsAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}` : ""}
            </p>
          </div>
          <div>
            <div className={styles.usageLabel}>
              <span>Open jobs</span>
              <strong>{limit === null ? `${usage.openJobs} · unlimited` : `${usage.openJobs} of ${limit}`}</strong>
            </div>
            {limit !== null ? (
              <div className={styles.meter} role="progressbar" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(usage.openJobs, limit)} aria-label="Open jobs used">
                <div className={`${styles.meterFill} ${full ? styles.meterFull : ""}`} style={{ width: "100%", transform: `scaleX(${filled ? ratio : 0})` }} />
              </div>
            ) : null}
            <p className={styles.usageHint}>
              {full ? "You reached the limit of your plan. Close a job or upgrade to post more." : "Jobs waiting for review, sent back for changes or published count as open."}
            </p>
          </div>
        </div>
      ) : (
        <div className={`${styles.banner} ${styles.bannerDanger}`} role="alert">
          <p className={styles.bannerText}>
            <strong>Your hospital does not have an active plan, so you cannot post jobs.</strong>
            {lastEnded
              ? `Your ${lastEnded.plan.name} plan was ${lastEnded.status === "REJECTED" ? "declined" : lastEnded.status === "EXPIRED" ? "ended (expired)" : "cancelled"}${lastEnded.note ? `: ${lastEnded.note}` : "."}`
              : "Choose a plan to start posting jobs."}
          </p>
        </div>
      )}

      {pending ? (
        <div className={`${styles.banner} ${styles.bannerWarn}`}>
          <p className={styles.bannerText}>
            <strong>
              Request for the {pending.plan.name} plan ({pending.price.amount === 0 ? "Free" : `${priceText({ ...pending.plan.price, ...pending.price, symbol: null })} / ${periodLabel(pending.price.period)}`})
            </strong>
            The platform team will contact you to confirm payment and activate the plan.
            {current ? " Your current plan stays active until then." : ""}
          </p>
          <button type="button" className={`${styles.btn} ${styles.btnDanger}`} onClick={withdraw} disabled={withdrawing}>
            {withdrawing ? "Withdrawing..." : "Withdraw request"}
          </button>
        </div>
      ) : null}

      <div className={styles.panelActions}>
        <button type="button" className={styles.btn} onClick={() => setDialogOpen(true)}>
          {current ? "Change plan" : "Choose a plan"}
        </button>
        <Link href="/plans" className={`${styles.btn} ${styles.btnGhost}`} style={{ textDecoration: "none" }}>
          Compare plans
        </Link>
      </div>

      {dialogOpen ? (
        <ChangePlanDialog
          onClose={() => setDialogOpen(false)}
          onChanged={(message) => {
            setNotice(message);
            setFilled(false);
            load();
          }}
        />
      ) : null}
    </section>
  );
}
