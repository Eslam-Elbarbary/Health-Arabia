import { tr } from "../i18n";
import type { ReactNode } from "react";
import type { RecruitmentCase, RecruitmentStage } from "../types";
import { DataTable, StatusPill, type DataColumn } from "./ui";
import { formatDate } from "../lib/format";
import { STAGES, STAGE_TONE, nextStepText, offerLabel, offerTone, outcomeLabel, sourceLabel, stageLabel } from "../lib/recruitment";

/** The four stage cards with counts from the API. Clicking one filters; clicking it again clears. */
export function RecruitmentStages({
  counts,
  active,
  onSelect,
  loading,
}: {
  counts: Record<RecruitmentStage, number> | null;
  active: RecruitmentStage | "";
  onSelect: (s: RecruitmentStage | "") => void;
  loading?: boolean;
}) {
  return (
    <nav className="rwStages" aria-label={tr("Recruitment stages")}>
      {STAGES.map((s, i) => (
        <button
          key={s.id}
          type="button"
          className={`rwStage ${active === s.id ? "rwStageOn" : ""}`}
          aria-pressed={active === s.id}
          onClick={() => onSelect(active === s.id ? "" : s.id)}
        >
          <span className="rwStageNum">{loading || !counts ? "–" : counts[s.id]}</span>
          <span className="rwStageLabel"><bdi>{i + 1}.</bdi> {s.label}</span>
          <span className="rwStageHint">{s.hint}</span>
        </button>
      ))}
    </nav>
  );
}

/** Privacy at a glance: three small states (doctor → hospital, hospital → doctor, chat). */
export function PrivacyIcons({ c }: { c: Pick<RecruitmentCase, "permissions" | "stage" | "hire"> }) {
  if (!c.hire) return <span className="uiMuted">—</span>;
  const p = c.permissions;
  const item = (on: boolean, label: string, short: string) => (
    <span className={`rwPriv ${on ? "rwPrivOn" : ""}`} title={`${label}: ${on ? tr("on") : tr("off")}`} aria-label={`${label}: ${on ? tr("on") : tr("off")}`}>
      {short}
    </span>
  );
  return (
    <span className="rwPrivs">
      {item(p.doctorIdentityVisible, tr("Doctor revealed to hospital"), tr("Doctor"))}
      {item(p.hospitalIdentityVisible, tr("Hospital revealed to doctor"), tr("Hospital"))}
      {item(p.communicationEnabled, tr("Communication"), tr("Chat"))}
    </span>
  );
}

export function RecruitmentTable({
  rows,
  loading,
  onOpen,
  empty,
  showJob = true,
  selectable,
  selectedIds,
  onSelect,
}: {
  rows: RecruitmentCase[];
  loading: boolean;
  onOpen: (c: RecruitmentCase) => void;
  empty: ReactNode;
  showJob?: boolean;
  selectable?: boolean;
  selectedIds?: string[];
  onSelect?: (ids: string[]) => void;
}) {
  const columns: DataColumn<RecruitmentCase>[] = [
    {
      key: "candidate",
      header: tr("Candidate"),
      render: (c) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{c.doctor.fullName}</span>
          <span className="uiCellSecondary">{c.doctor.specialty} · {sourceLabel(c.source)}</span>
          {c.rankMatch && c.rankMatch.status !== "JOB_RANK_NOT_SET" && (
            <span className="uiCellSecondary" title={c.rankMatch.label}>
              {c.doctor.level ?? tr("Level not set")}{c.doctor.levelPending ? ` (${tr("pending approval")})` : ""} · {c.rankMatch.status === "MATCH" ? tr("matches the job level") : c.rankMatch.status === "DIFFERENT" ? tr("differs from the job level") : c.rankMatch.status === "CATEGORY_MISMATCH" ? tr("different category") : tr("level unknown")}
            </span>
          )}
        </div>
      ),
    },
    ...(showJob
      ? [
          {
            key: "job",
            header: tr("Job and hospital"),
            render: (c: RecruitmentCase) => (
              <div className="appsCell">
                <span className="uiCellPrimary">{c.job.title}</span>
                <span className="uiCellSecondary">{c.hospital.name}</span>
                {(c.job.category || c.job.level) && <span className="uiCellSecondary">{[c.job.category, c.job.level].filter(Boolean).join(" · ")}</span>}
              </div>
            ),
          },
        ]
      : []),
    {
      key: "stage",
      header: tr("Stage"),
      render: (c) => (
        <span className="rwStageCell">
          <StatusPill value={c.stage} label={stageLabel(c.stage)} tone={STAGE_TONE[c.stage]} />
          {c.outcome && <span className="uiCellSecondary">{outcomeLabel(c.outcome)}</span>}
        </span>
      ),
    },
    { key: "privacy", header: tr("Privacy"), render: (c) => <PrivacyIcons c={c} /> },
    {
      key: "offer",
      header: tr("Offer"),
      render: (c) => (c.hire?.offer.status ? <StatusPill value={c.hire.offer.status} label={offerLabel(c.hire.offer.status)} tone={offerTone(c.hire.offer.status)} /> : <span className="uiMuted">—</span>),
    },
    { key: "activity", header: tr("Latest activity"), render: (c) => <span className="uiCellSecondary">{formatDate(c.latestActivityAt)}</span> },
    {
      key: "next",
      header: tr("Next step"),
      render: (c) => {
        const n = nextStepText(c);
        return <span className={n.mine ? "jcNextMine" : "jcNextWait"}>{n.text}</span>;
      },
    },
  ];
  return (
    <DataTable
      columns={columns}
      rows={rows}
      getRowKey={(c) => c.id}
      onRowClick={onOpen}
      rowLabel={(c) => c.doctor.fullName}
      loading={loading}
      empty={empty}
      selectable={selectable}
      selectedIds={selectedIds}
      onSelect={onSelect}
      isRowSelectable={(c) => c.status === "PLATFORM_REVIEW"}
    />
  );
}
