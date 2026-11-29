import { getLang, tr } from "../i18n";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { CandidateSuggestion, HcOptions, HcRow, HcSavedSearch, RecruitmentJobSummary, RecruitmentListResponse } from "../types";
import {
  forwardCandidates,
  getCandidateSuggestions,
  getHcOptions,
  getHcSavedSearches,
  getJobCandidates,
  getRecruitment,
  getRecruitmentJob,
  recommendCandidates,
  rejectCandidate,
  searchHealthcare,
} from "../api";
import { useRouter } from "../router";
import { ActionBar, Button, Card, ConfirmDialog, DataTable, EmptyState, ErrorState, LoadingState, PageHeader, Pagination, StatusPill, Tabs, type DataColumn } from "../components/ui";
import { Notice } from "../components/JobCandidatesTab";
import { RecruitmentTable } from "../components/RecruitmentTable";
import { RecruitmentPanel } from "../components/RecruitmentPanel";
import { formatDate } from "../lib/format";
import { JobSavedLists } from "../components/JobSavedLists";
import { MatchChips, Person, ProfileLink, RankChip, levelRelation, useSelectAndForward, yearsText } from "../components/jobMatching";

type Tab = "applicants" | "recommended" | "lists" | "pool" | "forwarded";
const TABS: Tab[] = ["applicants", "recommended", "lists", "pool", "forwarded"];

const nameOf = (n: { nameEn: string; nameAr: string | null } | null | undefined) => (n ? (getLang() === "ar" && n.nameAr ? n.nameAr : n.nameEn) : "");
/**
 * Job matching workspace (/recruitment/jobs/:id): everything needed to fill one job.
 * Applicants → "Approve & forward"; rule-based recommendations and the talent pool → "Select & forward"
 * (the existing recommend endpoint: candidates go straight to the hospital, anonymously, source kept internal);
 * Forwarded → the shared recruitment table and panel.
 */
