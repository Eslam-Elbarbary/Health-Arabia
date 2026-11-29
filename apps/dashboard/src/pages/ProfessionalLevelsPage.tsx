import { tr } from "../i18n";
import { useCallback, useEffect, useState } from "react";
import { createRank, getRanks, updateRank } from "../api";
import type { RankRow, RanksResponse } from "../types";
import { HcDialog } from "../components/HcDialog";
import { Button, Card, DataTable, EmptyState, ErrorState, PageHeader, StatusPill, Tabs, type DataColumn } from "../components/ui";

type Status = "all" | "active" | "inactive";

function RankForm({ row, categories, defaultCategory, onClose, onSaved }: { row: RankRow | null; categories: { slug: string; name: string }[]; defaultCategory: string; onClose: () => void; onSaved: (message: string) => void }) {
  const [category, setCategory] = useState(row?.category.slug ?? (defaultCategory !== "all" ? defaultCategory : ""));
  const [nameEn, setNameEn] = useState(row?.nameEn ?? "");
  const [nameAr, setNameAr] = useState(row?.nameAr ?? "");
  const [descriptionEn, setDescriptionEn] = useState(row?.descriptionEn ?? "");
  const [descriptionAr, setDescriptionAr] = useState(row?.descriptionAr ?? "");
  const [isActive, setIsActive] = useState(row?.isActive ?? true);
  const [order, setOrder] = useState(row ? String(row.sortOrder) : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!row && !category) return setError(tr("Choose a professional category."));
    if (!nameEn.trim() || !nameAr.trim()) return setError(tr("Enter both the English and the Arabic name."));
    const sortOrder = order.trim() === "" ? undefined : Number(order);
    if (sortOrder !== undefined && !Number.isInteger(sortOrder)) return setError(tr("Order must be a whole number."));
    setBusy(true);
    try {
      const body = { nameEn: nameEn.trim(), nameAr: nameAr.trim(), descriptionEn: descriptionEn.trim() || null, descriptionAr: descriptionAr.trim() || null, isActive, ...(sortOrder !== undefined ? { sortOrder } : {}) };
      if (row) await updateRank(row.id, body);
      else await createRank({ ...body, category });
      onSaved(row ? tr("Level saved.") : tr("Level added."));
    } catch (err: any) {
      setError(err.message || tr("Something went wrong."));
      setBusy(false);
    }
  };

  return (
    <HcDialog title={row ? tr("Edit level") : tr("Add level")} onClose={onClose} labelledBy="rk-form-title" wide>
      <form onSubmit={submit} noValidate>
        {error && <div className="modalErrorMessage" role="alert">{error}</div>}
        <div className="formGroup">
          <label className="formLabel" htmlFor="rk-cat">{tr("Professional category")}</label>
          <select id="rk-cat" className="formInput" value={category} onChange={(e) => setCategory(e.target.value)} disabled={!!row}>
            <option value="">{tr("Choose a category")}</option>
            {categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
          </select>
          {row && <p className="hcMuted">{tr("The category of a level cannot change.")}</p>}
        </div>
        <div className="spFormGrid">
          <div className="formGroup">
            <label className="formLabel" htmlFor="rk-en">{tr("English name")}</label>
            <input id="rk-en" className="formInput" maxLength={120} value={nameEn} onChange={(e) => setNameEn(e.target.value)} data-autofocus />
          </div>
          <div className="formGroup">
            <label className="formLabel" htmlFor="rk-ar">{tr("Arabic name")}</label>
            <input id="rk-ar" className="formInput" dir="rtl" lang="ar" maxLength={120} value={nameAr} onChange={(e) => setNameAr(e.target.value)} />
          </div>
        </div>
        <div className="spFormGrid">
          <div className="formGroup">
            <label className="formLabel" htmlFor="rk-den">{tr("Qualification description (English)")}</label>
            <textarea id="rk-den" className="formInput" rows={3} maxLength={500} value={descriptionEn} onChange={(e) => setDescriptionEn(e.target.value)} />
          </div>
          <div className="formGroup">
            <label className="formLabel" htmlFor="rk-dar">{tr("Qualification description (Arabic)")}</label>
            <textarea id="rk-dar" className="formInput" dir="rtl" lang="ar" rows={3} maxLength={500} value={descriptionAr} onChange={(e) => setDescriptionAr(e.target.value)} />
          </div>
        </div>
        <div className="spFormGrid">
          <div className="formGroup">
            <label className="formLabel" htmlFor="rk-order">{tr("Order")} {row ? "" : tr("(optional)")}</label>
            <input id="rk-order" className="formInput" inputMode="numeric" value={order} onChange={(e) => setOrder(e.target.value)} />
          </div>
          <label className="spTypeCheck spActiveCheck">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            <span>{tr("Active")}</span>
          </label>
        </div>
        {row && !isActive && row.isActive && <p className="hcMuted">{tr("An inactive level is no longer offered in new jobs, registrations or profile edits. Jobs and professionals that already use it keep it.")}</p>}
        <div className="hcDialogActions">
          <button type="button" className="secondaryButton" onClick={onClose} disabled={busy}>{tr("Cancel")}</button>
          <button type="submit" className="confirmApproveBtn" disabled={busy}>{busy ? tr("Saving…") : row ? tr("Save") : tr("Add level")}</button>
        </div>
      </form>
    </HcDialog>
  );
}

