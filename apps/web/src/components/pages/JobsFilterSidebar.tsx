"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition, type KeyboardEvent } from "react";
import styles from "./jobs-filter.module.css";

type Option = { value: string; label: string };
type FilterOptions = {
  specialties: Option[];
  countries: Option[];
  employmentTypes: Option[];
  experienceLevels: Option[];
};

type GroupKey = "specialty" | "country" | "type" | "experience";

const COLLAPSED_COUNT = 6; // long lists show this many (plus anything selected) until "Show more"
const SEARCH_THRESHOLD = 8; // lists longer than this get an in-group search

const Chevron = () => (
  <svg className={styles.chevron} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="6 9 12 15 18 9" />
  </svg>
);

const Cross = ({ size = 14 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

const FilterIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 5h18M6 12h12M10 19h4" />
  </svg>
);

export function JobsFilterSidebar({ options }: { options: FilterOptions }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const uid = useId();

  // The address bar is the source of truth, but a choice shows at once (not after the page reloads): local state is
  // updated on click and re-synced whenever the URL changes
  const fromUrl = useMemo(
    () => ({
      specialty: searchParams.get("specialty")?.split(",").filter(Boolean) || [],
      country: searchParams.get("country") || "",
      type: searchParams.get("type") || "",
      experience: searchParams.get("experience") || "",
    }),
    [searchParams],
  );
  const [selection, setSelection] = useState(fromUrl);
  useEffect(() => setSelection(fromUrl), [fromUrl]);
  const selectedSpecialties = selection.specialty;
  const selectedCountry = selection.country;
  const selectedType = selection.type;
  const selectedExperience = selection.experience;

  // Drawer (tablet and phone)
  const [open, setOpen] = useState(false);
  const [small, setSmall] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);

  // Accordion state: a group the visitor toggled keeps that state; otherwise the first two groups and any group with a
  // selection are open
  const [toggled, setToggled] = useState<Partial<Record<GroupKey, boolean>>>({});
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState("");

  const updateParam = useCallback(
    (key: string, value: string | null) => {
      setSelection((prev) => (key === "specialty" ? { ...prev, specialty: value ? value.split(",") : [] } : { ...prev, [key]: value ?? "" }));
      const current = new URLSearchParams(Array.from(searchParams.entries()));
      if (!value) current.delete(key);
      else current.set(key, value);
      current.delete("page"); // back to page 1 on any filter change
      startTransition(() => {
        router.push(`/jobs?${current.toString()}`);
      });
    },
    [router, searchParams],
  );

  const toggleSpecialty = useCallback(
    (slug: string) => {
      const updated = selectedSpecialties.includes(slug) ? selectedSpecialties.filter((s) => s !== slug) : [...selectedSpecialties, slug];
      updateParam("specialty", updated.length > 0 ? updated.join(",") : null);
    },
    [selectedSpecialties, updateParam],
  );

  const clearAll = useCallback(() => {
    setSelection({ specialty: [], country: "", type: "", experience: "" });
    startTransition(() => {
      router.push("/jobs");
    });
  }, [router]);

  const labelOf = (list: Option[], value: string) => list.find((o) => o.value === value)?.label ?? value;

  const chips = [
    ...selectedSpecialties.map((s) => ({ key: `s-${s}`, label: labelOf(options.specialties, s), remove: () => toggleSpecialty(s) })),
    ...(selectedCountry ? [{ key: "country", label: labelOf(options.countries, selectedCountry), remove: () => updateParam("country", null) }] : []),
    ...(selectedType ? [{ key: "type", label: labelOf(options.employmentTypes, selectedType), remove: () => updateParam("type", null) }] : []),
    ...(selectedExperience ? [{ key: "exp", label: labelOf(options.experienceLevels, selectedExperience), remove: () => updateParam("experience", null) }] : []),
  ];
  const total = chips.length;

  const groups: { key: GroupKey; label: string; options: Option[]; multi: boolean; selected: string[] }[] = [
    { key: "specialty", label: "Specialty", options: options.specialties, multi: true, selected: selectedSpecialties },
    { key: "country", label: "Country", options: options.countries, multi: false, selected: selectedCountry ? [selectedCountry] : [] },
    { key: "type", label: "Job type", options: options.employmentTypes, multi: false, selected: selectedType ? [selectedType] : [] },
    { key: "experience", label: "Experience level", options: options.experienceLevels, multi: false, selected: selectedExperience ? [selectedExperience] : [] },
  ];

  const isOpen = (g: (typeof groups)[number], index: number) => toggled[g.key] ?? (index < 2 || g.selected.length > 0);

  // ---- Drawer behaviour: only below 1025px ----
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1024px)");
    const sync = () => {
      setSmall(mq.matches);
      if (!mq.matches) setOpen(false);
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const drawerOpen = small && open;

  useEffect(() => {
    if (!drawerOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const opener = openerRef.current;
    panelRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => {
      document.body.style.overflow = previous;
      opener?.focus();
    };
  }, [drawerOpen]);

  const onPanelKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!drawerOpen) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(panelRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [href], select, [tabindex]:not([tabindex="-1"])') ?? []).filter((el) => el.offsetParent !== null);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const renderChips = () =>
    chips.length > 0 ? (
      <ul className={styles.chips} aria-label="Active filters">
        {chips.map((chip) => (
          <li key={chip.key} className={styles.chip}>
            <span className={styles.chipLabel}>{chip.label}</span>
            <button type="button" className={styles.chipRemove} onClick={chip.remove} aria-label={`Remove filter ${chip.label}`}>
              <Cross size={12} />
            </button>
          </li>
        ))}
      </ul>
    ) : null;

  const renderGroup = (g: (typeof groups)[number], index: number) => {
    const expanded = isOpen(g, index);
    const bodyId = `${uid}-${g.key}`;
    const searchable = g.options.length > SEARCH_THRESHOLD;
    const q = searchable ? query.trim().toLowerCase() : "";
    const filtered = q ? g.options.filter((o) => o.label.toLowerCase().includes(q)) : g.options;
    const collapsible = searchable && !q && !showAll;
    const shown = collapsible ? filtered.filter((o, i) => i < COLLAPSED_COUNT || g.selected.includes(o.value)) : filtered;
    const hiddenCount = filtered.length - shown.length;

    return (
      <section key={g.key} className={styles.group}>
        <button type="button" className={styles.groupButton} aria-expanded={expanded} aria-controls={bodyId} onClick={() => setToggled((t) => ({ ...t, [g.key]: !expanded }))}>
          <span className={styles.groupName}>{g.label}</span>
          {g.selected.length > 0 ? <span className={styles.countBadge}>{g.selected.length}</span> : null}
          <Chevron />
        </button>
        <div id={bodyId} className={styles.groupBody} hidden={!expanded}>
          {searchable ? (
            <input
              type="search"
              className={styles.search}
              placeholder={`Search ${g.label.toLowerCase()}`}
              aria-label={`Search ${g.label.toLowerCase()}`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          ) : null}
          <ul className={styles.options}>
            {!g.multi ? (
              <li>
                <label className={`${styles.option} ${g.selected.length === 0 ? styles.optionSelected : ""}`}>
                  <input type="radio" name={`${uid}-${g.key}`} checked={g.selected.length === 0} onChange={() => updateParam(g.key === "experience" ? "experience" : g.key, null)} />
                  <span>Any</span>
                </label>
              </li>
            ) : null}
            {shown.map((o) => {
              const checked = g.selected.includes(o.value);
              return (
                <li key={o.value}>
                  <label className={`${styles.option} ${checked ? styles.optionSelected : ""}`}>
                    {g.multi ? (
                      <input type="checkbox" checked={checked} onChange={() => toggleSpecialty(o.value)} />
                    ) : (
                      <input type="radio" name={`${uid}-${g.key}`} checked={checked} onChange={() => updateParam(g.key, o.value)} />
                    )}
                    <span>{o.label}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          {q && filtered.length === 0 ? <p className={styles.noMatch}>No matches.</p> : null}
          {searchable && !q && (hiddenCount > 0 || showAll) ? (
            <button type="button" className={styles.more} onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
              {showAll ? "Show fewer" : `Show ${hiddenCount} more`}
            </button>
          ) : null}
        </div>
      </section>
    );
  };

  return (
    <div className={styles.wrap} aria-busy={isPending}>
      {/* Tablet and phone: a Filters button with the active chips under it */}
      <div className={styles.mobileBar}>
        <button ref={openerRef} type="button" className={styles.openButton} onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={drawerOpen}>
          <FilterIcon />
          <span>Filters</span>
          {total > 0 ? <span className={styles.countBadge}>{total}</span> : null}
        </button>
        {renderChips()}
      </div>

      <div className={`${styles.backdrop} ${drawerOpen ? styles.backdropOpen : ""}`} onClick={() => setOpen(false)} aria-hidden="true" />

      <aside
        ref={panelRef}
        className={`${styles.panel} ${drawerOpen ? styles.panelOpen : ""}`}
        aria-label="Job filters"
        role={drawerOpen ? "dialog" : undefined}
        aria-modal={drawerOpen ? true : undefined}
        onKeyDown={onPanelKeyDown}
      >
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}>
            Filters
            {total > 0 ? <span className={styles.countBadge}>{total}</span> : null}
          </h2>
          {total > 0 ? (
            <button type="button" className={styles.clearLink} onClick={clearAll}>
              Clear all
            </button>
          ) : null}
          <button type="button" className={styles.closeButton} onClick={() => setOpen(false)} aria-label="Close filters" data-autofocus>
            <Cross size={18} />
          </button>
        </div>

        <div className={styles.panelBody}>
          {/* On phones the chips already sit under the Filters button; keep them here on desktop */}
          {!small ? renderChips() : null}
          {groups.map(renderGroup)}
        </div>

        <div className={styles.panelFoot}>
          <button type="button" className={styles.footClear} onClick={clearAll} disabled={total === 0}>
            Clear all
          </button>
          <button type="button" className={styles.footApply} onClick={() => setOpen(false)}>
            Show results
          </button>
        </div>
      </aside>
    </div>
  );
}
