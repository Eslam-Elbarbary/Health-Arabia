import { useCallback, useEffect, useState } from "react";
import { createPlan, getPlans, updatePlan } from "../api";
import type { PlanFeatureRow, PlanRow, PlansResponse } from "../types";
import { HcDialog } from "../components/HcDialog";
import { useRouter } from "../router";
import { Button, Card, DataTable, EmptyState, ErrorState, PageHeader, StatusPill, Tabs, type DataColumn } from "../components/ui";

export const periodLabel = (p: "MONTHLY" | "YEARLY") => (p === "YEARLY" ? "year" : "month");
export const priceText = (amount: number, currency: string, period: "MONTHLY" | "YEARLY") =>
  amount === 0 ? "Free" : `${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency} / ${periodLabel(period)}`;

type Dialog = { kind: "form"; plan: PlanRow | null };

// The card hospitals see on the public Plans page (also used as the live preview in the edit dialog)
function PlanPreview({ name, tagline, amount, currency, period, maxJobs, features, recommended }: { name: string; tagline: string; amount: number; currency: string; period: "MONTHLY" | "YEARLY"; maxJobs: number | null; features: string[]; recommended: boolean }) {
  return (
    <div className={`plCard plPreview ${recommended ? "plCardRecommended" : ""}`}>
      {recommended && <span className="plRibbon">Recommended</span>}
      <h3 className="plName">{name || "Plan name"}</h3>
      {tagline && <p className="plTagline">{tagline}</p>}
      <p className="plPrice">{priceText(amount, currency, period)}</p>
      <p className="plLimit">{maxJobs === null ? "Unlimited open jobs" : `Up to ${maxJobs} open job${maxJobs === 1 ? "" : "s"}`}</p>
      <ul className="plFeatures">
        {features.filter(Boolean).map((f, i) => (
          <li key={i}>{f}</li>
        ))}
      </ul>
    </div>
  );
}

