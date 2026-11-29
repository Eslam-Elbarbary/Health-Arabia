import { tr } from "../i18n";
import { useState, type ReactNode } from "react";
import type { CandidateSuggestion, RecommendEligibility, RecruitmentJobSummary } from "../types";
import { recommendCandidates } from "../api";
import { ActionBar, ConfirmDialog, StatusPill } from "./ui";

/**
 * Shared pieces of the job matching workspace (recommendations, saved lists, talent pool).
 * Forwarding always goes through the existing recommend endpoints: candidates are created directly as
 * FORWARDED, anonymous to the hospital, and the source stays internal.
 */

export const yearsText = (n: number | null | undefined) => (n == null ? tr("Experience not recorded") : n === 1 ? tr("1 year") : tr("{n} years", { n }));

export const MATCH_LABEL: Record<CandidateSuggestion["matchedOn"][number], string> = {
  primary: tr("Same specialty"),
  additional: tr("Additional specialty"),
  experience: tr("Enough experience"),
  country: tr("Wants this country"),
};

export function MatchChips({ codes }: { codes: CandidateSuggestion["matchedOn"] }) {
  return <span className="jobMatchChips">{codes.map((m) => <span key={m} className="jobMatchChip">{MATCH_LABEL[m]}</span>)}</span>;
}

/** Mandatory eligibility (enforced by the API, never bypassed) as a pill. */
const ELIGIBILITY_LABEL: Record<RecommendEligibility, { label: string; tone: "success" | "neutral" | "warning" }> = {
  ELIGIBLE: { label: tr("Eligible"), tone: "success" },
  ALREADY_CANDIDATE: { label: tr("Already on this job"), tone: "neutral" },
  NOT_APPROVED: { label: tr("Not approved"), tone: "warning" },
  NOT_AVAILABLE: { label: tr("Not available"), tone: "warning" },
  NO_EXPERIENCE: { label: tr("No experience recorded"), tone: "warning" },
  CATEGORY_MISMATCH: { label: tr("Different professional category"), tone: "warning" },
};

/** Same wording rule as the API (lib/classification rankMatch), for rows that carry names instead of ids. */
export function levelRelation(job: { category?: { slug?: string } | null; level?: { slug?: string; nameEn: string } | null }, p: { healthcareType?: { slug: string } | null; rank?: { slug: string; name: string } | null }): { status: string; label: string } {
  if (job.category?.slug && p.healthcareType?.slug && job.category.slug !== p.healthcareType.slug) return { status: "CATEGORY_MISMATCH", label: tr("Different professional category") };
  if (!job.level) return { status: "JOB_RANK_NOT_SET", label: tr("Job has no required level") };
  if (!p.rank) return { status: "CANDIDATE_RANK_MISSING", label: tr("Level not set on the professional's profile") };
  if (job.level.slug === p.rank.slug) return { status: "MATCH", label: tr("Level matches ({name})", { name: job.level.nameEn }) };
  return { status: "DIFFERENT", label: tr("Level differs: job needs {job}, professional is {pro}", { job: job.level.nameEn, pro: p.rank.name }) };
}

/** How the professional's level relates to the level the job asks for (the label comes from the API and names both levels). */
export function RankChip({ status, label }: { status?: string; label?: string }) {
  if (!status || !label) return null;
  const tone = status === "MATCH" ? "success" : status === "CATEGORY_MISMATCH" ? "warning" : "neutral";
  return <span className={`jobMatchChip rankChip rankChip-${tone}`} title={label}>{label}</span>;
}
export const EligibilityPill = ({ value }: { value: RecommendEligibility }) => <StatusPill label={ELIGIBILITY_LABEL[value].label} tone={ELIGIBILITY_LABEL[value].tone} />;

/** Opens the full professional profile (CV, qualifications, documents) in a new tab, so the job workspace stays open. */
export function ProfileLink({ doctorId }: { doctorId: string }) {
  return (
    <a className="appsLinkButton" href={`/healthcare-database/${doctorId}`} target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()}>
      {tr("Profile")}
    </a>
  );
}

export function Person({ name, sub }: { name: string; sub?: ReactNode }) {
  return (
    <div className="appsCell">
      <span className="uiCellPrimary">{name}</span>
      {sub && <span className="uiCellSecondary">{sub}</span>}
    </div>
  );
}

/**
 * Selection + "Select & forward" with one review step. `send` defaults to the recommend endpoint;
 * the saved-list tab passes recommend-list, which skips ineligible or duplicate doctors and reports them.
 * `names` lets the review dialog show who is about to be sent (selection survives paging).
 */
export function useSelectAndForward(
  job: RecruitmentJobSummary,
  onChanged: (m: string) => Promise<void>,
  send?: (ids: string[]) => Promise<string>,
) {
  const [selected, setSelected] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remember = (rows: Array<{ id: string; name: string }>) => setNames((n) => ({ ...n, ...Object.fromEntries(rows.map((r) => [r.id, r.name])) }));

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const message = send
        ? await send(selected)
        : tr("{n} sent to {hospital}.", { n: (await recommendCandidates(job.id, selected)).created, hospital: job.hospital.name });
      setOpen(false);
      setSelected([]);
      await onChanged(message);
    } catch (e: any) {
      setError(e.message || tr("Could not send the professionals."));
    } finally {
      setBusy(false);
    }
  };
  const bar = job.status === "PUBLISHED" && (
    <ActionBar count={selected.length} onClear={() => setSelected([])}>
      <button type="button" className="appsBarPrimary" onClick={() => { setError(null); setOpen(true); }} disabled={busy}>
        {tr("Select & forward ({n})", { n: selected.length })}
      </button>
    </ActionBar>
  );
  const known = selected.filter((id) => names[id]).map((id) => names[id]);
  const dialog = open && (
    <ConfirmDialog
      title={tr("Send {n} to {hospital}?", { n: selected.length, hospital: job.hospital.name })}
      message={
        <>
          {tr("They go straight to the hospital and appear anonymously: a candidate code, job title, specialty and years of experience, never the name.")}
          {known.length > 0 && (
            <ul className="rjReviewList" aria-label={tr("Selected professionals")}>
              {known.slice(0, 12).map((n, i) => <li key={i}>{n}</li>)}
              {known.length > 12 && <li>{tr("and {n} more", { n: known.length - 12 })}</li>}
            </ul>
          )}
        </>
      }
      confirmLabel={tr("Send {n}", { n: selected.length })}
      busy={busy}
      error={error}
      onConfirm={confirm}
      onCancel={() => { if (!busy) setOpen(false); }}
    />
  );
  return { selected, setSelected, remember, bar, dialog };
}
