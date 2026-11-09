import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "../router";
import { createSpecialty, getSpecialties, updateSpecialty } from "../api";
import type { SpecialtiesResponse, SpecialtyRow } from "../types";
import { HcDialog } from "../components/HcDialog";
import { Button, Card, DataTable, EmptyState, ErrorState, PageHeader, StatusPill, Tabs, type DataColumn } from "../components/ui";

type Status = "all" | "active" | "inactive";
type Dialog =
  | { kind: "form"; row: SpecialtyRow | null }
  | { kind: "toggle"; row: SpecialtyRow }
  | { kind: "detach"; row: SpecialtyRow; body: Parameters<typeof updateSpecialty>[1]; affected: number };

const usageText = (u: SpecialtyRow["usage"]) =>
  `${u.professionals} ${u.professionals === 1 ? "professional" : "professionals"} · ${u.jobs} ${u.jobs === 1 ? "job" : "jobs"}`;

function SpecialtyForm({
  row,
  types,
  onClose,
  onSaved,
  onEditExisting,
  onNeedConfirm,
  onToggle,
}: {
  row: SpecialtyRow | null;
  types: { slug: string; name: string }[];
  onClose: () => void;
  onSaved: (message: string) => void;
  onEditExisting: (id: string) => void;
  onNeedConfirm: (body: Parameters<typeof updateSpecialty>[1], affected: number) => void;
  onToggle?: () => void;
}) {
  const [nameEn, setNameEn] = useState(row?.nameEn ?? "");
  const [nameAr, setNameAr] = useState(row?.nameAr ?? "");
  const [selected, setSelected] = useState<string[]>(row?.healthcareTypes.map((t) => t.slug) ?? []);
  const [isActive, setIsActive] = useState(row?.isActive ?? true);
  const [order, setOrder] = useState(row ? String(row.sortOrder) : "");
  const [error, setError] = useState<string | null>(null);
  const [existingId, setExistingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = (slug: string) => setSelected((cur) => (cur.includes(slug) ? cur.filter((s) => s !== slug) : [...cur, slug]));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setExistingId(null);
    if (!nameEn.trim() || !nameAr.trim()) return setError("Enter both the English and the Arabic name.");
    if (selected.length === 0) return setError("Choose at least one Healthcare Type.");
    const sortOrder = order.trim() === "" ? undefined : Number(order);
    if (sortOrder !== undefined && !Number.isInteger(sortOrder)) return setError("Order must be a whole number.");
    setBusy(true);
    try {
      if (!row) {
        await createSpecialty({ nameEn: nameEn.trim(), nameAr: nameAr.trim(), healthcareTypes: selected, isActive, sortOrder });
        onSaved("Specialty added.");
      } else {
        const typesChanged = selected.slice().sort().join() !== row.healthcareTypes.map((t) => t.slug).sort().join();
        const body: Parameters<typeof updateSpecialty>[1] = { nameEn: nameEn.trim(), nameAr: nameAr.trim(), isActive, ...(sortOrder !== undefined ? { sortOrder } : {}), ...(typesChanged ? { healthcareTypes: selected } : {}) };
        try {
          await updateSpecialty(row.id, body);
          onSaved("Specialty saved.");
        } catch (err: any) {
          if (err.code === "IN_USE") return onNeedConfirm(body, err.data?.affected ?? 0);
          throw err;
        }
      }
    } catch (err: any) {
      if (err.code === "NAME_EXISTS" && err.data?.existingId) setExistingId(err.data.existingId);
      setError(err.message || "Something went wrong.");
      setBusy(false);
    }
  };

  return (
    <HcDialog title={row ? "Edit specialty" : "Add specialty"} onClose={onClose} labelledBy="sp-form-title" wide>
      <form onSubmit={submit} noValidate>
        {error && (
          <div className="modalErrorMessage" role="alert">
            {error}
            {existingId && (
              <>
                {" "}
                <button type="button" className="hcLinkButton" onClick={() => onEditExisting(existingId)}>
                  Edit existing
                </button>
              </>
            )}
          </div>
        )}
        <div className="spFormGrid">
          <div className="formGroup">
            <label className="formLabel" htmlFor="sp-name-en">
              English name
            </label>
            <input id="sp-name-en" className="formInput" maxLength={120} value={nameEn} onChange={(e) => setNameEn(e.target.value)} data-autofocus />
          </div>
          <div className="formGroup">
            <label className="formLabel" htmlFor="sp-name-ar">
              Arabic name
            </label>
            <input id="sp-name-ar" className="formInput" dir="rtl" lang="ar" maxLength={120} value={nameAr} onChange={(e) => setNameAr(e.target.value)} />
          </div>
        </div>
        <fieldset className="spTypesField">
          <legend className="formLabel">Healthcare Types</legend>
          <div className="spTypeChecks">
            {types.map((t) => (
              <label key={t.slug} className="spTypeCheck">
                <input type="checkbox" checked={selected.includes(t.slug)} onChange={() => toggle(t.slug)} />
                <span>{t.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="spFormGrid">
          <div className="formGroup">
            <label className="formLabel" htmlFor="sp-order">
              Order {row ? "" : "(optional)"}
            </label>
            <input id="sp-order" className="formInput" inputMode="numeric" value={order} onChange={(e) => setOrder(e.target.value)} />
          </div>
          <label className="spTypeCheck spActiveCheck">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            <span>Active</span>
          </label>
        </div>
        <div className="hcDialogActions">
          {row && onToggle && (
            <button type="button" className="secondaryButton p4bPushLeft" onClick={onToggle} disabled={busy}>
              {row.isActive ? "Deactivate…" : "Activate…"}
            </button>
          )}
          <button type="button" className="secondaryButton" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="confirmApproveBtn" disabled={busy}>
            {busy ? "Saving…" : row ? "Save" : "Add specialty"}
          </button>
        </div>
      </form>
    </HcDialog>
  );
}

export function SpecialtiesPage() {
  const { search, navigate } = useRouter();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const type = params.get("type") || "all";
  const status = (["active", "inactive"].includes(params.get("status") ?? "") ? params.get("status") : "all") as Status;
  const urlQ = params.get("q") || "";
  const [q, setQ] = useState(urlQ);
  const [data, setData] = useState<SpecialtiesResponse | null>(null);
  const [allTypes, setAllTypes] = useState<{ slug: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const go = useCallback(
    (next: { type?: string; status?: string; q?: string }) => {
      const p = new URLSearchParams();
      const t = next.type ?? type;
      const s = next.status ?? status;
      const text = next.q ?? urlQ;
      if (t !== "all") p.set("type", t);
      if (s !== "all") p.set("status", s);
      if (text) p.set("q", text);
      const qs = p.toString();
      navigate(qs ? `/specialties?${qs}` : "/specialties", { replace: true });
    },
    [type, status, urlQ, navigate],
  );

  // Debounced text search
  useEffect(() => {
    if (q === urlQ) return;
    const id = setTimeout(() => go({ q: q.trim() }), 300);
    return () => clearTimeout(id);
  }, [q, urlQ, go]);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    getSpecialties({ type, status, q: urlQ })
      .then((res) => {
        setData(res);
        if (type === "all" && status === "all" && !urlQ) setAllTypes(res.types.map((t) => ({ slug: t.slug, name: t.name })));
        else setAllTypes((cur) => (cur.length ? cur : res.types.map((t) => ({ slug: t.slug, name: t.name }))));
      })
      .catch((e) => setError(e.message || "Could not load specialties."))
      .finally(() => setLoading(false));
  }, [type, status, urlQ]);
  useEffect(load, [load]);

  const done = (message: string) => {
    setDialog(null);
    setNotice(message);
    load();
  };

  const runUpdate = async (row: SpecialtyRow, body: Parameters<typeof updateSpecialty>[1], message: string) => {
    setBusy(true);
    setActionError(null);
    try {
      await updateSpecialty(row.id, body);
      done(message);
    } catch (err: any) {
      setActionError(err.message || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const rows = data?.data ?? [];
  const tabs = [
    { slug: "all", name: "All", count: data?.totals.all ?? 0 },
    ...(data?.types ?? []).map((t) => ({ slug: t.slug, name: t.name, count: t.count })),
    { slug: "unassigned", name: "Unassigned", count: data?.totals.unassigned ?? 0 },
  ];
  const openEdit = (id: string) => {
    const r = rows.find((x) => x.id === id);
    if (r) setDialog({ kind: "form", row: r });
    else {
      go({ type: "all", status: "all", q: "" });
      setQ("");
      setNotice("The specialty is in the full list. Open it from there.");
      setDialog(null);
    }
  };

  const typeBadges = (r: SpecialtyRow) =>
    r.healthcareTypes.length ? (
      <span className="p4bChips">
        {r.healthcareTypes.map((t) => (
          <span key={t.slug} className="p4bChip">
            {t.name}
          </span>
        ))}
      </span>
    ) : (
      <StatusPill label="Not offered anywhere" tone="warning" />
    );

  const columns: DataColumn<SpecialtyRow>[] = [
    { key: "en", header: "English name", width: "22%", render: (r) => <span className="uiCellPrimary">{r.nameEn}</span> },
    { key: "ar", header: "Arabic name", width: "20%", render: (r) => <span className="appsCellText" dir="rtl" lang="ar">{r.nameAr}</span> },
    { key: "types", header: "Healthcare Types", render: typeBadges },
    { key: "status", header: "Status", width: 120, render: (r) => <StatusPill label={r.isActive ? "Active" : "Inactive"} tone={r.isActive ? "success" : "neutral"} /> },
    { key: "order", header: "Order", width: 90, align: "right", render: (r) => <span className="appsCellDate">{r.sortOrder}</span> },
    { key: "usage", header: "Used by", width: 220, render: (r) => <span className="uiCellSecondary">{usageText(r.usage)}</span> },
  ];

  return (
    <div className="appsPage p4bPage">
      <PageHeader
        title="Specialties"
        subtitle="Each Healthcare Type has its own specialties. Registration and profile forms offer a professional only the specialties of their type. Click a row to edit it."
        actions={
          <Button variant="primary" onClick={() => setDialog({ kind: "form", row: null })}>
            Add specialty
          </Button>
        }
      />

      {notice && (
        <div className="appsNotice" role="status">
          <span>{notice}</span>
          <button type="button" className="appsLinkButton" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      <Card flush className="appsCard">
        <div className="appsToolbar">
          <Tabs ariaLabel="Healthcare Type" active={type} onChange={(id) => go({ type: id })} items={tabs.map((t) => ({ id: t.slug, label: t.name, count: data ? t.count : null }))} />
          <div className="appsFilterRow">
            <div className="appsSearch" role="search">
              <svg className="appsSearchIcon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" />
              </svg>
              <input type="search" className="appsSearchInput" placeholder="Search English or Arabic name" aria-label="Search specialties" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} />
            </div>
            <select className="p4bSelect" aria-label="Filter by status" value={status} onChange={(e) => go({ status: e.target.value })}>
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
          {type === "unassigned" && <p className="p4bHint">Unassigned specialties are not offered in registration or profile forms. Edit one to choose its Healthcare Types.</p>}
        </div>

        {error ? (
          <div className="appsStateBox"><ErrorState message={error} onRetry={load} /></div>
        ) : (
          <DataTable
            caption="Specialties"
            columns={columns}
            rows={rows}
            loading={loading}
            getRowKey={(r) => r.id}
            rowLabel={(r) => r.nameEn}
            onRowClick={(r) => setDialog({ kind: "form", row: r })}
            empty={
              <div>
                <EmptyState title="No specialties here" text="Try another Healthcare Type or clear the search, or add a specialty." />
                <Button compact onClick={() => { setQ(""); go({ type: "all", status: "all", q: "" }); }}>Clear filters</Button>
              </div>
            }
          />
        )}
      </Card>

      {dialog?.kind === "form" && (
        <SpecialtyForm
          row={dialog.row}
          types={allTypes}
          onClose={() => setDialog(null)}
          onSaved={done}
          onEditExisting={(id) => { setDialog(null); setTimeout(() => openEdit(id), 0); }}
          onNeedConfirm={(body, affected) => setDialog({ kind: "detach", row: dialog.row!, body, affected })}
          onToggle={dialog.row ? () => { setActionError(null); setDialog({ kind: "toggle", row: dialog.row! }); } : undefined}
        />
      )}

      {dialog?.kind === "toggle" && (
        <HcDialog title={dialog.row.isActive ? "Deactivate specialty?" : "Activate specialty?"} onClose={() => setDialog(null)} labelledBy="sp-toggle-title">
          <p className="hcMuted">
            {dialog.row.isActive
              ? `“${dialog.row.nameEn}” will no longer be offered in new registrations or job forms. Professionals and jobs that already use it keep it.`
              : `“${dialog.row.nameEn}” will be offered again in registration and job forms for its Healthcare Types.`}
          </p>
          {actionError && <div className="modalErrorMessage" role="alert">{actionError}</div>}
          <div className="hcDialogActions">
            <button type="button" className="secondaryButton" onClick={() => setDialog(null)} disabled={busy} data-autofocus>
              Cancel
            </button>
            <button type="button" className={dialog.row.isActive ? "confirmRejectBtn" : "confirmApproveBtn"} disabled={busy} onClick={() => runUpdate(dialog.row, { isActive: !dialog.row.isActive }, dialog.row.isActive ? "Specialty deactivated." : "Specialty activated.")}>
              {busy ? "Working…" : dialog.row.isActive ? "Deactivate" : "Activate"}
            </button>
          </div>
        </HcDialog>
      )}

      {dialog?.kind === "detach" && (
        <HcDialog title="Stop offering this specialty to a Healthcare Type?" onClose={() => setDialog(null)} labelledBy="sp-detach-title">
          <p className="hcMuted">
            {dialog.affected} {dialog.affected === 1 ? "professional" : "professionals"} of the removed Healthcare Type use “{dialog.row.nameEn}”. They keep it, but it will no longer be offered to new registrations or profile edits of that type.
          </p>
          {actionError && <div className="modalErrorMessage" role="alert">{actionError}</div>}
          <div className="hcDialogActions">
            <button type="button" className="secondaryButton" onClick={() => setDialog(null)} disabled={busy} data-autofocus>
              Cancel
            </button>
            <button type="button" className="confirmRejectBtn" disabled={busy} onClick={() => runUpdate(dialog.row, { ...dialog.body, confirmDetach: true }, "Specialty saved.")}>
              {busy ? "Working…" : "Save anyway"}
            </button>
          </div>
        </HcDialog>
      )}
    </div>
  );
}
