import { tr } from "../i18n";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { HcFilterState, HcOption, HcOptions, HcSavedSearch } from "../types";
import { HcMultiSelect } from "./HcMultiSelect";

// Filter controls for the Talent pool page: dropdown chips, the "More filters" drawer, small popover menus.

/** Closes a popover on outside click or Escape. */
function useDismiss(open: boolean, close: () => void, rootRef: React.RefObject<HTMLElement | null>, focusBack?: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!rootRef.current?.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { close(); focusBack?.current?.focus(); } };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, close, rootRef, focusBack]);
}

const Caret = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
);

/**
 * Dropdown chip: a pill button ("Specialty", "Specialty: Cardiology", "Specialty · 2") that opens a checkbox list.
 * `single` turns it into a one-choice list (choosing the active value again clears it).
 */
export function ChipSelect({ label, options, value, onChange, single, searchable }: { label: string; options: HcOption[]; value: string[]; onChange: (next: string[]) => void; single?: boolean; searchable?: boolean }) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  useDismiss(open, () => setOpen(false), rootRef, btnRef);
  const shown = useMemo(() => {
    const t = term.trim().toLowerCase();
    return t ? options.filter((o) => o.label.toLowerCase().includes(t)) : options;
  }, [options, term]);
  const first = value.length ? options.find((o) => o.value === value[0])?.label ?? value[0] : null;
  const summary = value.length === 0 ? null : value.length === 1 ? first : `${value.length}`;

  return (
    <div className="talentChipSelect" ref={rootRef}>
      <button type="button" ref={btnRef} className={`talentChipBtn ${value.length ? "talentChipBtnOn" : ""}`} aria-haspopup="true" aria-expanded={open} aria-controls={`${id}-panel`} onClick={() => setOpen((o) => !o)}>
        <span>{label}</span>
        {summary && <span className="talentChipValue">{value.length === 1 ? `: ${summary}` : summary}</span>}
        <Caret />
      </button>
      {open && (
        <div className="talentPopover" id={`${id}-panel`} role="group" aria-label={label}>
          {searchable && (
            <input type="search" className="talentInput talentPopoverSearch" placeholder={tr("Search")} aria-label={tr("Search {what}", { what: label })} value={term} onChange={(e) => setTerm(e.target.value)} autoFocus />
          )}
          <div className="talentPopoverList">
            {shown.length === 0 && <div className="uiMuted talentPopoverEmpty">{tr("No matches")}</div>}
            {shown.map((o) => {
              const checked = value.includes(o.value);
              return (
                <label key={o.value} className="talentPopoverItem">
                  <input
                    type={single ? "radio" : "checkbox"}
                    name={single ? `${id}-radio` : undefined}
                    checked={checked}
                    onChange={() => onChange(single ? (checked ? [] : [o.value]) : checked ? value.filter((v) => v !== o.value) : [...value, o.value])}
                    onClick={single && checked ? () => onChange([]) : undefined}
                  />
                  <span>{o.label}</span>
                </label>
              );
            })}
          </div>
          {value.length > 0 && (
            <button type="button" className="talentPopoverClear" onClick={() => { onChange([]); setOpen(false); btnRef.current?.focus(); }}>{tr("Clear")}</button>
          )}
        </div>
      )}
    </div>
  );
}

