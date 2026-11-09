import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AdminCandidate, CandidateStatus, CandidateSuggestion, HcList, RecommendEligibility, RecommendListResult } from "../types";
import {
  forwardCandidates,
  getCandidateSuggestions,
  getHcLists,
  getJobCandidates,
  getListPreview,
  recommendCandidates,
  recommendFromList,
  rejectCandidate,
  searchHealthcare,
} from "../api";
import { useRouter } from "../router";
import { ActionBar, Button, Card, ConfirmDialog, DataTable, EmptyState, ErrorState, StatusPill, Tabs, type DataColumn } from "./ui";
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
  ELIGIBLE: { label: "Eligible", short: "eligible", tone: "success" },
  ALREADY_CANDIDATE: { label: "Already a candidate", short: "already a candidate", tone: "neutral" },
  NOT_APPROVED: { label: "Not approved", short: "not approved", tone: "warning" },
  NOT_AVAILABLE: { label: "Not available", short: "not available", tone: "warning" },
  NO_EXPERIENCE: { label: "No experience recorded", short: "no experience recorded", tone: "warning" },
  NOT_IN_LIST: { label: "Not in the list", short: "no longer in the list", tone: "neutral" },
  NOT_FOUND: { label: "Not found", short: "not found", tone: "neutral" },
};

const years = (n: number | null | undefined) => (n == null ? "Experience not recorded" : `${n} ${n === 1 ? "year" : "years"}`);
const people = (n: number) => `${n} ${n === 1 ? "professional" : "professionals"}`;

