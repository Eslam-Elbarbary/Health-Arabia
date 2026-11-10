import { tr } from "../i18n";
import { useEffect, useState } from "react";
import type { CountryContentRow, ListRow } from "../types";
import { createCountry, getContentLists, getCountryContent, getCountryGallery } from "../api";
import { CountrySetupChecklist, setupItems, setupProgress } from "../components/CountrySetupChecklist";
import { useRouter } from "../router";
import { ContentProvider, Field, SaveBar, Toggle, WEB_URL, useContentCtx, useEditor } from "../components/contentUi";
import { CountryEditor, ListSection } from "./ContentPage";
import { Button, Card, DataTable, DetailLayout, EmptyState, ErrorState, LoadingState, PageHeader, StatusPill, Tabs, type DataColumn } from "../components/ui";

const Loading = ({ text }: { text: string }) => <Card><LoadingState text={text} /></Card>;

const slugFrom = (name: string) => name.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

// ---------------------------------------------------------------------------
// Countries list: what is live, what is hidden, and where each country is used
// ---------------------------------------------------------------------------
export function CountriesListPage() {
  const { navigate, search } = useRouter();
  const filter = new URLSearchParams(search).get("show") || "all";
  const [rows, setRows] = useState<CountryContentRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getCountryContent().then(setRows).catch((e) => setError(e.message));
  }, []);

  const counts = { all: rows?.length ?? 0, available: rows?.filter((c) => c.isActive).length ?? 0, hidden: rows?.filter((c) => !c.isActive).length ?? 0 };
  const shown = (rows ?? []).filter((c) => (filter === "available" ? c.isActive : filter === "hidden" ? !c.isActive : true));
  const tabs: Array<[string, string]> = [["all", tr("All")], ["available", tr("Available")], ["hidden", tr("Hidden")]];

  const columns: DataColumn<CountryContentRow>[] = [
    {
      key: "country",
      header: tr("Country"),
      width: "22%",
      render: (c) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{c.nameEn} <span className="p4bArInline" dir="rtl" lang="ar">{c.nameAr}</span></span>
          <span className="uiCellSecondary">{c.isoCode} · /{c.slug}</span>
        </div>
      ),
    },
    {
      key: "page",
      header: tr("Countries page"),
      width: "18%",
      render: (c) => (
        <div className="appsCell p4bCellPill">
          <StatusPill label={c.showInDirectory ? tr("Listed") : tr("Not listed")} tone={c.showInDirectory ? "success" : "neutral"} />
          <span className="uiCellSecondary">
            {c.showInDirectory ? (c.isGuidePublished ? "Guide shown" : "Guide in preparation") + " · " : ""}
            {c.heroImage ? tr("Has image") : tr("No image")}
          </span>
        </div>
      ),
    },
    {
      key: "forms",
      header: tr("Forms and job search"),
      width: "18%",
      render: (c) => (
        <div className="appsCell p4bCellPill">
          <StatusPill label={c.isActive ? tr("Available") : tr("Hidden")} tone={c.isActive ? "success" : "neutral"} />
          {c.isActive && <span className="uiCellSecondary">{c.isGcc ? tr("GCC destination, in job search") : tr("Forms only, not in job search")}</span>}
        </div>
      ),
    },
    { key: "cities", header: tr("Cities"), width: 90, align: "right", render: (c) => <span className="appsCellDate">{c.cities?.length ?? 0}</span> },
    { key: "sections", header: tr("Guide sections"), width: 130, align: "right", render: (c) => <span className="appsCellDate">{c.sections.length}</span> },
    {
      key: "setup",
      header: tr("Setup"),
      width: 150,
      render: (c) => {
        const p = setupProgress(setupItems(c));
        return (
          <span className="p4bSetup" title={tr("Overview, image, key facts, guide sections, cities, guide published, listed")}>
            <span className="p4bSetupBar"><span style={{ width: `${(p.done / p.total) * 100}%` }} className={p.done === p.total ? "p4bSetupDone" : ""} /></span>
            <span className="p4bSetupText">{p.done}/{p.total}</span>
          </span>
        );
      },
    },
    {
      key: "used",
      header: tr("Used by"),
      width: 170,
      render: (c) => <span className="uiCellSecondary">{c.usedBy ? tr("{jobs} jobs, {hospitals} hospitals", { jobs: c.usedBy.jobs, hospitals: c.usedBy.hospitals }) : ""}</span>,
    },
  ];

  return (
    <div className="appsPage p4bPage">
      <PageHeader
        title={tr("Countries")}
        subtitle={tr("The countries on the public Countries page and in registration, job forms and job search. These are set separately. Countries are never deleted: hide one and turn it back on at any time.")}
        actions={<Button variant="primary" onClick={() => navigate("/countries/new")}>{tr("Add country")}</Button>}
      />
      <Card flush className="appsCard">
        <div className="appsToolbar">
          <Tabs ariaLabel={tr("Country filter")} active={filter} onChange={(k) => navigate(k === "all" ? "/countries" : `/countries?show=${k}`)} items={tabs.map(([k, l]) => ({ id: k, label: l, count: rows ? counts[k as keyof typeof counts] : null }))} />
        </div>
        {error ? (
          <div className="appsStateBox"><ErrorState message={error} onRetry={() => { setError(null); getCountryContent().then(setRows).catch((e) => setError(e.message)); }} /></div>
        ) : (
          <DataTable
            caption={tr("Countries")}
            columns={columns}
            rows={shown}
            loading={!rows}
            getRowKey={(c) => c.id}
            rowLabel={(c) => c.nameEn}
            onRowClick={(c) => navigate(`/countries/${c.id}`)}
            empty={<EmptyState title={rows && rows.length === 0 ? tr("No countries yet") : tr("No countries here")} text={rows && rows.length === 0 ? tr("Add your first country to offer it on the website.") : tr("Try another filter.")} />}
          />
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Add country: a full page, because it carries required identity fields
// ---------------------------------------------------------------------------
function CreateForm({ onActionComplete }: { onActionComplete: (m: string) => void }) {
  const { navigate } = useRouter();
  const { hasUnsaved, confirm } = useContentCtx();
  const [slugTouched, setSlugTouched] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);

  const ed = useEditor({
    id: "country-new",
    initial: { nameEn: "", nameAr: "", isoCode: "", slug: "", summaryEn: "", summaryAr: "", isGcc: false },
    successMessage: "Country added. It stays hidden until you make it available.",
    validate: (d) => {
      if (!d.nameEn.trim()) return { field: "nameEn", message: tr("English name is required.") };
      if (!d.nameAr.trim()) return { field: "nameAr", message: tr("Arabic name is required. Enter the approved Arabic name; it is not generated for you.") };
      if (!/^[A-Za-z]{2}$/.test(d.isoCode.trim())) return { field: "isoCode", message: tr("Country code must be exactly 2 letters, for example SA.") };
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(d.slug.trim())) return { field: "slug", message: tr("Use lowercase letters, numbers and single hyphens, for example saudi-arabia.") };
      return null;
    },
    save: async (d) => {
      const r = await createCountry({ nameEn: d.nameEn, nameAr: d.nameAr, isoCode: d.isoCode, slug: d.slug, summaryEn: d.summaryEn || null, summaryAr: d.summaryAr || null, isGcc: d.isGcc });
      setCreatedId(r.id);
      return { message: r.message };
    },
  });
  useEffect(() => {
    if (createdId && !ed.dirty) navigate(`/countries/${createdId}?new=1`);
  }, [createdId, ed.dirty]);

  const d = ed.draft;
  const err = (n: string) => (ed.error?.field === n ? ed.error.message : null);
  const set = (patch: Partial<typeof d>) => ed.setDraft({ ...d, ...patch });
  const back = async () => {
    if (hasUnsaved() && !(await confirm({ title: tr("Leave without saving?"), message: tr("This country has not been added yet. Your entries will be lost."), confirmLabel: tr("Leave without saving"), danger: true }))) return;
    navigate("/countries");
  };

  return (
    <div className="appsPage p4bPage">
      <PageHeader
        back={{ label: tr("Countries"), onClick: back }}
        title={tr("Add country")}
        subtitle={tr("Fill in the details below. The new country starts hidden: after adding it, choose whether to list it on the Countries page, show its guide, and make it available in forms and job search.")}
      />
      <DetailLayout
        sideFirstOnMobile={false}
        side={
          <Card title={tr("What happens next")}>
            <ol className="p4bSteps">
              <li>{tr("The country is added, hidden from visitors and forms.")}</li>
              <li>{tr("You are taken to its page to add an image, key facts, guide sections and cities.")}</li>
              <li>{tr("When the setup checklist is done, list it on the Countries page and make it available.")}</li>
            </ol>
          </Card>
        }
        main={
        <div className="p4bForm">
          <section className="cmsGroup">
            <h4 className="cmsGroupTitle">{tr("Country details")}</h4>
            <div className="cmsFields cmsRow">
              <Field label={tr("Name (English) *")} error={err("nameEn")}>
                <input className="cmsInput" value={d.nameEn} onChange={(e) => set({ nameEn: e.target.value, ...(slugTouched ? {} : { slug: slugFrom(e.target.value) }) })} />
              </Field>
              <Field label={tr("Name (Arabic) *")} help={tr("Required. Enter the approved Arabic name.")} error={err("nameAr")}>
                <input className="cmsInput" dir="rtl" value={d.nameAr} onChange={(e) => set({ nameAr: e.target.value })} />
              </Field>
            </div>
            <div className="cmsFields cmsRow">
              <Field label={tr("Country code *")} help={tr("Two letters, for example SA. It cannot be changed later.")} error={err("isoCode")} grow={false}>
                <input className="cmsInput" style={{ maxWidth: 120 }} maxLength={2} value={d.isoCode} onChange={(e) => set({ isoCode: e.target.value.toUpperCase() })} />
              </Field>
              <Field label={tr("Web address name *")} help={`Used in the page address: ${WEB_URL}/countries/${d.slug || "…"}. It cannot be changed later.`} error={err("slug")}>
                <input className="cmsInput" value={d.slug} onChange={(e) => { setSlugTouched(true); set({ slug: e.target.value.toLowerCase() }); }} />
              </Field>
            </div>
            <Field label={tr("Short summary (English)")} help={tr("Optional. Shown on the country card.")} error={err("summaryEn")}>
              <textarea className="cmsInput cmsTextarea" rows={3} value={d.summaryEn} onChange={(e) => set({ summaryEn: e.target.value })} />
            </Field>
            <Field label={tr("Short summary (Arabic)")} help={tr("Optional.")} error={err("summaryAr")}>
              <textarea className="cmsInput cmsTextarea" rows={3} dir="rtl" value={d.summaryAr} onChange={(e) => set({ summaryAr: e.target.value })} />
            </Field>
          </section>
          <section className="cmsGroup">
            <h4 className="cmsGroupTitle">{tr("Where it is used")}</h4>
            <Toggle checked={d.isGcc} onChange={(v) => set({ isGcc: v })} label={tr("GCC destination")} help={tr("Available GCC destinations appear in job search and the Request Medical Staff form. Listing on the public Countries page is set separately after the country is added.")} />
          </section>
          <SaveBar dirty={ed.dirty} saving={ed.saving} error={ed.error} onSave={ed.submit} onDiscard={ed.discard} saveLabel={tr("Add country")} fieldNames={["nameEn", "nameAr", "isoCode", "slug", "summaryEn", "summaryAr"]} />
        </div>
        }
      />
    </div>
  );
}

export function CountryCreatePage({ onActionComplete }: { onActionComplete: (m: string) => void }) {
  return (
    <ContentProvider notify={onActionComplete}>
      <CreateForm onActionComplete={onActionComplete} />
    </ContentProvider>
  );
}

// ---------------------------------------------------------------------------
// Country page: details, guide sections and its cities in one place
// ---------------------------------------------------------------------------
function DetailInner({ countryId }: { countryId: string }) {
  const { navigate, search } = useRouter();
  const justAdded = new URLSearchParams(search).get("new") === "1";
  const { hasUnsaved, confirm } = useContentCtx();
  const [country, setCountry] = useState<CountryContentRow | null>(null);
  const [cities, setCities] = useState<ListRow[]>([]);
  const [photos, setPhotos] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    Promise.all([getCountryContent(), getContentLists()])
      .then(([all, lists]) => {
        const found = all.find((c) => c.id === countryId) ?? null;
        if (!found) setError(tr("This country was not found."));
        setCountry(found);
        setCities(lists.cities.filter((c) => c.countryId === countryId));
      })
      .catch((e) => setError(e.message));
  useEffect(() => { load(); }, [countryId]);
  // Photo count for the setup checklist (the countries list payload does not carry it)
  useEffect(() => { getCountryGallery(countryId).then((r) => setPhotos(r.data.length)).catch(() => setPhotos(null)); }, [countryId, country?.id]);

  const back = async () => {
    if (hasUnsaved() && !(await confirm({ title: tr("Leave without saving?"), message: tr("You have unsaved changes. They will be lost if you leave now."), confirmLabel: tr("Leave without saving"), danger: true }))) return;
    navigate("/countries");
  };

  if (error) return (<div className="appsPage p4bPage"><PageHeader back={{ label: tr("Countries"), to: "/countries" }} title={tr("Country")} /><Card><ErrorState message={error} /></Card></div>);
  if (!country) return <div className="appsPage p4bPage"><Loading text={tr("Loading country...")} /></div>;
  const listed = country.showInDirectory;

  return (
    <div className="appsPage p4bPage">
      <PageHeader
        back={{ label: tr("Countries"), onClick: back }}
        title={country.nameEn}
        meta={<StatusPill label={country.isActive ? tr("Available") : tr("Hidden")} tone={country.isActive ? "success" : "neutral"} />}
        subtitle={`${country.isoCode} · ${listed ? tr("Listed on the Countries page") : tr("Not listed on the Countries page")}${listed && !country.isGuidePublished ? " (guide in preparation)" : ""} · ${country.isActive ? "Available in forms and job search" : "Hidden from forms and job search"}`}
        actions={listed ? <a className="secondaryButton" href={`${WEB_URL}/countries/${country.slug}`} target="_blank" rel="noopener noreferrer">{tr("View on the website")}</a> : undefined}
      />
      {justAdded && <div className="appsNotice" role="status"><span>{tr("Country added. Add guide sections and cities so the country page is complete.")}</span></div>}
      <DetailLayout
        sideFirstOnMobile={false}
        main={
          <>
            <CountryEditor c={country} onChanged={() => { load(); }} defaultOpen />
            <div id="country-cities"><ListSection list="cities" title={tr("Cities in {name}", { name: country.nameEn })} help={tr("Cities offered in job and registration forms for this country. Add a city with its English and Arabic names.")} rows={cities} countries={[{ id: country.id, nameEn: country.nameEn }]} onCreated={load} /></div>
          </>
        }
        side={<CountrySetupChecklist country={{ ...country, cities: cities.map((c) => ({ id: c.id, nameEn: c.nameEn, nameAr: c.nameAr, isActive: c.isActive, sortOrder: c.sortOrder })) }} cities={cities.length} photos={photos} />}
      />
    </div>
  );
}

export function CountryDetailPage({ countryId, onActionComplete }: { countryId: string; onActionComplete: (m: string) => void }) {
  return (
    <ContentProvider notify={onActionComplete}>
      <DetailInner countryId={countryId} />
    </ContentProvider>
  );
}
