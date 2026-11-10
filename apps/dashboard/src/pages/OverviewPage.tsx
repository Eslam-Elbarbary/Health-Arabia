import { tr } from "../i18n";
import { useEffect, useState } from "react";
import type { AdminOverview, CandidateStatus, OverviewTrends } from "../types";
import { CANDIDATE_STATUS_LABEL } from "../components/JobCandidatesTab";
import { getAdminOverview } from "../api";
import { useRouter } from "../router";
import { ErrorState, LoadingState, PageHeader } from "../components/ui";
import { formatDate } from "../lib/format";

const RANGES = [7, 30, 90] as const;

interface ActionTile {
  label: string;
  value: number;
  hint: string;
  to: string;
}

// ---------------------------------------------------------------- small chart pieces (real data only)
function DailyBars({ days }: { days: OverviewTrends["applicationsPerDay"] }) {
  const max = Math.max(1, ...days.map((d) => d.count));
  const W = 600, H = 150, gap = days.length > 45 ? 1 : 3;
  const barW = (W - gap * (days.length - 1)) / days.length;
  return (
    <>
      <svg className="ovBars" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Applications received per day, from ${formatDate(days[0]?.date)} to ${formatDate(days[days.length - 1]?.date)}`}>
        {[0.5, 1].map((f) => <line key={f} x1="0" x2={W} y1={H - (H - 8) * f} y2={H - (H - 8) * f} stroke="#e2e8f0" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
        {days.map((d, i) => {
          const h = d.count === 0 ? 0 : Math.max(3, ((H - 8) * d.count) / max);
          return (
            <rect key={d.date} x={i * (barW + gap)} y={H - h} width={barW} height={h} rx="2" fill="#0d9488">
              <title>{`${formatDate(d.date)}: ${d.count} application${d.count === 1 ? "" : "s"}`}</title>
            </rect>
          );
        })}
      </svg>
      <div className="ovAxis"><span>{formatDate(days[0]?.date)}</span><span>{tr("Busiest day:")} {max}</span><span>{formatDate(days[days.length - 1]?.date)}</span></div>
    </>
  );
}

function BarList({ rows, total, onRow }: { rows: Array<{ key: string; label: string; value: number }>; total?: number; onRow?: (key: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="ovList">
      {rows.map((r) => {
        const inner = (
          <>
            <span className="ovListLabel">{r.label}</span>
            <span className="ovListValue">{r.value}{total ? ` · ${Math.round((r.value / total) * 100)}%` : ""}</span>
            <span className="ovTrack"><span className="ovFill" style={{ width: `${(r.value / max) * 100}%` }} /></span>
          </>
        );
        return (
          <li key={r.key}>
            {onRow ? <button type="button" className="ovListRow" onClick={() => onRow(r.key)}>{inner}</button> : <div className="ovListRow">{inner}</div>}
          </li>
        );
      })}
    </ul>
  );
}

const HIRE_LABELS: Record<string, string> = { SUBMITTED: "Submitted", IN_COORDINATION: "In coordination", COMPLETED: "Completed", CANCELLED: "Cancelled" };

export function OverviewPage() {
  const { navigate } = useRouter();
  const [days, setDays] = useState<number>(30);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = (range: number) => {
    setLoading(true);
    setError(null);
    getAdminOverview(range)
      .then((o) => setOverview(o))
      .catch((e) => setError(e.message || tr("Failed to load the overview.")))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(days); }, [days]);

  if (error && !overview) {
    return (
      <div className="appsPage p4bPage">
        <PageHeader title={tr("Platform overview")} />
        <ErrorState message={error} onRetry={() => load(days)} />
      </div>
    );
  }
  if (!overview) {
    return (
      <div className="appsPage p4bPage">
        <LoadingState text={tr("Loading the platform overview...")} />
      </div>
    );
  }

  const o = overview;
  const t = o.trends;
  const needs: ActionTile[] = [
    { label: tr("Healthcare registrations to review"), value: o.accounts.pendingDoctors, hint: tr("Professional profiles and private documents"), to: "/healthcare-registrations?status=PENDING_REVIEW" },
    { label: tr("Facility registrations to review"), value: o.accounts.pendingFacilities, hint: tr("Hospitals and clinics"), to: "/accounts?status=PENDING_REVIEW" },
    { label: tr("Jobs to approve"), value: o.jobs.pendingReview, hint: tr("Approve to publish, or ask for changes"), to: "/jobs?status=PENDING_REVIEW" },
    { label: tr("Identity releases to decide"), value: o.hireRequests.releasesAwaitingDecision, hint: tr("The doctor agreed — approve or decline"), to: "/hire-requests?attention=decision" },
    { label: tr("Placements to complete"), value: o.hireRequests.placementsReadyToComplete, hint: tr("Doctor and facility are connected"), to: "/hire-requests?attention=complete" },
    { label: tr("Doctor profile edits"), value: o.profileChanges.doctorPending, hint: tr("Compare, then approve or decline"), to: "/doctor-changes?status=PENDING" },
    { label: tr("Facility profile changes"), value: o.profileChanges.facilityPending, hint: tr("Compare, then approve or reject"), to: "/facility-changes?status=PENDING" },
    { label: tr("New contact messages"), value: o.contact.new, hint: `${o.contact.inReview} already in review`, to: "/contact-submissions?status=NEW" },
  ];
  const open = needs.filter((n) => n.value > 0).length;
  const funnel = t.funnel;
  const funnelRows = [
    { key: "applied", label: tr("Applications received"), value: funnel.applied },
    { key: "hireRequested", label: tr("A facility asked to hire"), value: funnel.hireRequested },
    { key: "consentGranted", label: tr("Doctor agreed to share their identity"), value: funnel.consentGranted },
    { key: "identityReleased", label: tr("Identity released by you"), value: funnel.identityReleased },
    { key: "hired", label: tr("Hired"), value: funnel.hired },
  ];
  const appRows = Object.entries(o.applications.byStatus)
    .filter((e): e is [string, number] => (e[1] ?? 0) > 0)
    .map(([k, n]) => ({ key: k, label: CANDIDATE_STATUS_LABEL[k as CandidateStatus] ?? k, value: n }));
  const hireRows = Object.entries(o.hireRequests.byStatus).filter(([, n]) => n > 0).map(([k, n]) => ({ key: k, label: HIRE_LABELS[k] ?? k, value: n }));
  const totalApps = appRows.reduce((s, r) => s + r.value, 0);
  const rangeLabel = tr("{date} to today", { date: formatDate(t.since) });

  return (
    <div className="appsPage p4bPage p4bOverview">
      <PageHeader
        title={tr("Platform overview")}
        subtitle={tr("What needs your attention now, and how hiring is going. Every figure is counted from the platform database.")}
        actions={
          <div className="ovRange" role="group" aria-label={tr("Time range for the trends below")}>
            {RANGES.map((r) => <button key={r} type="button" aria-pressed={days === r} onClick={() => setDays(r)}>{tr("Last {n} days", { n: r })}</button>)}
          </div>
        }
      />
      {error && <ErrorState message={error} onRetry={() => load(days)} />}

      <section className="ovSection" aria-labelledby="ovAttention">
        <div className="ovSectionHead">
          <h2 className="ovSectionTitle" id="ovAttention">{tr("Needs your attention")}</h2>
          <p className="ovSectionHint">{tr("Each card opens the matching list, already filtered.")}</p>
        </div>
        {open === 0 && <div className="ovAllClear" role="status">{tr("All caught up: nothing is waiting for a decision.")}</div>}
        <div className="ovAttention">
          {needs.map((n) => (
            <button key={n.label} type="button" className={`ovAction ${n.value > 0 ? "ovActionNeeds" : ""}`} onClick={() => navigate(n.to)}>
              <span className="ovActionValue">{n.value}</span>
              <span className="ovActionLabel">{n.label}</span>
              <span className="ovActionHint">{n.value > 0 ? n.hint : tr("Nothing waiting")}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="ovSection" aria-labelledby="ovHiring">
        <div className="ovSectionHead">
          <h2 className="ovSectionTitle" id="ovHiring">{tr("Hiring,")} {rangeLabel}</h2>
          <p className="ovSectionHint">{tr("Based on applications submitted in this period.")}</p>
        </div>
        <div className="ovPanels">
          <div className="ovPanel">
            <h3 className="ovPanelTitle">{tr("Applications received per day")}</h3>
            <p className="ovPanelNote">{funnel.applied} {tr("in total. Each bar is one day.")}</p>
            {funnel.applied === 0 ? <p className="emptyStateSubtitle">{tr("No applications were received in this period.")}</p> : <DailyBars days={t.applicationsPerDay} />}
          </div>
          <div className="ovPanel">
            <h3 className="ovPanelTitle">{tr("Hiring funnel")}</h3>
            <p className="ovPanelNote">{tr("How far the applications received in this period have progressed so far. Percentages are of applications received.")}</p>
            {funnel.applied === 0 ? <p className="emptyStateSubtitle">{tr("No applications to follow in this period.")}</p> : <BarList rows={funnelRows} total={funnel.applied} />}
          </div>
          <div className="ovPanel">
            <h3 className="ovPanelTitle">{tr("Placements completed")}</h3>
            <p className="ovPanelNote">{tr("Placements you marked as completed in this period.")}</p>
            <div className="ovBigNumber">{t.placementsCompleted}</div>
            {t.placementsPerWeek.length > 0 && (
              <ul className="ovList" style={{ marginTop: 12 }}>
                {t.placementsPerWeek.map((w) => (
                  <li key={w.weekStarting} className="ovListRow"><span className="ovListLabel">{tr("Week of")} {formatDate(w.weekStarting)}</span><span className="ovListValue">{w.count}</span></li>
                ))}
              </ul>
            )}
          </div>
          <div className="ovPanel">
            <h3 className="ovPanelTitle">{tr("Applications by specialty")}</h3>
            <p className="ovPanelNote">{tr("Top specialties among applications received in this period.")}</p>
            {t.applicationsBySpecialty.length === 0 ? <p className="emptyStateSubtitle">{tr("No applications in this period.")}</p> : <BarList rows={t.applicationsBySpecialty.map((s) => ({ key: s.name, label: s.name, value: s.count }))} />}
          </div>
        </div>
      </section>

      <section className="ovSection" aria-labelledby="ovPipeline">
        <div className="ovSectionHead">
          <h2 className="ovSectionTitle" id="ovPipeline">{tr("Where things stand today")}</h2>
          <p className="ovSectionHint">{tr("Current totals, not limited to the period above.")}</p>
        </div>
        <div className="ovPanels">
          <div className="ovPanel">
            <h3 className="ovPanelTitle">{tr("Applications by status")}</h3>
            <p className="ovPanelNote">{totalApps} {tr("in total,")} {o.applications.withoutHireRequest} {tr("without a hire request yet.")}</p>
            {appRows.length === 0 ? <p className="emptyStateSubtitle">{tr("No applications yet.")}</p> : <BarList rows={appRows} onRow={(k) => navigate(`/applications?status=${k}`)} />}
          </div>
          <div className="ovPanel">
            <h3 className="ovPanelTitle">{tr("Hire requests by status")}</h3>
            <p className="ovPanelNote">{o.hireRequests.releasesAwaitingConsent} {tr("waiting for a doctor to respond.")}</p>
            {hireRows.length === 0 ? <p className="emptyStateSubtitle">{tr("No hire requests yet.")}</p> : <BarList rows={hireRows} onRow={(k) => navigate(`/hire-requests?status=${k}`)} />}
          </div>
          <div className="ovPanel">
            <h3 className="ovPanelTitle">{tr("Published jobs by country")}</h3>
            <p className="ovPanelNote">{o.jobs.published} {tr("published job")}{o.jobs.published === 1 ? "" : "s"} {tr("in total.")}</p>
            {t.publishedJobsByCountry.length === 0 ? <p className="emptyStateSubtitle">{tr("No jobs are published.")}</p> : <BarList rows={t.publishedJobsByCountry.map((c) => ({ key: c.name, label: c.name, value: c.count }))} />}
          </div>
          <div className="ovPanel">
            <h3 className="ovPanelTitle">{tr("Platform")}</h3>
            <p className="ovPanelNote">{tr("Approved accounts and facilities shown on the website.")}</p>
            <BarList
              rows={[
                { key: "doctors", label: tr("Approved doctors"), value: o.accounts.approvedDoctors },
                { key: "facilities", label: tr("Approved facilities"), value: o.accounts.approvedFacilities },
                { key: "listed", label: tr("Facilities shown on the website"), value: o.directory.listed },
                { key: "unlisted", label: tr("Approved facilities not listed"), value: o.directory.approvedUnlisted },
              ]}
              onRow={(k) => navigate(k === "doctors" ? "/healthcare-registrations?status=APPROVED" : k === "facilities" ? "/accounts?role=FACILITY&status=APPROVED" : "/directory")}
            />
          </div>
        </div>
      </section>

      <p className="ovFooterLink">
        {tr("Looking for what changed? Every decision is recorded in the")} <button type="button" className="ovLink" onClick={() => navigate("/audit")}>{tr("activity history")}</button>.
      </p>
      {loading && <span className="sr-only" role="status">{tr("Updating")}</span>}
    </div>
  );
}
