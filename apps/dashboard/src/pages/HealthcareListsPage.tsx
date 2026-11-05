import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "../router";
import { createHcList, deleteHcList, getHcList, getHcLists, removeFromHcList, updateHcList } from "../api";
import type { HcList, HcMeta, HcRow } from "../types";
import { SORTS, formatDate, normalizeSort } from "../healthcare";
import { HcResults } from "../components/HcResults";
import { HcDialog } from "../components/HcDialog";

type ListDialog = { kind: "create" } | { kind: "rename"; list: HcList } | { kind: "delete"; list: HcList };

function ListDialogView({ dialog, onClose, onDone }: { dialog: ListDialog; onClose: () => void; onDone: (deleted?: boolean) => void }) {
  const [name, setName] = useState(dialog.kind === "rename" ? dialog.list.name : "");
  const [description, setDescription] = useState(dialog.kind === "rename" ? dialog.list.description ?? "" : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (dialog.kind === "create") await createHcList({ name: name.trim(), description: description.trim() || undefined });
      else if (dialog.kind === "rename") await updateHcList(dialog.list.id, { name: name.trim(), description: description.trim() });
      else await deleteHcList(dialog.list.id);
      onDone(dialog.kind === "delete");
    } catch (err: any) {
      setError(err.code === "NAME_EXISTS" ? "A list with this name already exists." : err.message || "Something went wrong.");
      setBusy(false);
    }
  };

  return (
    <HcDialog title={dialog.kind === "create" ? "Create list" : dialog.kind === "rename" ? "Edit list" : "Delete list?"} onClose={onClose} labelledBy="hc-list-title">
      <form onSubmit={submit}>
        {error && (
          <div className="modalErrorMessage" role="alert">
            {error}
          </div>
        )}
        {dialog.kind === "delete" ? (
          <p className="modalSubtitle" style={{ marginTop: 8 }}>
            “{dialog.list.name}” and its {dialog.list.memberCount} {dialog.list.memberCount === 1 ? "membership" : "memberships"} will be deleted. The professionals and their profiles are not deleted.
          </p>
        ) : (
          <>
            <div className="formGroup">
              <label className="formLabel" htmlFor="hc-list-name">
                Name
              </label>
              <input id="hc-list-name" className="formInput" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} required data-autofocus />
            </div>
            <div className="formGroup">
              <label className="formLabel" htmlFor="hc-list-desc">
                Description (optional)
              </label>
              <textarea id="hc-list-desc" className="formInput" rows={3} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
          </>
        )}
        <div className="hcDialogActions">
          <button type="button" className="secondaryButton" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className={dialog.kind === "delete" ? "confirmRejectBtn" : "confirmApproveBtn"} disabled={busy || (dialog.kind !== "delete" && !name.trim())}>
            {busy ? "Working…" : dialog.kind === "delete" ? "Delete list" : dialog.kind === "rename" ? "Save" : "Create list"}
          </button>
        </div>
      </form>
    </HcDialog>
  );
}

