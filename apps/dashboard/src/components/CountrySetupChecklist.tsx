import { tr } from "../i18n";
import type { CountryContentRow } from "../types";
import { StatusPill } from "./ui";

export type SetupItem = { key: string; label: string; done: boolean; detail: string; action?: { label: string; target: string } };

// What a country page needs to look complete on the website. The list page can only know what its payload carries
// (no gallery count), so photos are an extra item that only the country page adds.
export function setupItems(c: CountryContentRow, extra?: { cities?: number; photos?: number }): SetupItem[] {
  const cities = extra?.cities ?? c.cities?.length ?? 0;
  const sections = c.sections.filter((s) => s.locale === "EN").length;
  const hasFacts = !!((c.populationEn || c.populationAr) && (c.currencyEn || c.currencyAr));
  const items: SetupItem[] = [
    { key: "overview", label: tr("Overview text"), done: !!c.summaryEn?.trim(), detail: c.summaryEn?.trim() ? "Shown on the country card" : "Add a short summary (English)", action: { label: tr("Add summary"), target: "country-details" } },
    { key: "hero", label: tr("Main image"), done: !!c.heroImage, detail: c.heroImage ? c.heroImage.name : "Without one, the website shows the branded background", action: { label: tr("Upload image"), target: "country-image" } },
    { key: "facts", label: tr("Key facts (population and currency)"), done: hasFacts, detail: hasFacts ? "Shown in the page header" : "Fill in population and currency", action: { label: tr("Add key facts"), target: "country-facts" } },
    { key: "sections", label: tr("Guide sections"), done: sections > 0, detail: sections > 0 ? `${sections} section${sections === 1 ? "" : "s"}` : "None yet: the page shows only the overview", action: { label: sections > 0 ? tr("Manage sections") : tr("Add the first section"), target: "country-sections" } },
    { key: "cities", label: tr("Cities"), done: cities > 0, detail: cities > 0 ? tr("{n} cities", { n: cities }) : "None yet: job forms have no city to choose", action: { label: tr("Add a city"), target: "country-cities" } },
  ];
  if (extra?.photos !== undefined) {
    items.push({ key: "photos", label: tr("Photo gallery"), done: extra.photos > 0, detail: extra.photos > 0 ? tr("{n} photos", { n: extra.photos }) : "No photos yet", action: { label: tr("Add photos"), target: "country-gallery" } });
  }
  items.push(
    { key: "guide", label: tr("Guide published"), done: c.isGuidePublished, detail: c.isGuidePublished ? "Visitors can read the guide" : "The page shows “Guide in preparation”", action: { label: tr("Show the guide"), target: "country-display" } },
    { key: "listed", label: tr("Listed on the Countries page"), done: c.showInDirectory, detail: c.showInDirectory ? "Visible to visitors" : "Not visible to visitors yet", action: { label: tr("List the country"), target: "country-display" } },
  );
  return items;
}

export const setupProgress = (items: SetupItem[]) => ({ done: items.filter((i) => i.done).length, total: items.length });

const scrollTo = (id: string) => {
  const el = document.getElementById(id);
  if (el) {
    el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    const focusable = el.querySelector<HTMLElement>("input, textarea, select, button");
    window.setTimeout(() => focusable?.focus({ preventScroll: true }), 350);
  }
};

export function CountrySetupChecklist({ country, cities, photos }: { country: CountryContentRow; cities: number; photos: number | null }) {
  const items = setupItems(country, { cities, photos: photos ?? undefined });
  const { done, total } = setupProgress(items);
  const complete = done === total;
  return (
    <section className="contentCard ccCard" aria-labelledby="cc-title">
      <div className="cardHeader">
        <h2 className="cardTitle" id="cc-title">{tr("Setup checklist")}</h2>
        <StatusPill label={tr("{n} of {total} done", { n: done, total })} tone={complete ? "success" : "warning"} />
      </div>
      <div className="ccBar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={tr("Country setup progress")}>
        <span style={{ width: `${(done / total) * 100}%` }} />
      </div>
      <p className="cmsFieldHelp">{tr("Everything on the country page comes from here. A country looks complete on the website when each item below is done.")}</p>
      <ul className="ccList">
        {items.map((i) => (
          <li key={i.key} className={i.done ? "ccDone" : "ccMissing"}>
            <span className="ccMark" aria-hidden="true">{i.done ? "✓" : "!"}</span>
            <span className="ccText">
              <strong>{i.label}</strong>
              <span className="ccDetail">{i.done ? tr("Done · ") : tr("Missing · ")}{i.detail}</span>
            </span>
            {i.action && (
              <button type="button" className="ccAction" onClick={() => scrollTo(i.action!.target)}>
                {i.done ? tr("Edit") : i.action.label}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
