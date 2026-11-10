import { tr } from "../i18n";
import { useEffect, useState } from "react";
import { activateSubscription, assignPlan, getPlans } from "../api";
import type { PlanRow } from "../types";
import { HcDialog } from "./HcDialog";
import { priceText } from "../pages/PlansPage";

const today = () => new Date().toISOString().slice(0, 10);

// Shared by the Plan requests queue and the hospital's Plan card

export function ReasonDialog({ title, label, confirmLabel, onClose, onSubmit }: { title: string; label: string; confirmLabel: string; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) return setError(tr("Enter a reason of at least 3 characters."));
    setBusy(true);
    setError(null);
    try {
      await onSubmit(reason.trim());
    } catch (err: any) {
      setError(err.message || tr("Something went wrong."));
      setBusy(false);
    }
  };
  return (
    <HcDialog title={title} onClose={onClose} labelledBy="pl-reason-title">
      <form onSubmit={submit}>
        {error && <div className="modalErrorMessage" role="alert">{error}</div>}
        <div className="formGroup">
          <label className="formLabel" htmlFor="pl-reason">{label}</label>
          <textarea id="pl-reason" className="formInput formTextarea" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} data-autofocus />
        </div>
        <div className="hcDialogActions">
          <button type="button" className="secondaryButton" onClick={onClose} disabled={busy}>{tr("Cancel")}</button>
          <button type="submit" className="confirmRejectBtn" disabled={busy}>{busy ? tr("Working…") : confirmLabel}</button>
        </div>
      </form>
    </HcDialog>
  );
}

function DateFields({ start, setStart, end, setEnd }: { start: string; setStart: (v: string) => void; end: string; setEnd: (v: string) => void }) {
  return (
    <div className="plGrid2">
      <div className="formGroup">
        <label className="formLabel" htmlFor="pl-start">{tr("Starts on")}</label>
        <input id="pl-start" type="date" className="formInput" value={start} onChange={(e) => setStart(e.target.value)} />
      </div>
      <div className="formGroup">
        <label className="formLabel" htmlFor="pl-end">{tr("Ends on (optional)")}</label>
        <input id="pl-end" type="date" className="formInput" value={end} onChange={(e) => setEnd(e.target.value)} />
      </div>
    </div>
  );
}

const asIso = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined);

/** Confirms payment and activates a pending request. A payment reference is required for a paid plan. */
export function ActivateDialog({ subscriptionId, hospital, planName, amount, currency, period, onClose, onDone }: { subscriptionId: string; hospital: string; planName: string; amount: number; currency: string; period: "MONTHLY" | "YEARLY"; onClose: () => void; onDone: (message: string) => void }) {
  const [reference, setReference] = useState("");
  const [start, setStart] = useState(today());
  const [end, setEnd] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const paid = amount > 0;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (paid && !reference.trim()) return setError(tr("Enter the payment reference (for example the transfer or invoice number)."));
    setBusy(true);
    setError(null);
    try {
      await activateSubscription(subscriptionId, { paymentReference: reference.trim() || undefined, startsAt: asIso(start), endsAt: asIso(end), note: note.trim() || undefined });
      onDone(tr("{plan} activated for {hospital}.", { plan: planName, hospital }));
    } catch (err: any) {
      setError(err.message || tr("Could not activate the plan."));
      setBusy(false);
    }
  };
  return (
    <HcDialog title={tr("Activate {plan}", { plan: planName })} onClose={onClose} labelledBy="pl-activate-title">
      <form onSubmit={submit}>
        <p className="hcMuted">
          {hospital} · {priceText(amount, currency, period)}. {paid ? tr("Activate once payment is confirmed.") : tr("This plan is free.")} {tr("The hospital can post jobs as soon as it is active.")}
        </p>
        {error && <div className="modalErrorMessage" role="alert">{error}</div>}
        <div className="formGroup">
          <label className="formLabel" htmlFor="pl-ref">{tr("Payment reference")} {paid ? "*" : tr("(optional)")}</label>
          <input id="pl-ref" className="formInput" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} data-autofocus />
        </div>
        <DateFields start={start} setStart={setStart} end={end} setEnd={setEnd} />
        <div className="formGroup">
          <label className="formLabel" htmlFor="pl-note">{tr("Note (optional)")}</label>
          <textarea id="pl-note" className="formInput formTextarea" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="hcDialogActions">
          <button type="button" className="secondaryButton" onClick={onClose} disabled={busy}>{tr("Cancel")}</button>
          <button type="submit" className="confirmApproveBtn" disabled={busy}>{busy ? tr("Activating…") : tr("Activate plan")}</button>
        </div>
      </form>
    </HcDialog>
  );
}

