import { tr } from "../i18n";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { HcOption } from "../types";

// Dependency-free searchable multi-select (checkbox list). Used for short lists and for the ~249 countries.
export function HcMultiSelect({
  label,
  options,
  value,
  onChange,
  searchable,
  placeholder = "Any",
}: {
  label: string;
  options: HcOption[];
  value: string[];
  onChange: (next: string[]) => void;
  searchable?: boolean;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const shown = useMemo(() => {
    const t = term.trim().toLowerCase();
    return t ? options.filter((o) => o.label.toLowerCase().includes(t)) : options;
  }, [options, term]);

  const summary =
    value.length === 0 ? placeholder : value.length === 1 ? options.find((o) => o.value === value[0])?.label ?? value[0] : `${value.length} selected`;

  return (
    <div className="hcField hcMulti" ref={rootRef}>
      <span className="formLabel" id={`${id}-label`}>
        {label}
      </span>
      <button
        type="button"
        ref={buttonRef}
        className="filterSelect hcMultiButton"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={`${id}-label ${id}-value`}
        onClick={() => setOpen((o) => !o)}
      >
        <span id={`${id}-value`} className={value.length ? "" : "hcMuted"}>
          {summary}
        </span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open && (
        <div className="hcMultiPanel" role="group" aria-label={label}>
          {searchable && (
            <input
              type="search"
              className="formInput hcMultiSearch"
              placeholder={tr("Search")}
              aria-label={`Search ${label}`}
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              autoFocus
            />
          )}
          <div className="hcMultiList">
            {shown.length === 0 && <div className="hcMuted hcMultiEmpty">{tr("No matches")}</div>}
            {shown.map((o) => {
              const checked = value.includes(o.value);
              return (
                <label key={o.value} className="hcMultiItem">
                  <input type="checkbox" checked={checked} onChange={() => onChange(checked ? value.filter((v) => v !== o.value) : [...value, o.value])} />
                  <span>{o.label}</span>
                </label>
              );
            })}
          </div>
          {value.length > 0 && (
            <button type="button" className="hcLinkButton" onClick={() => onChange([])}>
              {tr("Clear")} {label.toLowerCase()}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
