import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "../router";
import {
  createHcSavedSearch,
  deleteHcSavedSearch,
  getHcOptions,
  getHcSavedSearches,
  runHcSavedSearch,
  searchHealthcare,
  updateHcSavedSearch,
} from "../api";
import type { HcFilterState, HcMeta, HcOptions, HcRow, HcSavedSearch, HcAddResult } from "../types";
import {
  EMPTY_FILTERS,
  SORTS,
  activeChips,
  filtersFromJson,
  filtersFromParams,
  filtersToJson,
  filtersToParams,
  hasAnyFilter,
  normalizeSort,
  removeChip,
  sameFilters,
  type FilterChip,
} from "../healthcare";
import { HcMultiSelect } from "../components/HcMultiSelect";
import { HcResults } from "../components/HcResults";
import { HcDialog } from "../components/HcDialog";
import { HcAddToListDialog } from "../components/HcAddToListDialog";

const EMPTY_META: HcMeta = { page: 1, limit: 20, total: 0, totalPages: 1, sort: "registered:desc" };
type TextState = Pick<HcFilterState, "q" | "qualification" | "certification" | "minYears" | "maxYears">;
const textOf = (f: HcFilterState): TextState => ({ q: f.q, qualification: f.qualification, certification: f.certification, minYears: f.minYears, maxYears: f.maxYears });

type SavedDialog = { kind: "save" } | { kind: "rename"; search: HcSavedSearch } | { kind: "delete"; search: HcSavedSearch };