/** "5 sent, 2 skipped (1 already a candidate, 1 not available)" */
export function recommendResultText(created: number, skipped: RecommendListResult["skipped"] = []): string {
  const sent = `${created} sent`;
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
      {onDismiss && <button type="button" className="appsLinkButton" onClick={onDismiss}>Dismiss</button>}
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
// Candidates tab
// ---------------------------------------------------------------------------
export function JobCandidatesTab({
  jobId,
  isPublished,
  hospitalName,
  onChanged,
}: {
  jobId: string;
  isPublished: boolean;
  hospitalName: string;
  /** Called after any change (forward, reject, recommend) so the page can refresh counts and history. */
  onChanged?: () => void;
}) {
  const { navigate } = useRouter();
  const [items, setItems] = useState<AdminCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState<"forward" | "reject" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectNote, setRejectNote] = useState("");
  const [side, setSide] = useState<AdminCandidate | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await getJobCandidates(jobId);
      setItems(res.items);
    } catch (e: any) {
      setError(e.message || "Could not load candidates.");
    } finally {
      setLoading(false);
    }
  }, [jobId]);
  useEffect(() => { void load(); }, [load]);

  const toReview = items.filter((c) => c.status === "PLATFORM_REVIEW");
  const withHospital = items.filter((c) => c.status !== "PLATFORM_REVIEW" && c.forwardedAt);
  const notSent = items.filter((c) => c.status !== "PLATFORM_REVIEW" && !c.forwardedAt);
  const count = (s: CandidateStatus) => items.filter((c) => c.status === s).length;
  const chips: Array<{ label: string; n: number; tone: string }> = [
    { label: "To review", n: toReview.length, tone: "warning" },
    { label: "With hospital", n: count("FORWARDED"), tone: "info" },
    { label: "Selected", n: count("SELECTED"), tone: "info" },
    { label: "Hired", n: count("HIRED"), tone: "success" },
    { label: "Not selected", n: count("NOT_SELECTED") + count("WITHDRAWN"), tone: "neutral" },
  ];
  const existingDoctorIds = useMemo(() => new Set(items.map((c) => c.doctor.id)), [items]);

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
      await afterChange(`${r.forwarded} ${r.forwarded === 1 ? "candidate was" : "candidates were"} sent to ${hospitalName}.`);
    } catch (e: any) {
      setActionError(e.message || "Could not forward the selected candidates.");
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
      await afterChange(`${done} ${done === 1 ? "candidate was" : "candidates were"} rejected. They will not be sent to the hospital.`);
    } catch (e: any) {
      setActionError(`${done ? `${done} rejected, then: ` : ""}${e.message || "Could not reject the selected candidates."}`);
      if (done) await load();
    } finally {
      setBusy(null);
    }
  };

  const open = (c: AdminCandidate) => (c.applicationId ? navigate(`/applications/${c.applicationId}`) : setSide(c));

  const reviewColumns: DataColumn<AdminCandidate>[] = [
    { key: "who", header: "Candidate", width: "34%", render: (c) => <PersonCell name={c.doctor.fullName} sub={c.candidateCode} /> },
    { key: "profile", header: "Profile", render: (c) => <PersonCell name={c.doctor.specialty} sub={years(c.doctor.yearsOfExperience)} /> },
    { key: "date", header: "Applied", width: 130, render: (c) => <span className="appsCellDate">{formatDate(c.createdAt)}</span> },
  ];
  const hospitalColumns: DataColumn<AdminCandidate>[] = [
    { key: "who", header: "Candidate", width: "34%", render: (c) => <PersonCell name={c.doctor.fullName} sub={`${c.candidateCode} · ${c.doctor.specialty}`} /> },
    { key: "source", header: "How they came", width: 150, render: (c) => <span className="appsCellText">{c.source === "APPLIED" ? "Applied" : "Recommended"}</span> },
    { key: "status", header: "Status", width: 150, render: (c) => <StatusPill value={c.status} kind="candidate" /> },
    { key: "date", header: "Sent", width: 130, render: (c) => <span className="appsCellDate">{formatDate(c.forwardedAt)}</span> },
  ];

  if (error && !items.length) return <ErrorState message={error} onRetry={load} />;

  return (
    <div className="jobCandidates">
      <div className="jobChips" aria-label="Candidate pipeline">
        {chips.map((c) => (
          <div key={c.label} className={`jobChip jobChip-${c.tone}`}>
            <span className="jobChipCount">{loading ? "–" : c.n}</span>
            <span className="jobChipLabel">{c.label}</span>
          </div>
        ))}
      </div>

      {notice && <Notice onDismiss={() => setNotice(null)}>{notice}</Notice>}
      {actionError && !rejectOpen && <Notice tone="danger" onDismiss={() => setActionError(null)}>{actionError}</Notice>}

      <Card flush className="jobTableCard" title="To review" subtitle="Doctors who applied. Check each one, then forward the good matches to the hospital.">
        <DataTable
          caption="Candidates to review"
          columns={reviewColumns}
          rows={toReview}
          loading={loading}
          getRowKey={(c) => c.id}
          rowLabel={(c) => c.doctor.fullName}
          onRowClick={open}
          selectable={isPublished}
          selectedIds={selected}
          onSelect={setSelected}
          empty={<EmptyState title="Nobody to review" text="New applications for this job will appear here." />}
        />
      </Card>

      <Card flush className="jobTableCard" title="With the hospital" subtitle={`Candidates ${hospitalName} can see, anonymously.`}>
        <DataTable
          caption="Candidates with the hospital"
          columns={hospitalColumns}
          rows={withHospital}
          loading={loading}
          getRowKey={(c) => c.id}
          rowLabel={(c) => c.doctor.fullName}
          onRowClick={open}
          empty={<EmptyState title="No candidates sent yet" text="Forward applicants or recommend professionals below." />}
        />
      </Card>

      {notSent.length > 0 && (
        <Card flush className="jobTableCard" title="Not sent to the hospital" subtitle="Rejected or withdrawn before the hospital saw them.">
          <DataTable
            caption="Candidates not sent"
            columns={[reviewColumns[0], { key: "status", header: "Status", width: 150, render: (c) => <StatusPill value={c.status} kind="candidate" /> }, reviewColumns[2]]}
            rows={notSent}
            getRowKey={(c) => c.id}
            rowLabel={(c) => c.doctor.fullName}
            onRowClick={open}
          />
        </Card>
      )}

      <RecommendCard jobId={jobId} isPublished={isPublished} hospitalName={hospitalName} existingDoctorIds={existingDoctorIds} onSent={afterChange} />

      {isPublished && (
        <ActionBar count={selected.length} onClear={() => setSelected([])}>
          <button type="button" className="appsBarSecondary" onClick={() => { setActionError(null); setRejectOpen(true); }} disabled={busy !== null}>
            Reject selected
          </button>
          <button type="button" className="appsBarPrimary" onClick={forwardSelected} disabled={busy !== null} aria-busy={busy === "forward" || undefined}>
            {busy === "forward" ? "Forwarding..." : `Forward selected (${selected.length})`}
          </button>
        </ActionBar>
      )}

      {rejectOpen && (
        <ConfirmDialog
          title={`Reject ${selected.length === 1 ? "this candidate" : `${selected.length} candidates`}?`}
          message={<>They will not be sent to {hospitalName}. Doctors who applied are told they were not selected. The note is internal.</>}
          confirmLabel="Reject"
          danger
          busy={busy === "reject"}
          error={actionError}
          reasonLabel="Internal note"
          reason={rejectNote}
          onReason={setRejectNote}
          onConfirm={rejectSelected}
          onCancel={() => { if (busy) return; setRejectOpen(false); setActionError(null); }}
        />
      )}

      {side && <CandidateDrawer candidate={side} onClose={() => setSide(null)} />}
    </div>
  );
}

