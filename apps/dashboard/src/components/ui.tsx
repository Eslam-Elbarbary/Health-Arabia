import { t } from "../i18n";
import { useId, useRef, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";
import type { Tone } from "../lib/format";
import { useRouter } from "../router";
import { statusInfo, type StatusKind, type StatusTone } from "../status";

/** Legacy coloured badge (older pages). New UI should use StatusPill. */
export function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`adminBadge adminBadge-${tone}`}>{children}</span>;
}

/** Back link target for PageHeader: navigates in-app to `to`, or runs `onClick`. */
export interface BackLink { label: string; to?: string; onClick?: () => void }

/** Page title row: optional back link, title (+ `meta` beside it, e.g. a StatusPill), subtitle, right-aligned actions. */
export function PageHeader({ title, subtitle, actions, back, meta }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: BackLink; meta?: ReactNode }) {
  const { navigate } = useRouter();
  return (
    <div className="pageHeaderSection pageHeaderWithActions">
      <div className="uiPageHeaderMain">
        {back && (
          <a
            className="uiBackLink"
            href={back.to ?? "#"}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              if (back.onClick) back.onClick();
              else if (back.to) navigate(back.to);
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
            {back.label}
          </a>
        )}
        <div className="uiPageHeaderTitleRow">
          <h1 className="pageHeaderTitle">{title}</h1>
          {meta}
        </div>
        {subtitle && <p className="pageHeaderSubtitle">{subtitle}</p>}
      </div>
      {actions && <div className="pageHeaderActionRow">{actions}</div>}
    </div>
  );
}

export function LoadingState({ text }: { text: string }) {
  return (
    <div className="tableLoadingState" role="status">
      <div className="tableSpinner" />
      <p>{text}</p>
    </div>
  );
}