export function RecruitmentJobPage({ jobId }: { jobId: string }) {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const tabParam = params.get("tab") as Tab | null;
  const tab: Tab = tabParam && TABS.includes(tabParam) ? tabParam : "applicants";

  const [job, setJob] = useState<RecruitmentJobSummary | null>(null);
  const [jobError, setJobError] = useState<string | null>(null);
  const [onJob, setOnJob] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  const loadJob = useCallback(async () => {
    setJobError(null);
    try {
      const [j, cands] = await Promise.all([getRecruitmentJob(jobId), getJobCandidates(jobId)]);
      setJob(j);
      setOnJob(new Set(cands.items.map((c) => c.doctor.id)));
    } catch (e: any) {
      setJobError(e.message || tr("Could not load the job."));
    }
  }, [jobId]);
  useEffect(() => { void loadJob(); }, [loadJob]);

  const changed = async (message: string) => {
    if (message) setNotice(message);
    setVersion((v) => v + 1);
    await loadJob();
  };
  const setTab = (t: Tab) => navigate(`/recruitment/jobs/${jobId}?tab=${t}`, { replace: true });

  if (jobError && !job) return <div className="appsPage"><ErrorState message={jobError} onRetry={loadJob} /></div>;
  if (!job) return <div className="appsPage"><LoadingState text={tr("Loading...")} /></div>;

  const isPublished = job.status === "PUBLISHED";
  const place = [nameOf(job.city), nameOf(job.country)].filter(Boolean).join(", ");

  return (
    <div className="appsPage rwPage rjWorkspace">
      <PageHeader
        back={{ label: tr("Jobs & Matching"), to: "/recruitment?view=jobs" }}
        title={job.title}
        meta={<StatusPill value={job.status} kind="job" />}
        subtitle={<><bdi>{job.ref}</bdi> · {job.hospital.name} · {place}</>}
        actions={<Button compact onClick={() => navigate(`/jobs/${job.id}`)}>{tr("Open job details")}</Button>}
      />

      <Card className="rjSummary">
        <dl className="rjFacts">
          <div><dt>{tr("Hospital")}</dt><dd>{job.hospital.name}</dd></div>
          <div><dt>{tr("Location")}</dt><dd>{place || "—"}</dd></div>
          <div><dt>{tr("Category")}</dt><dd>{nameOf(job.category) || tr("Not set")}</dd></div>
          <div><dt>{tr("Required level")}</dt><dd title={job.level?.descriptionEn ?? undefined}>{nameOf(job.level) || tr("Not set")}</dd></div>
          <div><dt>{tr("Specialty")}</dt><dd>{nameOf(job.specialty)}</dd></div>
          <div><dt>{tr("Minimum experience")}</dt><dd>{job.minYearsExperience == null ? "—" : yearsText(job.minYearsExperience)}</dd></div>
          <div><dt>{tr("Vacancies")}</dt><dd>{job.vacancies}</dd></div>
          <div><dt>{tr("Published")}</dt><dd>{job.publishedAt ? formatDate(job.publishedAt) : "—"}</dd></div>
        </dl>
        <div className="rjCounts">
          <span><b>{job.applicants}</b> {tr("Applicants")}</span>
          <span><b>{job.awaitingReview}</b> {tr("Awaiting review")}</span>
          <span><b>{job.forwarded}</b> {tr("Forwarded")}</span>
          <span><b>{job.active}</b> {tr("Active")}</span>
          <span><b>{job.hired}</b> {tr("Hired")}</span>
        </div>
        {job.candidateRequest ? (
          <p className={`rjRequest ${job.candidateRequest.fulfilled ? "" : "rjRequestOpen"}`}>
            {tr("The hospital asked for {total} more candidates on {date}. Sent so far: {n} of {total}.", {
              total: job.candidateRequest.quantity,
              n: job.candidateRequest.delivered,
              date: formatDate(job.candidateRequest.requestedAt),
            })}
            {job.candidateRequest.note && <><br /><span className="uiCellSecondary">{tr("Hospital note")}: {job.candidateRequest.note}</span></>}
          </p>
        ) : job.moreCandidatesRequestedAt && (
          <p className={`rjRequest ${job.outstandingRequest ? "rjRequestOpen" : ""}`}>
            {job.outstandingRequest
              ? tr("The hospital asked for more candidates on {date}. No candidate has been sent since.", { date: formatDate(job.moreCandidatesRequestedAt) })
              : tr("The hospital asked for more candidates on {date}. Candidates have been sent since.", { date: formatDate(job.moreCandidatesRequestedAt) })}
          </p>
        )}
        {!isPublished && <p className="rjRequest">{tr("This job is not live. Candidates can be sent only while it is published.")}</p>}
      </Card>

      {notice && <Notice onDismiss={() => setNotice(null)}>{notice}</Notice>}

      <Card>
        <div className="jcTabs">
          <Tabs
            ariaLabel={tr("Candidate sources")}
            active={tab}
            onChange={(id) => setTab(id as Tab)}
            items={[
              { id: "applicants", label: tr("Job applicants"), count: job.applicants },
              { id: "recommended", label: tr("System recommendations"), count: job.recommendations },
              { id: "lists", label: tr("Saved lists") },
              { id: "pool", label: tr("Search the database") },
              { id: "forwarded", label: getLang() === "ar" ? "المرسلون للمستشفى" : "Forwarded to the hospital", count: job.forwarded },
            ]}
          />
        </div>
        {tab === "applicants" && <CaseList key={`a${version}`} job={job} mode="applicants" onChanged={changed} />}
        {tab === "recommended" && <Recommended key={`r${version}`} job={job} onJob={onJob} onChanged={changed} />}
        {tab === "lists" && <JobSavedLists key={`l${version}`} job={job} onChanged={changed} />}
        {tab === "pool" && <TalentPool key={`p${jobId}`} job={job} onJob={onJob} onChanged={changed} />}
        {tab === "forwarded" && <CaseList key={`f${version}`} job={job} mode="forwarded" onChanged={changed} />}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Applicants and Forwarded: the shared recruitment table + panel, filtered for this job.
// ---------------------------------------------------------------------------
function CaseList({ job, mode, onChanged }: { job: RecruitmentJobSummary; mode: "applicants" | "forwarded"; onChanged: (m: string) => Promise<void> }) {
  const [data, setData] = useState<RecruitmentListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState<"forward" | "reject" | null>(null);
  const [confirm, setConfirm] = useState<"forward" | "reject" | null>(null);
  const [note, setNote] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [panelId, setPanelId] = useState<string | null>(null);
  const isPublished = job.status === "PUBLISHED";

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getRecruitment(mode === "applicants" ? { jobId: job.id, source: "APPLIED", q, page, limit: 20 } : { jobId: job.id, forwarded: true, q, page, limit: 20 }));
    } catch (e: any) {
      setError(e.message || tr("Could not load candidates."));
    } finally {
      setLoading(false);
    }
  }, [job.id, mode, q, page]);
  useEffect(() => { void load(); }, [load]);

  const run = async () => {
    const kind = confirm;
    if (!kind) return;
    setBusy(kind);
    setActionError(null);
    let done = 0;
    try {
      if (kind === "forward") {
        const r = await forwardCandidates(selected);
        done = r.forwarded;
      } else {
        for (const id of selected) {
          await rejectCandidate(id, note.trim() || undefined);
          done += 1;
        }
      }
      setConfirm(null);
      setNote("");
      setSelected([]);
      await onChanged(kind === "forward" ? tr("{n} approved and sent to {hospital}.", { n: done, hospital: job.hospital.name }) : tr("{n} rejected. They will not be sent to the hospital.", { n: done }));
    } catch (e: any) {
      setActionError(e.message || tr("The action failed. Nothing else was changed."));
      if (done) await load();
    } finally {
      setBusy(null);
    }
  };

  const selectable = mode === "applicants" && isPublished;
  return (
    <>
      <form className="jcTools" role="search" onSubmit={(e) => { e.preventDefault(); setPage(1); void load(); }}>
        <input type="search" className="appsSearchInput jcSearch" placeholder={tr("Search name, code or specialty")} aria-label={tr("Search candidates")} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <span className="jcToolsNote">
          {mode === "applicants" ? tr("Doctors who applied to this job. Open one to see the profile, CV and documents.") : tr("Every candidate sent to the hospital for this job, whatever the source.")}{" "}
          {tr("The hospital never sees how a candidate reached the job.")}
        </span>
      </form>
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <>
          <RecruitmentTable
            rows={data?.items ?? []}
            loading={loading}
            showJob={false}
            onOpen={(c) => setPanelId(c.id)}
            selectable={selectable}
            selectedIds={selected}
            onSelect={setSelected}
            empty={<EmptyState title={q ? tr("Nobody matches this search") : mode === "applicants" ? tr("No applicants yet") : tr("No candidate sent yet")} text={mode === "forwarded" && !q ? tr("Approve applicants or select professionals from the recommendations or the database.") : undefined} />}
          />
          {data && <Pagination page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} onPage={setPage} />}
        </>
      )}

      {selectable && (
        <ActionBar count={selected.length} onClear={() => setSelected([])}>
          <button type="button" className="appsBarSecondary" onClick={() => { setActionError(null); setConfirm("reject"); }} disabled={busy !== null}>{tr("Reject selected")}</button>
          <button type="button" className="appsBarPrimary" onClick={() => { setActionError(null); setConfirm("forward"); }} disabled={busy !== null}>{tr("Approve & forward ({n})", { n: selected.length })}</button>
        </ActionBar>
      )}

      {confirm === "forward" && (
        <ConfirmDialog
          title={tr("Approve and send {n} to {hospital}?", { n: selected.length, hospital: job.hospital.name })}
          message={tr("They appear anonymously: the hospital sees a candidate code, job title, specialty and years of experience, never the name.")}
          confirmLabel={tr("Approve & forward")}
          busy={busy === "forward"}
          error={actionError}
          onConfirm={run}
          onCancel={() => { if (!busy) setConfirm(null); }}
        />
      )}
      {confirm === "reject" && (
        <ConfirmDialog
          title={selected.length === 1 ? tr("Reject this candidate?") : tr("Reject {n} candidates?", { n: selected.length })}
          message={tr("Doctors who applied are told they were not selected. The note is internal.")}
          confirmLabel={tr("Reject")}
          danger
          busy={busy === "reject"}
          error={actionError}
          reasonLabel={tr("Internal note")}
          reason={note}
          onReason={setNote}
          onConfirm={run}
          onCancel={() => { if (!busy) setConfirm(null); }}
        />
      )}
      {panelId && <RecruitmentPanel candidateId={panelId} onClose={() => setPanelId(null)} onChanged={(m) => void onChanged(m).then(load)} />}
    </>
  );
}

