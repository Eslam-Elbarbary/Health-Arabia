import { tr } from "../i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { JobSavedList, ListPreview, ListPreviewItem, RecruitmentJobSummary } from "../types";
import { getJobSavedLists, getListMembersForJob, recommendFromList } from "../api";
import { useRouter } from "../router";
import { Button, DataTable, EmptyState, ErrorState, Pagination, StatusPill, Tabs, type DataColumn } from "./ui";
import { recommendResultText } from "./JobCandidatesTab";
import { formatDate } from "../lib/format";
import { EligibilityPill, MATCH_LABEL, MatchChips, Person, RankChip, ProfileLink, useSelectAndForward, yearsText } from "./jobMatching";

type Sort = "relevance" | "name" | "updated" | "size";

/**
 * Saved Lists tab of the job workspace. Lists are the existing shared Healthcare lists (Talent pool);
 * nothing here changes them. Relevance and member matching come from the API (suggestion rule, no score).
 * The open list lives in the URL (?tab=lists&list=<id>) so the job context survives reloads and back/forward.
 */
export function JobSavedLists({ job, onChanged }: { job: RecruitmentJobSummary; onChanged: (m: string) => Promise<void> }) {
  const { navigate, search } = useRouter();
  const listId = new URLSearchParams(search).get("list") || "";
  const openList = (id: string) => navigate(`/recruitment/jobs/${job.id}?tab=lists${id ? `&list=${id}` : ""}`, { replace: !id });

  if (listId) return <ListMembers key={listId} job={job} listId={listId} onBack={() => openList("")} onChanged={onChanged} />;
  return <ListsOverview job={job} onOpen={openList} />;
}

function ListsOverview({ job, onOpen }: { job: RecruitmentJobSummary; onOpen: (id: string) => void }) {
  const [lists, setLists] = useState<JobSavedList[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("relevance");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setLists((await getJobSavedLists(job.id)).items);
    } catch (e: any) {
      setError(e.message || tr("Could not load the saved lists."));
    } finally {
      setLoading(false);
    }
  }, [job.id]);
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => {
    const text = q.trim().toLowerCase();
    const filtered = (lists ?? []).filter((l) => !text || l.name.toLowerCase().includes(text) || (l.description ?? "").toLowerCase().includes(text));
    if (sort === "relevance") return filtered; // API order: most relevant for this job first
    return [...filtered].sort((a, b) =>
      sort === "name" ? a.name.localeCompare(b.name) : sort === "updated" ? b.lastUpdatedAt.localeCompare(a.lastUpdatedAt) : b.memberCount - a.memberCount,
    );
  }, [lists, q, sort]);

  const columns: DataColumn<JobSavedList>[] = [
    { key: "name", header: tr("List"), render: (l) => <Person name={l.name} sub={l.description || undefined} /> },
    { key: "members", header: tr("Doctors"), render: (l) => <span className="rjNum">{l.memberCount}</span> },
    { key: "matching", header: tr("Match this job"), render: (l) => <span className={`rjNum ${l.matchingCount ? "" : "rjNumZero"}`}>{l.matchingCount}</span> },
    {
      key: "eligible",
      header: tr("Can be sent"),
      render: (l) => (
        <div className="appsCell">
          <span className={`rjNum ${l.eligibleMatchingCount ? "rjNumStrong" : "rjNumZero"}`}>{tr("{n} matching", { n: l.eligibleMatchingCount })}</span>
          <span className="uiCellSecondary">{tr("{n} in total", { n: l.eligibleCount })}</span>
        </div>
      ),
    },
    { key: "already", header: tr("Already on this job"), render: (l) => <span className={`rjNum ${l.alreadyCount ? "" : "rjNumZero"}`}>{l.alreadyCount}</span> },
    {
      key: "why",
      header: tr("Why relevant"),
      render: (l) => {
        const codes = (Object.keys(l.reasons) as Array<keyof JobSavedList["reasons"]>).filter((k) => l.reasons[k] > 0);
        return codes.length ? (
          <span className="jobMatchChips">{codes.map((c) => <span key={c} className="jobMatchChip">{MATCH_LABEL[c]} · {l.reasons[c]}</span>)}</span>
        ) : (
          <span className="uiMuted">{tr("No eligible doctor matches this job")}</span>
        );
      },
    },
    { key: "updated", header: tr("Updated"), render: (l) => <span className="uiCellSecondary">{formatDate(l.lastUpdatedAt)}</span> },
    {
      key: "open",
      header: tr("Action"),
      render: (l) => (
        <Button compact variant={l.eligibleMatchingCount ? "primary" : "secondary"} onClick={(e) => { e.stopPropagation(); onOpen(l.id); }}>
          {tr("Open list")}
        </Button>
      ),
    },
  ];

  return (
    <>
      <div className="rwFilters">
        <input type="search" className="appsSearchInput jcSearch" placeholder={tr("Search list name or description")} aria-label={tr("Search saved lists")} value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="jcFilter" aria-label={tr("Sort lists")} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="relevance">{tr("Most relevant for this job")}</option>
          <option value="updated">{tr("Recently updated")}</option>
          <option value="size">{tr("Most doctors")}</option>
          <option value="name">{tr("Name (A–Z)")}</option>
        </select>
      </div>
      <p className="jobRecommendHint">
        {tr("Saved doctor lists from the Talent pool, shared by all admins. Matching uses the same rules as the system recommendations (specialty, experience, preferred country), not a score. Opening or sending from a list never changes it.")}{" "}
        {tr("Saved searches are filters, not lists: run them in “Search the database”.")}
      </p>
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <div className="rjTableWrap">
          <DataTable
            caption={tr("Saved lists")}
            columns={columns}
            rows={rows}
            getRowKey={(l) => l.id}
            rowLabel={(l) => l.name}
            onRowClick={(l) => onOpen(l.id)}
            loading={loading}
            empty={<EmptyState title={q ? tr("No list matches this search") : tr("No saved lists yet")} text={q ? undefined : tr("Create lists in the Talent pool, then use them for any job.")} />}
          />
        </div>
      )}
    </>
  );
}

