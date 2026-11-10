import { tr } from "../i18n";
import { useEffect, useState, type ReactNode } from "react";
import { humanize } from "../status";

/** Search box used in list toolbars (submits on Enter). Styled by the shared `apps*` toolbar classes. */
export function ListSearch({ value, placeholder, label, onSearch }: { value: string; placeholder: string; label: string; onSearch: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <form className="appsSearch" role="search" onSubmit={(e) => { e.preventDefault(); onSearch(text.trim()); }}>
      <svg className="appsSearchIcon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.5-3.5" />
      </svg>
      <input type="search" className="appsSearchInput" placeholder={placeholder} aria-label={label} value={text} onChange={(e) => setText(e.target.value)} />
    </form>
  );
}

/** Phone numbers, emails, links and codes always read left to right, also inside Arabic pages. */
export function ltrValue(v: ReactNode): ReactNode {
  return typeof v === "string" && /^[+\d][\d\s()+-]{5,}$|@|^https?:|^[A-Z]{2,}[-\d]/.test(v.trim()) ? <bdi dir="ltr">{v}</bdi> : v;
}

/** True when a detail value carries nothing to show. */
export const isBlank = (v: unknown) => v === null || v === undefined || v === "" || v === "—" || (Array.isArray(v) && v.length === 0);

/** Label/value grid for detail pages. Empty values are not shown as rows; they are named once in a "Not provided" line. */
export function Fields({ rows }: { rows: Array<[ReactNode, ReactNode] | [ReactNode, ReactNode, "wide"] | null | false> }) {
  const all = rows.filter(Boolean) as Array<[ReactNode, ReactNode, string?]>;
  const shown = all.filter(([, v]) => !isBlank(v));
  const missing = all.filter(([, v]) => isBlank(v)).map(([k]) => k);
  return (
    <>
      {shown.length > 0 ? (
        <dl className="p4aFields">
          {shown.map(([k, v, wide], i) => (
            <div key={i} className={wide ? "p4aWide" : undefined}>
              <dt>{k}</dt>
              <dd>{ltrValue(v)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="uiMuted">{tr("Nothing recorded.")}</p>
      )}
      {missing.length > 0 && (
        <p className="fieldsMissing">
          <strong>{tr("Not provided:")}</strong> {missing.map((k, i) => <span key={i}>{i > 0 ? ", " : ""}{k}</span>)}
        </p>
      )}
    </>
  );
}

/** Shows a value as text; ALL_CAPS codes are turned into sentence case. */
export function codeText(v: string | null | undefined): string {
  if (!v) return "";
  return /^[A-Z0-9_]+$/.test(v) && /[A-Z]/.test(v) ? humanize(v) : v;
}

/** File size in KB / MB. */
export function fileSize(bytes?: number | null): string {
  if (!bytes) return "";
  const kb = bytes / 1024;
  return kb < 1024 ? `${kb.toFixed(0)} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

/** A downloadable file row (opens in a new tab). */
export function FileRow({ href, name, meta }: { href: string; name: ReactNode; meta?: ReactNode }) {
  return (
    <a className="appFileLink" href={href} target="_blank" rel="noreferrer">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /></svg>
      <span className="appFileName">{name}</span>
      {meta && <span className="appFileMeta">{meta}</span>}
    </a>
  );
}

/** Compact label/value list for the side column. */
export function MetaList({ rows }: { rows: Array<[ReactNode, ReactNode] | null | false> }) {
  return (
    <dl className="p4aMeta">
      {rows.filter(Boolean).map((r, i) => {
        const [k, v] = r as [ReactNode, ReactNode];
        return <div key={i}><dt>{k}</dt><dd>{v === null || v === undefined || v === "" ? "—" : ltrValue(v)}</dd></div>;
      })}
    </dl>
  );
}