function Recommended({ job, onJob, onChanged }: { job: RecruitmentJobSummary; onJob: Set<string>; onChanged: (m: string) => Promise<void> }) {
  const [data, setData] = useState<{ items: CandidateSuggestion[]; page: number; hasMore: boolean; total?: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sf = useSelectAndForward(job, onChanged);

  const load = useCallback(async (page: number) => {
    setLoading(true);
    setError(null);
    try {
      const r = await getCandidateSuggestions(job.id, page);
      setData((prev) => (page === 1 || !prev ? r : { ...r, items: [...prev.items, ...r.items] }));
    } catch (e: any) {
      setError(e.message || tr("Could not load recommendations."));
    } finally {
      setLoading(false);
    }
  }, [job.id]);
  useEffect(() => { if (job.status === "PUBLISHED") void load(1); }, [load, job.status]);

  if (job.status !== "PUBLISHED") return <div className="appsStateBox"><p className="uiMuted">{tr("Recommendations open when the job is live.")}</p></div>;

  const columns: DataColumn<CandidateSuggestion>[] = [
    { key: "who", header: tr("Professional"), render: (s) => <Person name={s.fullName} sub={s.jobTitle || s.specialty || undefined} /> },
    { key: "specialty", header: tr("Specialty"), render: (s) => <span className="appsCellText">{s.specialty ?? "—"}</span> },
    { key: "level", header: tr("Level"), render: (s) => <div className="appsCell"><span className="uiCellPrimary">{s.rank ?? tr("Not set")}</span><RankChip status={s.rankStatus} label={s.rankLabel} /></div> },
    { key: "years", header: tr("Experience"), render: (s) => <span className="appsCellText">{yearsText(s.yearsOfExperience)}</span> },
    {
      key: "why",
      header: tr("Why recommended"),
      render: (s) =>
        onJob.has(s.doctorId) ? <StatusPill label={tr("Already on this job")} tone="neutral" /> : (
          <MatchChips codes={s.matchedOn} />
        ),
    },
    {
      key: "profile",
      header: tr("Profile"),
      render: (s) => (
        <span className="uiCellSecondary">
          {tr("{q} qualifications · {l} licenses · {d} documents", { q: s.qualifications ?? 0, l: s.licenses ?? 0, d: s.documents ?? 0 })}
        </span>
      ),
    },
    { key: "open", header: "", render: (s) => <ProfileLink doctorId={s.doctorId} /> },
  ];

  return (
    <>
      <p className="jobRecommendHint">
        {tr("Rule-based, not a score: approved, available professionals of this job's category with this specialty (main or additional), ordered by main specialty, then professionals whose level matches the job's required level, enough experience and wanting this country. A different level is not excluded: the Level column states exactly how it differs.")}
        {data?.total != null && <> {tr("{n} found.", { n: data.total })}</>}
      </p>
      {error ? (
        <ErrorState message={error} onRetry={() => load(1)} />
      ) : (
        <DataTable
          caption={tr("System recommendations")}
          columns={columns}
          rows={data?.items ?? []}
          getRowKey={(s) => s.doctorId}
          rowLabel={(s) => s.fullName}
          loading={loading && !data}
          selectable
          isRowSelectable={(s) => !onJob.has(s.doctorId)}
          selectedIds={sf.selected}
          onSelect={(ids) => { sf.remember((data?.items ?? []).map((x) => ({ id: x.doctorId, name: x.fullName }))); sf.setSelected(ids); }}
          empty={<EmptyState title={tr("No recommendations")} text={tr("No approved, available professional matches this job's specialty right now. Search the database instead.")} />}
        />
      )}
      {data?.hasMore && <div className="jobRecommendMore"><Button compact onClick={() => load(data.page + 1)} loading={loading}>{tr("Show more")}</Button></div>}
      {sf.bar}
      {sf.dialog}
    </>
  );
}

// ---------------------------------------------------------------------------
// Talent pool: the existing healthcare search (approved professionals only), preselected from the job.
// ---------------------------------------------------------------------------
function TalentPool({ job, onJob, onChanged }: { job: RecruitmentJobSummary; onJob: Set<string>; onChanged: (m: string) => Promise<void> }) {
  const [options, setOptions] = useState<HcOptions | null>(null);
  const [form, setForm] = useState({
    q: "",
    healthcareType: job.category?.slug ?? "",
    rank: job.level?.slug ?? "",
    specialty: job.specialty.slug,
    destination: job.country.slug,
    residence: "",
    minYears: job.minYearsExperience != null ? String(job.minYearsExperience) : "",
    available: true,
    hasCertificates: false,
  });
  const [applied, setApplied] = useState(form);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<HcRow[] | null>(null);
  const [meta, setMeta] = useState<{ page: number; totalPages: number; total: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sf = useSelectAndForward(job, async (m) => { await onChanged(m); void load(); });

  useEffect(() => { getHcOptions().then(setOptions).catch(() => setOptions(null)); }, []);
  // Saved searches are the admin's own dynamic filters (not lists): running one replaces the job-based filters.
  const [saved, setSaved] = useState<HcSavedSearch[] | null>(null);
  const [savedId, setSavedId] = useState("");
  useEffect(() => { getHcSavedSearches().then(setSaved).catch(() => setSaved([])); }, []);
  const savedSearch = (saved ?? []).find((x) => x.id === savedId) ?? null;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const p = new URLSearchParams({ pool: "1", page: String(page), limit: "20" });
      if (savedSearch) {
        for (const [k, v] of Object.entries(savedSearch.filters ?? {})) {
          if (k === "status" || v === undefined || v === null || v === "") continue;
          p.set(k, Array.isArray(v) ? v.join(",") : String(v));
        }
      } else {
      if (applied.q.trim()) p.set("q", applied.q.trim());
      if (applied.healthcareType) p.set("healthcareType", applied.healthcareType);
      if (applied.rank) p.set("rank", applied.rank);
      if (applied.specialty) p.set("specialty", applied.specialty);
      if (applied.destination) p.set("destination", applied.destination);
      if (applied.residence) p.set("residence", applied.residence);
      if (applied.minYears) p.set("minYears", applied.minYears);
      if (applied.available) p.set("available", "true");
      if (applied.hasCertificates) p.set("hasCertificates", "true");
      }
      const r = await searchHealthcare(p);
      setRows(r.data);
      setMeta({ page: r.meta.page, totalPages: r.meta.totalPages, total: r.meta.total });
    } catch (e: any) {
      setError(e.message || tr("Search failed."));
    } finally {
      setLoading(false);
    }
  }, [applied, page, savedSearch]);
  useEffect(() => { void load(); }, [load]);

  const blocked = (h: HcRow): string | null =>
    onJob.has(h.id) ? tr("Already on this job") : job.category?.slug && h.healthcareType?.slug && h.healthcareType.slug !== job.category.slug ? tr("Different professional category") : !h.isAvailable ? tr("Not available") : h.yearsOfExperience == null ? tr("No experience recorded") : null;

  const columns: DataColumn<HcRow>[] = [
    { key: "who", header: tr("Professional"), render: (h) => <Person name={h.name} sub={h.jobTitle || undefined} /> },
    { key: "specialty", header: tr("Specialty"), render: (h) => <span className="appsCellText">{h.specialty ?? "—"}</span> },
    { key: "level", header: tr("Level"), render: (h) => { const rel = levelRelation(job, h); return <div className="appsCell"><span className="uiCellPrimary">{h.rank?.name ?? tr("Not set")}</span><RankChip status={rel.status} label={rel.label} /></div>; } },
    { key: "years", header: tr("Experience"), render: (h) => <span className="appsCellText">{yearsText(h.yearsOfExperience)}</span> },
    { key: "residence", header: tr("Lives in"), render: (h) => <span className="appsCellText">{h.residence ?? "—"}</span> },
    {
      key: "docs",
      header: tr("Documents"),
      render: (h) => <span className="uiCellSecondary">{[h.hasCv ? tr("CV") : null, tr("{n} qualifications", { n: h.qualifications }), tr("{n} certificates", { n: h.certificates })].filter(Boolean).join(" · ")}</span>,
    },
    { key: "state", header: tr("Can be sent"), render: (h) => { const b = blocked(h); return b ? <StatusPill label={b} tone="neutral" /> : <StatusPill label={tr("Eligible")} tone="success" />; } },
    { key: "open", header: "", render: (h) => <ProfileLink doctorId={h.id} /> },
  ];

  const specialties = (options?.specialties ?? []).filter((s) => !form.healthcareType || (s as any).healthcareTypes?.includes(form.healthcareType));
  const set = (k: keyof typeof form, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <>
      {saved && saved.length > 0 && (
        <div className="rwFilters">
          <select className="jcFilter" aria-label={tr("Saved search")} value={savedId} onChange={(e) => { setSavedId(e.target.value); setPage(1); }}>
            <option value="">{tr("Use the job filters below")}</option>
            {saved.map((x) => <option key={x.id} value={x.id}>{tr("Saved search: {name}", { name: x.name })}</option>)}
          </select>
          {savedSearch && <span className="jcToolsNote">{tr("Showing your saved search. Approved professionals only.")}</span>}
        </div>
      )}
      {!savedSearch && <form className="rwFilters rjPoolFilters" role="search" onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied(form); }}>
        <input type="search" className="appsSearchInput jcSearch" placeholder={tr("Name, job title or qualification")} aria-label={tr("Search approved professionals")} value={form.q} onChange={(e) => set("q", e.target.value)} />
        <select key={options ? "c1" : "c0"} className="jcFilter" aria-label={tr("Category")} value={form.healthcareType} onChange={(e) => setForm((f) => ({ ...f, healthcareType: e.target.value, rank: "", specialty: "" }))}>
          <option value="">{tr("All categories")}</option>
          {(options?.healthcareTypes ?? []).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <select key={options ? "k1" : "k0"} className="jcFilter" aria-label={tr("Level")} value={form.rank} onChange={(e) => set("rank", e.target.value)}>
          <option value="">{tr("All levels")}</option>
          <option value="not-set">{tr("Level not set")}</option>
          {(options?.ranks ?? []).filter((r) => !form.healthcareType || r.healthcareTypes.includes(form.healthcareType)).map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
        <select key={options ? "s1" : "s0"} className="jcFilter" aria-label={tr("Specialty")} value={form.specialty} onChange={(e) => set("specialty", e.target.value)}>
          <option value="">{tr("All specialties")}</option>
          {specialties.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <select key={options ? "d1" : "d0"} className="jcFilter" aria-label={tr("Wants to work in")} value={form.destination} onChange={(e) => set("destination", e.target.value)}>
          <option value="">{tr("Any destination")}</option>
          {(options?.destinations ?? []).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <select key={options ? "r1" : "r0"} className="jcFilter" aria-label={tr("Lives in")} value={form.residence} onChange={(e) => set("residence", e.target.value)}>
          <option value="">{tr("Any residence")}</option>
          {(options?.worldCountries ?? []).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <input type="number" min={0} max={60} className="jcFilter rjYears" aria-label={tr("Minimum years of experience")} placeholder={tr("Min. years")} value={form.minYears} onChange={(e) => set("minYears", e.target.value)} />
        <label className="rwToggle"><input type="checkbox" checked={form.available} onChange={(e) => set("available", e.target.checked)} /><span>{tr("Available only")}</span></label>
        <label className="rwToggle"><input type="checkbox" checked={form.hasCertificates} onChange={(e) => set("hasCertificates", e.target.checked)} /><span>{tr("Has certificates")}</span></label>
        <Button compact type="submit" loading={loading}>{tr("Search")}</Button>
      </form>}
      <p className="jobRecommendHint">{tr("Approved professionals only. Filters start from this job; change them freely.")}</p>
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <>
          <DataTable
            caption={tr("Talent pool")}
            columns={columns}
            rows={rows ?? []}
            getRowKey={(h) => h.id}
            rowLabel={(h) => h.name}
            loading={loading}
            selectable={job.status === "PUBLISHED"}
            isRowSelectable={(h) => blocked(h) === null}
            selectedIds={sf.selected}
            onSelect={(ids) => { sf.remember((rows ?? []).map((x) => ({ id: x.id, name: x.name }))); sf.setSelected(ids); }}
            empty={<EmptyState title={tr("No one found")} text={tr("Try fewer filters.")} />}
          />
          {meta && <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onPage={setPage} />}
        </>
      )}
      {sf.bar}
      {sf.dialog}
    </>
  );
}
