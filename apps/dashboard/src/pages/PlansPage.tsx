import { tr } from "../i18n";
import { useCallback, useEffect, useState } from "react";
import { createPlan, getPlans, getSubscriptions, updatePlan } from "../api";
import type { PlanFeatureRow, PlanRow, PlansResponse, SubscriptionRow, SubscriptionStatus, SubscriptionsResponse } from "../types";
import { HcDialog } from "../components/HcDialog";
import { useRouter } from "../router";
import { Button, Card, DataTable, EmptyState, ErrorState, PageHeader, StatusPill, Tabs, type DataColumn } from "../components/ui";

export const periodLabel = (p: "MONTHLY" | "YEARLY") => (p === "YEARLY" ? "year" : "month");
export const priceText = (amount: number, currency: string, period: "MONTHLY" | "YEARLY") =>
  amount === 0 ? "Free" : `${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency} / ${periodLabel(period)}`;

type Dialog = { kind: "form"; plan: PlanRow | null; view?: "details" | "hospitals" };

// The card hospitals see on the public Plans page (also used as the live preview in the edit dialog)
function PlanPreview({ name, tagline, amount, currency, period, maxJobs, features, recommended }: { name: string; tagline: string; amount: number; currency: string; period: "MONTHLY" | "YEARLY"; maxJobs: number | null; features: string[]; recommended: boolean }) {
  return (
    <div className={`plCard plPreview ${recommended ? "plCardRecommended" : ""}`}>
      {recommended && <span className="plRibbon">{tr("Recommended")}</span>}
      <h3 className="plName">{name || tr("Plan name")}</h3>
      {tagline && <p className="plTagline">{tagline}</p>}
      <p className="plPrice">{priceText(amount, currency, period)}</p>
      <p className="plLimit">{maxJobs === null ? tr("Unlimited open jobs") : tr("Up to {n} open jobs", { n: maxJobs })}</p>
      <ul className="plFeatures">
        {features.filter(Boolean).map((f, i) => (
          <li key={i}>{f}</li>
        ))}
      </ul>
    </div>
  );
}

const SUB_STATUS: Record<SubscriptionStatus, { label: string; tone: "success" | "warning" | "neutral" | "danger" }> = {
  ACTIVE: { label: tr("Active"), tone: "success" },
  PENDING_ACTIVATION: { label: tr("Waiting for activation"), tone: "warning" },
  EXPIRED: { label: tr("Expired"), tone: "neutral" },
  CANCELLED: { label: tr("Cancelled"), tone: "neutral" },
  REJECTED: { label: tr("Declined"), tone: "danger" },
};
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");

// Hospitals on one plan; a row opens the hospital account (where the plan is activated, declined or cancelled)
function PlanSubscribers({ planId, onOpen }: { planId: string; onOpen: () => void }) {
  const { navigate } = useRouter();
  const [status, setStatus] = useState<"ACTIVE" | "PENDING_ACTIVATION" | "ALL">("ACTIVE");
  const [res, setRes] = useState<SubscriptionsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    setRes(null);
    getSubscriptions({ planId, status, limit: 50 })
      .then((r) => setRes({ data: r.data, meta: r.meta }))
      .catch((e) => setError(e.message || tr("Could not load the hospitals.")));
  }, [planId, status]);
  useEffect(() => {
    load();
  }, [load]);

  const c = res?.meta.counts;
  const columns: DataColumn<SubscriptionRow>[] = [
    { key: "hospital", header: tr("Hospital"), render: (s) => <span className="uiCellPrimary">{s.facility.name}</span> },
    { key: "status", header: tr("Status"), width: 190, render: (s) => <StatusPill label={SUB_STATUS[s.status].label} tone={SUB_STATUS[s.status].tone} /> },
    { key: "price", header: tr("Price"), width: 170, render: (s) => <span className="appsCellText">{priceText(s.price.amount, s.price.currency, s.price.period)}</span> },
    { key: "start", header: tr("Started"), width: 120, render: (s) => <span className="appsCellText">{day(s.startsAt ?? s.activatedAt)}</span> },
    { key: "end", header: tr("Ends"), width: 120, render: (s) => <span className="appsCellText">{day(s.endedAt ?? s.endsAt)}</span> },
  ];

  return (
    <div className="plSubs">
      <div className="appsToolbar">
        <Tabs
          ariaLabel={tr("Subscription status")}
          active={status}
          onChange={(id) => setStatus(id as typeof status)}
          items={[
            { id: "ACTIVE", label: tr("Active"), count: c ? c.ACTIVE : null },
            { id: "PENDING_ACTIVATION", label: tr("Waiting"), count: c ? c.PENDING_ACTIVATION : null },
            { id: "ALL", label: tr("All"), count: c ? Object.values(c).reduce((a, b) => a + b, 0) : null },
          ]}
        />
        <p className="appHint">{tr("Click a hospital to open its account.")}</p>
      </div>
      {error ? (
        <div className="appsStateBox"><ErrorState message={error} onRetry={load} /></div>
      ) : (
        <DataTable
          caption={tr("Hospitals on this plan")}
          columns={columns}
          rows={res?.data ?? []}
          loading={!res}
          getRowKey={(s) => s.id}
          rowLabel={(s) => s.facility.name}
          onRowClick={(s) => {
            onOpen();
            navigate(`/accounts/${s.facility.accountId}`);
          }}
          empty={<EmptyState title={tr("No hospitals here")} text={status === "ALL" ? tr("No hospital has chosen this plan yet.") : tr("No hospitals with this status on this plan.")} />}
        />
      )}
      {res && res.meta.total > res.data.length && <p className="plHelp">{tr("Showing the latest")} {res.data.length} of {res.meta.total}.</p>}
    </div>
  );
}

