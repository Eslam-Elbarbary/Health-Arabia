import { tr } from "../i18n";
import { useEffect, useState } from "react";
import { ImageField } from "../components/MediaPicker";
import type { SeoSettings, SeoValues, SiteGeneral } from "../types";
import { getSeoSettings, getSiteGeneral, saveSeoSettings, saveSiteGeneral } from "../api";
import { useRouter } from "../router";
import { ContentProvider, Field, SaveBar, Toggle, WEB_URL, useContentCtx, useEditor } from "../components/contentUi";
import { Card, ErrorState, LoadingState, PageHeader, Tabs } from "../components/ui";

const Loading = ({ text }: { text: string }) => <Card><LoadingState text={text} /></Card>;

// Which server field each form field reports errors under
const SERVER_FIELD: Record<string, string> = {
  facebook: "social.facebook", linkedin: "social.linkedin", x: "social.x",
  address: "contact.address", email: "contact.email", phone: "contact.phone", hours: "contact.hours",
};

type GeneralDraft = Record<"brandName" | "logoUrl" | "faviconUrl" | "tagline" | "copyrightCompany" | "facebook" | "linkedin" | "x" | "address" | "email" | "phone" | "hours", string>;

const toDraft = (g: SiteGeneral): GeneralDraft => ({
  brandName: g.brandName, logoUrl: g.logoUrl, faviconUrl: g.faviconUrl, tagline: g.tagline, copyrightCompany: g.copyrightCompany,
  facebook: g.social.facebook, linkedin: g.social.linkedin, x: g.social.x,
  address: g.contact.address, email: g.contact.email, phone: g.contact.phone, hours: g.contact.hours,
});

const previewSrc = (url: string) => (url.startsWith("/") ? `${WEB_URL}${url}` : url);

