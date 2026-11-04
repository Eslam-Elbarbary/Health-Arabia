import { useCallback, useEffect, useState } from "react";
import { createPlan, getPlans, updatePlan } from "../api";
import type { PlanFeatureRow, PlanRow, PlansResponse } from "../types";
import { HcDialog } from "../components/HcDialog";

export const periodLabel = (p: "MONTHLY" | "YEARLY") => (p === "YEARLY" ? "year" : "month");
export const priceText = (amount: number, currency: string, period: "MONTHLY" | "YEARLY") =>
  amount === 0 ? "Free" : `${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency} / ${periodLabel(period)}`;

type Dialog = { kind: "form"; plan: PlanRow | null } | { kind: "toggle"; plan: PlanRow };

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

export function PlansPage({ onActionComplete }: { onActionComplete?: (message: string) => void }) {
  const [data, setData] = useState<PlansResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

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

  const toggle = async (plan: PlanRow) => {
    setBusy(true);
    setActionError(null);
    try {
      await updatePlan(plan.id, { isActive: !plan.isActive });
      saved(plan.isActive ? `${plan.nameEn} deactivated.` : `${plan.nameEn} activated.`);
    } catch (e: any) {
      setActionError(e.message || "Could not change the plan.");
    } finally {
      setBusy(false);
    }
  };

  const plans = data?.data ?? [];

  return (
    <div className="queuePageWrapper hcPage">
      <div className="queueHeaderRow">
        <div>
          <h1 className="queueTitle">Plans</h1>
          <p className="queueSubtitle">Healthcare professionals register for free. Hospitals and clinics work on the platform under a plan. Plans are edited or made inactive, never deleted.</p>
        </div>
        <button type="button" className="confirmApproveBtn" onClick={() => setDialog({ kind: "form", plan: null })} disabled={!data}>
          Add plan
        </button>
      </div>

      {notice && (
        <div className="noticeBanner" role="status">
          {notice}{" "}
          <button type="button" className="hcLinkButton" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}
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

      {!data && !error ? (
        <div className="tableLoadingState">
          <div className="tableSpinner" />
          <p>Loading plans...</p>
        </div>
      ) : data && plans.length === 0 ? (
        <div className="tableEmptyState">
          <h3 className="emptyStateTitle">No plans yet</h3>
          <p className="emptyStateSubtitle">Add a plan so hospitals can choose one when they register.</p>
        </div>
      ) : (
        <div className="plGridWrap">
          {plans.map((p) => (
            <article key={p.id} className={`plCard ${p.isRecommended ? "plCardRecommended" : ""} ${p.isActive ? "" : "plCardInactive"}`}>
              {p.isRecommended && <span className="plRibbon">Recommended</span>}
              <div className="plBadges">
                <span className={`statusPill ${p.isActive ? "statusPill-approved" : "statusPill-draft"}`}>{p.isActive ? "Active" : "Inactive"}</span>
                <span className={`statusPill ${p.isPublic ? "statusPill-approved" : "statusPill-draft"}`}>{p.isPublic ? "Public" : "Hidden"}</span>
                {p.isFree && <span className="statusPill statusPill-pending">Free plan</span>}
              </div>
              <h3 className="plName">{p.nameEn}</h3>
              {p.nameAr && (
                <p className="plNameAr" dir="rtl" lang="ar">
                  {p.nameAr}
                </p>
              )}
              {p.taglineEn && <p className="plTagline">{p.taglineEn}</p>}
              <p className="plPrice">{priceText(p.priceAmount, p.currencyCode, p.billingPeriod)}</p>
              <p className="plLimit">{p.maxActiveJobs === null ? "Unlimited open jobs" : `Up to ${p.maxActiveJobs} open job${p.maxActiveJobs === 1 ? "" : "s"}`}</p>
              <ul className="plFeatures">
                {p.features.map((f, i) => (
                  <li key={i}>
                    {f.en}
                    {f.ar && (
                      <span className="plFeatureAr" dir="rtl" lang="ar">
                        {f.ar}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              <p className="plSubscribers">
                {p.subscribers} active {p.subscribers === 1 ? "hospital" : "hospitals"}
              </p>
              <div className="plActions">
                <button type="button" className="secondaryButton btnCompact" onClick={() => setDialog({ kind: "form", plan: p })}>
                  Edit
                </button>
                <button type="button" className="secondaryButton btnCompact" onClick={() => { setActionError(null); setDialog({ kind: "toggle", plan: p }); }}>
                  {p.isActive ? "Deactivate" : "Activate"}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {dialog?.kind === "form" && data && <PlanForm plan={dialog.plan} currencies={data.currencies} onClose={() => setDialog(null)} onSaved={saved} />}
      {dialog?.kind === "toggle" && (
        <HcDialog title={dialog.plan.isActive ? `Deactivate ${dialog.plan.nameEn}?` : `Activate ${dialog.plan.nameEn}?`} onClose={() => setDialog(null)} labelledBy="pl-toggle-title">
          <p className="hcMuted">
            {dialog.plan.isActive
              ? "Hospitals already on this plan keep it. New hospitals can no longer choose it, and it stops showing on the public Plans page."
              : "New hospitals can choose this plan again, and it shows on the public Plans page if it is set to be public."}
          </p>
          {actionError && (
            <div className="modalErrorMessage" role="alert">
              {actionError}
            </div>
          )}
          <div className="hcDialogActions">
            <button type="button" className="secondaryButton" onClick={() => setDialog(null)} disabled={busy} data-autofocus>
              Cancel
            </button>
            <button type="button" className={dialog.plan.isActive ? "confirmRejectBtn" : "confirmApproveBtn"} disabled={busy} onClick={() => toggle(dialog.plan)}>
              {busy ? "Working…" : dialog.plan.isActive ? "Deactivate" : "Activate"}
            </button>
          </div>
        </HcDialog>
      )}
    </div>
  );
}
