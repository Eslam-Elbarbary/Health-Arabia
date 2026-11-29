import { tr } from "../i18n";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { CandidateStatus, CandidateSuggestion, HcList, RecommendEligibility, RecommendListResult, RecruitmentListResponse, RecruitmentStage } from "../types";
import {
  forwardCandidates,
  getCandidateSuggestions,
  getHcLists,
  getJobCandidates,
  getListPreview,
  getRecruitment,
  recommendCandidates,
  recommendFromList,
  rejectCandidate,
  searchHealthcare,
} from "../api";
import { ActionBar, Button, Card, ConfirmDialog, DataTable, EmptyState, ErrorState, Pagination, StatusPill, Tabs, type DataColumn } from "./ui";
import { RankChip } from "./jobMatching";
import { RecruitmentPanel } from "./RecruitmentPanel";
import { RecruitmentStages, RecruitmentTable } from "./RecruitmentTable";
import { formatDate } from "../lib/format";
import { statusLabel } from "../status";

/** Human labels for candidate statuses (kept for older pages; new UI uses <StatusPill kind="candidate">). */
export const CANDIDATE_STATUS_LABEL: Record<CandidateStatus, string> = {
  PLATFORM_REVIEW: statusLabel("PLATFORM_REVIEW", "candidate"),
  FORWARDED: statusLabel("FORWARDED", "candidate"),
  SELECTED: statusLabel("SELECTED", "candidate"),
  HIRED: statusLabel("HIRED", "candidate"),
  NOT_SELECTED: statusLabel("NOT_SELECTED", "candidate"),
  WITHDRAWN: statusLabel("WITHDRAWN", "candidate"),
};

const MATCH_LABEL: Record<CandidateSuggestion["matchedOn"][number], string> = {
  primary: "Same specialty",
  additional: "Additional specialty",
  experience: "Enough experience",
  country: "Wants this country",
};

const ELIGIBILITY: Record<RecommendEligibility | "NOT_IN_LIST" | "NOT_FOUND", { label: string; short: string; tone: "success" | "neutral" | "warning" }> = {
  ELIGIBLE: { label: tr("Eligible"), short: "eligible", tone: "success" },
  ALREADY_CANDIDATE: { label: tr("Already a candidate"), short: tr("already a candidate"), tone: "neutral" },
  NOT_APPROVED: { label: tr("Not approved"), short: tr("not approved"), tone: "warning" },
  NOT_AVAILABLE: { label: tr("Not available"), short: tr("not available"), tone: "warning" },
  NO_EXPERIENCE: { label: tr("No experience recorded"), short: tr("no experience recorded"), tone: "warning" },
  CATEGORY_MISMATCH: { label: tr("Different professional category"), short: tr("different professional category"), tone: "warning" },
  NOT_IN_LIST: { label: tr("Not in the list"), short: tr("no longer in the list"), tone: "neutral" },
  NOT_FOUND: { label: tr("Not found"), short: tr("not found"), tone: "neutral" },
};

const years = (n: number | null | undefined) => (n == null ? "Experience not recorded" : n === 1 ? tr("1 year") : tr("{n} years", { n }));
const people = (n: number) => n === 1 ? tr("1 professional") : tr("{n} professionals", { n });

/** "5 sent, 2 skipped (1 already a candidate, 1 not available)" */
export function recommendResultText(created: number, skipped: RecommendListResult["skipped"] = []): string {
  const sent = tr("{n} sent", { n: created });
  if (!skipped.length) return `${sent}.`;
  const byReason = new Map<string, number>();
  for (const s of skipped) byReason.set(s.reason, (byReason.get(s.reason) ?? 0) + 1);
  const parts = [...byReason.entries()].map(([r, n]) => `${n} ${ELIGIBILITY[r as keyof typeof ELIGIBILITY]?.short ?? "not eligible"}`);
  return `${sent}, ${skipped.length} skipped (${parts.join(", ")}).`;
}

