import { tr } from "../i18n";
import { useState, type ReactNode } from "react";
import type { FieldComparison, ProfileChangeRequestStatus } from "../types";
import { resolveApiUrl } from "../api";
import { Button, Card, ConfirmDialog, DetailLayout, PageHeader, StatusPill, Timeline, type TimelineItem } from "./ui";
import { MetaList } from "./ListSearch";
import { formatDateTime } from "../lib/format";

type Comparison = FieldComparison & { currentFileName?: string | null; proposedFileName?: string | null };

function Value({ c, side }: { c: Comparison; side: "current" | "proposed" }) {
  const url = side === "current" ? c.currentImageUrl : c.proposedImageUrl;
  const removed = side === "proposed" && !url && c.currentImageUrl ? "Removed" : "None on file";
  if (c.type === "image") {
    return url ? <img src={resolveApiUrl(url) ?? undefined} alt={side === "current" ? tr("Current") : tr("Proposed")} className="p4aThumb" /> : <span className="uiMuted">{removed}</span>;
  }
  if (c.type === "file") {
    const name = side === "current" ? c.currentFileName : c.proposedFileName;
    return url ? <a className="appLink" href={resolveApiUrl(url) ?? undefined} target="_blank" rel="noreferrer">{name || tr("Open file")}</a> : <span className="uiMuted">{removed}</span>;
  }
  if (c.type === "boolean") {
    const v = side === "current" ? c.currentValue : c.proposedValue;
    return <span>{v ? tr("Yes") : tr("No")}</span>;
  }
  const text = side === "current" ? c.currentDisplay : c.proposedDisplay;
  return <span className={side === "proposed" && c.hasChanged ? "p4aDiffNew" : undefined}>{text || "—"}</span>;
}