/** Side panel for a recommended professional (no application to open). */
function CandidateDrawer({ candidate: c, onClose }: { candidate: AdminCandidate; onClose: () => void }) {
  const { navigate } = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const rows: Array<[string, ReactNode]> = [
    ["Candidate code", c.candidateCode],
    ["Specialty", c.doctor.specialty],
    ["Experience", years(c.doctor.yearsOfExperience)],
    ["How they came", c.source === "APPLIED" ? "Applied" : "Recommended by the platform"],
    ["Status", <StatusPill value={c.status} kind="candidate" />],
    ["Sent to the hospital", c.forwardedAt ? formatDate(c.forwardedAt) : "Not sent"],
  ];
  return (
    <div className="modalBackdrop jobDrawerBackdrop" role="presentation" onClick={onClose}>
      <aside className="jobDrawer" role="dialog" aria-modal="true" aria-labelledby="jobDrawerTitle" onClick={(e) => e.stopPropagation()}>
        <header className="jobDrawerHead">
          <h2 id="jobDrawerTitle" className="uiCardTitle">{c.doctor.fullName}</h2>
          <button type="button" className="uiBtnGhost" onClick={onClose} autoFocus aria-label="Close">Close</button>
        </header>
        <dl className="appFields jobDrawerFields">
          {rows.map(([k, v]) => (
            <div key={k} className="appField"><dt>{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
        {c.decisionNote && (
          <div className="appBlock">
            <h3 className="appSubheading">Internal note</h3>
            <p className="appNote">{c.decisionNote}</p>
          </div>
        )}
        <p className="appHint">The hospital sees only the code, specialty and experience until the doctor agrees to share their identity.</p>
        <Button variant="primary" className="appBlockBtn" onClick={() => navigate(`/healthcare-database/${c.doctor.id}`)}>Open full profile</Button>
      </aside>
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
      setSuggError(e.message || "Could not load suggestions.");
    } finally {
      setSuggLoading(false);
    }
  }, [jobId]);

  useEffect(() => {
    if (!isPublished) return;
    if (mode === "suggestions") void loadSuggestions(1);
    if (mode === "list" && !lists) getHcLists().then(setLists).catch((e) => setListError(e.message || "Could not load lists."));
  }, [mode, isPublished, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!listId) { setPreview(null); return; }
    let live = true;
    setListLoading(true);
    setListError(null);
    getListPreview(jobId, listId)
      .then((p) => live && setPreview(p))
      .catch((e) => live && setListError(e.message || "Could not load the list."))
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
        extra: h.residence ? `Lives in ${h.residence}` : undefined,
      })));
    } catch (e: any) {
      setSearchError(e.message || "Search failed.");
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
      setSendError(e.message || "Could not send the professionals.");
    } finally {
      setSending(false);
    }
  };

  const columns: DataColumn<PickRow>[] = [
    { key: "who", header: "Professional", width: "34%", render: (r) => <PersonCell name={r.name} sub={r.specialty ?? "Specialty not recorded"} /> },
    { key: "years", header: "Experience", width: 150, render: (r) => <span className="appsCellText">{years(r.years)}</span> },
    {
      key: "fit",
      header: mode === "suggestions" ? "Why suggested" : "Can be sent",
      render: (r) =>
        r.eligibility !== "ELIGIBLE" || mode !== "suggestions"
          ? <StatusPill label={ELIGIBILITY[r.eligibility].label} tone={ELIGIBILITY[r.eligibility].tone} />
          : r.extra,
    },
  ];

  const table = (loading: boolean, empty: ReactNode) => (
    <DataTable
      caption="Professionals to recommend"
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
      title="Recommend professionals"
      subtitle={`Send approved professionals to ${hospitalName}. They go straight to the hospital and appear anonymously.`}
    >
      {!isPublished ? (
        <div className="appsStateBox"><p className="uiMuted">Recommending opens when the job is live.</p></div>
      ) : (
        <>
          <div className="jobRecommendTabs">
            <Tabs
              ariaLabel="How to find professionals"
              active={mode}
              onChange={(id) => setMode(id as Mode)}
              items={[
                { id: "suggestions", label: "Suggestions" },
                { id: "list", label: "From a list" },
                { id: "search", label: "Search all" },
              ]}
            />
          </div>

          {result && <div className="jobRecommendResult"><Notice onDismiss={() => setResult(null)}>{result}</Notice></div>}

          {mode === "suggestions" && (
            <>
              <p className="jobRecommendHint">Best matches first: approved, available professionals who are not on this job yet.</p>
              {suggError ? <div className="appsStateBox"><ErrorState message={suggError} onRetry={() => loadSuggestions(1)} /></div>
                : table(suggLoading && !sugg, <EmptyState title="No suggestions" text="No approved, available professional matches this job right now. Try a list or search." />)}
              {sugg?.hasMore && (
                <div className="jobRecommendMore"><Button compact onClick={() => loadSuggestions(sugg.page + 1)} loading={suggLoading}>Show more</Button></div>
              )}
            </>
          )}

          {mode === "list" && (
            <>
              <div className="jobRecommendControls">
                <label className="appLabel" htmlFor="recommendList">Healthcare list</label>
                <select id="recommendList" className="jobSelect" value={listId} onChange={(e) => setListId(e.target.value)}>
                  <option value="">{lists ? (lists.length ? "Choose a list" : "No lists yet") : "Loading lists..."}</option>
                  {(lists ?? []).map((l) => <option key={l.id} value={l.id}>{l.name} ({l.memberCount})</option>)}
                </select>
                {preview && (
                  <span className="jobRecommendSummary">
                    {preview.eligibleCount} of {preview.items.length} can be sent
                  </span>
                )}
              </div>
              {listError ? <div className="appsStateBox"><ErrorState message={listError} /></div>
                : listId ? table(listLoading && !preview, <EmptyState title="This list is empty" text="Add professionals to it from the Talent pool." />)
                : <div className="appsStateBox"><p className="uiMuted">Pick a saved list to see who can be sent to this job.</p></div>}
            </>
          )}

          {mode === "search" && (
            <>
              <form className="jobRecommendControls" role="search" onSubmit={(e) => { e.preventDefault(); void runSearch(); }}>
                <div className="appsSearch">
                  <svg className="appsSearchIcon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
                  </svg>
                  <input type="search" className="appsSearchInput" placeholder="Name, specialty or job title" aria-label="Search approved professionals" value={query} onChange={(e) => setQuery(e.target.value)} />
                </div>
                <Button compact type="submit" loading={searchLoading}>Search</Button>
              </form>
              {searchError ? <div className="appsStateBox"><ErrorState message={searchError} /></div>
                : searchRows ? table(searchLoading, <EmptyState title="No one found" text="Only approved, available professionals are shown. Try another name or specialty." />)
                : <div className="appsStateBox"><p className="uiMuted">Search approved, available professionals by name or specialty.</p></div>}
            </>
          )}

          <div className="jobRecommendFooter">
            <span className="appHint">{selectedEligible.length ? `${selectedEligible.length} selected` : "Select professionals to send."}</span>
            <div className="jobRecommendActions">
              {mode === "list" && preview && preview.eligibleCount > 0 && (
                <Button onClick={() => askSend("all-eligible")}>Recommend all eligible ({preview.eligibleCount})</Button>
              )}
              <Button variant="primary" disabled={!selectedEligible.length} onClick={() => askSend(selectedEligible)}>
                Recommend selected{selectedEligible.length ? ` (${selectedEligible.length})` : ""}
              </Button>
            </div>
          </div>
        </>
      )}

      {pending && (
        <ConfirmDialog
          title={`Send ${people(pending.count)} to ${hospitalName}?`}
          message={<>They appear anonymously: the hospital sees a candidate code, job title, specialty and years of experience, never the name.{mode === "list" ? " Anyone who is not eligible is skipped." : ""}</>}
          confirmLabel={`Send ${pending.count}`}
          busy={sending}
          error={sendError}
          onConfirm={confirmSend}
          onCancel={() => { if (!sending) setPending(null); }}
        />
      )}
    </Card>
  );
}