export function HealthcareListsPage() {
  const { navigate } = useRouter();
  const [lists, setLists] = useState<HcList[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<ListDialog | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    getHcLists()
      .then(setLists)
      .catch((e) => setError(e.message || "Could not load the lists."))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  return (
    <div className="queuePageWrapper hcPage">
      <div className="queueHeaderRow">
        <div>
          <h1 className="queueTitle">Healthcare lists</h1>
          <p className="queueSubtitle">Named lists of approved professionals. A professional can be in several lists, and appears once in each.</p>
        </div>
        <button type="button" className="confirmApproveBtn" onClick={() => setDialog({ kind: "create" })}>
          Create list
        </button>
      </div>

      {error && (
        <div className="alertBox" role="alert">
          <div className="alertContentWithRetry">
            <span>{error}</span>
            <button type="button" className="retryButton" onClick={load}>
              Retry
            </button>
          </div>
        </div>
      )}

      <div className="tableContainer">
        {loading ? (
          <div className="tableSkeletonWrapper" aria-busy="true">
            {[1, 2, 3].map((i) => (
              <div key={i} className="tableSkeletonRow">
                <div className="skeletonBox textSkeleton" style={{ width: "30%" }} />
                <div className="skeletonBox textSkeleton" style={{ width: "40%" }} />
              </div>
            ))}
          </div>
        ) : lists.length === 0 ? (
          <div className="tableEmptyState">
            <h3 className="emptyStateTitle">No lists yet</h3>
            <p className="emptyStateSubtitle">Create a list here, or add professionals to a new list from the Healthcare database.</p>
            <button type="button" className="emptyStateResetBtn" onClick={() => setDialog({ kind: "create" })}>
              Create list
            </button>
          </div>
        ) : (
          <ul className="hcListIndex">
            {lists.map((l) => (
              <li key={l.id} className="hcListCard">
                <div className="hcListCardMain">
                  <button type="button" className="hcListName" onClick={() => navigate(`/healthcare-lists/${l.id}`)}>
                    {l.name}
                  </button>
                  {l.description && <div className="hcSub">{l.description}</div>}
                  <div className="hcSub">
                    {l.memberCount} {l.memberCount === 1 ? "professional" : "professionals"} · Created {formatDate(l.createdAt)}
                    {l.createdBy ? ` by ${l.createdBy}` : ""}
                  </div>
                </div>
                <div className="hcSavedActions">
                  <button type="button" className="btnReviewAction btnCompact" onClick={() => navigate(`/healthcare-lists/${l.id}`)}>
                    Open
                  </button>
                  <button type="button" className="secondaryButton btnCompact" onClick={() => setDialog({ kind: "rename", list: l })}>
                    Rename
                  </button>
                  <button type="button" className="secondaryButton btnCompact hcDanger" onClick={() => setDialog({ kind: "delete", list: l })}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {dialog && (
        <ListDialogView
          dialog={dialog}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            load();
          }}
        />
      )}
    </div>
  );
}

export function HealthcareListDetailPage({ listId }: { listId: string }) {
  const { search, navigate } = useRouter();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const sort = normalizeSort(params.get("sort") ?? "name:asc");
  const page = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);
  const [list, setList] = useState<HcList | null>(null);
  const [rows, setRows] = useState<HcRow[]>([]);
  const [meta, setMeta] = useState<HcMeta>({ page: 1, limit: 20, total: 0, totalPages: 1, sort });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<ListDialog | null>(null);
  const [removing, setRemoving] = useState<HcRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    getHcList(listId, new URLSearchParams({ sort, page: String(page), limit: "20" }))
      .then((res) => {
        setList(res.list);
        setRows(res.data);
        setMeta(res.meta);
      })
      .catch((e) => setError(e.message || "Could not load the list."))
      .finally(() => setLoading(false));
  }, [listId, sort, page]);
  useEffect(load, [load]);

  const go = (nextSort: string, nextPage = 1) => {
    const p = new URLSearchParams();
    if (nextSort !== "name:asc") p.set("sort", nextSort);
    if (nextPage > 1) p.set("page", String(nextPage));
    const qs = p.toString();
    navigate(qs ? `/healthcare-lists/${listId}?${qs}` : `/healthcare-lists/${listId}`, { replace: true });
  };
  const [sortKey, sortDir] = sort.split(":");
  const notApproved = rows.filter((r) => r.registrationStatus !== "APPROVED").length;

  return (
    <div className="queuePageWrapper hcPage">
      <button type="button" className="btnBackToQueue" onClick={() => navigate("/healthcare-lists")}>
        ← Back to Healthcare lists
      </button>

      {error && (
        <div className="alertBox" role="alert">
          <div className="alertContentWithRetry">
            <span>{error}</span>
            <button type="button" className="retryButton" onClick={load}>
              Retry
            </button>
          </div>
        </div>
      )}

      {list && (
        <div className="queueHeaderRow">
          <div>
            <h1 className="queueTitle">{list.name}</h1>
            <p className="queueSubtitle">{list.description || `${list.memberCount} ${list.memberCount === 1 ? "professional" : "professionals"}`}</p>
          </div>
          <div className="hcPanelActions">
            <button type="button" className="secondaryButton" onClick={() => setDialog({ kind: "rename", list })}>
              Rename
            </button>
            <button type="button" className="secondaryButton hcDanger" onClick={() => setDialog({ kind: "delete", list })}>
              Delete list
            </button>
          </div>
        </div>
      )}

      {notice && (
        <div className="hcNotice" role="status">
          <span>{notice}</span>
          <button type="button" className="hcLinkButton" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}
      {notApproved > 0 && (
        <div className="hcNotice hcNoticeWarn" role="status">
          {notApproved} {notApproved === 1 ? "member on this page is" : "members on this page are"} no longer approved. They stay in the list until you remove them.
        </div>
      )}

      <div className="hcToolbar">
        <div className="hcSort">
          <label className="formLabel" htmlFor="hc-list-sort">
            Sort by
          </label>
          <select id="hc-list-sort" className="filterSelect" value={sortKey} onChange={(e) => go(`${e.target.value}:${sortDir}`)}>
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <select className="filterSelect" aria-label="Sort direction" value={sortDir} onChange={(e) => go(`${sortKey}:${e.target.value}`)}>
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </select>
        </div>
      </div>

      <HcResults
        rows={rows}
        meta={meta}
        loading={loading}
        onPage={(p) => go(sort, p)}
        onOpen={(r) => navigate(`/healthcare-database/${r.id}?back=${encodeURIComponent(`/healthcare-lists/${listId}${search}`)}`)}
        actionLabel="Remove"
        rowAction={(r) => (
          <button type="button" className="secondaryButton btnCompact hcDanger" onClick={() => setRemoving(r)}>
            Remove from list
          </button>
        )}
        empty={
          <>
            <h3 className="emptyStateTitle">This list is empty</h3>
            <p className="emptyStateSubtitle">Add approved professionals from the Healthcare database.</p>
            <button type="button" className="emptyStateResetBtn" onClick={() => navigate("/healthcare-database")}>
              Open Healthcare database
            </button>
          </>
        }
      />

      {dialog && (
        <ListDialogView
          dialog={dialog}
          onClose={() => setDialog(null)}
          onDone={(deleted) => {
            setDialog(null);
            if (deleted) navigate("/healthcare-lists", { replace: true });
            else load();
          }}
        />
      )}
      {removing && (
        <HcDialog title="Remove from list?" onClose={() => setRemoving(null)} labelledBy="hc-remove-title">
          <p className="modalSubtitle" style={{ marginTop: 8 }}>
            {removing.name} will be removed from “{list?.name}”. The profile itself is not changed.
          </p>
          <div className="hcDialogActions">
            <button type="button" className="secondaryButton" onClick={() => setRemoving(null)} data-autofocus>
              Cancel
            </button>
            <button
              type="button"
              className="confirmRejectBtn"
              onClick={async () => {
                const target = removing;
                setRemoving(null);
                try {
                  await removeFromHcList(listId, target.id);
                  setNotice(`Removed ${target.name} from the list.`);
                  load();
                } catch (e: any) {
                  setError(e.message || "Could not remove from the list.");
                }
              }}
            >
              Remove
            </button>
          </div>
        </HcDialog>
      )}
    </div>
  );
}