export function Notice({ tone = "success", children, onDismiss }: { tone?: "success" | "danger"; children: ReactNode; onDismiss?: () => void }) {
  return (
    <div className={`jobNotice jobNotice-${tone}`} role={tone === "danger" ? "alert" : "status"}>
      <span>{children}</span>
      {onDismiss && <button type="button" className="appsLinkButton" onClick={onDismiss}>{tr("Dismiss")}</button>}
    </div>
  );
}

function PersonCell({ name, sub }: { name: string; sub?: ReactNode }) {
  return (
    <div className="appsCell">
      <span className="uiCellPrimary">{name}</span>
      {sub && <span className="uiCellSecondary">{sub}</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Candidates tab (job page): the Recruitment workspace components, filtered by this job.
// Stage, permissions and next action come from GET /admin/recruitment?jobId=… (no frontend state machine).
// ---------------------------------------------------------------------------
type View = "applicants" | "matches" | "find";

export function JobCandidatesTab({
  jobId,
  isPublished,
  hospitalName,
  onChanged,
}: {
  jobId: string;
  isPublished: boolean;
  hospitalName: string;
  /** Called after any change so the page can refresh counts and history. */
  onChanged?: () => void;
  /** Kept for the paused Hiring workspace; both render the same workspace. */
  variant?: "page" | "workspace";
}) {
  const [view, setView] = useState<View>("applicants");
  const [stage, setStage] = useState<RecruitmentStage | "">("");
  const [data, setData] = useState<RecruitmentListResponse | null>(null);
  const [counts, setCounts] = useState<{ applicants: number; matches: number } | null>(null);
  const [existingDoctorIds, setExistingDoctorIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState<"forward" | "reject" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectNote, setRejectNote] = useState("");
  const [panelId, setPanelId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const source = view === "matches" ? "RECOMMENDED" : "APPLIED";
  const load = useCallback(async () => {
    if (view === "find") return;
    setLoading(true);
    setError(null);
    try {
      const [list, applied, recommended, all] = await Promise.all([
        getRecruitment({ jobId, source, stage, q, page, limit: 25 }),
        getRecruitment({ jobId, source: "APPLIED", limit: 1 }),
        getRecruitment({ jobId, source: "RECOMMENDED", limit: 1 }),
        getJobCandidates(jobId),
      ]);
      setData(list);
      setCounts({ applicants: applied.meta.total, matches: recommended.meta.total });
      setExistingDoctorIds(new Set(all.items.map((c) => c.doctor.id)));
    } catch (e: any) {
      setError(e.message || tr("Could not load candidates."));
    } finally {
      setLoading(false);
    }
  }, [jobId, source, stage, q, page, view]);
  useEffect(() => { void load(); }, [load]);

  const afterChange = async (message: string) => {
    setNotice(message || null);
    setSelected([]);
    await load();
    onChanged?.();
  };

  const forwardSelected = async () => {
    setBusy("forward");
    setActionError(null);
    try {
      const r = await forwardCandidates(selected);
      await afterChange(tr("{n} sent to {hospital}.", { n: r.forwarded, hospital: hospitalName }));
    } catch (e: any) {
      setActionError(e.message || tr("Could not forward the selected candidates."));
    } finally {
      setBusy(null);
    }
  };

  const rejectSelected = async () => {
    setBusy("reject");
    setActionError(null);
    let done = 0;
    try {
      for (const id of selected) {
        await rejectCandidate(id, rejectNote.trim() || undefined);
        done += 1;
      }
      setRejectOpen(false);
      setRejectNote("");
      await afterChange(tr("{n} rejected. They will not be sent to the hospital.", { n: done }));
    } catch (e: any) {
      setActionError(`${done ? `${done} rejected, then: ` : ""}${e.message || tr("Could not reject the selected candidates.")}`);
      if (done) await load();
    } finally {
      setBusy(null);
    }
  };

  if (error && !data) return <ErrorState message={error} onRetry={load} />;

  return (
    <div className="jobCandidates jcWork">
      <RecruitmentStages counts={data?.meta.stages ?? null} active={stage} loading={loading && !data} onSelect={(s) => { setStage(s); setPage(1); if (view === "find") setView("applicants"); }} />

      {notice && <Notice onDismiss={() => setNotice(null)}>{notice}</Notice>}
      {actionError && !rejectOpen && <Notice tone="danger" onDismiss={() => setActionError(null)}>{actionError}</Notice>}

      <Card>
        <div className="jcTabs">
          <Tabs
            ariaLabel={tr("Candidates")}
            active={view}
            onChange={(id) => { setView(id as View); setSelected([]); setPage(1); }}
            items={[
              { id: "applicants", label: tr("Applicants"), count: counts?.applicants ?? null },
              { id: "matches", label: tr("Database matches"), count: counts?.matches ?? null },
              { id: "find", label: tr("Find in database") },
            ]}
          />
        </div>

        {view !== "find" && (
          <>
            <form className="jcTools" role="search" onSubmit={(e) => { e.preventDefault(); setPage(1); void load(); }}>
              <input
                type="search"
                className="appsSearchInput jcSearch"
                placeholder={tr("Search name, code or specialty")}
                aria-label={tr("Search candidates")}
                value={q}
                onChange={(e) => { setQ(e.target.value); setPage(1); }}
              />
              <span className="jcToolsNote">
                {view === "applicants" ? tr("Doctors who applied to this job.") : tr("Approved professionals you added from the healthcare database.")}{" "}
                {tr("The hospital cannot tell these apart.")}
              </span>
            </form>
            <RecruitmentTable
              rows={data?.items ?? []}
              loading={loading}
              showJob={false}
              onOpen={(c) => setPanelId(c.id)}
              selectable={isPublished}
              selectedIds={selected}
              onSelect={setSelected}
              empty={
                <EmptyState
                  title={(view === "applicants" ? counts?.applicants : counts?.matches) ? tr("Nobody matches these filters") : view === "applicants" ? tr("No applicants yet") : tr("No database matches yet")}
                  text={view === "matches" && !counts?.matches ? tr("Open “Find in database” to add approved professionals.") : undefined}
                />
              }
            />
            {data && <Pagination page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} onPage={setPage} />}
          </>
        )}

        {view === "find" && <RecommendCard jobId={jobId} isPublished={isPublished} hospitalName={hospitalName} existingDoctorIds={existingDoctorIds} onSent={afterChange} />}
      </Card>

      {isPublished && (
        <ActionBar count={selected.length} onClear={() => setSelected([])}>
          <button type="button" className="appsBarSecondary" onClick={() => { setActionError(null); setRejectOpen(true); }} disabled={busy !== null}>
            {tr("Reject selected")}
          </button>
          <button type="button" className="appsBarPrimary" onClick={forwardSelected} disabled={busy !== null} aria-busy={busy === "forward" || undefined}>
            {busy === "forward" ? tr("Forwarding...") : tr("Send to hospital ({n})", { n: selected.length })}
          </button>
        </ActionBar>
      )}

      {rejectOpen && (
        <ConfirmDialog
          title={selected.length === 1 ? tr("Reject this candidate?") : tr("Reject {n} candidates?", { n: selected.length })}
          message={<>{tr("They will not be sent to")} {hospitalName}{tr(". Doctors who applied are told they were not selected. The note is internal.")}</>}
          confirmLabel={tr("Reject")}
          danger
          busy={busy === "reject"}
          error={actionError}
          reasonLabel={tr("Internal note")}
          reason={rejectNote}
          onReason={setRejectNote}
          onConfirm={rejectSelected}
          onCancel={() => { if (busy) return; setRejectOpen(false); setActionError(null); }}
        />
      )}

      {panelId && <RecruitmentPanel candidateId={panelId} onClose={() => setPanelId(null)} onChanged={(m) => void afterChange(m)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Recommend card: Suggestions / From a list / Search, one confirm step
// ---------------------------------------------------------------------------
type Mode = "suggestions" | "list" | "search";
interface PickRow { doctorId: string; name: string; specialty: string | null; years: number | null; eligibility: RecommendEligibility; extra?: ReactNode }
interface Pending { count: number; run: () => Promise<string> }

function RecommendCard({
  jobId, isPublished, hospitalName, existingDoctorIds, onSent,
}: {
  jobId: string; isPublished: boolean; hospitalName: string; existingDoctorIds: Set<string>; onSent: (message: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<Mode>("suggestions");
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  // Suggestions
  const [sugg, setSugg] = useState<{ items: CandidateSuggestion[]; page: number; hasMore: boolean } | null>(null);
  const [suggLoading, setSuggLoading] = useState(false);
  const [suggError, setSuggError] = useState<string | null>(null);
  // Lists
  const [lists, setLists] = useState<HcList[] | null>(null);
  const [listId, setListId] = useState("");
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof getListPreview>> | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  // Search
  const [query, setQuery] = useState("");
  const [searchRows, setSearchRows] = useState<PickRow[] | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  useEffect(() => setSelected([]), [mode, listId]);
  useEffect(() => setResult(null), [mode]);

  const loadSuggestions = useCallback(async (page: number) => {
    setSuggLoading(true);
    setSuggError(null);
    try {
      const r = await getCandidateSuggestions(jobId, page);
      setSugg((prev) => (page === 1 || !prev ? r : { ...r, items: [...prev.items, ...r.items] }));
    } catch (e: any) {
      setSuggError(e.message || tr("Could not load suggestions."));
    } finally {
      setSuggLoading(false);
    }
  }, [jobId]);

  useEffect(() => {
    if (!isPublished) return;
    if (mode === "suggestions") void loadSuggestions(1);
    if (mode === "list" && !lists) getHcLists().then(setLists).catch((e) => setListError(e.message || tr("Could not load lists.")));
  }, [mode, isPublished, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!listId) { setPreview(null); return; }
    let live = true;
    setListLoading(true);
    setListError(null);
    getListPreview(jobId, listId)
      .then((p) => live && setPreview(p))
      .catch((e) => live && setListError(e.message || tr("Could not load the list.")))
      .finally(() => live && setListLoading(false));
    return () => { live = false; };
  }, [jobId, listId, refreshKey]);

  const runSearch = async () => {
    const q = query.trim();
    if (!q) return;
    setSearchLoading(true);
    setSearchError(null);
    try {
      const params = new URLSearchParams({ q, status: "APPROVED", available: "true", limit: "10" });
      const r = await searchHealthcare(params);
      setSearchRows(r.data.map((h) => ({
        doctorId: h.id,
        name: h.name,
        specialty: h.specialty,
        years: h.yearsOfExperience,
        eligibility: existingDoctorIds.has(h.id) ? "ALREADY_CANDIDATE" : h.yearsOfExperience == null ? "NO_EXPERIENCE" : "ELIGIBLE",
        extra: h.residence ? tr("Lives in {place}", { place: h.residence }) : undefined,
      })));
    } catch (e: any) {
      setSearchError(e.message || tr("Search failed."));
    } finally {
      setSearchLoading(false);
    }
  };

  const suggRows: PickRow[] = (sugg?.items ?? []).map((s) => ({
    doctorId: s.doctorId,
    name: s.fullName,
    specialty: s.specialty,
    years: s.yearsOfExperience,
    eligibility: existingDoctorIds.has(s.doctorId) ? "ALREADY_CANDIDATE" : s.yearsOfExperience == null ? "NO_EXPERIENCE" : "ELIGIBLE",
    extra: (
      <span className="jobMatchChips">
        {s.matchedOn.map((m) => <span key={m} className="jobMatchChip">{MATCH_LABEL[m]}</span>)}
        <RankChip status={s.rankStatus} label={s.rankLabel} />
      </span>
    ),
  }));
  const listRows: PickRow[] = (preview?.items ?? []).map((m) => ({
    doctorId: m.doctorId, name: m.name, specialty: m.specialty, years: m.yearsOfExperience, eligibility: m.eligibility,
  }));
  const searchRowsLive = (searchRows ?? []).map((r) => (existingDoctorIds.has(r.doctorId) ? { ...r, eligibility: "ALREADY_CANDIDATE" as const } : r));
  const rows = mode === "suggestions" ? suggRows : mode === "list" ? listRows : searchRowsLive;
  const eligibleIds = new Set(rows.filter((r) => r.eligibility === "ELIGIBLE").map((r) => r.doctorId));
  const onSelect = (ids: string[]) => setSelected(ids.filter((id) => eligibleIds.has(id)));
  const selectedEligible = selected.filter((id) => eligibleIds.has(id));

  const askSend = (ids: string[] | "all-eligible") => {
    setSendError(null);
    setResult(null);
    if (mode === "list") {
      const subset = ids === "all-eligible" ? undefined : ids;
      setPending({
        count: ids === "all-eligible" ? preview?.eligibleCount ?? 0 : ids.length,
        run: async () => {
          const r = await recommendFromList(jobId, listId, subset);
          return recommendResultText(r.created, r.skipped);
        },
      });
    } else {
      const list = ids === "all-eligible" ? [...eligibleIds] : ids;
      setPending({
        count: list.length,
        run: async () => {
          const r = await recommendCandidates(jobId, list);
          return recommendResultText(r.created);
        },
      });
    }
  };

  const confirmSend = async () => {
    if (!pending) return;
    setSending(true);
    setSendError(null);
    try {
      const message = await pending.run();
      setPending(null);
      setSelected([]);
      setResult(message);
      await onSent("");
      setRefreshKey((k) => k + 1);
    } catch (e: any) {
      setSendError(e.message || tr("Could not send the professionals."));
    } finally {
      setSending(false);
    }
  };

  const columns: DataColumn<PickRow>[] = [
    { key: "who", header: tr("Professional"), width: "34%", render: (r) => <PersonCell name={r.name} sub={r.specialty ?? "Specialty not recorded"} /> },
    { key: "years", header: tr("Experience"), width: 150, render: (r) => <span className="appsCellText">{years(r.years)}</span> },
    {
      key: "fit",
      header: mode === "suggestions" ? tr("Why suggested") : tr("Can be sent"),
      render: (r) =>
        r.eligibility !== "ELIGIBLE" || mode !== "suggestions"
          ? <StatusPill label={ELIGIBILITY[r.eligibility].label} tone={ELIGIBILITY[r.eligibility].tone} />
          : r.extra,
    },
  ];

  const table = (loading: boolean, empty: ReactNode) => (
    <DataTable
      caption={tr("Professionals to recommend")}
      columns={columns}
      rows={rows}
      loading={loading}
      getRowKey={(r) => r.doctorId}
      rowLabel={(r) => r.name}
      selectable
      isRowSelectable={(r) => r.eligibility === "ELIGIBLE"}
      selectedIds={selectedEligible}
      onSelect={onSelect}
      empty={empty}
    />
  );

  return (
    <Card
      flush
      className="jobTableCard jobRecommendCard"
      title={tr("Recommend professionals")}
      subtitle={tr("Send approved professionals to {hospital}. They go straight to the hospital and appear anonymously.", { hospital: hospitalName })}
    >
      {!isPublished ? (
        <div className="appsStateBox"><p className="uiMuted">{tr("Recommending opens when the job is live.")}</p></div>
      ) : (
        <>
          <div className="jobRecommendTabs">
            <Tabs
              ariaLabel={tr("How to find professionals")}
              active={mode}
              onChange={(id) => setMode(id as Mode)}
              items={[
                { id: "suggestions", label: tr("Suggestions") },
                { id: "list", label: tr("From a list") },
                { id: "search", label: tr("Search all") },
              ]}
            />
          </div>

          {result && <div className="jobRecommendResult"><Notice onDismiss={() => setResult(null)}>{result}</Notice></div>}

          {mode === "suggestions" && (
            <>
              <p className="jobRecommendHint">{tr("Best matches first: approved, available professionals who are not on this job yet.")}</p>
              {suggError ? <div className="appsStateBox"><ErrorState message={suggError} onRetry={() => loadSuggestions(1)} /></div>
                : table(suggLoading && !sugg, <EmptyState title={tr("No suggestions")} text={tr("No approved, available professional matches this job right now. Try a list or search.")} />)}
              {sugg?.hasMore && (
                <div className="jobRecommendMore"><Button compact onClick={() => loadSuggestions(sugg.page + 1)} loading={suggLoading}>{tr("Show more")}</Button></div>
              )}
            </>
          )}

          {mode === "list" && (
            <>
              <div className="jobRecommendControls">
                <label className="appLabel" htmlFor="recommendList">{tr("Healthcare list")}</label>
                <select id="recommendList" className="jobSelect" value={listId} onChange={(e) => setListId(e.target.value)}>
                  <option value="">{lists ? (lists.length ? tr("Choose a list") : tr("No lists yet")) : tr("Loading lists...")}</option>
                  {(lists ?? []).map((l) => <option key={l.id} value={l.id}>{l.name} ({l.memberCount})</option>)}
                </select>
                {preview && (
                  <span className="jobRecommendSummary">
                    {preview.eligibleCount} of {preview.items.length} {tr("can be sent")}
                  </span>
                )}
              </div>
              {listError ? <div className="appsStateBox"><ErrorState message={listError} /></div>
                : listId ? table(listLoading && !preview, <EmptyState title={tr("This list is empty")} text={tr("Add professionals to it from the Talent pool.")} />)
                : <div className="appsStateBox"><p className="uiMuted">{tr("Pick a saved list to see who can be sent to this job.")}</p></div>}
            </>
          )}

          {mode === "search" && (
            <>
              <form className="jobRecommendControls" role="search" onSubmit={(e) => { e.preventDefault(); void runSearch(); }}>
                <div className="appsSearch">
                  <svg className="appsSearchIcon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
                  </svg>
                  <input type="search" className="appsSearchInput" placeholder={tr("Name, specialty or job title")} aria-label={tr("Search approved professionals")} value={query} onChange={(e) => setQuery(e.target.value)} />
                </div>
                <Button compact type="submit" loading={searchLoading}>{tr("Search")}</Button>
              </form>
              {searchError ? <div className="appsStateBox"><ErrorState message={searchError} /></div>
                : searchRows ? table(searchLoading, <EmptyState title={tr("No one found")} text={tr("Only approved, available professionals are shown. Try another name or specialty.")} />)
                : <div className="appsStateBox"><p className="uiMuted">{tr("Search approved, available professionals by name or specialty.")}</p></div>}
            </>
          )}

          <div className="jobRecommendFooter">
            <span className="appHint">{selectedEligible.length ? tr("{n} selected", { n: selectedEligible.length }) : tr("Select professionals to send.")}</span>
            <div className="jobRecommendActions">
              {mode === "list" && preview && preview.eligibleCount > 0 && (
                <Button onClick={() => askSend("all-eligible")}>{tr("Recommend all eligible (")}{preview.eligibleCount})</Button>
              )}
              <Button variant="primary" disabled={!selectedEligible.length} onClick={() => askSend(selectedEligible)}>
                {tr("Recommend selected")}{selectedEligible.length ? ` (${selectedEligible.length})` : ""}
              </Button>
            </div>
          </div>
        </>
      )}

      {pending && (
        <ConfirmDialog
          title={tr("Send {people} to {hospital}?", { people: people(pending.count), hospital: hospitalName })}
          message={<>{tr("They appear anonymously: the hospital sees a candidate code, job title, specialty and years of experience, never the name.")}{mode === "list" ? tr(" Anyone who is not eligible is skipped.") : ""}</>}
          confirmLabel={tr("Send {n}", { n: pending.count })}
          busy={sending}
          error={sendError}
          onConfirm={confirmSend}
          onCancel={() => { if (!sending) setPending(null); }}
        />
      )}
    </Card>
  );
}
