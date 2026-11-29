import { tr } from "../i18n";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "../router";
import {
  createHcList, createHcSavedSearch, deleteHcList, deleteHcSavedSearch, getHcLists, getHcOptions, getHcSavedSearches,
  removeFromHcList, runHcSavedSearch, searchHealthcare, updateHcList, updateHcSavedSearch,
} from "../api";
import type { HcFilterState, HcList, HcMeta, HcRow, HcSavedSearch } from "../types";
import {
  EMPTY_FILTERS, activeChips, filtersFromJson, filtersFromParams, filtersToJson, filtersToParams, hasAnyFilter,
  normalizeSort, removeChip, sameFilters, type FilterChip,
} from "../healthcare";
import { statusLabel } from "../status";
import { ActionBar, Button, Card, DataTable, EmptyState, ErrorState, PageHeader, Pagination, StatusPill, type DataColumn } from "../components/ui";
import { ChipSelect, MenuButton, MoreFiltersDrawer, SavedSearchMenu, drawerCount, type DrawerFilters } from "../components/TalentFilters";
import { AddToListDialog, ConfirmAction, NameDialog, RecommendToJobDialog, addResultText } from "../components/TalentDialogs";
import { Notice } from "../components/JobCandidatesTab";

// Talent pool (/healthcare-database): search every professional, organise them in lists, send them to live jobs.
// Everything that defines the view lives in the URL: filters, ?list=, ?saved=, sort and page.

const EMPTY_META: HcMeta = { page: 1, limit: 20, total: 0, totalPages: 1, sort: "registered:desc" };
const SORT_OPTIONS: { value: string; label: string }[] = [
  { value: "registered:desc", label: tr("Newest registrations") },
  { value: "registered:asc", label: tr("Oldest registrations") },
  { value: "name:asc", label: tr("Name A to Z") },
  { value: "name:desc", label: tr("Name Z to A") },
  { value: "experience:desc", label: tr("Most experience") },
  { value: "experience:asc", label: tr("Least experience") },
  { value: "type:asc", label: tr("Healthcare type") },
  { value: "updated:desc", label: tr("Recently updated") },
];
const AVAILABILITY = [{ value: "true", label: tr("Available") }, { value: "false", label: tr("Not available") }];

type Dialog =
  | { kind: "newList" } | { kind: "renameList"; list: HcList } | { kind: "deleteList"; list: HcList }
  | { kind: "saveSearch" } | { kind: "renameSearch"; search: HcSavedSearch } | { kind: "deleteSearch"; search: HcSavedSearch }
  | { kind: "add" } | { kind: "remove" } | { kind: "recommend" } | { kind: "more" };

const years = (n: number | null) => (n == null ? "—" : n === 1 ? tr("1 year") : tr("{n} years", { n }));
const people = (n: number) => n === 1 ? tr("1 professional") : tr("{n} professionals", { n });

