import { useState } from "react";
import { cancelSubscription } from "../api";
import type { AccountDetail, AccountSubscription } from "../types";
import { ActivateDialog, AssignDialog, ReasonDialog } from "./PlanDialogs";
import { priceText } from "../pages/PlansPage";

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—");
const STATUS_LABEL: Record<string, string> = { PENDING_ACTIVATION: "Pending", ACTIVE: "Active", EXPIRED: "Expired", CANCELLED: "Cancelled", REJECTED: "Declined" };
const STATUS_CLASS: Record<string, string> = { PENDING_ACTIVATION: "statusPill-pending", ACTIVE: "statusPill-approved", EXPIRED: "statusPill-draft", CANCELLED: "statusPill-draft", REJECTED: "statusPill-rejected" };

type Dialog = "assign" | "activate" | "cancel" | null;

/** Plan card on a hospital's registration page: current plan, any pending request, history, and the Admin actions. */
export function HospitalPlanCard({ account, onChanged, onNotify }: { account: AccountDetail; onChanged: () => void; onNotify?: (message: string) => void }) {
  const [dialog, setDialog] = useState<Dialog>(null);
  if (!account.facility) return null;
  const subs: AccountSubscription[] = account.subscriptions ?? [];
  const active = subs.find((s) => s.status === "ACTIVE") ?? null;
  const pending = subs.find((s) => s.status === "PENDING_ACTIVATION") ?? null;
  const history = subs.filter((s) => s !== active && s !== pending);
  const hospital = account.facility.name;
  const done = (message: string) => {
    setDialog(null);
    onNotify?.(message);
    onChanged();
  };

  return (
    <div className="contentCard">
      <div className="cardHeader">
        <h2 className="cardTitle">Plan</h2>
        <span className="cardPill">{active ? active.plan.name : "No active plan"}</span>
      </div>

      {active ? (
        <div className="profileInfoGrid">
          <div className="profileField">
            <span className="fieldLabel">Current plan</span>
            <span className="fieldValue highlightValue">{active.plan.name}</span>
          </div>
          <div className="profileField">
            <span className="fieldLabel">Price</span>
            <span className="fieldValue">{priceText(active.price.amount, active.price.currency, active.price.period)}</span>
          </div>
          <div className="profileField">
            <span className="fieldLabel">Open jobs allowed</span>
            <span className="fieldValue">{active.plan.maxActiveJobs === null ? "Unlimited" : active.plan.maxActiveJobs}</span>
          </div>
          <div className="profileField">
            <span className="fieldLabel">Active since</span>
            <span className="fieldValue">{fmt(active.activatedAt)}{active.endsAt ? ` · ends ${fmt(active.endsAt)}` : ""}</span>
          </div>
          {active.paymentReference && (
            <div className="profileField">
              <span className="fieldLabel">Payment reference</span>
              <span className="fieldValue">{active.paymentReference}</span>
            </div>
          )}
        </div>
      ) : (
        <p className="fieldDescription">This hospital has no active plan, so it cannot post jobs until one is activated or assigned.</p>
      )}

      {pending && (
        <div className="plPendingBox" role="status">
          <div>
            <strong>Pending request: {pending.plan.name}</strong>
            <div className="hcSub">{priceText(pending.price.amount, pending.price.currency, pending.price.period)} · requested {fmt(pending.requestedAt)}</div>
          </div>
          <button type="button" className="confirmApproveBtn btnCompact" onClick={() => setDialog("activate")}>Activate</button>
        </div>
      )}

      <div className="plRowActions" style={{ marginTop: 16 }}>
        <button type="button" className="btnApproveAction" onClick={() => setDialog("assign")}>Change / assign plan</button>
        {active && (
          <button type="button" className="btnRejectAction" onClick={() => setDialog("cancel")}>Cancel plan</button>
        )}
      </div>

      {history.length > 0 && (
        <div className="plHistory">
          <h3 className="plHistoryTitle">Earlier plans and requests</h3>
          <ul>
            {history.map((s) => (
              <li key={s.id}>
                <span className={`statusPill ${STATUS_CLASS[s.status]}`}>{STATUS_LABEL[s.status]}</span>
                <span>{s.plan.name} · {priceText(s.price.amount, s.price.currency, s.price.period)}</span>
                <span className="hcSub">{fmt(s.requestedAt)}{s.note ? ` · ${s.note}` : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {dialog === "assign" && <AssignDialog facilityId={account.facility.id} hospital={hospital} currentPlanSlug={active?.plan.slug} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === "activate" && pending && (
        <ActivateDialog subscriptionId={pending.id} hospital={hospital} planName={pending.plan.name} amount={pending.price.amount} currency={pending.price.currency} period={pending.price.period} onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog === "cancel" && active && (
        <ReasonDialog title={`Cancel the ${active.plan.name} plan?`} label="Reason (shown in the history)" confirmLabel="Cancel plan" onClose={() => setDialog(null)} onSubmit={async (reason) => { await cancelSubscription(active.id, reason); done("Plan cancelled. The hospital cannot post new jobs until it has an active plan."); }} />
      )}
    </div>
  );
}