/** Field-by-field table: current live value vs. proposed value. Unchanged rows are hidden until the toggle is used. */
export function DiffTable({ comparisons }: { comparisons: Comparison[] }) {
  const changed = comparisons.filter((c) => c.hasChanged).length;
  const [showAll, setShowAll] = useState(changed === 0);
  const rows = showAll ? comparisons : comparisons.filter((c) => c.hasChanged);
  return (
    <Card
      title={tr("Profile fields")}
      subtitle={tr("{n} of {total} fields changed. Changed rows are highlighted.", { n: changed, total: comparisons.length })}
      actions={comparisons.length > changed ? <button type="button" className="appsLinkButton" onClick={() => setShowAll((v) => !v)}>{showAll ? tr("Show changed only") : tr("Show all fields")}</button> : undefined}
      flush
    >
      <div className="p4aDiffWrap">
        <table className="p4aDiff">
          <thead><tr><th>{tr("Field")}</th><th>{tr("Current (live)")}</th><th>{tr("Proposed")}</th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.key} className={c.hasChanged ? "p4aChanged" : undefined}>
                <td>{c.label}</td>
                <td className="p4aDiffOld"><Value c={c} side="current" /></td>
                <td><Value c={c} side="proposed" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Two-column "current vs proposed" card for a list (countries, licenses...). Unchanged lists start collapsed. */
export function ListDiff<T>({ title, diff, render }: { title: string; diff: { hasChanged: boolean; current: T[]; proposed: T[] }; render: (item: T) => ReactNode }) {
  const [open, setOpen] = useState(diff.hasChanged);
  return (
    <Card
      title={title}
      actions={<>
        {!diff.hasChanged && <button type="button" className="appsLinkButton" onClick={() => setOpen((v) => !v)}>{open ? tr("Hide") : tr("Show values")}</button>}
        <StatusPill label={diff.hasChanged ? tr("Changed") : tr("No change")} tone={diff.hasChanged ? "warning" : "neutral"} />
      </>}
      className={open ? undefined : "p4aCollapsed"}
    >
      {open && (
        <div className="p4aListDiff">
        {(["current", "proposed"] as const).map((side) => (
          <div key={side}>
            <h3 className="appSubheading">{side === "current" ? tr("Current (live)") : tr("Proposed")} ({diff[side].length})</h3>
            {diff[side].length ? (
              <ul className={`p4aListItems ${side === "proposed" && diff.hasChanged ? "p4aListNew" : ""}`}>
                {diff[side].map((item, i) => <li key={i}>{render(item)}</li>)}
              </ul>
            ) : <p className="uiMuted">{tr("None")}</p>}
          </div>
        ))}
        </div>
      )}
    </Card>
  );
}

/** Shared page frame for doctor and hospital profile change requests. */
export function ChangeRequestPage({
  backLabel, backTo, title, subtitle, status, createdAt, reviewedAt, reviewerName, rejectionReason, details, children, onApprove, onReject, approveText,
}: {
  backLabel: string; backTo: string; title: string; subtitle: ReactNode; status: ProfileChangeRequestStatus; createdAt: string; reviewedAt: string | null;
  reviewerName?: string | null; rejectionReason: string | null; details: Array<[ReactNode, ReactNode] | null>; children: ReactNode;
  onApprove: () => Promise<void>; onReject: (reason: string) => Promise<void>; approveText: ReactNode;
}) {
  const [dialog, setDialog] = useState<"approve" | "reject" | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const confirm = async () => {
    if (dialog === "reject" && reason.trim().length < 3) { setErr("Please give a reason of at least 3 characters."); return; }
    setBusy(true);
    setErr(null);
    try {
      if (dialog === "approve") await onApprove(); else await onReject(reason.trim());
      setDialog(null);
    } catch (e: any) {
      setErr(e.message || tr("The action failed. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const timeline: TimelineItem[] = [{ id: "sent", title: tr("Changes sent for review"), time: formatDateTime(createdAt), tone: "info" }];
  if (reviewedAt) {
    timeline.push({
      id: "reviewed",
      title: status === "APPROVED" ? tr("Changes approved and made live") : status === "REJECTED" ? tr("Changes rejected") : tr("Request closed"),
      time: formatDateTime(reviewedAt),
      meta: [reviewerName ? tr("by {name}", { name: reviewerName }) : null, rejectionReason ? tr("Reason: {reason}", { reason: rejectionReason }) : null].filter(Boolean).join(" · "),
      tone: status === "APPROVED" ? "success" : status === "REJECTED" ? "danger" : "neutral",
    });
  }

  const side = (
    <>
      <Card title={tr("Actions")}>
        <div className="p4aSideActions">
          {status === "PENDING" ? (
            <>
              <p className="appActionText">{tr("The live profile does not change until you approve. Rejecting keeps the live profile as it is.")}</p>
              <Button variant="primary" onClick={() => { setErr(null); setDialog("approve"); }}>{tr("Approve changes")}</Button>
              <Button variant="danger" onClick={() => { setErr(null); setReason(""); setDialog("reject"); }}>{tr("Reject changes")}</Button>
            </>
          ) : status === "APPROVED" ? (
            <p className="appActionText">{tr("Approved")}{reviewerName ? ` by ${reviewerName}` : ""}{reviewedAt ? ` on ${formatDateTime(reviewedAt)}` : ""}{tr(". The changes are live.")}</p>
          ) : status === "REJECTED" ? (
            <>
              <p className="appActionText">{tr("Rejected")}{reviewerName ? ` by ${reviewerName}` : ""}{reviewedAt ? ` on ${formatDateTime(reviewedAt)}` : ""}{tr(". The live profile did not change.")}</p>
              {rejectionReason && <div><h3 className="appSubheading">{tr("Reason")}</h3><p className="appNote">{rejectionReason}</p></div>}
            </>
          ) : (
            <p className="appActionText">{tr("This request was cancelled. Nothing to do.")}</p>
          )}
        </div>
      </Card>
      <Card title={tr("Request")}><MetaList rows={details} /></Card>
      <Card title={tr("History")}><Timeline items={timeline} /></Card>
    </>
  );

  return (
    <div className="appsPage">
      <PageHeader back={{ label: backLabel, to: backTo }} title={title} meta={<StatusPill value={status} kind="profileChange" />} subtitle={subtitle} />
      <DetailLayout main={children} side={side} />
      {dialog && (
        <ConfirmDialog
          title={dialog === "approve" ? tr("Approve these changes?") : tr("Reject these changes?")}
          message={dialog === "approve" ? approveText : tr("The live profile stays as it is. The reason is saved in the history.")}
          confirmLabel={dialog === "approve" ? tr("Approve and make live") : tr("Reject changes")}
          danger={dialog === "reject"}
          busy={busy}
          error={err}
          reasonLabel={dialog === "reject" ? tr("Reason for rejection") : undefined}
          reasonRequired={dialog === "reject"}
          reason={reason}
          onReason={dialog === "reject" ? setReason : undefined}
          onConfirm={confirm}
          onCancel={() => setDialog(null)}
        />
      )}
    </div>
  );
}
