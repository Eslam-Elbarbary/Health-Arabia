"use client";

import { useEffect, useRef, useState } from "react";
import { PlanOptionList } from "./PlanOptionList";
import type { SubscriptionOverview } from "./plan-format";
import styles from "./plans.module.css";

// A hospital asks to change its plan. A change to the free plan applies at once (if its open jobs fit the limit);
// a paid plan is requested and activated by the platform team after payment is confirmed.
export function ChangePlanDialog({ onClose, onChanged }: { onClose: () => void; onChanged?: (message: string) => void }) {
  const [overview, setOverview] = useState<SubscriptionOverview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    opener.current = document.activeElement;
    let live = true;
    fetch("/api/facility/subscription", { credentials: "include" })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.message || "Unable to load plans.");
        return json as SubscriptionOverview;
      })
      .then((json) => {
        if (!live) return;
        setOverview(json);
        const first = json.plans.find((p) => p.slug !== json.current?.plan.slug);
        setSelected(first?.slug ?? "");
      })
      .catch((err: Error) => live && setLoadError(err.message));
    return () => {
      live = false;
      if (opener.current instanceof HTMLElement) opener.current.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  useEffect(() => {
    if (overview) dialogRef.current?.querySelector<HTMLInputElement>("input:checked, input:not(:disabled)")?.focus();
  }, [overview]);

  const plan = overview?.plans.find((p) => p.slug === selected) ?? null;
  const openJobs = overview?.usage.openJobs ?? 0;
  const tooManyJobs = !!plan && plan.isFree && plan.maxActiveJobs !== null && openJobs > plan.maxActiveJobs;

  const submit = async () => {
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/facility/subscription/change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ planSlug: plan.slug }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.message || "Unable to change the plan.");
        setBusy(false);
        return;
      }
      onChanged?.(json.message || "Your plan request was sent.");
      onClose();
    } catch {
      setError("A network error occurred. Please try again.");
      setBusy(false);
    }
  };

  return (
    <div className={styles.overlay} onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div ref={dialogRef} className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="change-plan-title">
        <h2 id="change-plan-title" className={styles.dialogTitle}>
          {overview && !overview.current ? "Choose a plan" : "Change your plan"}
        </h2>
        <p className={styles.dialogLead}>Hospitals and clinics work on the platform under a plan. Registration is always free for healthcare professionals.</p>

        {loadError ? <p className={styles.errorText}>{loadError}</p> : null}
        {!overview && !loadError ? <div className={styles.skeleton} aria-busy="true" /> : null}

        {overview ? (
          <>
            <PlanOptionList
              plans={overview.plans}
              value={selected}
              onChange={setSelected}
              name="change-plan"
              legend="Plans"
              disabledSlugs={overview.current ? [overview.current.plan.slug] : []}
            />
            {plan && !plan.isFree ? (
              <p className={styles.paidNote}>
                Paid plans are activated by the platform team once payment is confirmed. {overview.current ? "Your current plan stays active until then." : "You will be able to post jobs as soon as it is activated."}
              </p>
            ) : null}
            {plan && plan.isFree ? (
              <p className={tooManyJobs ? styles.errorText : styles.freeInfo}>
                {tooManyJobs
                  ? `You have ${openJobs} open jobs and the ${plan.name} plan allows ${plan.maxActiveJobs}. Close some jobs first to switch.`
                  : "Switching to a free plan takes effect immediately."}
              </p>
            ) : null}
            {overview.pending ? <p className={styles.paidNote}>You already have a request for the {overview.pending.plan.name} plan. Sending a new request replaces it.</p> : null}
          </>
        ) : null}

        {error ? <p className={styles.errorText} role="alert">{error}</p> : null}

        <div className={styles.dialogActions}>
          <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={styles.btn} onClick={submit} disabled={busy || !plan || tooManyJobs}>
            {busy ? "Working..." : plan && !plan.isFree ? "Request this plan" : "Switch plan"}
          </button>
        </div>
      </div>
    </div>
  );
}