function GeneralForm({ initial }: { initial: SiteGeneral }) {
  const ed = useEditor<GeneralDraft>({
    id: "settings-general",
    initial: toDraft(initial),
    successMessage: "Site settings saved. The website shows them now.",
    validate: (d) => (d.brandName.trim() ? null : { field: "brandName", message: tr("Brand name is required.") }),
    save: (d) =>
      saveSiteGeneral({
        brandName: d.brandName, logoUrl: d.logoUrl, faviconUrl: d.faviconUrl, tagline: d.tagline, copyrightCompany: d.copyrightCompany,
        social: { facebook: d.facebook, linkedin: d.linkedin, x: d.x },
        contact: { address: d.address, email: d.email, phone: d.phone, hours: d.hours },
      }),
  });
  const d = ed.draft;
  const err = (n: string) => (ed.error?.field === (SERVER_FIELD[n] ?? n) ? ed.error.message : null);
  const set = (k: keyof GeneralDraft) => (e: { target: { value: string } }) => ed.setDraft({ ...d, [k]: e.target.value });
  const input = (k: keyof GeneralDraft, props: Record<string, unknown> = {}) => <input className="cmsInput" value={d[k]} onChange={set(k)} {...props} />;

  return (
    <div className="p4bForm">
      <div className="p4bFormGrid">
        <section className="cmsGroup">
          <h4 className="cmsGroupTitle">{tr("Brand")}</h4>
          <Field label={tr("Brand name *")} help={tr("Used in the website’s logo description and browser tab.")} error={err("brandName")}>{input("brandName")}</Field>
          <Field label={tr("Logo")} help={tr("Shown in the website header and footer. A wide PNG or WebP with a transparent background works best.")} error={err("logoUrl")}>
            <ImageField value={d.logoUrl} onChange={(v) => ed.setDraft({ ...d, logoUrl: v })} />
          </Field>
          <Field label={tr("Favicon (browser tab icon)")} help={tr("Optional. A small square PNG (for example 64 × 64). Leave empty to keep the browser’s default icon.")} error={err("faviconUrl")}>
            <ImageField value={d.faviconUrl} onChange={(v) => ed.setDraft({ ...d, faviconUrl: v })} wide={false} hint={tr("Square PNG or WebP, up to 5MB.")} />
          </Field>
        </section>

        <section className="cmsGroup">
          <h4 className="cmsGroupTitle">{tr("Contact details shown in the website footer")}</h4>
          <Field label={tr("Address")} error={err("address")}>{input("address")}</Field>
          <div className="cmsFields cmsRow">
            <Field label={tr("Email address")} error={err("email")}>{input("email", { type: "email" })}</Field>
            <Field label={tr("Phone number")} help={tr("Digits, spaces, + ( ) - and . only.")} error={err("phone")}>{input("phone")}</Field>
          </div>
          <Field label={tr("Opening hours")} error={err("hours")}>{input("hours")}</Field>
          <p className="cmsFieldHelp">{tr("Leave a field empty to hide it from the footer.")}</p>
        </section>

        <section className="cmsGroup">
          <h4 className="cmsGroupTitle">{tr("Social media links")}</h4>
          <p className="cmsFieldHelp">{tr("Full https:// addresses. Only the links you fill in appear in the footer.")}</p>
          <div className="cmsFields cmsRow">
            <Field label={tr("Facebook")} error={err("facebook")}>{input("facebook", { placeholder: "https://" })}</Field>
            <Field label={tr("LinkedIn")} error={err("linkedin")}>{input("linkedin", { placeholder: "https://" })}</Field>
            <Field label={tr("X (Twitter)")} error={err("x")}>{input("x", { placeholder: "https://" })}</Field>
          </div>
        </section>

        <section className="cmsGroup">
          <h4 className="cmsGroupTitle">{tr("Footer text")}</h4>
          <Field label={tr("Footer description")} help={tr("The short paragraph under the logo in the footer.")} error={err("tagline")}>
            <textarea className="cmsInput cmsTextarea" rows={3} value={d.tagline} onChange={set("tagline")} />
          </Field>
          <Field label={tr("Copyright holder")} help={tr("Shown after “Copyright © 2026”.")} error={err("copyrightCompany")}>{input("copyrightCompany")}</Field>
        </section>
      </div>

        <SaveBar dirty={ed.dirty} saving={ed.saving} error={ed.error} onSave={ed.submit} onDiscard={ed.discard} saveLabel={tr("Save settings")}
          fieldNames={["brandName", "logoUrl", "faviconUrl", "tagline", "copyrightCompany", ...Object.values(SERVER_FIELD)]} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// SEO
// ---------------------------------------------------------------------------
const SEO_SCOPES: Array<[string, string]> = [["DEFAULT", tr("Site defaults")], ["HOME", tr("Home")], ["ABOUT", tr("About us")], ["COUNTRIES", tr("Countries")], ["HOSPITALS", tr("Hospitals")], ["FAQ", tr("FAQs")], ["CONTACT", tr("Contact us")], ["JOBS", tr("Jobs")]];

type SeoDraft = { title: string; description: string; ogTitle: string; ogDescription: string; ogImage: string; canonicalUrl: string; noindex: boolean };
const toSeoDraft = (v: SeoValues | undefined): SeoDraft => ({
  title: v?.title ?? "", description: v?.description ?? "", ogTitle: v?.ogTitle ?? "", ogDescription: v?.ogDescription ?? "",
  ogImage: v?.ogImage ?? "", canonicalUrl: v?.canonicalUrl ?? "", noindex: !!v?.noindex,
});

function SeoForm({ scope, label, saved, builtIn, onSaved }: { scope: string; label: string; saved: SeoValues | undefined; builtIn?: { title: string; description: string }; onSaved: () => void }) {
  const isDefault = scope === "DEFAULT";
  const ed = useEditor<SeoDraft>({
    id: `seo-${scope}`,
    initial: toSeoDraft(saved),
    successMessage: `${label}: search settings saved.`,
    save: (d) => saveSeoSettings(scope, { title: d.title, description: d.description, ogTitle: d.ogTitle, ogDescription: d.ogDescription, ogImage: d.ogImage, ...(isDefault ? {} : { canonicalUrl: d.canonicalUrl }), noindex: d.noindex }),
    onSaved,
    confirmBeforeSave: (d, s) =>
      d.noindex && !s.noindex
        ? { title: (isDefault ? tr("Hide the whole website from search engines?") : tr("Hide {name} from search engines?", { name: label })), message: tr("Google and other search engines will be asked not to list it. You can turn this off again at any time."), confirmLabel: tr("Hide from search engines"), danger: true }
        : null,
  });
  const d = ed.draft;
  const err = (n: string) => (ed.error?.field === n ? ed.error.message : null);
  const set = (k: keyof SeoDraft) => (e: { target: { value: string } }) => ed.setDraft({ ...d, [k]: e.target.value });
  const count = (value: string, recommended: number) => (
    <span className={`cmsFieldHelp p4bCount ${value.length > recommended ? "p4bCountOver" : ""}`}>{value.length} {tr("characters · about")} {recommended} {tr("or fewer works best in search results")}</span>
  );

  return (
    <div className="p4bForm">
      <p className="p4bHint">
        {isDefault
          ? tr("Used by every page that has no value of its own. Leave a field empty to use the website’s built-in wording.")
          : tr("Anything you leave empty keeps what the page uses today, then the site defaults.")}
      </p>
      <div className="p4bFormGrid">
        <section className="cmsGroup">
          <h4 className="cmsGroupTitle">{tr("Search results")}</h4>
          <Field label={tr("Page title")} help={builtIn ? `Currently: ${builtIn.title}` : tr("Shown as the title in search results and the browser tab.")} error={err("title")}>
            <input className="cmsInput" value={d.title} onChange={set("title")} />
          </Field>
          {count(d.title, 60)}
          <Field label={tr("Search description")} help={builtIn ? `Currently: ${builtIn.description}` : tr("The summary shown under the title in search results.")} error={err("description")}>
            <textarea className="cmsInput cmsTextarea" rows={3} value={d.description} onChange={set("description")} />
          </Field>
          {count(d.description, 160)}
          {!isDefault && (
            <Field label={tr("Canonical address")} help={tr("Only if this page’s main address differs from where it is shown. A full https:// address.")} error={err("canonicalUrl")}>
              <input className="cmsInput" value={d.canonicalUrl} onChange={set("canonicalUrl")} placeholder="https://" />
            </Field>
          )}
          <Toggle checked={d.noindex} onChange={(v) => ed.setDraft({ ...d, noindex: v })} label={tr("Hide from search engines")} help={tr("Asks Google and others not to list this page.")} />
        </section>
        <section className="cmsGroup">
          <h4 className="cmsGroupTitle">{tr("When the page is shared on social media")}</h4>
          <Field label={tr("Sharing title")} help={tr("Leave empty to use the page title.")} error={err("ogTitle")}><input className="cmsInput" value={d.ogTitle} onChange={set("ogTitle")} /></Field>
          <Field label={tr("Sharing description")} help={tr("Leave empty to use the search description.")} error={err("ogDescription")}><textarea className="cmsInput cmsTextarea" rows={2} value={d.ogDescription} onChange={set("ogDescription")} /></Field>
          <Field label={tr("Sharing image")} help={tr("The picture shown when a link to this page is shared. 1200 × 630 works best.")} error={err("ogImage")}>
            <ImageField value={d.ogImage} onChange={(v) => ed.setDraft({ ...d, ogImage: v })} />
          </Field>
        </section>
      </div>
      <SaveBar dirty={ed.dirty} saving={ed.saving} error={ed.error} onSave={ed.submit} onDiscard={ed.discard} saveLabel={tr("Save search settings")}
        fieldNames={["title", "description", "ogTitle", "ogDescription", "ogImage", "canonicalUrl", "noindex"]} />
    </div>
  );
}

function SeoTab() {
  const { confirm, hasUnsaved } = useContentCtx();
  const [data, setData] = useState<SeoSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState("DEFAULT");
  const load = () => getSeoSettings().then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const choose = async (k: string) => {
    if (k === scope) return;
    if (hasUnsaved() && !(await confirm({ title: tr("Leave without saving?"), message: tr("You have unsaved changes. They will be lost if you switch now."), confirmLabel: tr("Leave without saving"), danger: true }))) return;
    setScope(k);
  };
  if (error) return <Card><ErrorState message={error} onRetry={() => { setError(null); load(); }} /></Card>;
  if (!data) return <Loading text={tr("Loading search settings...")} />;
  const label = SEO_SCOPES.find(([k]) => k === scope)?.[1] ?? scope;

  return (
    <>
      <div className="p4bSubTabs">
        <span className="p4bFilterLabel">{tr("Page")}</span>
        <Tabs
          ariaLabel={tr("Page")}
          active={scope}
          onChange={choose}
          items={SEO_SCOPES.map(([k, l]) => ({ id: k, label: Object.keys(data.seo[k] ?? {}).length > 0 ? <>{l}<span className="p4bSavedDot" title={tr("Has saved settings")} aria-label={tr("has saved settings")} /></> : l }))}
        />
      </div>
      <SeoForm key={scope} scope={scope} label={label} saved={data.seo[scope]} builtIn={data.builtIn[scope]} onSaved={load} />
    </>
  );
}

// ---------------------------------------------------------------------------
function SettingsInner() {
  const { navigate, search } = useRouter();
  const { hasUnsaved, confirm } = useContentCtx();
  const tab = new URLSearchParams(search).get("tab") === "seo" ? "seo" : "general";
  const [general, setGeneral] = useState<SiteGeneral | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { getSiteGeneral().then((r) => setGeneral(r.general)).catch((e) => setError(e.message)); }, []);

  const go = async (k: string) => {
    if (k === tab) return;
    if (hasUnsaved() && !(await confirm({ title: tr("Leave without saving?"), message: tr("You have unsaved changes. They will be lost if you switch now."), confirmLabel: tr("Leave without saving"), danger: true }))) return;
    navigate(k === "general" ? "/settings" : `/settings?tab=${k}`);
  };

  return (
    <div className="appsPage p4bPage">
      <PageHeader title={tr("Site settings & SEO")} subtitle={tr("Brand, contact details and social links shown across the website, and how each page appears in search results and shared links. The website keeps its current values until you save a change.")} />
      <div className="p4bTabsBar">
        <Tabs ariaLabel={tr("Settings section")} active={tab} onChange={go} items={[{ id: "general", label: tr("General") }, { id: "seo", label: tr("Search & sharing (SEO)") }]} />
      </div>
      {tab === "general" && (error ? <Card><ErrorState message={error} /></Card> : !general ? <Loading text={tr("Loading settings...")} /> : <GeneralForm initial={general} />)}
      {tab === "seo" && <SeoTab />}
    </div>
  );
}

export function SettingsPage({ onActionComplete }: { onActionComplete: (m: string) => void }) {
  return (
    <ContentProvider notify={onActionComplete}>
      <SettingsInner />
    </ContentProvider>
  );
}