export function HealthcareDatabasePage() {
  const { search, navigate } = useRouter();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const filters = useMemo(() => filtersFromParams(params), [params]);
  const sort = normalizeSort(params.get("sort"));
  const page = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);
  const savedId = params.get("saved");

  const [options, setOptions] = useState<HcOptions | null>(null);
  // Specialties are offered per Healthcare Type: with types chosen, show only their specialties (selected ones stay visible)
  const specialtyOptions = useMemo(() => {
    const all = options?.specialties ?? [];
    if (!filters.healthcareType.length) return all;
    return all.filter((o) => filters.specialty.includes(o.value) || (o.healthcareTypes ?? []).some((t) => filters.healthcareType.includes(t)));
  }, [options, filters.healthcareType, filters.specialty]);
  const [rows, setRows] = useState<HcRow[]>([]);
  const [meta, setMeta] = useState<HcMeta>(EMPTY_META);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [saved, setSaved] = useState<HcSavedSearch[]>([]);
  const [savedError, setSavedError] = useState<string | null>(null);
  const [savedOpen, setSavedOpen] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(() => window.innerWidth >= 900);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<SavedDialog | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const runRef = useRef<string | null>(null);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const sortRef = useRef(sort);
  sortRef.current = sort;
  const savedIdRef = useRef(savedId);
  savedIdRef.current = savedId;

  const go = useCallback(
    (next: HcFilterState, opts: { sort?: string; page?: number; saved?: string | null } = {}) => {
      const p = filtersToParams(next);
      const s = opts.sort ?? sortRef.current;
      if (s !== "registered:desc") p.set("sort", s);
      if ((opts.page ?? 1) > 1) p.set("page", String(opts.page));
      const sv = opts.saved === undefined ? savedIdRef.current : opts.saved;
      if (sv) p.set("saved", sv);
      const qs = p.toString();
      navigate(qs ? `/healthcare-database?${qs}` : "/healthcare-database", { replace: true });
    },
    [navigate],
  );

  // Reference data and saved searches
  useEffect(() => {
    getHcOptions().then(setOptions).catch((e) => setError(e.message || "Could not load the filter options."));
    getHcSavedSearches().then(setSaved).catch((e) => setSavedError(e.message || "Could not load saved searches."));
  }, []);

  // Text fields are debounced into the URL; selections apply immediately
  const urlText = textOf(filters);
  const urlTextKey = JSON.stringify(urlText);
  const lastSent = useRef(urlTextKey);
  const [text, setText] = useState<TextState>(urlText);
  useEffect(() => {
    if (urlTextKey !== lastSent.current) {
      lastSent.current = urlTextKey;
      setText(JSON.parse(urlTextKey));
    }
  }, [urlTextKey]);
  useEffect(() => {
    const key = JSON.stringify(text);
    if (key === urlTextKey) return;
    const t = setTimeout(() => {
      lastSent.current = key;
      go({ ...filtersRef.current, ...text });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  // Server-side search (a saved search is run through its own endpoint so the run is recorded)
  const fetchKey = `${search}|${refreshKey}`;
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const qp = filtersToParams(filters);
    qp.set("sort", sort);
    qp.set("page", String(page));
    qp.set("limit", "20");
    const runId = runRef.current;
    runRef.current = null;
    const req = runId ? runHcSavedSearch(runId, new URLSearchParams({ sort, page: String(page), limit: "20" })) : searchHealthcare(qp);
    req
      .then((res) => {
        if (cancelled) return;
        setRows(res.data);
        setMeta(res.meta);
        if (runId) getHcSavedSearches().then(setSaved).catch(() => {});
      })
      .catch((e) => !cancelled && setError(e.message || "Could not search the Healthcare Database."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchKey]);

  // A new search or sort starts a new selection
  const selectionKey = JSON.stringify(filtersToJson(filters)) + sort;
  useEffect(() => setSelected(new Set()), [selectionKey]);

  const activeSaved = saved.find((s) => s.id === savedId) ?? null;
  const dirty = !!activeSaved && (!sameFilters(filters, filtersFromJson(activeSaved.filters)) || normalizeSort(activeSaved.sort) !== sort);
  const chips = activeChips(filters, options);
  const anyFilter = hasAnyFilter(filters);

  const setList = (key: keyof HcFilterState) => (next: string[]) => go({ ...filters, [key]: next });
  const clearAll = () => {
    setText(textOf(EMPTY_FILTERS));
    lastSent.current = JSON.stringify(textOf(EMPTY_FILTERS));
    go(EMPTY_FILTERS, { saved: null });
  };
  const dropChip = (chip: FilterChip) => go(removeChip(filters, chip));

  const runSaved = (s: HcSavedSearch) => {
    runRef.current = s.id;
    setNotice(null);
    go(filtersFromJson(s.filters), { sort: normalizeSort(s.sort), page: 1, saved: s.id });
    setRefreshKey((k) => k + 1);
  };

  const refreshSaved = () => getHcSavedSearches().then(setSaved).catch(() => {});
  const openProfile = (r: HcRow) => navigate(`/healthcare-database/${r.id}?back=${encodeURIComponent(`/healthcare-database${search}`)}`);

  const selection = {
    selected,
    toggle: (id: string) =>
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    togglePage: () =>
      setSelected((prev) => {
        const ids = rows.filter((r) => r.registrationStatus === "APPROVED").map((r) => r.id);
        const next = new Set(prev);
        if (ids.every((id) => next.has(id))) ids.forEach((id) => next.delete(id));
        else ids.forEach((id) => next.add(id));
        return next;
      }),
  };

  const onAdded = (result: HcAddResult, listName: string) => {
    setAddOpen(false);
    setSelected(new Set());
    setNotice(
      `Added ${result.added} to "${listName}".` +
        (result.alreadyInList ? ` ${result.alreadyInList} already in the list.` : "") +
        (result.notApproved.length ? ` ${result.notApproved.length} not added because their registration is not approved.` : "") +
        (result.notFound.length ? ` ${result.notFound.length} not found.` : ""),
    );
    setRefreshKey((k) => k + 1);
  };

  const sortKey = sort.split(":")[0];
  const sortDir = sort.split(":")[1];

  return (
    <div className="queuePageWrapper hcPage">
      <div className="queueHeaderRow">
        <div>
          <h1 className="queueTitle">Healthcare database</h1>
          <p className="queueSubtitle">Search every registered healthcare professional by Healthcare Type, medical specialty, location, experience, qualifications, certificates, DataFlow and registration status.</p>
        </div>
        <div className="queueHeaderStatsPill" role="status">
          <span>{loading ? "Searching…" : `${meta.total} ${meta.total === 1 ? "professional" : "professionals"}`}</span>
        </div>
      </div>

      {notice && (
        <div className="hcNotice" role="status">
          <span>{notice}</span>
          <button type="button" className="hcLinkButton" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* Saved searches */}
      <section className="contentCard hcPanel" aria-label="Saved searches">
        <div className="hcPanelHeader">
          <button type="button" className="hcPanelToggle" aria-expanded={savedOpen} onClick={() => setSavedOpen((o) => !o)}>
            <strong>Saved searches</strong>
            <span className="hcMuted"> ({saved.length})</span>
          </button>
          <div className="hcPanelActions">
            {activeSaved && (
              <span className="hcActiveSaved">
                Active: <strong>{activeSaved.name}</strong>
              </span>
            )}
            {activeSaved && dirty && (
              <button
                type="button"
                className="secondaryButton btnCompact"
                onClick={async () => {
                  try {
                    await updateHcSavedSearch(activeSaved.id, { filters: filtersToJson(filters), sort });
                    await refreshSaved();
                    setNotice(`Saved changes to "${activeSaved.name}".`);
                  } catch (e: any) {
                    setSavedError(e.message || "Could not update the saved search.");
                  }
                }}
              >
                Save changes to this search
              </button>
            )}
            <button type="button" className="btnReviewAction btnCompact" onClick={() => setDialog({ kind: "save" })} disabled={!anyFilter && sort === "registered:desc"} title={!anyFilter ? "Choose at least one filter or sort first" : undefined}>
              Save this search
            </button>
          </div>
        </div>
        {savedError && (
          <div className="alertBox" role="alert">
            {savedError}
          </div>
        )}
        {savedOpen &&
          (saved.length === 0 ? (
            <p className="hcMuted hcPanelEmpty">No saved searches yet. Set filters, then choose “Save this search”. Saved searches are private to you.</p>
          ) : (
            <ul className="hcSavedList">
              {saved.map((s) => (
                <li key={s.id} className={`hcSavedItem ${s.id === savedId ? "hcSavedItemActive" : ""}`}>
                  <div className="hcSavedName">{s.name}</div>
                  <div className="hcSavedActions">
                    <button type="button" className="btnReviewAction btnCompact" onClick={() => runSaved(s)}>
                      Run
                    </button>
                    <button type="button" className="secondaryButton btnCompact" onClick={() => setDialog({ kind: "rename", search: s })}>
                      Rename
                    </button>
                    <button type="button" className="secondaryButton btnCompact hcDanger" onClick={() => setDialog({ kind: "delete", search: s })}>
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ))}
      </section>

      {/* Filters */}
      <section className="contentCard hcPanel" aria-label="Filters">
        <div className="hcPanelHeader">
          <button type="button" className="hcPanelToggle" aria-expanded={filtersOpen} aria-controls="hc-filter-body" onClick={() => setFiltersOpen((o) => !o)}>
            <strong>Filters</strong>
            <span className="hcMuted"> {chips.length ? `(${chips.length} active)` : ""}</span>
          </button>
          <div className="hcPanelActions">
            <button type="button" className="secondaryButton btnCompact" onClick={clearAll} disabled={!anyFilter && !savedId}>
              Clear filters
            </button>
          </div>
        </div>
        {filtersOpen && (
          <div id="hc-filter-body" className="hcFilterGrid">
            <div className="hcField hcFieldWide">
              <label className="formLabel" htmlFor="hc-q">
                Search name, job title, email or phone
              </label>
              <input id="hc-q" type="search" className="formInput" value={text.q} maxLength={100} onChange={(e) => setText({ ...text, q: e.target.value })} />
            </div>
            <HcMultiSelect label="Healthcare Type" options={options?.healthcareTypes ?? []} value={filters.healthcareType} onChange={setList("healthcareType")} />
            <HcMultiSelect label="Medical specialty" options={specialtyOptions} value={filters.specialty} onChange={setList("specialty")} />
            <HcMultiSelect label="Country of residence" options={options?.worldCountries ?? []} value={filters.residence} onChange={setList("residence")} searchable />
            <HcMultiSelect label="Nationality" options={options?.worldCountries ?? []} value={filters.nationality} onChange={setList("nationality")} searchable />
            <HcMultiSelect label="Job destination (GCC)" options={options?.destinations ?? []} value={filters.destination} onChange={setList("destination")} />
            <div className="hcField">
              <span className="formLabel" id="hc-exp-label">
                Years of experience
              </span>
              <div className="hcRange" role="group" aria-labelledby="hc-exp-label">
                <input type="number" min={0} max={70} className="formInput" placeholder="From" aria-label="Minimum years of experience" value={text.minYears} onChange={(e) => setText({ ...text, minYears: e.target.value })} />
                <span aria-hidden="true">–</span>
                <input type="number" min={0} max={70} className="formInput" placeholder="To" aria-label="Maximum years of experience" value={text.maxYears} onChange={(e) => setText({ ...text, maxYears: e.target.value })} />
              </div>
            </div>
            <div className="hcField">
              <label className="formLabel" htmlFor="hc-qual">
                Qualification (degree or institution)
              </label>
              <input id="hc-qual" className="formInput" value={text.qualification} maxLength={100} onChange={(e) => setText({ ...text, qualification: e.target.value })} />
            </div>
            <div className="hcField">
              <label className="formLabel" htmlFor="hc-cert">
                Certification (title or issuer)
              </label>
              <input id="hc-cert" className="formInput" value={text.certification} maxLength={100} onChange={(e) => setText({ ...text, certification: e.target.value })} />
            </div>
            <div className="hcField">
              <label className="formLabel" htmlFor="hc-hascert">
                Certificates
              </label>
              <select id="hc-hascert" className="filterSelect hcFull" value={filters.hasCertificates} onChange={(e) => go({ ...filters, hasCertificates: e.target.value as HcFilterState["hasCertificates"] })}>
                <option value="">Any</option>
                <option value="true">Has certificates</option>
                <option value="false">No certificates</option>
              </select>
            </div>
            <HcMultiSelect label="DataFlow status" options={options?.dataflowStatuses ?? []} value={filters.dataflow} onChange={setList("dataflow")} />
            <HcMultiSelect label="Registration status" options={options?.registrationStatuses ?? []} value={filters.status} onChange={setList("status")} />
            <div className="hcField">
              <label className="formLabel" htmlFor="hc-avail">
                Availability
              </label>
              <select id="hc-avail" className="filterSelect hcFull" value={filters.available} onChange={(e) => go({ ...filters, available: e.target.value as HcFilterState["available"] })}>
                <option value="">Any</option>
                <option value="true">Available</option>
                <option value="false">Not available</option>
              </select>
            </div>
          </div>
        )}
        {chips.length > 0 && (
          <ul className="hcChips" aria-label="Active filters">
            {chips.map((c, i) => (
              <li key={`${c.key}-${c.value ?? i}`} className="hcChip">
                <span>{c.label}</span>
                <button type="button" aria-label={`Remove filter ${c.label}`} onClick={() => dropChip(c)}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {error && (
        <div className="alertBox" role="alert">
          <div className="alertContentWithRetry">
            <span>{error}</span>
            <button type="button" className="retryButton" onClick={() => setRefreshKey((k) => k + 1)}>
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div className="hcToolbar">
        <div className="hcSort">
          <label className="formLabel" htmlFor="hc-sort">
            Sort by
          </label>
          <select id="hc-sort" className="filterSelect" value={sortKey} onChange={(e) => go(filters, { sort: `${e.target.value}:${sortDir}` })}>
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <select className="filterSelect" aria-label="Sort direction" value={sortDir} onChange={(e) => go(filters, { sort: `${sortKey}:${e.target.value}` })}>
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </select>
        </div>
        <div className="hcSelectionBar">
          <span role="status">{selected.size ? `${selected.size} selected` : "Select approved professionals to add them to a list"}</span>
          {selected.size > 0 && (
            <>
              <button type="button" className="btnReviewAction btnCompact" onClick={() => setAddOpen(true)}>
                Add to list
              </button>
              <button type="button" className="secondaryButton btnCompact" onClick={() => setSelected(new Set())}>
                Clear selection
              </button>
            </>
          )}
        </div>
      </div>

      <HcResults
        rows={rows}
        meta={meta}
        loading={loading}
        onPage={(p) => go(filters, { page: p })}
        onOpen={openProfile}
        selection={selection}
        empty={
          <>
            <h3 className="emptyStateTitle">No professionals match these filters</h3>
            <p className="emptyStateSubtitle">Try removing a filter or widening the experience range.</p>
            {anyFilter && (
              <button type="button" className="emptyStateResetBtn" onClick={clearAll}>
                Clear filters
              </button>
            )}
          </>
        }
      />

      {addOpen && <HcAddToListDialog profileIds={Array.from(selected)} onClose={() => setAddOpen(false)} onDone={onAdded} />}
      {dialog && (
        <SavedSearchDialog
          dialog={dialog}
          onClose={() => setDialog(null)}
          onSave={async (name) => {
            const created = await createHcSavedSearch({ name, filters: filtersToJson(filters), sort });
            await refreshSaved();
            go(filters, { saved: created.id });
            setNotice(`Saved search "${created.name}".`);
          }}
          onRename={async (s, name) => {
            await updateHcSavedSearch(s.id, { name });
            await refreshSaved();
          }}
          onDelete={async (s) => {
            await deleteHcSavedSearch(s.id);
            await refreshSaved();
            if (s.id === savedId) go(filters, { saved: null });
          }}
        />
      )}
    </div>
  );
}

function SavedSearchDialog({
  dialog,
  onClose,
  onSave,
  onRename,
  onDelete,
}: {
  dialog: SavedDialog;
  onClose: () => void;
  onSave: (name: string) => Promise<void>;
  onRename: (s: HcSavedSearch, name: string) => Promise<void>;
  onDelete: (s: HcSavedSearch) => Promise<void>;
}) {
  const [name, setName] = useState(dialog.kind === "rename" ? dialog.search.name : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (dialog.kind === "save") await onSave(name.trim());
      else if (dialog.kind === "rename") await onRename(dialog.search, name.trim());
      else await onDelete(dialog.search);
      onClose();
    } catch (err: any) {
      setError(err.code === "NAME_EXISTS" ? "You already have a saved search with this name." : err.message || "Something went wrong.");
      setBusy(false);
    }
  };

  const title = dialog.kind === "save" ? "Save this search" : dialog.kind === "rename" ? "Rename saved search" : "Delete saved search?";
  return (
    <HcDialog title={title} onClose={onClose} labelledBy="hc-saved-title">
      <form onSubmit={submit}>
        {error && (
          <div className="modalErrorMessage" role="alert">
            {error}
          </div>
        )}
        {dialog.kind === "delete" ? (
          <p className="modalSubtitle" style={{ marginTop: 8 }}>
            “{dialog.search.name}” will be deleted. The professionals it finds are not affected.
          </p>
        ) : (
          <div className="formGroup">
            <label className="formLabel" htmlFor="hc-saved-name">
              Name
            </label>
            <input id="hc-saved-name" className="formInput" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required data-autofocus />
          </div>
        )}
        <div className="hcDialogActions">
          <button type="button" className="secondaryButton" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className={dialog.kind === "delete" ? "confirmRejectBtn" : "confirmApproveBtn"} disabled={busy || (dialog.kind !== "delete" && !name.trim())}>
            {busy ? "Working…" : dialog.kind === "delete" ? "Delete search" : dialog.kind === "rename" ? "Rename" : "Save search"}
          </button>
        </div>
      </form>
    </HcDialog>
  );
}