export function EmptyState({ title, text }: { title: string; text?: string }) {
  return (
    <div className="tableEmptyState">
      <h3 className="emptyStateTitle">{title}</h3>
      {text && <p className="emptyStateSubtitle">{text}</p>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="actionErrorBanner adminErrorState" role="alert">
      <span>{message}</span>
      {onRetry && <button type="button" className="secondaryButton btnCompact" onClick={onRetry}>{t("Try again")}</button>}
    </div>
  );
}

export function Pagination({ page, totalPages, total, onPage }: { page: number; totalPages: number; total: number; onPage: (p: number) => void }) {
  if (totalPages <= 1) return null;
  return (
    <div className="tablePaginationFooter">
      <span>{t("Page {page} of {pages} ({total} in total)", { page, pages: totalPages, total })}</span>
      <div className="paginationBtnGroup">
        <button type="button" className="paginationBtn" disabled={page <= 1} onClick={() => onPage(page - 1)}>{t("Previous")}</button>
        <button type="button" className="paginationBtn" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>{t("Next")}</button>
      </div>
    </div>
  );
}

type ButtonVariant = "primary" | "secondary" | "danger";
export function Button({ variant = "secondary", compact, loading, className = "", children, disabled, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; compact?: boolean; loading?: boolean }) {
  const cls = variant === "primary" ? "btnApproveAction" : variant === "danger" ? "btnRejectAction" : "secondaryButton";
  return (
    <button type="button" {...rest} disabled={disabled || loading} aria-busy={loading || undefined} className={`${cls} ${compact ? "btnCompact" : ""} ${className}`}>
      {children}
    </button>
  );
}

/** A confirmation dialog for consequential actions, with an optional required or optional reason. */
export function ConfirmDialog({
  title, message, confirmLabel, danger, busy, error, reasonLabel, reasonRequired, reason, onReason, onConfirm, onCancel,
}: {
  title: string; message: ReactNode; confirmLabel: string; danger?: boolean; busy?: boolean; error?: string | null;
  reasonLabel?: string; reasonRequired?: boolean; reason?: string; onReason?: (v: string) => void; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <div className="modalBackdrop" role="presentation" onClick={onCancel}>
      <div className="modalCard" role="alertdialog" aria-modal="true" aria-labelledby="adminConfirmTitle" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <h2 className="modalTitle" id="adminConfirmTitle">{title}</h2>
        <div className="modalBodyText">{message}</div>
        {onReason && (
          <div style={{ marginTop: 14 }}>
            <label htmlFor="adminConfirmReason" style={{ fontSize: 13, fontWeight: 700, display: "block", marginBottom: 6 }}>{reasonLabel}{reasonRequired ? " *" : " (optional)"}</label>
            <textarea id="adminConfirmReason" className="rejectionTextarea" rows={3} value={reason ?? ""} onChange={(e) => onReason(e.target.value)} disabled={busy} />
          </div>
        )}
        {error && <div className="modalErrorMessage" role="alert">{error}</div>}
        <div className="modalActionRow">
          <button type="button" className="secondaryButton" onClick={onCancel} disabled={busy} autoFocus>{t("Cancel")}</button>
          <button type="button" className={danger ? "confirmRejectBtn" : "btnApproveAction"} onClick={onConfirm} disabled={busy} aria-busy={busy || undefined}>{busy ? t("Working...") : confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

/* ==========================================================================
   Redesign components (phase 1). Styled by the `ui*` classes in dashboard.css, using the :root tokens.
   ========================================================================== */

/** Surface block with an optional header (title + actions). `flush` removes body padding (for tables). */
export function Card({ title, subtitle, actions, children, flush, className = "" }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; flush?: boolean; className?: string }) {
  return (
    <section className={`uiCard ${className}`}>
      {(title || actions) && (
        <header className="uiCardHeader">
          <div>
            {title && <h2 className="uiCardTitle">{title}</h2>}
            {subtitle && <p className="uiCardSubtitle">{subtitle}</p>}
          </div>
          {actions && <div className="uiCardActions">{actions}</div>}
        </header>
      )}
      <div className={flush ? "uiCardBody uiCardBodyFlush" : "uiCardBody"}>{children}</div>
    </section>
  );
}

/** Status chip: maps a raw enum `value` to a human label + tone via status.ts. `label`/`tone` override the mapping. */
export function StatusPill({ value, kind, label, tone }: { value?: string | null; kind?: StatusKind; label?: ReactNode; tone?: StatusTone }) {
  const info = statusInfo(value, kind);
  return <span className={`uiPill uiPill-${tone ?? info.tone}`}>{label ?? info.label}</span>;
}

/** One tab: `id` is passed back to onChange; `count` shows a small number after the label. */
export interface TabItem { id: string; label: ReactNode; count?: number | null }

/** Horizontal tab list (role=tablist, arrow keys move focus). Controlled: pass `active` and handle `onChange`. */
export function Tabs({ items, active, onChange, ariaLabel = "Sections" }: { items: TabItem[]; active: string; onChange: (id: string) => void; ariaLabel?: string }) {
  const listRef = useRef<HTMLDivElement>(null);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
    const tabs = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []);
    const i = tabs.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    tabs[next]?.focus();
    e.preventDefault();
  };
  return (
    <div className="uiTabs" role="tablist" aria-label={ariaLabel} ref={listRef} onKeyDown={onKey}>
      {/* "All" always comes first on every page; the other tabs keep their order */}
      {[...items.filter((i) => i.id.toLowerCase() === "all"), ...items.filter((i) => i.id.toLowerCase() !== "all")].map((t) => {
        const selected = t.id === active;
        return (
          <button key={t.id} type="button" role="tab" aria-selected={selected} tabIndex={selected ? 0 : -1} className={`uiTab ${selected ? "uiTabActive" : ""}`} onClick={() => onChange(t.id)}>
            <span>{t.label}</span>
            {t.count != null && <span className="uiTabCount">{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** DataTable column: `render` returns the cell; `width` is any CSS width; `align` right for numbers. */
export interface DataColumn<T> { key: string; header: ReactNode; render: (row: T) => ReactNode; width?: number | string; align?: "left" | "right" }

/**
 * Generic table: 56px rows, whole-row click (`onRowClick`, Enter key, chevron), optional checkbox selection
 * (`selectable` + `selectedIds` + `onSelect(ids)`), loading and empty states. `rowLabel` names a row for screen readers.
 */
export function DataTable<T>({
  columns, rows, getRowKey, onRowClick, selectable, selectedIds = [], onSelect, loading, empty, rowLabel, caption, isRowSelectable,
}: {
  columns: DataColumn<T>[]; rows: T[]; getRowKey: (row: T) => string; onRowClick?: (row: T) => void;
  selectable?: boolean; selectedIds?: string[]; onSelect?: (ids: string[]) => void;
  loading?: boolean; empty?: ReactNode; rowLabel?: (row: T) => string; caption?: string;
  /** Rows for which this returns false get a disabled checkbox and are left out of "select all". */
  isRowSelectable?: (row: T) => boolean;
}) {
  const selected = new Set(selectedIds);
  const keys = rows.filter((r) => !isRowSelectable || isRowSelectable(r)).map(getRowKey);
  const allSelected = keys.length > 0 && keys.every((k) => selected.has(k));
  const someSelected = !allSelected && keys.some((k) => selected.has(k));
  const toggle = (k: string) => onSelect?.(selected.has(k) ? selectedIds.filter((x) => x !== k) : [...selectedIds, k]);
  const toggleAll = () => onSelect?.(allSelected ? selectedIds.filter((x) => !keys.includes(x)) : Array.from(new Set([...selectedIds, ...keys])));
  const colSpan = columns.length + (selectable ? 1 : 0) + (onRowClick ? 1 : 0);

  return (
    <div className="uiTableWrap">
      <table className="uiTable">
        {caption && <caption className="uiVisuallyHidden">{caption}</caption>}
        <thead>
          <tr>
            {selectable && (
              <th className="uiTableCheckCell" scope="col">
                <input type="checkbox" aria-label={t("Select all rows")} checked={allSelected} ref={(el) => { if (el) el.indeterminate = someSelected; }} onChange={toggleAll} disabled={!keys.length} />
              </th>
            )}
            {columns.map((c) => (
              <th key={c.key} scope="col" style={{ width: c.width, textAlign: c.align }}>{c.header}</th>
            ))}
            {onRowClick && <th className="uiTableChevronCell" aria-hidden="true" />}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr><td colSpan={colSpan} className="uiTableState"><LoadingState text={t("Loading...")} /></td></tr>
          ) : rows.length === 0 ? (
            <tr><td colSpan={colSpan} className="uiTableState">{empty ?? <EmptyState title={t("Nothing here yet")} />}</td></tr>
          ) : (
            rows.map((row) => {
              const k = getRowKey(row);
              const isSel = selected.has(k);
              const label = rowLabel?.(row);
              return (
                <tr
                  key={k}
                  className={`${onRowClick ? "uiRowClickable" : ""} ${isSel ? "uiRowSelected" : ""}`}
                  tabIndex={onRowClick ? 0 : undefined}
                  aria-label={onRowClick && label ? `Open ${label}` : undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  onKeyDown={onRowClick ? (e) => { if (e.key === "Enter" && e.target === e.currentTarget) { e.preventDefault(); onRowClick(row); } } : undefined}
                >
                  {selectable && (
                    <td className="uiTableCheckCell" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={isSel} onChange={() => toggle(k)} disabled={isRowSelectable ? !isRowSelectable(row) : undefined} aria-label={`Select ${label ?? "row"}`} />
                    </td>
                  )}
                  {columns.map((c) => (
                    <td key={c.key} style={{ textAlign: c.align }}>{c.render(row)}</td>
                  ))}
                  {onRowClick && (
                    <td className="uiTableChevronCell" aria-hidden="true">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6" /></svg>
                    </td>
                  )}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Two-column detail page: `main` plus a 320px `side` column; stacks under 1024px (side first unless `sideFirstOnMobile` is false). */
export function DetailLayout({ main, side, sideFirstOnMobile = true }: { main: ReactNode; side?: ReactNode; sideFirstOnMobile?: boolean }) {
  return (
    <div className={`uiDetail ${side ? "" : "uiDetailSingle"} ${sideFirstOnMobile ? "uiDetailSideFirst" : ""}`}>
      <div className="uiDetailMain">{main}</div>
      {side && <aside className="uiDetailSide">{side}</aside>}
    </div>
  );
}

/** One history entry. `title` should already be human text (use statusLabel/humanize for codes). */
export interface TimelineItem { id?: string; title: ReactNode; time?: ReactNode; meta?: ReactNode; tone?: StatusTone }

/** Vertical history list, rendered in the order given. */
export function Timeline({ items, empty = t("No history yet.") }: { items: TimelineItem[]; empty?: ReactNode }) {
  if (!items.length) return <p className="uiMuted">{empty}</p>;
  return (
    <ol className="uiTimeline">
      {items.map((it, i) => (
        <li key={it.id ?? i} className="uiTimelineItem">
          <span className={`uiTimelineDot uiTimelineDot-${it.tone ?? "neutral"}`} aria-hidden="true" />
          <div className="uiTimelineBody">
            <div className="uiTimelineTitle">{it.title}</div>
            {(it.time || it.meta) && <div className="uiTimelineMeta">{it.time}{it.time && it.meta ? " · " : ""}{it.meta}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** One Stepper step. */
export interface StepItem { id: string; label: ReactNode }

/**
 * Horizontal progress steps. Steps before `current` are done, `current` is active.
 * `endState` (e.g. Not selected / Withdrawn) marks the flow as stopped at `current` and shows a final pill.
 * `complete` marks every step done (the flow finished).
 */
export function Stepper({ steps, current, endState, complete }: { steps: StepItem[]; current: string; endState?: { label: ReactNode; tone?: StatusTone }; complete?: boolean }) {
  const idx = complete ? steps.length : Math.max(0, steps.findIndex((s) => s.id === current));
  return (
    <ol className={`uiStepper ${endState ? "uiStepperStopped" : ""}`} aria-label="Progress">
      {steps.map((s, i) => {
        const state = i < idx ? "done" : i === idx ? (endState ? "stopped" : "current") : "todo";
        return (
          <li key={s.id} className={`uiStep uiStep-${state}`} aria-current={state === "current" ? "step" : undefined}>
            <span className="uiStepMarker" aria-hidden="true">{state === "done" ? "✓" : i + 1}</span>
            <span className="uiStepLabel">{s.label}</span>
          </li>
        );
      })}
      {endState && (
        <li className="uiStep uiStepEnd">
          <span className={`uiPill uiPill-${endState.tone ?? "neutral"}`}>{endState.label}</span>
        </li>
      )}
    </ol>
  );
}

/** Sticky bottom bar for bulk actions. Renders nothing when `count` is 0. `onClear` adds a t("Clear selection") button. */
export function ActionBar({ count, label, children, onClear }: { count: number; label?: ReactNode; children: ReactNode; onClear?: () => void }) {
  const id = useId();
  if (count <= 0) return null;
  return (
    <div className="uiActionBar" role="region" aria-labelledby={id}>
      <span id={id} className="uiActionBarLabel" aria-live="polite">{label ?? `${count} selected`}</span>
      <div className="uiActionBarActions">
        {onClear && <button type="button" className="uiBtnGhost" onClick={onClear}>{t(t("Clear selection"))}</button>}
        {children}
      </div>
    </div>
  );
}
