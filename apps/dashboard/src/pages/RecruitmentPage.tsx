import { tr } from "../i18n";
import { useCallback, useEffect, useState } from "react";
import type { RecruitmentCase, RecruitmentFilterOptions, RecruitmentListResponse, RecruitmentStage } from "../types";
import { getRecruitment, getRecruitmentFilters } from "../api";
import { useRouter } from "../router";
import { Card, EmptyState, ErrorState, PageHeader, Pagination, Tabs } from "../components/ui";
import { RecruitmentJobsView } from "../components/RecruitmentJobsView";
import { Notice } from "../components/JobCandidatesTab";
import { RecruitmentStages, RecruitmentTable } from "../components/RecruitmentTable";
import { RecruitmentPanel } from "../components/RecruitmentPanel";
import { getLang } from "../i18n";

const LIMIT = 20;

/**
 * Recruitment workspace: every recruitment case on one page.
 * Stage, permissions and next action come from GET /admin/recruitment; filters live in the URL.
 */
type View = "jobs" | "tracking";
const TRACKING_PARAMS = ["stage", "outcome", "hospital", "job", "specialty", "mine", "q", "page"];

/** Recruitment: "Jobs & Matching" (job-centric) and "Recruitment Tracking" (every case by stage). */
export function RecruitmentPage() {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const explicit = params.get("view");
  const view: View = explicit === "jobs" || explicit === "tracking" ? explicit : TRACKING_PARAMS.some((k) => params.has(k)) ? "tracking" : "jobs";
  return (
    <div className="appsPage rwPage">
      <PageHeader title={tr("Recruitment")} subtitle={tr("Find candidates for each job, then follow every case to the final outcome.")} />
      <div className="rwViews">
        <Tabs
          ariaLabel={tr("Recruitment views")}
          active={view}
          onChange={(id) => navigate(`/recruitment?view=${id}`)}
          items={[
            { id: "jobs", label: tr("Jobs & Matching") },
            { id: "tracking", label: tr("Recruitment Tracking") },
          ]}
        />
      </div>
      {view === "jobs" ? <RecruitmentJobsView /> : <RecruitmentTracking />}
    </div>
  );
}