export function HealthcareDatabasePage() {
  const { search, navigate } = useRouter();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const filters = useMemo(() => filtersFromParams(params), [params]);
  const sort = normalizeSort(params.get("sort"));
  const page = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);
  const savedId = params.get("saved");
  const listId = params.get("list");

  const [options, setOptions] = useState<Awaited<ReturnType<typeof getHcOptions>> | null>(null);
  const [lists, setLists] = useState<HcList[] | null>(null);
  const [allCount, setAllCount] = useState<number | null>(null);
  const [saved, setSaved] = useState<HcSavedSearch[]>([]);
  const [rows, setRows] = useState<HcRow[]>([]);
  const [meta, setMeta] = useState<HcMeta>(EMPTY_META);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const runRef = useRef<string | null>(null);

  const go = useCallback(
    (next: HcFilterState, opts: { sort?: string; page?: number; saved?: string | null; list?: string | null } = {}) => {
      const p = filtersToParams(next);
      const lst = opts.list === undefined ? listId : opts.list;
      if (lst) p.set("list", lst);
      const sv = opts.saved === undefined ? savedId : opts.saved;
      if (sv) p.set("saved", sv);
      const s = opts.sort ?? sort;
      if (s !== "registered:desc") p.set("sort", s);
      if ((opts.page ?? 1) > 1) p.set("page", String(opts.page));
      const qs = p.toString();
      navigate(qs ? `/healthcare-database?${qs}` : "/healthcare-database", { replace: true });
    },
    [navigate, listId, savedId, sort],
  );

  const refreshLists = useCallback(() => getHcLists().then(setLists).catch(() => setLists((l) => l ?? [])), []);
  const refreshSaved = useCallback(() => getHcSavedSearches().then(setSaved).catch(() => {}), []);
  useEffect(() => {
    getHcOptions().then(setOptions).catch((e) => setError(e.message || tr("Could not load the filter options.")));
    refreshLists();
    refreshSaved();
    searchHealthcare(new URLSearchParams({ limit: "1", pool: "1" })).then((r) => setAllCount(r.meta.total)).catch(() => {});
  }, [refreshLists, refreshSaved]);

  // Search box: debounced into the URL
  const [q, setQ] = useState(filters.q);
  const lastQ = useRef(filters.q);
  useEffect(() => { if (filters.q !== lastQ.current) { lastQ.current = filters.q; setQ(filters.q); } }, [filters.q]);
  useEffect(() => {
    if (q === filters.q) return;
    const t = setTimeout(() => { lastQ.current = q; go({ ...filters, q }); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  // Results (a saved search's first page goes through its own endpoint so the run is recorded)
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    // Talent pool = approved professionals only (pool=1 makes the API enforce it)
    const base = new URLSearchParams({ sort, page: String(page), limit: "20", pool: "1" });
    if (listId) base.set("listId", listId);
    const runId = runRef.current;
    runRef.current = null;
    const req = runId ? runHcSavedSearch(runId, base) : searchHealthcare(filtersToParams(filters, base));
    req
      .then((res) => { if (!cancelled) { setRows(res.data); setMeta(res.meta); if (runId) refreshSaved(); } })
      .catch((e) => !cancelled && setError(e.message || tr("Could not search the talent pool.")))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, reloadKey]);

  // A new search, list or sort starts a new selection
  const selectionKey = JSON.stringify(filtersToJson(filters)) + sort + (listId ?? "");
  useEffect(() => setSelected([]), [selectionKey]);

  const activeList = lists?.find((l) => l.id === listId) ?? null;
  const activeSaved = saved.find((s) => s.id === savedId) ?? null;
  const dirty = !!activeSaved && (!sameFilters(filters, filtersFromJson(activeSaved.filters)) || normalizeSort(activeSaved.sort) !== sort);
  const chips = activeChips(filters, options).map((c) => (c.key === "status" && c.value ? { ...c, label: tr("Registration: {status}", { status: statusLabel(c.value, "account") }) } : c));
  const anyFilter = hasAnyFilter(filters);
  const moreCount = drawerCount(filters);

  const specialtyOptions = useMemo(() => {
    const all = options?.specialties ?? [];
    if (!filters.healthcareType.length) return all;
    return all.filter((o) => filters.specialty.includes(o.value) || (o.healthcareTypes ?? []).some((t) => filters.healthcareType.includes(t)));
  }, [options, filters.healthcareType, filters.specialty]);

  // Levels of the chosen categories (all levels when no category is chosen); "not set" finds legacy profiles without a level
  const rankOptions = useMemo(() => {
    const all = (options?.ranks ?? []).filter((r) => r.active || filters.rank.includes(r.value));
    const scoped = filters.healthcareType.length ? all.filter((r) => r.healthcareTypes.some((t) => filters.healthcareType.includes(t))) : all;
    return [{ value: "not-set", label: tr("Level not set") }, ...scoped];
  }, [options, filters.healthcareType, filters.rank]);

  const setArr = (key: keyof HcFilterState) => (v: string[]) => go({ ...filters, [key]: v });
  const clearAll = () => { lastQ.current = ""; setQ(""); go(EMPTY_FILTERS, { saved: null }); };
  const dropChip = (c: FilterChip) => { if (c.key === "q") { lastQ.current = ""; setQ(""); } go(removeChip(filters, c)); };
  const openList = (id: string | null) => go(filters, { list: id, page: 1 });
  const runSaved = (s: HcSavedSearch) => {
    runRef.current = s.id;
    const f = filtersFromJson(s.filters);
    lastQ.current = f.q;
    setQ(f.q);
    go(f, { sort: normalizeSort(s.sort), page: 1, saved: s.id });
    setReloadKey((k) => k + 1);
  };
  const reload = () => setReloadKey((k) => k + 1);
  const say = (text: string, tone: "success" | "danger" = "success") => setNotice({ tone, text });
  const openProfile = (r: HcRow) => navigate(`/healthcare-database/${r.id}?back=${encodeURIComponent(`/healthcare-database${search}`)}`);

  const columns: DataColumn<HcRow>[] = [
    {
      key: "who", header: tr("Professional"),
      render: (r) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{r.name}</span>
          <span className="uiCellSecondary">{r.jobTitle || tr("No job title")}</span>
        </div>
      ),
    },
    {
      key: "type", header: tr("Type · specialty"), width: "20%",
      render: (r) => (
        <div className="appsCell">
          <span className="appsCellText">{r.healthcareType?.name ?? tr("Type not set")}</span>
          <span className="uiCellSecondary">{r.rank?.name ?? tr("Level not set")} · {r.specialty ?? tr("No specialty")}</span>
        </div>
      ),
    },
    { key: "exp", header: tr("Experience"), width: 100, render: (r) => <span className="appsCellText talentNowrap">{years(r.yearsOfExperience)}</span> },
    { key: "res", header: tr("Residence"), width: "12%", render: (r) => <span className="appsCellText">{r.residence ?? "—"}</span> },
    {
      key: "avail", header: tr("Availability"), width: 116,
      render: (r) => <StatusPill label={r.isAvailable ? tr("Available") : tr("Not available")} tone={r.isAvailable ? "success" : "neutral"} />,
    },
    { key: "reg", header: tr("Registration"), width: 132, render: (r) => <StatusPill value={r.registrationStatus} kind="account" /> },
    {
      key: "lists", header: tr("Lists"), width: 128,
      render: (r) =>
        r.lists.length === 0 ? <span className="uiCellSecondary">—</span> : (
          <div className="talentTags">
            {r.lists.slice(0, 2).map((l) => <span key={l.id} className={`talentTag ${l.id === listId ? "talentTagOn" : ""}`} title={l.name}>{l.name}</span>)}
            {r.lists.length > 2 && <span className="talentTag talentTagMore" title={r.lists.slice(2).map((l) => l.name).join(", ")}>+{r.lists.length - 2}</span>}
          </div>
        ),
    },
  ];

  const listsPanel = (
    <nav className="talentLists" aria-label={tr("Lists")}>
      <div className="talentListsHead">
        <h2 className="talentListsTitle">{tr("Lists")}</h2>
        <button type="button" className="talentNewList" onClick={() => setDialog({ kind: "newList" })}>{tr("+ New list")}</button>
      </div>
      <ul className="talentListItems">
        <li>
          <button type="button" className={`talentListBtn ${!listId ? "talentListBtnOn" : ""}`} aria-current={!listId ? "page" : undefined} onClick={() => openList(null)}>
            <span className="talentListName">{tr("Whole pool")}</span>
            <span className="talentListCount">{allCount ?? ""}</span>
          </button>
        </li>
        {lists === null ? (
          <li className="talentListsEmpty uiMuted">{tr("Loading lists...")}</li>
        ) : lists.length === 0 ? (
          <li className="talentListsEmpty">{tr("No lists yet. Create one, or select professionals and choose \"Add to list\".")}</li>
        ) : (
          lists.map((l) => (
            <li key={l.id} className={`talentListRow ${l.id === listId ? "talentListRowOn" : ""}`}>
              <button type="button" className={`talentListBtn ${l.id === listId ? "talentListBtnOn" : ""}`} aria-current={l.id === listId ? "page" : undefined} onClick={() => openList(l.id)}>
                <span className="talentListName" title={l.name}>{l.name}</span>
                <span className="talentListCount">{l.memberCount}</span>
              </button>
              <MenuButton
                label={`Actions for ${l.name}`}
                className="talentListMore"
                items={[
                  { label: tr("Rename"), onClick: () => setDialog({ kind: "renameList", list: l }) },
                  { label: tr("Delete list"), danger: true, onClick: () => setDialog({ kind: "deleteList", list: l }) },
                ]}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
              </MenuButton>
            </li>
          ))
        )}
      </ul>
    </nav>
  );

  // Under 1024px the panel becomes this picker above the results
  const listPicker = (
    <div className="talentListPicker">
      <label className="uiVisuallyHidden" htmlFor="talent-list-picker">{tr("List")}</label>
      <select id="talent-list-picker" className="jobSelect" value={listId ?? ""} onChange={(e) => openList(e.target.value || null)}>
        <option value="">{tr("Whole pool")}{allCount != null ? ` (${allCount})` : ""}</option>
        {(lists ?? []).map((l) => <option key={l.id} value={l.id}>{l.name} ({l.memberCount})</option>)}
      </select>
      <button type="button" className="secondaryButton" onClick={() => setDialog({ kind: "newList" })}>{tr("New list")}</button>
      {activeList && (
        <MenuButton
          label={`Actions for ${activeList.name}`}
          className="secondaryButton"
          items={[
            { label: tr("Rename"), onClick: () => setDialog({ kind: "renameList", list: activeList }) },
            { label: tr("Delete list"), danger: true, onClick: () => setDialog({ kind: "deleteList", list: activeList }) },
          ]}
        >
          {tr("List actions")}
        </MenuButton>
      )}
    </div>
  );

  const resultsTitle = listId ? activeList?.name ?? (lists ? tr("List not found") : tr("List")) : tr("Whole pool");

  return (
    <div className="appsPage talentPage">
      <PageHeader
        title={tr("Talent pool")}
        subtitle={tr("Approved professionals ready to work. Find them, keep them in lists and send them to live jobs.")}
        actions={
          <div className="talentHeaderActions">
            <SavedSearchMenu
              saved={saved}
              activeId={savedId}
              onRun={runSaved}
              onRename={(s) => setDialog({ kind: "renameSearch", search: s })}
              onDelete={(s) => setDialog({ kind: "deleteSearch", search: s })}
            />
            {activeSaved && dirty ? (
              <Button
                variant="primary"
                onClick={async () => {
                  try { await updateHcSavedSearch(activeSaved.id, { filters: filtersToJson(filters), sort }); await refreshSaved(); say(tr("Saved changes to “{name}”.", { name: activeSaved.name })); }
                  catch (e: any) { say(e.message || tr("Could not update the saved search."), "danger"); }
                }}
              >
                {tr("Save changes")}
              </Button>
            ) : (
              <Button variant="primary" onClick={() => setDialog({ kind: "saveSearch" })} disabled={!anyFilter && sort === "registered:desc"} title={!anyFilter ? tr("Choose a filter first") : undefined}>
                {tr("Save this search")}
              </Button>
            )}
          </div>
        }
      />

      {notice && <Notice tone={notice.tone} onDismiss={() => setNotice(null)}>{notice.text}</Notice>}

      <div className="talentLayout">
        {listsPanel}
        <div className="talentMain">
          {listPicker}
          <Card flush className="talentCard">
            <div className="appsToolbar talentToolbar">
              <div className="talentResultsHead">
                <div className="talentResultsTitle">
                  <h2 className="uiCardTitle">{resultsTitle}</h2>
                  <span className="talentResultsCount" role="status">{loading ? tr("Searching...") : people(meta.total)}</span>
                </div>
                {activeList?.description && <p className="uiCardSubtitle">{activeList.description}</p>}
                {activeSaved && <p className="uiCardSubtitle">{tr("Saved search:")} <strong>{activeSaved.name}</strong>{dirty ? tr(" (changed)") : ""}</p>}
              </div>
              <div className="talentFilterRow">
                <form className="appsSearch talentSearch" role="search" onSubmit={(e) => { e.preventDefault(); lastQ.current = q; go({ ...filters, q }); }}>
                  <svg className="appsSearchIcon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
                  <input type="search" className="appsSearchInput" placeholder={tr("Name, job title, email or phone")} aria-label={tr("Search professionals")} maxLength={100} value={q} onChange={(e) => setQ(e.target.value)} />
                </form>
                <div className="talentSortWrap">
                  <label className="uiVisuallyHidden" htmlFor="talent-sort">{tr("Sort by")}</label>
                  <select id="talent-sort" className="jobSelect talentSort" value={sort} onChange={(e) => go(filters, { sort: e.target.value })}>
                    {SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
              </div>
              <div className="talentChipRow" aria-label={tr("Filters")} role="group">
                <ChipSelect label={tr("Healthcare type")} options={options?.healthcareTypes ?? []} value={filters.healthcareType} onChange={setArr("healthcareType")} />
                <ChipSelect label={tr("Level")} options={rankOptions} value={filters.rank} onChange={setArr("rank")} />
                <ChipSelect label={tr("Specialty")} options={specialtyOptions} value={filters.specialty} onChange={setArr("specialty")} searchable />
                <ChipSelect label={tr("Destination")} options={options?.destinations ?? []} value={filters.destination} onChange={setArr("destination")} />
                <ChipSelect label={tr("Availability")} options={AVAILABILITY} value={filters.available ? [filters.available] : []} onChange={(v) => go({ ...filters, available: (v[0] ?? "") as HcFilterState["available"] })} single />
                <button type="button" className={`talentChipBtn talentMoreBtn ${moreCount ? "talentChipBtnOn" : ""}`} onClick={() => setDialog({ kind: "more" })} aria-haspopup="dialog">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
                  {tr("More filters")}{moreCount ? <span className="talentChipValue">{moreCount}</span> : null}
                </button>
              </div>
              {chips.length > 0 && (
                <ul className="talentActiveChips" aria-label={tr("Active filters")}>
                  {chips.map((c, i) => (
                    <li key={`${c.key}-${c.value ?? i}`} className="appsFilterChip">
                      <span className="talentChipText">{c.label}</span>
                      <button type="button" aria-label={`Remove filter ${c.label}`} onClick={() => dropChip(c)}>×</button>
                    </li>
                  ))}
                  <li><button type="button" className="talentClearAll" onClick={clearAll}>{tr("Clear all")}</button></li>
                </ul>
              )}
            </div>

            {error ? (
              <div className="appsStateBox"><ErrorState message={error} onRetry={reload} /></div>
            ) : (
              <DataTable
                caption={tr("Professionals")}
                columns={columns}
                rows={rows}
                loading={loading}
                getRowKey={(r) => r.id}
                rowLabel={(r) => r.name}
                onRowClick={openProfile}
                selectable
                selectedIds={selected}
                onSelect={setSelected}
                isRowSelectable={(r) => r.registrationStatus === "APPROVED"}
                empty={
                  <div>
                    {listId && !anyFilter ? (
                      <EmptyState title={activeList ? tr("This list is empty") : tr("List not found")} text={activeList ? tr("Open Whole pool, select people and choose \"Add to list\".") : tr("It may have been deleted.")} />
                    ) : (
                      <EmptyState title={tr("No professionals match")} text={tr("Try removing a filter or widening the experience range.")} />
                    )}
                    {anyFilter && <Button compact onClick={clearAll}>{tr("Clear all filters")}</Button>}
                    {listId && !anyFilter && <Button compact onClick={() => openList(null)}>{tr("Show all professionals")}</Button>}
                  </div>
                }
              />
            )}
            <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onPage={(p) => go(filters, { page: p })} />
          </Card>
          <p className="talentHint">{tr("Only approved professionals can be selected.")}</p>
        </div>
      </div>

      <ActionBar count={selected.length} label={tr("{people} selected", { people: people(selected.length) })} onClear={() => setSelected([])}>
        {activeList && <button type="button" className="appsBarSecondary" onClick={() => setDialog({ kind: "remove" })}>{tr("Remove from list")}</button>}
        <button type="button" className="appsBarSecondary" onClick={() => setDialog({ kind: "add" })}>{tr("Add to list")}</button>
        <button type="button" className="appsBarPrimary" onClick={() => setDialog({ kind: "recommend" })}>{tr("Recommend to a job")}</button>
      </ActionBar>

      {dialog?.kind === "more" && (
        <MoreFiltersDrawer
          filters={filters}
          options={options}
          onClose={() => setDialog(null)}
          onApply={(d: DrawerFilters) => { setDialog(null); go({ ...filters, ...d }); }}
        />
      )}
      {dialog?.kind === "newList" && (
        <NameDialog
          title={tr("New list")} submitLabel="Create list" description={{ initial: "" }}
          onClose={() => setDialog(null)}
          onSubmit={async (name, description) => {
            const l = await createHcList({ name, description: description || undefined });
            await refreshLists();
            say(tr("Created “{name}”.", { name: l.name }));
            openList(l.id);
          }}
        />
      )}
      {dialog?.kind === "renameList" && (
        <NameDialog
          title={tr("Rename list")} submitLabel="Save" initial={dialog.list.name} description={{ initial: dialog.list.description ?? "" }}
          onClose={() => setDialog(null)}
          onSubmit={async (name, description) => { await updateHcList(dialog.list.id, { name, description: description ?? "" }); await refreshLists(); reload(); }}
        />
      )}
      {dialog?.kind === "deleteList" && (
        <ConfirmAction
          title={tr("Delete “{name}”?", { name: dialog.list.name })} confirmLabel={tr("Delete list")} danger
          message={<>{tr("The list is removed (")}{people(dialog.list.memberCount)}{tr("). Professionals are not deleted.")}</>}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await deleteHcList(dialog.list.id);
            await refreshLists();
            say(tr("Deleted “{name}”. Professionals are not deleted.", { name: dialog.list.name }));
            if (dialog.list.id === listId) openList(null); else reload();
          }}
        />
      )}
      {dialog?.kind === "saveSearch" && (
        <NameDialog
          title={tr("Save this search")} submitLabel="Save search"
          onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            const s = await createHcSavedSearch({ name, filters: filtersToJson(filters), sort });
            await refreshSaved();
            go(filters, { saved: s.id });
            say(tr("Saved search “{name}”.", { name: s.name }));
          }}
        />
      )}
      {dialog?.kind === "renameSearch" && (
        <NameDialog
          title={tr("Rename saved search")} submitLabel="Save" initial={dialog.search.name}
          onClose={() => setDialog(null)}
          onSubmit={async (name) => { await updateHcSavedSearch(dialog.search.id, { name }); await refreshSaved(); }}
        />
      )}
      {dialog?.kind === "deleteSearch" && (
        <ConfirmAction
          title={tr("Delete saved search?")} confirmLabel={tr("Delete search")} danger
          message={<>"{dialog.search.name}{tr("\" will be deleted. The professionals it finds are not affected.")}</>}
          onClose={() => setDialog(null)}
          onConfirm={async () => { await deleteHcSavedSearch(dialog.search.id); await refreshSaved(); if (dialog.search.id === savedId) go(filters, { saved: null }); }}
        />
      )}
      {dialog?.kind === "add" && (
        <AddToListDialog
          profileIds={selected}
          excludeListId={listId}
          onClose={() => setDialog(null)}
          onDone={(r, list) => { setDialog(null); setSelected([]); say(addResultText(r, list.name)); refreshLists(); reload(); }}
        />
      )}
      {dialog?.kind === "remove" && activeList && (
        <ConfirmAction
          title={tr("Remove {people} from “{name}”?", { people: people(selected.length), name: activeList.name })} confirmLabel={tr("Remove from list")} danger
          message={tr("They stay in the talent pool and in any other list. Only this list changes.")}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            const ids = [...selected];
            await Promise.all(ids.map((id) => removeFromHcList(activeList.id, id)));
            setSelected([]);
            say(tr("Removed {people} from “{name}”.", { people: people(ids.length), name: activeList.name }));
            refreshLists();
            reload();
          }}
        />
      )}
      {dialog?.kind === "recommend" && (
        <RecommendToJobDialog
          doctorIds={selected}
          onClose={() => setDialog(null)}
          onDone={(text) => { setSelected([]); say(tr("Recommended to {what}", { what: text })); }}
        />
      )}
    </div>
  );
}