function ListMembers({ job, listId, onBack, onChanged }: { job: RecruitmentJobSummary; listId: string; onBack: () => void; onChanged: (m: string) => Promise<void> }) {
  const [data, setData] = useState<ListPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState<"matching" | "all">("matching");
  const [eligibleOnly, setEligibleOnly] = useState(false);
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [picking, setPicking] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getListMembersForJob(job.id, listId, { q, matchingOnly: show === "matching", eligibleOnly, page }));
    } catch (e: any) {
      setError(e.message || tr("Could not load the list."));
    } finally {
      setLoading(false);
    }
  }, [job.id, listId, q, show, eligibleOnly, page]);
  useEffect(() => { void load(); }, [load]);

  const sf = useSelectAndForward(
    job,
    async (m) => { await onChanged(m); await load(); },
    async (ids) => {
      const r = await recommendFromList(job.id, listId, ids);
      return recommendResultText(r.created, r.skipped);
    },
  );

  /** Selects every eligible doctor in the list who matches the job (all pages; the API caps one send at 200). */
  const selectEligibleMatching = async () => {
    setPicking(true);
    try {
      const picked: ListPreviewItem[] = [];
      for (let p = 1; p <= 4; p++) {
        const r = await getListMembersForJob(job.id, listId, { matchingOnly: true, eligibleOnly: true, page: p, limit: 50 });
        picked.push(...r.items);
        if (!r.meta || p >= r.meta.totalPages) break;
      }
      sf.remember(picked.map((i) => ({ id: i.doctorId, name: i.name })));
      sf.setSelected([...new Set([...sf.selected, ...picked.map((i) => i.doctorId)])]);
    } catch (e: any) {
      setError(e.message || tr("Could not load the list."));
    } finally {
      setPicking(false);
    }
  };

  const columns: DataColumn<ListPreviewItem>[] = [
    { key: "who", header: tr("Professional"), render: (i) => <Person name={i.name} sub={i.jobTitle || undefined} /> },
    { key: "specialty", header: tr("Specialty"), render: (i) => <span className="appsCellText">{i.specialty ?? "—"}</span> },
    { key: "years", header: tr("Experience"), render: (i) => <span className="appsCellText">{yearsText(i.yearsOfExperience)}</span> },
    { key: "residence", header: tr("Lives in"), render: (i) => <span className="appsCellText">{i.residence ?? "—"}</span> },
    {
      key: "docs",
      header: tr("Documents"),
      render: (i) => (
        <span className="uiCellSecondary">
          {[i.hasCv ? tr("CV") : null, tr("{n} qualifications", { n: i.qualifications ?? 0 }), tr("{n} licenses", { n: i.licenses ?? 0 })].filter(Boolean).join(" · ")}
        </span>
      ),
    },
    {
      key: "match",
      header: tr("Job match"),
      render: (i) =>
        i.matches ? (
          <span className="jobMatchChips"><MatchChips codes={i.matchedOn ?? []} /><RankChip status={i.rankStatus} label={i.rankLabel} /></span>
        ) : (
          <StatusPill label={i.rankStatus === "CATEGORY_MISMATCH" ? tr("Different professional category") : tr("Does not match the job specialty")} tone="neutral" />
        ),
    },
    { key: "state", header: tr("Can be sent"), render: (i) => <EligibilityPill value={i.eligibility} /> },
    { key: "open", header: "", render: (i) => <ProfileLink doctorId={i.doctorId} /> },
  ];

  const list = data?.list;
  return (
    <>
      <div className="rjListHead">
        <Button compact onClick={onBack}>{tr("← All saved lists")}</Button>
        <div className="rjListTitle">
          <h3>{list?.name ?? "…"}</h3>
          {list?.description && <p className="uiCellSecondary">{list.description}</p>}
        </div>
        {data && (
          <div className="rjCounts rjListCounts">
            <span><b>{data.list.memberCount}</b> {tr("Doctors")}</span>
            <span><b>{data.matchingCount ?? 0}</b> {tr("Match this job")}</span>
            <span><b>{data.eligibleMatchingCount ?? 0}</b> {tr("Eligible and matching")}</span>
            <span><b>{data.alreadyCount ?? 0}</b> {tr("Already on this job")}</span>
          </div>
        )}
      </div>

      <div className="jcTabs">
        <Tabs
          ariaLabel={tr("List members")}
          active={show}
          onChange={(id) => { setShow(id as "matching" | "all"); setPage(1); }}
          items={[
            { id: "matching", label: tr("Matching doctors"), count: data?.matchingCount ?? null },
            { id: "all", label: tr("All list members"), count: data?.list.memberCount ?? null },
          ]}
        />
      </div>
      <form className="rwFilters" role="search" onSubmit={(e) => { e.preventDefault(); setPage(1); setQ(text.trim()); }}>
        <input type="search" className="appsSearchInput jcSearch" placeholder={tr("Name or job title")} aria-label={tr("Search list members")} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => { if (text.trim() !== q) { setPage(1); setQ(text.trim()); } }} />
        <label className="rwToggle">
          <input type="checkbox" checked={eligibleOnly} onChange={(e) => { setEligibleOnly(e.target.checked); setPage(1); }} />
          <span>{tr("Eligible only")}</span>
        </label>
        {job.status === "PUBLISHED" && (data?.eligibleMatchingCount ?? 0) > 0 && (
          <Button compact onClick={selectEligibleMatching} loading={picking}>{tr("Select eligible matching ({n})", { n: data?.eligibleMatchingCount ?? 0 })}</Button>
        )}
      </form>

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <>
          <div className="rjTableWrap">
            <DataTable
              caption={tr("List members")}
              columns={columns}
              rows={data?.items ?? []}
              getRowKey={(i) => i.doctorId}
              rowLabel={(i) => i.name}
              loading={loading}
              selectable={job.status === "PUBLISHED"}
              isRowSelectable={(i) => i.eligibility === "ELIGIBLE"}
              selectedIds={sf.selected}
              onSelect={(ids) => { sf.remember((data?.items ?? []).map((i) => ({ id: i.doctorId, name: i.name }))); sf.setSelected(ids); }}
              empty={
                <EmptyState
                  title={q || eligibleOnly ? tr("Nobody matches these filters") : show === "matching" ? tr("No doctor in this list matches this job") : tr("This list is empty")}
                  text={show === "matching" && !q ? tr("Open “All list members” to choose doctors manually.") : undefined}
                />
              }
            />
          </div>
          {data?.meta && <Pagination page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} onPage={setPage} />}
        </>
      )}
      {sf.bar}
      {sf.dialog}
    </>
  );
}
