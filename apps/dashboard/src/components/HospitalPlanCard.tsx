import { tr } from "../i18n";
import { useState } from "react";
import { cancelSubscription, rejectSubscription } from "../api";
import type { AccountDetail, AccountSubscription } from "../types";
import { ActivateDialog, AssignDialog, ReasonDialog } from "./PlanDialogs";
import { priceText } from "../pages/PlansPage";
import { Button, Card, StatusPill, Timeline } from "./ui";
import { Fields } from "./ListSearch";
import { statusInfo } from "../status";

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—");

type Dialog = "assign" | "activate" | "decline" | "cancel" | null;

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
    <Card title={tr("Plan")} actions={<StatusPill label={active ? active.plan.name : tr("No active plan")} tone={active ? "success" : "neutral"} />}>
      {active ? (
        <Fields rows={[
          [tr("Current plan"), active.plan.name],
          [tr("Price"), priceText(active.price.amount, active.price.currency, active.price.period)],
          [tr("Open jobs allowed"), active.plan.maxActiveJobs === null ? "Unlimited" : String(active.plan.maxActiveJobs)],
          [tr("Active since"), `${fmt(active.activatedAt)}${active.endsAt ? ` · ends ${fmt(active.endsAt)}` : ""}`],
          active.paymentReference ? ["Payment reference", active.paymentReference] : null,
        ]} />
      ) : (
        <p className="uiMuted">{tr("This hospital has no active plan, so it cannot post jobs until one is activated or assigned.")}</p>
      )}

      {pending && (
        <div className="plPendingBox" role="status">
          <div>
            <strong>{tr("Pending request:")} {pending.plan.name}</strong>
            <div className="hcSub">{priceText(pending.price.amount, pending.price.currency, pending.price.period)} {tr("· requested")} {fmt(pending.requestedAt)}</div>
          </div>
          <div className="plRowActions">
            <Button variant="primary" compact onClick={() => setDialog("activate")}>{tr("Activate")}</Button>
            <Button compact onClick={() => setDialog("decline")}>{tr("Decline")}</Button>
          </div>
        </div>
      )}

      <div className="plRowActions" style={{ marginTop: 16 }}>
        <Button onClick={() => setDialog("assign")}>{tr("Change / assign plan")}</Button>
        {active && <Button variant="danger" onClick={() => setDialog("cancel")}>{tr("Cancel plan")}</Button>}
      </div>

      {history.length > 0 && (
        <div className="appBlock">
          <h3 className="appSubheading">{tr("Earlier plans and requests")}</h3>
          <Timeline
            items={history.map((s) => ({
              id: s.id,
              title: `${s.plan.name} · ${priceText(s.price.amount, s.price.currency, s.price.period)} · ${statusInfo(s.status, "subscription").label}`,
              time: fmt(s.requestedAt),
              meta: s.note || undefined,
              tone: statusInfo(s.status, "subscription").tone,
            }))}
          />
        </div>
      )}

      {dialog === "assign" && <AssignDialog facilityId={account.facility.id} hospital={hospital} currentPlanSlug={active?.plan.slug} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === "activate" && pending && (
        <ActivateDialog subscriptionId={pending.id} hospital={hospital} planName={pending.plan.name} amount={pending.price.amount} currency={pending.price.currency} period={pending.price.period} onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog === "decline" && pending && (
        <ReasonDialog title={tr("Decline {plan} for {hospital}?", { plan: pending.plan.name, hospital })} label={tr("Reason (shown in the history)")} confirmLabel={tr("Decline request")} onClose={() => setDialog(null)} onSubmit={async (reason) => { await rejectSubscription(pending.id, reason); done("Request declined."); }} />
      )}
      {dialog === "cancel" && active && (
        <ReasonDialog title={tr("Cancel the {plan} plan?", { plan: active.plan.name })} label={tr("Reason (shown in the history)")} confirmLabel={tr("Cancel plan")} onClose={() => setDialog(null)} onSubmit={async (reason) => { await cancelSubscription(active.id, reason); done("Plan cancelled. The hospital cannot post new jobs until it has an active plan."); }} />
      )}
    </Card>
  );
}