/** Puts a hospital on a plan directly (replaces its current plan). */
export function AssignDialog({ facilityId, hospital, currentPlanSlug, onClose, onDone }: { facilityId: string; hospital: string; currentPlanSlug?: string; onClose: () => void; onDone: (message: string) => void }) {
  const [plans, setPlans] = useState<PlanRow[] | null>(null);
  const [planId, setPlanId] = useState("");
  const [reference, setReference] = useState("");
  const [start, setStart] = useState(today());
  const [end, setEnd] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getPlans()
      .then((r) => {
        const active = r.data.filter((p) => p.isActive);
        setPlans(active);
        setPlanId((active.find((p) => p.slug !== currentPlanSlug) ?? active[0])?.id ?? "");
      })
      .catch((e) => setError(e.message || tr("Could not load the plans.")));
  }, [currentPlanSlug]);

  const plan = plans?.find((p) => p.id === planId);
  const paid = (plan?.priceAmount ?? 0) > 0;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plan) return setError(tr("Choose a plan."));
    if (paid && !reference.trim()) return setError(tr("Enter the payment reference (for example the transfer or invoice number)."));
    setBusy(true);
    setError(null);
    try {
      await assignPlan({ facilityId, planId, paymentReference: reference.trim() || undefined, startsAt: asIso(start), endsAt: asIso(end), note: note.trim() || undefined });
      onDone(tr("{plan} assigned to {hospital}.", { plan: plan.nameEn, hospital }));
    } catch (err: any) {
      setError(err.message || tr("Could not assign the plan."));
      setBusy(false);
    }
  };
  return (
    <HcDialog title={tr("Change or assign plan")} onClose={onClose} labelledBy="pl-assign-title">
      <form onSubmit={submit}>
        <p className="hcMuted">{hospital}{tr(". The chosen plan starts at once and replaces the current one. Any pending request from the hospital is closed.")}</p>
        {error && <div className="modalErrorMessage" role="alert">{error}</div>}
        {!plans && !error ? (
          <p className="hcMuted">{tr("Loading plans…")}</p>
        ) : (
          <>
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-assign-plan">{tr("Plan")}</label>
              <select id="pl-assign-plan" className="filterSelect plFull" value={planId} onChange={(e) => setPlanId(e.target.value)} data-autofocus>
                {(plans ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nameEn} · {priceText(p.priceAmount, p.currencyCode, p.billingPeriod)}
                    {p.slug === currentPlanSlug ? tr(" (current)") : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-assign-ref">{tr("Payment reference")} {paid ? "*" : tr("(optional)")}</label>
              <input id="pl-assign-ref" className="formInput" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} />
            </div>
            <DateFields start={start} setStart={setStart} end={end} setEnd={setEnd} />
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-assign-note">{tr("Note (optional)")}</label>
              <textarea id="pl-assign-note" className="formInput formTextarea" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </>
        )}
        <div className="hcDialogActions">
          <button type="button" className="secondaryButton" onClick={onClose} disabled={busy}>{tr("Cancel")}</button>
          <button type="submit" className="confirmApproveBtn" disabled={busy || !plan}>{busy ? tr("Saving…") : tr("Assign plan")}</button>
        </div>
      </form>
    </HcDialog>
  );
}