function PlanForm({ plan, currencies, onClose, onSaved }: { plan: PlanRow | null; currencies: PlansResponse["currencies"]; onClose: () => void; onSaved: (message: string) => void }) {
  const [nameEn, setNameEn] = useState(plan?.nameEn ?? "");
  const [nameAr, setNameAr] = useState(plan?.nameAr ?? "");
  const [taglineEn, setTaglineEn] = useState(plan?.taglineEn ?? "");
  const [taglineAr, setTaglineAr] = useState(plan?.taglineAr ?? "");
  const [price, setPrice] = useState(plan ? String(plan.priceAmount) : "0");
  const [currency, setCurrency] = useState(plan?.currencyCode ?? currencies[0]?.code ?? "SAR");
  const [period, setPeriod] = useState<"MONTHLY" | "YEARLY">(plan?.billingPeriod ?? "MONTHLY");
  const [unlimited, setUnlimited] = useState(plan ? plan.maxActiveJobs === null : false);
  const [maxJobs, setMaxJobs] = useState(plan?.maxActiveJobs ? String(plan.maxActiveJobs) : "5");
  const [features, setFeatures] = useState<PlanFeatureRow[]>(plan?.features.length ? plan.features.map((f) => ({ ...f })) : [{ en: "", ar: "" }]);
  const [isActive, setIsActive] = useState(plan?.isActive ?? true);
  const [isPublic, setIsPublic] = useState(plan?.isPublic ?? true);
  const [isRecommended, setIsRecommended] = useState(plan?.isRecommended ?? false);
  const [order, setOrder] = useState(plan ? String(plan.sortOrder) : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const setFeature = (i: number, patch: Partial<PlanFeatureRow>) => setFeatures((cur) => cur.map((f, idx) => (idx === i ? { ...f, ...patch } : f)));
  const move = (i: number, dir: -1 | 1) =>
    setFeatures((cur) => {
      const j = i + dir;
      if (j < 0 || j >= cur.length) return cur;
      const next = cur.slice();
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const amount = Number(price);
  const jobsNumber = unlimited ? null : Number(maxJobs);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!nameEn.trim()) return setError("Enter the plan name in English.");
    if (!Number.isFinite(amount) || amount < 0) return setError("Enter a price of 0 or more (0 makes the plan free).");
    if (!unlimited && (!Number.isInteger(jobsNumber) || (jobsNumber as number) < 1)) return setError("Enter the number of open jobs, or choose Unlimited.");
    const cleanFeatures = features.map((f) => ({ en: f.en.trim(), ar: (f.ar ?? "").trim() || null })).filter((f) => f.en);
    if (features.some((f) => !f.en.trim() && (f.ar ?? "").trim())) return setError("A feature with Arabic text also needs its English text.");
    const sortOrder = order.trim() === "" ? undefined : Number(order);
    if (sortOrder !== undefined && !Number.isInteger(sortOrder)) return setError("Order must be a whole number.");
    const body = {
      nameEn: nameEn.trim(),
      nameAr: nameAr.trim() || null,
      taglineEn: taglineEn.trim() || null,
      taglineAr: taglineAr.trim() || null,
      priceAmount: amount,
      currencyCode: currency,
      billingPeriod: period,
      maxActiveJobs: jobsNumber,
      features: cleanFeatures,
      isActive,
      isPublic,
      isRecommended,
      ...(sortOrder !== undefined ? { sortOrder } : {}),
    };
    setBusy(true);
    try {
      if (plan) await updatePlan(plan.id, body);
      else await createPlan(body);
      onSaved(plan ? "Plan saved." : "Plan added.");
    } catch (err: any) {
      setError(err.message || "Could not save the plan.");
      setBusy(false);
    }
  };

  return (
    <HcDialog title={plan ? `Edit ${plan.nameEn}` : "Add plan"} onClose={onClose} wide labelledBy="pl-form-title">
      <form onSubmit={submit} className="plFormLayout">
        <div className="plFormFields">
          {error && (
            <div className="modalErrorMessage" role="alert">
              {error}
            </div>
          )}
          <div className="plGrid2">
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-name-en">Name (English) *</label>
              <input id="pl-name-en" className="formInput" maxLength={80} value={nameEn} onChange={(e) => setNameEn(e.target.value)} data-autofocus />
            </div>
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-name-ar">Name (Arabic)</label>
              <input id="pl-name-ar" className="formInput" dir="rtl" lang="ar" maxLength={80} value={nameAr} onChange={(e) => setNameAr(e.target.value)} />
            </div>
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-tag-en">Short description (English)</label>
              <input id="pl-tag-en" className="formInput" maxLength={160} value={taglineEn} onChange={(e) => setTaglineEn(e.target.value)} />
            </div>
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-tag-ar">Short description (Arabic)</label>
              <input id="pl-tag-ar" className="formInput" dir="rtl" lang="ar" maxLength={160} value={taglineAr} onChange={(e) => setTaglineAr(e.target.value)} />
            </div>
          </div>
          <div className="plGrid3">
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-price">Price</label>
              <input id="pl-price" className="formInput" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-currency">Currency</label>
              <select id="pl-currency" className="filterSelect plFull" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {currencies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} · {c.nameEn}
                  </option>
                ))}
              </select>
            </div>
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-period">Billed</label>
              <select id="pl-period" className="filterSelect plFull" value={period} onChange={(e) => setPeriod(e.target.value as "MONTHLY" | "YEARLY")}>
                <option value="MONTHLY">Monthly</option>
                <option value="YEARLY">Yearly</option>
              </select>
            </div>
          </div>
          <p className="plHelp">A price of 0 makes the plan free. Changing a price never changes what hospitals already subscribed to: their price is saved when they request the plan.</p>
          <div className="plGrid2">
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-max">Open jobs allowed at the same time</label>
              <input id="pl-max" className="formInput" inputMode="numeric" disabled={unlimited} value={unlimited ? "" : maxJobs} onChange={(e) => setMaxJobs(e.target.value)} placeholder={unlimited ? "Unlimited" : ""} />
              <label className="plCheck">
                <input type="checkbox" checked={unlimited} onChange={(e) => setUnlimited(e.target.checked)} />
                <span>Unlimited</span>
              </label>
            </div>
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-order">Order on the Plans page</label>
              <input id="pl-order" className="formInput" inputMode="numeric" value={order} onChange={(e) => setOrder(e.target.value)} placeholder={plan ? "" : "Added at the end"} />
            </div>
          </div>

          <fieldset className="plFeaturesField">
            <legend className="formLabel">What the plan includes ({features.length} of 12)</legend>
            {features.map((f, i) => (
              <div key={i} className="plFeatureRow">
                <input className="formInput" aria-label={`Feature ${i + 1} in English`} placeholder="English" maxLength={160} value={f.en} onChange={(e) => setFeature(i, { en: e.target.value })} />
                <input className="formInput" aria-label={`Feature ${i + 1} in Arabic`} placeholder="العربية" dir="rtl" lang="ar" maxLength={160} value={f.ar ?? ""} onChange={(e) => setFeature(i, { ar: e.target.value })} />
                <div className="plFeatureActions">
                  <button type="button" className="secondaryButton btnCompact" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move feature ${i + 1} up`}>↑</button>
                  <button type="button" className="secondaryButton btnCompact" onClick={() => move(i, 1)} disabled={i === features.length - 1} aria-label={`Move feature ${i + 1} down`}>↓</button>
                  <button type="button" className="secondaryButton btnCompact hcDanger" onClick={() => setFeatures((cur) => cur.filter((_, idx) => idx !== i))} aria-label={`Remove feature ${i + 1}`}>Remove</button>
                </div>
              </div>
            ))}
            {features.length < 12 && (
              <button type="button" className="secondaryButton btnCompact" onClick={() => setFeatures((cur) => [...cur, { en: "", ar: "" }])}>
                Add a feature
              </button>
            )}
          </fieldset>

          <div className="plToggles">
            <label className="plCheck">
              <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
              <span>Active: new hospitals can choose it</span>
            </label>
            <label className="plCheck">
              <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
              <span>Show on the public Plans page</span>
            </label>
            <label className="plCheck">
              <input type="checkbox" checked={isRecommended} onChange={(e) => setIsRecommended(e.target.checked)} />
              <span>Recommended (only one plan can be)</span>
            </label>
          </div>
          <div className="hcDialogActions">
            <button type="button" className="secondaryButton" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="confirmApproveBtn" disabled={busy}>
              {busy ? "Saving…" : plan ? "Save plan" : "Add plan"}
            </button>
          </div>
        </div>
        <aside className="plPreviewCol" aria-label="Preview">
          <span className="formLabel">Preview</span>
          <PlanPreview name={nameEn} tagline={taglineEn} amount={Number.isFinite(amount) ? amount : 0} currency={currency} period={period} maxJobs={jobsNumber !== null && Number.isFinite(jobsNumber) ? jobsNumber : unlimited ? null : null} features={features.map((f) => f.en)} recommended={isRecommended} />
        </aside>
      </form>
    </HcDialog>
  );
}

type PlanTab = "ACTIVE" | "INACTIVE" | "ALL";

export function PlansPage({ onActionComplete }: { onActionComplete?: (message: string) => void }) {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const rawTab = params.get("status") as PlanTab | null;
  const tab: PlanTab = rawTab === "INACTIVE" || rawTab === "ALL" ? rawTab : "ACTIVE";
  const [data, setData] = useState<PlansResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const load = useCallback(() => {
    setError(null);
    getPlans()
      .then((r) => setData({ currencies: r.currencies, data: r.data }))
      .catch((e) => setError(e.message || "Could not load the plans."));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const saved = (message: string) => {
    setDialog(null);
    setNotice(message);
    onActionComplete?.(message);
    load();
  };

  const all = data?.data ?? [];
  const counts: Record<PlanTab, number> = { ACTIVE: all.filter((p) => p.isActive).length, INACTIVE: all.filter((p) => !p.isActive).length, ALL: all.length };
  const plans = all.filter((p) => (tab === "ALL" ? true : tab === "ACTIVE" ? p.isActive : !p.isActive));

  const columns: DataColumn<PlanRow>[] = [
    {
      key: "name", header: "Plan", width: "30%",
      render: (p) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{p.nameEn}{p.nameAr ? <span className="uiCellSecondary" dir="rtl" lang="ar"> · {p.nameAr}</span> : null}</span>
          <span className="uiCellSecondary">{p.taglineEn || `${p.features.length} ${p.features.length === 1 ? "feature" : "features"}`}</span>
        </div>
      ),
    },
    { key: "price", header: "Price", render: (p) => <span className="appsCellText">{priceText(p.priceAmount, p.currencyCode, p.billingPeriod)}</span> },
    { key: "jobs", header: "Open jobs", width: 130, render: (p) => <span className="appsCellText">{p.maxActiveJobs === null ? "Unlimited" : `Up to ${p.maxActiveJobs}`}</span> },
    {
      key: "visibility", header: "Shown", width: 200,
      render: (p) => (
        <div className="p4aPills">
          <StatusPill label={p.isPublic ? "Public" : "Hidden"} tone={p.isPublic ? "info" : "neutral"} />
          {p.isRecommended && <StatusPill label="Recommended" tone="success" />}
        </div>
      ),
    },
    { key: "subs", header: "Hospitals", width: 110, align: "right", render: (p) => <span className="appsCellText">{p.subscribers}</span> },
    { key: "status", header: "Status", width: 120, render: (p) => <StatusPill label={p.isActive ? "Active" : "Inactive"} tone={p.isActive ? "success" : "neutral"} /> },
  ];

  return (
    <div className="appsPage">
      <PageHeader
        title="Plans"
        subtitle="Healthcare professionals register for free. Hospitals and clinics work on the platform under a plan. Plans are edited or made inactive, never deleted."
        actions={<Button variant="primary" onClick={() => setDialog({ kind: "form", plan: null })} disabled={!data}>Add plan</Button>}
      />

      {notice && (
        <div className="appsNotice" role="status">
          <span>{notice}</span>
          <button type="button" className="appsLinkButton" onClick={() => setNotice(null)}>Dismiss</button>
        </div>
      )}

      <Card flush className="p4aCard">
        <div className="appsToolbar">
          <Tabs
            ariaLabel="Plan status"
            active={tab}
            onChange={(id) => navigate(id === "ACTIVE" ? "/plans" : `/plans?status=${id}`)}
            items={[
              { id: "ACTIVE", label: "Active", count: data ? counts.ACTIVE : null },
              { id: "INACTIVE", label: "Inactive", count: data ? counts.INACTIVE : null },
              { id: "ALL", label: "All", count: data ? counts.ALL : null },
            ]}
          />
          <p className="appHint">Click a plan to edit it, change its price or features, or make it inactive.</p>
        </div>
        {error ? (
          <div className="appsStateBox"><ErrorState message={error} onRetry={load} /></div>
        ) : (
          <DataTable
            caption="Plans"
            columns={columns}
            rows={plans}
            loading={!data}
            getRowKey={(p) => p.id}
            rowLabel={(p) => p.nameEn}
            onRowClick={(p) => setDialog({ kind: "form", plan: p })}
            empty={<EmptyState title={all.length ? "No plans here" : "No plans yet"} text={all.length ? "No plans with this status." : "Add a plan so hospitals can choose one when they register."} />}
          />
        )}
      </Card>

      {dialog?.kind === "form" && data && <PlanForm plan={dialog.plan} currencies={data.currencies} onClose={() => setDialog(null)} onSaved={saved} />}
    </div>
  );
}