/** Admin-managed professional levels/ranks per category. Levels are edited, ordered and deactivated, never deleted. */
export function ProfessionalLevelsPage() {
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState<Status>("all");
  const [q, setQ] = useState("");
  const [data, setData] = useState<RanksResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [dialog, setDialog] = useState<{ row: RankRow | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await getRanks({ category, status, q: q.trim() }));
      setError(null);
    } catch (e: any) {
      setError(e.message || tr("Could not load levels."));
    } finally {
      setLoading(false);
    }
  }, [category, status, q]);
  useEffect(() => { const t = setTimeout(() => void load(), q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);

  const rows = data?.data ?? [];
  const total = (data?.categories ?? []).reduce((n, c) => n + c.count, 0);
  const columns: DataColumn<RankRow>[] = [
    { key: "cat", header: tr("Category"), width: 170, render: (r) => <span className="uiCellSecondary">{r.category.name}</span> },
    { key: "en", header: tr("English name"), render: (r) => <div className="appsCell"><span className="uiCellPrimary">{r.nameEn}</span>{r.descriptionEn && <span className="uiCellSecondary">{r.descriptionEn}</span>}</div> },
    { key: "ar", header: tr("Arabic name"), width: 180, render: (r) => <span className="appsCellText" dir="rtl" lang="ar">{r.nameAr}</span> },
    { key: "status", header: tr("Status"), width: 110, render: (r) => <StatusPill label={r.isActive ? tr("Active") : tr("Inactive")} tone={r.isActive ? "success" : "neutral"} /> },
    { key: "order", header: tr("Order"), width: 80, align: "right", render: (r) => <span className="appsCellDate">{r.sortOrder}</span> },
    { key: "usage", header: tr("Used by"), width: 200, render: (r) => <span className="uiCellSecondary">{tr("{p} professionals · {j} jobs", { p: r.usage.professionals, j: r.usage.jobs })}</span> },
  ];

  return (
    <div className="appsPage p4bPage">
      <PageHeader
        title={tr("Professional levels")}
        subtitle={tr("Each professional category has its own levels (ranks). Hospitals choose one for a job and professionals choose one in their profile. Click a row to edit it.")}
        actions={<Button variant="primary" onClick={() => setDialog({ row: null })}>{tr("Add level")}</Button>}
      />
      {notice && (
        <div className="appsNotice" role="status">
          <span>{notice}</span>
          <button type="button" className="appsLinkButton" onClick={() => setNotice(null)}>{tr("Dismiss")}</button>
        </div>
      )}
      <Card flush className="appsCard">
        <div className="appsToolbar">
          <Tabs ariaLabel={tr("Category")} active={category} onChange={setCategory} items={[{ id: "all", label: tr("All"), count: data ? total : null }, ...(data?.categories ?? []).filter((c) => c.count > 0 || c.slug === category).map((c) => ({ id: c.slug, label: c.name, count: c.count }))]} />
          <div className="appsFilterRow">
            <div className="appsSearch" role="search">
              <input type="search" className="appsSearchInput" placeholder={tr("Search English or Arabic name")} aria-label={tr("Search levels")} value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} />
            </div>
            <select className="p4bSelect" aria-label={tr("Filter by status")} value={status} onChange={(e) => setStatus(e.target.value as Status)}>
              <option value="all">{tr("All statuses")}</option>
              <option value="active">{tr("Active")}</option>
              <option value="inactive">{tr("Inactive")}</option>
            </select>
          </div>
        </div>
        {error ? (
          <div className="appsStateBox"><ErrorState message={error} onRetry={load} /></div>
        ) : (
          <DataTable
            caption={tr("Professional levels")}
            columns={columns}
            rows={rows}
            loading={loading}
            getRowKey={(r) => r.id}
            rowLabel={(r) => r.nameEn}
            onRowClick={(r) => setDialog({ row: r })}
            empty={<EmptyState title={tr("No levels here")} text={tr("Try another category or add a level.")} />}
          />
        )}
      </Card>
      {dialog && (
        <RankForm
          row={dialog.row}
          categories={data?.categories ?? []}
          defaultCategory={category}
          onClose={() => setDialog(null)}
          onSaved={(m) => { setDialog(null); setNotice(m); void load(); }}
        />
      )}
    </div>
  );
}