function RecruitmentTracking() {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const stage = (params.get("stage") || "") as RecruitmentStage | "";
  const outcome = params.get("outcome") || "";
  const facilityId = params.get("hospital") || "";
  const jobId = params.get("job") || "";
  const specialtyId = params.get("specialty") || "";
  const categoryId = params.get("category") || "";
  const levelId = params.get("level") || "";
  const needsAction = params.get("mine") === "1";
  const q = params.get("q") || "";
  const page = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);

  const [data, setData] = useState<RecruitmentListResponse | null>(null);
  const [filters, setFilters] = useState<RecruitmentFilterOptions | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [panelId, setPanelId] = useState<string | null>(null);
  const [text, setText] = useState(q);

  const setParam = (changes: Record<string, string>) => {
    const p = new URLSearchParams(search);
    for (const [k, v] of Object.entries(changes)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    if (!("page" in changes)) p.delete("page");
    p.set("view", "tracking");
    navigate(`/recruitment?${p.toString()}`);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await getRecruitment({ stage, outcome: stage === "COMPLETED" ? outcome : "", facilityId, jobId, specialtyId, categoryId, rankId: levelId, needsAction, q, page, limit: LIMIT });
      setData(r);
    } catch (e: any) {
      setError(e.message || tr("Could not load recruitment."));
    } finally {
      setLoading(false);
    }
  }, [stage, outcome, facilityId, jobId, specialtyId, categoryId, levelId, needsAction, q, page]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { getRecruitmentFilters().then(setFilters).catch(() => setFilters(null)); }, []);
  useEffect(() => setText(q), [q]);

  const ar = getLang() === "ar";
  const jobs = (filters?.jobs ?? []).filter((j) => !facilityId || j.hospitalId === facilityId);
  const hasFilters = !!(stage || outcome || facilityId || jobId || specialtyId || categoryId || levelId || needsAction || q);

  const afterChange = async (message: string) => {
    setNotice(message || null);
    await load();
  };

  return (
    <>

      <RecruitmentStages counts={data?.meta.stages ?? null} active={stage} loading={loading && !data} onSelect={(s) => setParam({ stage: s, outcome: "" })} />

      {notice && <Notice onDismiss={() => setNotice(null)}>{notice}</Notice>}

      <Card>
        <form
          className="rwFilters"
          role="search"
          onSubmit={(e) => { e.preventDefault(); setParam({ q: text.trim() }); }}
        >
          <input
            type="search"
            className="appsSearchInput jcSearch"
            placeholder={tr("Search name, code, job or hospital")}
            aria-label={tr("Search recruitment")}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => text.trim() !== q && setParam({ q: text.trim() })}
          />
          <select className="jcFilter" aria-label={tr("Hospital")} value={facilityId} onChange={(e) => setParam({ hospital: e.target.value, job: "" })}>
            <option value="">{tr("All hospitals")}</option>
            {(filters?.hospitals ?? []).map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
          <select className="jcFilter" aria-label={tr("Job")} value={jobId} onChange={(e) => setParam({ job: e.target.value })}>
            <option value="">{tr("All jobs")}</option>
            {jobs.map((j) => <option key={j.id} value={j.id}>{j.title} · {j.ref}</option>)}
          </select>
          <select className={`jcFilter${categoryId ? " jcFilterOn" : ""}`} aria-label={tr("Category")} value={categoryId} onChange={(e) => setParam({ category: e.target.value, level: "" })}>
            <option value="">{tr("All categories")}</option>
            {(filters?.categories ?? []).map((c) => <option key={c.id} value={c.id}>{ar && c.nameAr ? c.nameAr : c.nameEn}</option>)}
          </select>
          <select className={`jcFilter${levelId ? " jcFilterOn" : ""}`} aria-label={tr("Job level")} value={levelId} onChange={(e) => setParam({ level: e.target.value })} disabled={!categoryId}>
            <option value="">{categoryId ? tr("All levels") : tr("Choose a category first")}</option>
            {((filters?.categories ?? []).find((c) => c.id === categoryId)?.ranks ?? []).map((r) => <option key={r.id} value={r.id}>{ar && r.nameAr ? r.nameAr : r.nameEn}</option>)}
          </select>
          <select className="jcFilter" aria-label={tr("Specialty")} value={specialtyId} onChange={(e) => setParam({ specialty: e.target.value })}>
            <option value="">{tr("All specialties")}</option>
            {(filters?.specialties ?? []).map((s) => <option key={s.id} value={s.id}>{ar && s.nameAr ? s.nameAr : s.nameEn}</option>)}
          </select>
          {stage === "COMPLETED" && (
            <select className="jcFilter" aria-label={tr("Outcome")} value={outcome} onChange={(e) => setParam({ outcome: e.target.value })}>
              <option value="">{tr("All outcomes")}</option>
              <option value="HIRED">{tr("Hired")}</option>
              <option value="CLOSED_WITHOUT_HIRE">{tr("Closed without hire")}</option>
            </select>
          )}
          <label className="rwToggle">
            <input type="checkbox" checked={needsAction} onChange={(e) => setParam({ mine: e.target.checked ? "1" : "" })} />
            <span>{tr("Needs my action")}{data ? ` (${data.meta.needsAction})` : ""}</span>
          </label>
          {hasFilters && (
            <button type="button" className="appsLinkButton" onClick={() => navigate("/recruitment?view=tracking")}>{tr("Clear filters")}</button>
          )}
        </form>

        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <RecruitmentTable
              rows={data?.items ?? []}
              loading={loading}
              onOpen={(c: RecruitmentCase) => setPanelId(c.id)}
              empty={<EmptyState title={hasFilters ? tr("Nobody matches these filters") : tr("No recruitment cases yet")} text={hasFilters ? undefined : tr("Cases appear here when doctors apply or you add candidates from the database.")} />}
            />
            {data && <Pagination page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} onPage={(p) => setParam({ page: String(p) })} />}
          </>
        )}
      </Card>

      {panelId && <RecruitmentPanel candidateId={panelId} onClose={() => setPanelId(null)} onChanged={(m) => void afterChange(m)} />}
    </>
  );
}