/** Small "..." style popover menu. `items` with `danger` render in red. */
export function MenuButton({ label, children, className = "", items, align = "right" }: { label: string; children: ReactNode; className?: string; items: Array<{ label: string; onClick: () => void; danger?: boolean }>; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  useDismiss(open, () => setOpen(false), rootRef, btnRef);
  return (
    <div className="talentMenu" ref={rootRef}>
      <button type="button" ref={btnRef} className={className} aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}>
        {children}
      </button>
      {open && (
        <div className={`talentPopover talentMenuPanel talentMenu-${align}`} role="menu">
          {items.map((it) => (
            <button key={it.label} type="button" role="menuitem" className={`talentMenuItem ${it.danger ? "talentMenuItemDanger" : ""}`} onClick={() => { setOpen(false); it.onClick(); }}>
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** "Saved searches" dropdown: click a name to run it; rename / delete per row. */
export function SavedSearchMenu({ saved, activeId, onRun, onRename, onDelete }: { saved: HcSavedSearch[]; activeId: string | null; onRun: (s: HcSavedSearch) => void; onRename: (s: HcSavedSearch) => void; onDelete: (s: HcSavedSearch) => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  useDismiss(open, () => setOpen(false), rootRef, btnRef);
  const close = (fn: () => void) => () => { setOpen(false); fn(); };
  return (
    <div className="talentMenu" ref={rootRef}>
      <button type="button" ref={btnRef} className="secondaryButton talentSavedBtn" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {tr("Saved searches")}{saved.length ? ` (${saved.length})` : ""}
        <Caret />
      </button>
      {open && (
        <div className="talentPopover talentSavedPanel talentMenu-right" role="group" aria-label={tr("Saved searches")}>
          {saved.length === 0 ? (
            <p className="talentPopoverEmpty uiMuted">{tr("No saved searches yet. Set filters, then choose \"Save this search\". Saved searches are private to you.")}</p>
          ) : (
            <ul className="talentSavedList">
              {saved.map((s) => (
                <li key={s.id} className={`talentSavedRow ${s.id === activeId ? "talentSavedRowOn" : ""}`}>
                  <button type="button" className="talentSavedRun" onClick={close(() => onRun(s))} title={tr("Run this search")}>
                    <span className="talentSavedName">{s.name}</span>
                    {s.id === activeId && <span className="talentSavedActive">{tr("Active")}</span>}
                  </button>
                  <button type="button" className="talentIconBtn" aria-label={tr("Rename {name}", { name: s.name })} onClick={close(() => onRename(s))}>{tr("Rename")}</button>
                  <button type="button" className="talentIconBtn talentIconBtnDanger" aria-label={tr("Delete {name}", { name: s.name })} onClick={close(() => onDelete(s))}>{tr("Delete")}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Filters that live in the drawer (everything that is not a quick chip). */
export type DrawerFilters = Pick<HcFilterState, "residence" | "nationality" | "minYears" | "maxYears" | "qualification" | "certification" | "hasCertificates" | "dataflow">;
export const DRAWER_KEYS: (keyof DrawerFilters)[] = ["residence", "nationality", "minYears", "maxYears", "qualification", "certification", "hasCertificates", "dataflow"];
export const drawerCount = (f: HcFilterState) => DRAWER_KEYS.filter((k) => (Array.isArray(f[k]) ? (f[k] as string[]).length > 0 : !!f[k])).length;

/** Right-side drawer with the less used filters. Edits a draft; "Apply" writes it to the URL. */
export function MoreFiltersDrawer({ filters, options, onApply, onClose }: { filters: HcFilterState; options: HcOptions | null; onApply: (next: DrawerFilters) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<DrawerFilters>(() => Object.fromEntries(DRAWER_KEYS.map((k) => [k, filters[k]])) as DrawerFilters);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof DrawerFilters>(k: K, v: DrawerFilters[K]) => setDraft((d) => ({ ...d, [k]: v }));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".talentDrawer .hcMultiPanel")) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const apply = () => {
    const min = draft.minYears.trim();
    const max = draft.maxYears.trim();
    if (min && max && Number(min) > Number(max)) return setError(tr("\"From\" years cannot be more than \"to\" years."));
    onApply(draft);
  };
  const reset = () => setDraft({ residence: [], nationality: [], minYears: "", maxYears: "", qualification: "", certification: "", hasCertificates: "", dataflow: [] });

  return (
    <div className="modalBackdrop jobDrawerBackdrop" role="presentation" onClick={onClose}>
      <aside className="jobDrawer talentDrawer" role="dialog" aria-modal="true" aria-labelledby="talentDrawerTitle" onClick={(e) => e.stopPropagation()}>
        <header className="jobDrawerHead">
          <h2 id="talentDrawerTitle" className="uiCardTitle">{tr("More filters")}</h2>
          <button type="button" className="talentCloseBtn" onClick={onClose} aria-label={tr("Close")}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </header>
        <div className="talentDrawerBody">
          <HcMultiSelect label={tr("Country of residence")} options={options?.worldCountries ?? []} value={draft.residence} onChange={(v) => set("residence", v)} searchable />
          <HcMultiSelect label={tr("Nationality")} options={options?.worldCountries ?? []} value={draft.nationality} onChange={(v) => set("nationality", v)} searchable />
          <div className="talentField">
            <span className="appLabel" id="talent-exp">{tr("Years of experience")}</span>
            <div className="talentRange" role="group" aria-labelledby="talent-exp">
              <input type="number" min={0} max={70} className="talentInput" placeholder={tr("From")} aria-label={tr("Minimum years of experience")} value={draft.minYears} onChange={(e) => set("minYears", e.target.value)} />
              <span aria-hidden="true">to</span>
              <input type="number" min={0} max={70} className="talentInput" placeholder={tr("Any")} aria-label={tr("Maximum years of experience")} value={draft.maxYears} onChange={(e) => set("maxYears", e.target.value)} />
            </div>
          </div>
          <div className="talentField">
            <label className="appLabel" htmlFor="talent-qual">{tr("Qualification")}</label>
            <input id="talent-qual" className="talentInput" placeholder={tr("Degree or institution")} maxLength={100} value={draft.qualification} onChange={(e) => set("qualification", e.target.value)} />
          </div>
          <div className="talentField">
            <label className="appLabel" htmlFor="talent-cert">{tr("Certification")}</label>
            <input id="talent-cert" className="talentInput" placeholder={tr("Title or issuer")} maxLength={100} value={draft.certification} onChange={(e) => set("certification", e.target.value)} />
          </div>
          <fieldset className="talentField talentSegment">
            <legend className="appLabel">{tr("Certificates")}</legend>
            {([["", "Any"], ["true", "Has certificates"], ["false", "No certificates"]] as const).map(([v, l]) => (
              <label key={v} className={`talentSegmentItem ${draft.hasCertificates === v ? "talentSegmentOn" : ""}`}>
                <input type="radio" name="talent-hascert" checked={draft.hasCertificates === v} onChange={() => set("hasCertificates", v)} />
                {l}
              </label>
            ))}
          </fieldset>
          <fieldset className="talentField">
            <legend className="appLabel">{tr("DataFlow")}</legend>
            <div className="talentChecks">
              {(options?.dataflowStatuses ?? []).map((o) => (
                <label key={o.value} className="talentPopoverItem">
                  <input type="checkbox" checked={draft.dataflow.includes(o.value)} onChange={() => set("dataflow", draft.dataflow.includes(o.value) ? draft.dataflow.filter((x) => x !== o.value) : [...draft.dataflow, o.value])} />
                  <span>{o.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {error && <div className="appInlineError" role="alert">{error}</div>}
        </div>
        <footer className="talentDrawerFoot">
          <button type="button" className="secondaryButton" onClick={reset}>{tr("Reset")}</button>
          <button type="button" className="btnApproveAction" onClick={apply}>{tr("Apply filters")}</button>
        </footer>
      </aside>
    </div>
  );
}