function PlanForm({ plan, currencies, initialView = "details", onClose, onSaved }: { plan: PlanRow | null; currencies: PlansResponse["currencies"]; initialView?: "details" | "hospitals"; onClose: () => void; onSaved: (message: string) => void }) {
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
  const [view, setView] = useState<"details" | "hospitals">(initialView);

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
    if (!nameEn.trim()) return setError(tr("Enter the plan name in English."));
    if (!Number.isFinite(amount) || amount < 0) return setError(tr("Enter a price of 0 or more (0 makes the plan free)."));
    if (!unlimited && (!Number.isInteger(jobsNumber) || (jobsNumber as number) < 1)) return setError(tr("Enter the number of open jobs, or choose Unlimited."));
    const cleanFeatures = features.map((f) => ({ en: f.en.trim(), ar: (f.ar ?? "").trim() || null })).filter((f) => f.en);
    if (features.some((f) => !f.en.trim() && (f.ar ?? "").trim())) return setError(tr("A feature with Arabic text also needs its English text."));
    const sortOrder = order.trim() === "" ? undefined : Number(order);
    if (sortOrder !== undefined && !Number.isInteger(sortOrder)) return setError(tr("Order must be a whole number."));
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
      setError(err.message || tr("Could not save the plan."));
      setBusy(false);
    }
  };

  return (
    <HcDialog title={plan ? tr("Edit {name}", { name: plan.nameEn }) : tr("Add plan")} onClose={onClose} wide labelledBy="pl-form-title">
      {plan && (
        <div className="plDialogTabs">
          <Tabs
            ariaLabel={tr("Plan sections")}
            active={view}
            onChange={(id) => setView(id as "details" | "hospitals")}
            items={[
              { id: "details", label: tr("Plan details") },
              { id: "hospitals", label: tr("Subscribed facilities"), count: plan.subscribers },
            ]}
          />
        </div>
      )}
      {plan && view === "hospitals" ? (
        <PlanSubscribers planId={plan.id} onOpen={onClose} />
      ) : (
      <form onSubmit={submit} className="plFormLayout">
        <div className="plFormFields">
          {error && (
            <div className="modalErrorMessage" role="alert">
              {error}
            </div>
          )}
          <section className="plSection">
          <h3 className="plSectionTitle">{tr("Name and description")}</h3>
          <div className="plGrid2">
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-name-en">{tr("Name (English) *")}</label>
              <input id="pl-name-en" className="formInput" maxLength={80} value={nameEn} onChange={(e) => setNameEn(e.target.value)} data-autofocus />
            </div>
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-name-ar">{tr("Name (Arabic)")}</label>
              <input id="pl-name-ar" className="formInput" dir="rtl" lang="ar" maxLength={80} value={nameAr} onChange={(e) => setNameAr(e.target.value)} />
            </div>
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-tag-en">{tr("Short description (English)")}</label>
              <input id="pl-tag-en" className="formInput" maxLength={160} value={taglineEn} onChange={(e) => setTaglineEn(e.target.value)} />
            </div>
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-tag-ar">{tr("Short description (Arabic)")}</label>
              <input id="pl-tag-ar" className="formInput" dir="rtl" lang="ar" maxLength={160} value={taglineAr} onChange={(e) => setTaglineAr(e.target.value)} />
            </div>
          </div>
          </section>
          <section className="plSection">
          <h3 className="plSectionTitle">{tr("Price and limits")}</h3>
          <div className="plGrid3">
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-price">{tr("Price")}</label>
              <input id="pl-price" className="formInput" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-currency">{tr("Currency")}</label>
              <select id="pl-currency" className="filterSelect plFull" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {currencies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} · {c.nameEn}
                  </option>
                ))}
              </select>
            </div>
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-period">{tr("Billed")}</label>
              <select id="pl-period" className="filterSelect plFull" value={period} onChange={(e) => setPeriod(e.target.value as "MONTHLY" | "YEARLY")}>
                <option value="MONTHLY">{tr("Monthly")}</option>
                <option value="YEARLY">{tr("Yearly")}</option>
              </select>
            </div>
          </div>
          <p className="plHelp">{tr("A price of 0 makes the plan free. Changing a price never changes what hospitals already subscribed to: their price is saved when they request the plan.")}</p>
          <div className="plGrid2">
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-max">{tr("Open jobs allowed at the same time")}</label>
              <input id="pl-max" className="formInput" inputMode="numeric" disabled={unlimited} value={unlimited ? "" : maxJobs} onChange={(e) => setMaxJobs(e.target.value)} placeholder={unlimited ? tr("Unlimited") : ""} />
              <label className="plCheck">
                <input type="checkbox" checked={unlimited} onChange={(e) => setUnlimited(e.target.checked)} />
                <span>{tr("Unlimited")}</span>
              </label>
            </div>
            <div className="formGroup">
              <label className="formLabel" htmlFor="pl-order">{tr("Order on the Plans page")}</label>
              <input id="pl-order" className="formInput" inputMode="numeric" value={order} onChange={(e) => setOrder(e.target.value)} placeholder={plan ? "" : tr("Added at the end")} />
            </div>
          </div>
          </section>

          <fieldset className="plFeaturesField plSection">
            <legend className="plSectionTitle">{tr("What the plan includes (")}{features.length} {tr("of 12)")}</legend>
            <div className="plFeatureHead" aria-hidden="true">
              <span>{tr("English")}</span>
              <span>{tr("Arabic")}</span>
              <span />
            </div>
            {features.map((f, i) => (
              <div key={i} className="plFeatureRow">
                {/* Text areas grow with the text so long features stay readable; line breaks are dropped (one line per feature) */}
                <textarea className="formInput plFeatureText" rows={2} aria-label={`Feature ${i + 1} in English`} placeholder={tr("English")} maxLength={160} value={f.en} onChange={(e) => setFeature(i, { en: e.target.value.replace(/\s*\n\s*/g, " ") })} />
                <textarea className="formInput plFeatureText" rows={2} aria-label={`Feature ${i + 1} in Arabic`} placeholder="العربية" dir="rtl" lang="ar" maxLength={160} value={f.ar ?? ""} onChange={(e) => setFeature(i, { ar: e.target.value.replace(/\s*\n\s*/g, " ") })} />
                <div className="plFeatureActions">
                  <button type="button" className="secondaryButton btnCompact" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move feature ${i + 1} up`}>↑</button>
                  <button type="button" className="secondaryButton btnCompact" onClick={() => move(i, 1)} disabled={i === features.length - 1} aria-label={`Move feature ${i + 1} down`}>↓</button>
                  <button type="button" className="secondaryButton btnCompact hcDanger" onClick={() => setFeatures((cur) => cur.filter((_, idx) => idx !== i))} aria-label={`Remove feature ${i + 1}`}>{tr("Remove")}</button>
                </div>
              </div>
            ))}
            {features.length < 12 && (
              <button type="button" className="secondaryButton btnCompact" onClick={() => setFeatures((cur) => [...cur, { en: "", ar: "" }])}>
                {tr("Add a feature")}
              </button>
            )}
          </fieldset>

          <div className="plToggles plSection">
            <h3 className="plSectionTitle">{tr("Visibility")}</h3>
            <label className="plCheck">
              <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
              <span>{tr("Active: new hospitals can choose it")}</span>
            </label>
            <label className="plCheck">
              <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
              <span>{tr("Show on the public Plans page")}</span>
            </label>
            <label className="plCheck">
              <input type="checkbox" checked={isRecommended} onChange={(e) => setIsRecommended(e.target.checked)} />
              <span>{tr("Recommended (only one plan can be)")}</span>
            </label>
          </div>
          <div className="hcDialogActions">
            <button type="button" className="secondaryButton" onClick={onClose} disabled={busy}>
              {tr("Cancel")}
            </button>
            <button type="submit" className="confirmApproveBtn" disabled={busy}>
              {busy ? tr("Saving…") : plan ? tr("Save plan") : tr("Add plan")}
            </button>
          </div>
        </div>
        <aside className="plPreviewCol" aria-label={tr("Preview")}>
          <span className="formLabel">{tr("Preview")}</span>
          <PlanPreview name={nameEn} tagline={taglineEn} amount={Number.isFinite(amount) ? amount : 0} currency={currency} period={period} maxJobs={jobsNumber !== null && Number.isFinite(jobsNumber) ? jobsNumber : unlimited ? null : null} features={features.map((f) => f.en)} recommended={isRecommended} />
        </aside>
      </form>
      )}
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
      .catch((e) => setError(e.message || tr("Could not load the plans.")));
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
      key: "name", header: tr("Plan"), width: "30%",
      render: (p) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{p.nameEn}{p.nameAr ? <span className="uiCellSecondary" dir="rtl" lang="ar"> · {p.nameAr}</span> : null}</span>
          <span className="uiCellSecondary">{p.taglineEn || `${p.features.length} ${p.features.length === 1 ? "feature" : "features"}`}</span>
        </div>
      ),
    },
    { key: "price", header: tr("Price"), render: (p) => <span className="appsCellText">{priceText(p.priceAmount, p.currencyCode, p.billingPeriod)}</span> },
    { key: "jobs", header: tr("Open jobs"), width: 130, render: (p) => <span className="appsCellText">{p.maxActiveJobs === null ? tr("Unlimited") : `Up to ${p.maxActiveJobs}`}</span> },
    {
      key: "visibility", header: tr("Shown"), width: 200,
      render: (p) => (
        <div className="p4aPills">
          <StatusPill label={p.isPublic ? tr("Public") : tr("Hidden")} tone={p.isPublic ? "info" : "neutral"} />
          {p.isRecommended && <StatusPill label={tr("Recommended")} tone="success" />}
        </div>
      ),
    },
    {
      key: "subs", header: tr("Facilities"), width: 120, align: "right",
      render: (p) => (
        <button
          type="button"
          className="subsLink"
          onClick={(e) => {
            e.stopPropagation();
            setDialog({ kind: "form", plan: p, view: "hospitals" });
          }}
          aria-label={`Show the ${p.subscribers} facilities on ${p.nameEn}`}
        >
          {p.subscribers} {p.subscribers === 1 ? "facility" : "facilities"}
        </button>
      ),
    },
    { key: "status", header: tr("Status"), width: 120, render: (p) => <StatusPill label={p.isActive ? tr("Active") : tr("Inactive")} tone={p.isActive ? "success" : "neutral"} /> },
  ];

  return (
    <div className="appsPage">
      <PageHeader
        title={tr("Plans")}
        subtitle={tr("Healthcare professionals register for free. Hospitals and clinics work on the platform under a plan. Plans are edited or made inactive, never deleted.")}
        actions={<Button variant="primary" onClick={() => setDialog({ kind: "form", plan: null })} disabled={!data}>{tr("Add plan")}</Button>}
      />

      {notice && (
        <div className="appsNotice" role="status">
          <span>{notice}</span>
          <button type="button" className="appsLinkButton" onClick={() => setNotice(null)}>{tr("Dismiss")}</button>
        </div>
      )}

      <Card flush className="p4aCard">
        <div className="appsToolbar">
          <Tabs
            ariaLabel={tr("Plan status")}
            active={tab}
            onChange={(id) => navigate(id === "ACTIVE" ? "/plans" : `/plans?status=${id}`)}
            items={[
              { id: "ACTIVE", label: tr("Active"), count: data ? counts.ACTIVE : null },
              { id: "INACTIVE", label: tr("Inactive"), count: data ? counts.INACTIVE : null },
              { id: "ALL", label: tr("All"), count: data ? counts.ALL : null },
            ]}
          />
          <p className="appHint">{tr("Click a plan to edit it, change its price or features, or make it inactive.")}</p>
        </div>
        {error ? (
          <div className="appsStateBox"><ErrorState message={error} onRetry={load} /></div>
        ) : (
          <DataTable
            caption={tr("Plans")}
            columns={columns}
            rows={plans}
            loading={!data}
            getRowKey={(p) => p.id}
            rowLabel={(p) => p.nameEn}
            onRowClick={(p) => setDialog({ kind: "form", plan: p })}
            empty={<EmptyState title={all.length ? tr("No plans here") : tr("No plans yet")} text={all.length ? tr("No plans with this status.") : tr("Add a plan so hospitals can choose one when they register.")} />}
          />
        )}
      </Card>

      {dialog?.kind === "form" && data && <PlanForm plan={dialog.plan} currencies={data.currencies} initialView={dialog.view} onClose={() => setDialog(null)} onSaved={saved} />}
    </div>
  );
}
