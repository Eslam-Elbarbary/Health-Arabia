import { tr } from "../i18n";
import { useEffect, useState } from "react";
import type { ContentBlockRow, CountryContentRow, FaqRow, ListRow } from "../types";
import {
  addGuideSection,
  createFaq,
  createListItem,
  getContentBlocks,
  getContentLists,
  contentImageUrl,
  getCountryContent,
  getFaqs,
  removeCountryImage,
  updateContentBlock,
  updateCountry,
  updateFaq,
  updateGuideSection,
  updateListItem,
  uploadCountryImage,
} from "../api";
import { useRouter } from "../router";
import { CountryGalleryManager } from "../components/CountryGalleryManager";
import { Button, Card, EmptyState, ErrorState, LoadingState, PageHeader, StatusPill, Tabs } from "../components/ui";
import { ContentForm, ContentProvider, Field, SaveBar, Toggle, findContentProblems, useContentCtx, useEditor } from "../components/contentUi";

const TABS: Array<[string, string]> = [["blocks", tr("Website pages")], ["faqs", tr("FAQs")], ["cities", tr("Cities")], ["specialties", tr("Specialties")], ["options", tr("Dropdown lists")]];
const PAGES: Array<[string, string]> = [["HOME", tr("Home")], ["ABOUT", tr("About us")], ["COUNTRIES", tr("Countries")], ["HOSPITALS", tr("Hospitals")], ["FAQ", tr("FAQs")], ["CONTACT", tr("Contact us")], ["JOBS", tr("Jobs")]];
const humanize = (v: string) => v.replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());
/** Reference codes: short codes (SAR) stay as they are; PART_TIME becomes "Part time". */
const codeLabel = (v: string) => (/^[A-Z]{2,4}$/.test(v) ? v : humanize(v.toLowerCase()));

const BLOCK_INFO: Record<string, [string, string]> = {
  "HOME/hero": [tr("Main banner"), tr("The large banner at the top of the home page, including the job search.")],
  "HOME/stats": [tr("Statistics strip"), tr("The row of key numbers under the banner.")],
  "HOME/latest-jobs": [tr("Latest opportunities"), tr("Heading and wording around the newest jobs.")],
  "HOME/cv-banner": [tr("Upload your CV banner"), tr("The banner asking doctors to upload their CV.")],
  "HOME/partners": [tr("Partners"), tr("Partner logos and their heading.")],
  "HOME/testimonials": [tr("Success stories heading"), tr("The heading above the doctors’ success stories.")],
  "HOME/team-cta": [tr("Build your team call-to-action"), tr("The banner inviting hospitals to request staff.")],
  "HOME/partner-with-us": [tr("Partner with us cards"), tr("The cards inviting doctors and hospitals to join.")],
  "ABOUT/hero": [tr("Page banner"), tr("The banner at the top of the About page.")],
  "ABOUT/vision-mission": [tr("Vision and mission"), tr("The two statements about the company’s vision and mission.")],
  "ABOUT/approach": [tr("Our approach"), tr("The steps that describe how the company works.")],
  "ABOUT/why-choose-us": [tr("Why choose us"), tr("The list of reasons to choose the company.")],
  "COUNTRIES/hero": [tr("Page banner"), tr("The banner at the top of the Countries page.")],
  "HOSPITALS/hero": [tr("Page banner"), tr("The banner at the top of the Hospitals page.")],
  "FAQ/hero": [tr("Page banner"), tr("The banner at the top of the FAQs page.")],
  "CONTACT/hero": [tr("Page banner"), tr("The banner at the top of the Contact page.")],
  "CONTACT/direct-contacts": [tr("Contact details"), tr("Phone number, address, opening hours and map.")],
  "JOBS/hero": [tr("Page banner and search"), tr("The banner at the top of the Jobs page, including the search box.")],
};
const blockName = (b: { page: string; key: string }) => {
  const [name, help] = BLOCK_INFO[`${b.page}/${b.key}`] ?? [humanize(b.key), ""];
  return { name: `${PAGES.find(([k]) => k === b.page)?.[1] ?? humanize(b.page)} · ${name}`, help };
};

const Loading = ({ text }: { text: string }) => <Card><LoadingState text={text} /></Card>;
const LoadError = ({ message }: { message: string }) => <Card><ErrorState message={message} /></Card>;
const shown = (on: boolean, yes = tr("Visible"), no = tr("Hidden")) => <StatusPill label={on ? yes : no} tone={on ? "success" : "neutral"} />;
const num = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v) : NaN);
const sortError = (v: string) => (Number.isNaN(num(v)) ? "Enter a whole number, for example 1." : null);

// ---------------- Website pages (CMS blocks) ----------------
function BlockEditor({ b }: { b: ContentBlockRow }) {
  const [open, setOpen] = useState(false);
  const [showProblems, setShowProblems] = useState(false);
  const info = blockName(b);
  const hasData = b.data !== null && typeof b.data === "object";
  const initial = { title: b.title ?? "", body: b.body ?? "", data: (b.data ?? null) as any, sortOrder: String(b.sortOrder), isPublished: b.isPublished };
  const ed = useEditor({
    id: `block-${b.id}`,
    initial,
    successMessage: `“${info.name}” saved.`,
    validate: (d) => {
      if (sortError(d.sortOrder)) return { field: "sortOrder", message: sortError(d.sortOrder)! };
      if (d.data && findContentProblems(d.data).length) {
        setShowProblems(true);
        return { field: "data", message: tr("Some links need attention. Please fix the highlighted fields and save again.") };
      }
      return null;
    },
    confirmBeforeSave: (d, saved) =>
      saved.isPublished && !d.isPublished
        ? { title: tr("Hide this section from the website?"), message: `“${info.name}” will no longer appear on the public website until you show it again.`, confirmLabel: tr("Hide section"), danger: true }
        : null,
    save: (d) =>
      updateContentBlock(b.id, { title: d.title.trim() || null, body: d.body.trim() || null, data: d.data, sortOrder: num(d.sortOrder), isPublished: d.isPublished }),
  });
  const d = ed.draft;
  const fieldErr = (f: string) => (ed.error?.field === f ? ed.error.message : null);
  const rtl = b.locale === "AR";
  return (
    <div className={`p4bAccItem ${open ? "p4bAccOpen" : ""}`}>
      <button type="button" className="p4bAccHeader" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="p4bAccText">
          <strong className="p4bAccTitle">{info.name}</strong>
          {info.help && <span className="p4bAccHelp">{info.help}</span>}
        </span>
        <span className="cmsHeaderBadges">
          {ed.dirty && <span className="cmsUnsavedBadge">{tr("Unsaved")}</span>}
          {shown(d.isPublished)}
          <span className="uiVisuallyHidden">{open ? tr("Close") : tr("Edit")}</span>
          <svg className="p4bChevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </span>
      </button>
      {open && (
        <div className="cmsForm p4bAccBody">
          {(b.title !== null || d.title) && (
            <Field label={tr("Heading")} help={tr("The main title of this section.")} error={fieldErr("title")}>
              <input className="cmsInput" dir={rtl ? "rtl" : undefined} value={d.title} maxLength={300} onChange={(e) => ed.setDraft({ ...d, title: e.target.value })} />
            </Field>
          )}
          {(b.body !== null || d.body) && (
            <Field label={tr("Description text")} help={tr("The paragraph shown under the heading.")} error={fieldErr("body")}>
              <textarea className="cmsInput cmsTextarea" rows={4} dir={rtl ? "rtl" : undefined} value={d.body} onChange={(e) => ed.setDraft({ ...d, body: e.target.value })} />
            </Field>
          )}
          {hasData && d.data && <ContentForm value={d.data} blockKey={b.key} rtl={rtl} showProblems={showProblems} onChange={(data) => ed.setDraft({ ...d, data })} />}
          <section className="cmsGroup" id="country-display">
            <h4 className="cmsGroupTitle">{tr("Display on the website")}</h4>
            <Toggle checked={d.isPublished} onChange={(v) => ed.setDraft({ ...d, isPublished: v })} label={tr("Show this section on the website")} help={tr("Turn off to hide it without losing the content.")} />
            <Field label={tr("Position on the page")} help={tr("Sections with lower numbers appear first.")} error={fieldErr("sortOrder")} grow={false}>
              <input className="cmsInput" style={{ maxWidth: 120 }} inputMode="numeric" value={d.sortOrder} onChange={(e) => ed.setDraft({ ...d, sortOrder: e.target.value })} />
            </Field>
          </section>
          <SaveBar dirty={ed.dirty} saving={ed.saving} error={ed.error} onSave={ed.submit} onDiscard={ed.discard} fieldNames={["title", "body", "sortOrder"]} />
        </div>
      )}
    </div>
  );
}

function BlocksTab() {
  const [page, setPage] = useState("HOME");
  const [locale, setLocale] = useState("EN");
  const [rows, setRows] = useState<ContentBlockRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { hasUnsaved, confirm } = useContentCtx();
  useEffect(() => {
    setRows(null);
    setError(null);
    getContentBlocks({ page, locale }).then(setRows).catch((e) => setError(e.message));
  }, [page, locale]);
  const guard = async (apply: () => void) => {
    if (hasUnsaved() && !(await confirm({ title: tr("Leave without saving?"), message: tr("You have unsaved changes on this page. They will be lost."), confirmLabel: tr("Leave without saving"), danger: true }))) return;
    apply();
  };
  return (
    <>
      <Card flush className="p4bAccCard">
        <div className="p4bAccToolbar">
          <label className="p4bFilterLabel">{tr("Page")}
            <select className="p4bSelect" value={page} onChange={(e) => guard(() => setPage(e.target.value))}>{PAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
          <label className="p4bFilterLabel">{tr("Language")}
            <select className="p4bSelect" value={locale} onChange={(e) => guard(() => setLocale(e.target.value))}><option value="EN">{tr("English")}</option><option value="AR">{tr("Arabic (right-to-left)")}</option></select>
          </label>
          {rows && <span className="p4bHint">{tr("{n} sections", { n: rows.length })} {tr("· click a section to edit it")}</span>}
        </div>
        {error ? <div className="appsStateBox"><ErrorState message={error} /></div> : !rows ? <div className="appsStateBox"><LoadingState text={tr("Loading content...")} /></div> : rows.length === 0 ? (
          <div className="appsStateBox">
            <EmptyState title={`No ${locale === "AR" ? "Arabic" : "English"} content for this page yet`} text={locale === "AR" ? tr("Until Arabic content exists, visitors see the English version. Adding new Arabic sections is not available yet.") : tr("This page has no editable sections.")} />
          </div>
        ) : <div className="p4bAccList">{rows.map((b) => <BlockEditor key={b.id} b={b} />)}</div>}
      </Card>
    </>
  );
}

// ---------------- FAQs ----------------
function FaqEditor({ f }: { f: FaqRow }) {
  const ed = useEditor({
    id: `faq-${f.id}`,
    initial: { question: f.question, answer: f.answer, sortOrder: String(f.sortOrder), isPublished: f.isPublished },
    successMessage: "FAQ saved.",
    validate: (d) => (sortError(d.sortOrder) ? { field: "sortOrder", message: sortError(d.sortOrder)! } : null),
    confirmBeforeSave: (d, s) => (s.isPublished && !d.isPublished ? { title: tr("Hide this FAQ?"), message: tr("It will no longer appear on the public FAQs page until you show it again."), confirmLabel: tr("Hide FAQ"), danger: true } : null),
    save: (d) => updateFaq(f.id, { question: d.question, answer: d.answer, sortOrder: num(d.sortOrder), isPublished: d.isPublished }),
  });
  const d = ed.draft;
  const err = (n: string) => (ed.error?.field === n ? ed.error.message : null);
  const rtl = f.locale === "AR";
  return (
    <div className="cmsGroup p4bFaq">
      <div className="p4bFaqHead">
        <h3 className="cmsGroupTitle">{f.locale === "AR" ? tr("Arabic") : tr("English")} question</h3>
        <span className="cmsHeaderBadges">{ed.dirty && <span className="cmsUnsavedBadge">{tr("Unsaved")}</span>}{shown(d.isPublished)}</span>
      </div>
      <div className="cmsForm">
        <Field label={tr("Question")} error={err("question")}><input className="cmsInput" dir={rtl ? "rtl" : undefined} value={d.question} maxLength={500} onChange={(e) => ed.setDraft({ ...d, question: e.target.value })} /></Field>
        <Field label={tr("Answer")} error={err("answer")}><textarea className="cmsInput cmsTextarea" rows={3} dir={rtl ? "rtl" : undefined} value={d.answer} onChange={(e) => ed.setDraft({ ...d, answer: e.target.value })} /></Field>
        <Toggle checked={d.isPublished} onChange={(v) => ed.setDraft({ ...d, isPublished: v })} label={tr("Show on the FAQs page")} />
        <Field label={tr("Position in the list")} help={tr("Lower numbers appear first.")} error={err("sortOrder")} grow={false}><input className="cmsInput" style={{ maxWidth: 120 }} inputMode="numeric" value={d.sortOrder} onChange={(e) => ed.setDraft({ ...d, sortOrder: e.target.value })} /></Field>
        <SaveBar dirty={ed.dirty} saving={ed.saving} error={ed.error} onSave={ed.submit} onDiscard={ed.discard} fieldNames={["question", "answer", "sortOrder"]} />
      </div>
    </div>
  );
}

// Small form state for "add new" panels: keeps what was typed if saving fails
function useAdder<T>(blank: T, create: (v: T) => Promise<unknown>, successMessage: string, onDone: () => void) {
  const { notify } = useContentCtx();
  const [v, setV] = useState<T>(blank);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ field?: string | null; message: string } | null>(null);
  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      await create(v);
      setV(blank);
      notify(successMessage);
      onDone();
    } catch (e: any) {
      setError({ field: e?.field ?? null, message: e?.message || tr("Could not save. Please try again.") });
    } finally {
      setSaving(false);
    }
  };
  return { v, setV, saving, error, submit };
}

function FaqsTab() {
  const [rows, setRows] = useState<FaqRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => getFaqs().then(setRows).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const add = useAdder({ locale: "EN", question: "", answer: "" }, (v) => createFaq({ ...v, sortOrder: rows?.filter((r) => r.locale === v.locale).length ?? 0, isPublished: false }), "FAQ added. It is hidden until you switch it on.", load);
  const err = (n: string) => (add.error?.field === n ? add.error.message : null);
  return (
    <>
      <div className="p4bFaqLayout">
      <aside className="p4bFaqSide">
      <Card title={tr("Add a new question")} actions={<StatusPill label={tr("Starts hidden")} tone="neutral" />}>
        <div className="cmsForm">
          <Field label={tr("Language")} grow={false}><select className="cmsInput" value={add.v.locale} onChange={(e) => add.setV({ ...add.v, locale: e.target.value })}><option value="EN">{tr("English")}</option><option value="AR">{tr("Arabic (right-to-left)")}</option></select></Field>
          <Field label={tr("Question")} error={err("question")}><input className="cmsInput" dir={add.v.locale === "AR" ? "rtl" : undefined} value={add.v.question} onChange={(e) => add.setV({ ...add.v, question: e.target.value })} /></Field>
          <Field label={tr("Answer")} error={err("answer")}><textarea className="cmsInput cmsTextarea" rows={3} dir={add.v.locale === "AR" ? "rtl" : undefined} value={add.v.answer} onChange={(e) => add.setV({ ...add.v, answer: e.target.value })} /></Field>
          {add.error && !["question", "answer"].includes(add.error.field ?? "") && <div className="cmsSaveError" role="alert">{add.error.message}</div>}
          <div><Button variant="primary" loading={add.saving} onClick={add.submit}>{add.saving ? tr("Adding...") : tr("Add question")}</Button></div>
        </div>
      </Card>
      </aside>
      <div className="p4bFaqMain">
        {error && <LoadError message={error} />}
        {!rows ? <Loading text={tr("Loading FAQs...")} /> : rows.length === 0 ? <Card><EmptyState title={tr("No questions yet")} text={tr("Add the first question with the form.")} /></Card> : <div className="p4bFaqGrid">{rows.map((f) => <FaqEditor key={f.id} f={f} />)}</div>}
      </div>
      </div>
    </>
  );
}

// ---------------- Countries & guides ----------------
function SectionEditor({ s }: { s: CountryContentRow["sections"][number] }) {
  const ed = useEditor({
    id: `section-${s.id}`,
    initial: { title: s.title, body: s.body, sortOrder: String(s.sortOrder), isPublished: s.isPublished },
    successMessage: "Guide section saved.",
    validate: (d) => (sortError(d.sortOrder) ? { field: "sortOrder", message: sortError(d.sortOrder)! } : null),
    confirmBeforeSave: (d, saved) =>
      saved.isPublished && !d.isPublished
        ? { title: tr("Hide “{name}”?", { name: s.title }), message: tr("Visitors will no longer see this section. It is kept, and you can show it again at any time."), confirmLabel: tr("Hide section"), danger: true }
        : null,
    save: (d) => updateGuideSection(s.id, { title: d.title, body: d.body, sortOrder: num(d.sortOrder), isPublished: d.isPublished }),
  });
  const d = ed.draft;
  const err = (n: string) => (ed.error?.field === n ? ed.error.message : null);
  const rtl = s.locale === "AR";
  return (
    <div className="cmsRepeatCard">
      <div className="cmsRepeatHeader">
        <strong>{s.locale === "AR" ? tr("Arabic") : tr("English")} section</strong>
        {!s.isPublished && <StatusPill label={tr("Hidden")} tone="neutral" />}
        {ed.dirty && <span className="cmsUnsavedBadge">{tr("Unsaved")}</span>}
      </div>
      <div className="cmsForm">
        <Field label={tr("Section title")} error={err("title")}><input className="cmsInput" dir={rtl ? "rtl" : undefined} value={d.title} onChange={(e) => ed.setDraft({ ...d, title: e.target.value })} /></Field>
        <Field label={tr("Section text")} error={err("body")}><textarea className="cmsInput cmsTextarea" rows={4} dir={rtl ? "rtl" : undefined} value={d.body} onChange={(e) => ed.setDraft({ ...d, body: e.target.value })} /></Field>
        <Field label={tr("Position")} help={tr("Lower numbers appear first.")} error={err("sortOrder")} grow={false}><input className="cmsInput" style={{ maxWidth: 100 }} value={d.sortOrder} onChange={(e) => ed.setDraft({ ...d, sortOrder: e.target.value })} /></Field>
        <Toggle checked={d.isPublished} onChange={(v) => ed.setDraft({ ...d, isPublished: v })} label={tr("Show this section on the website")} help={tr("Turn off to hide it without deleting it.")} />
        <SaveBar dirty={ed.dirty} saving={ed.saving} error={ed.error} onSave={ed.submit} onDiscard={ed.discard} saveLabel={tr("Save section")} fieldNames={["title", "body", "sortOrder"]} />
      </div>
    </div>
  );
}

// Country image: uploaded straight away (separate from "Save country"). JPEG, PNG or WebP up to 5MB.
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
function CountryImageManager({ c, onChanged }: { c: CountryContentRow; onChanged: () => void }) {
  const { notify, confirm } = useContentCtx();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preview = contentImageUrl(c.heroImage?.url);

  const onFile = (file: File | undefined) => {
    setError(null);
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) return setError(tr("Use a JPEG, PNG or WebP image."));
    if (file.size > 5 * 1024 * 1024) return setError(tr("The image is larger than 5MB. Choose a smaller file."));
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        setBusy(true);
        const r = await uploadCountryImage(c.id, { filename: file.name, mimeType: file.type, base64Data: String(reader.result) });
        notify(r.message || tr("Country image updated."));
        onChanged();
      } catch (e: any) {
        setError(e.message || tr("The image could not be uploaded."));
      } finally {
        setBusy(false);
      }
    };
    reader.onerror = () => setError(tr("The file could not be read."));
    reader.readAsDataURL(file);
  };

  const onRemove = async () => {
    if (!(await confirm({ title: tr("Remove the {name} image?", { name: c.nameEn }), message: tr("The website will show the branded background instead. The file is kept, and you can upload an image again at any time."), confirmLabel: tr("Remove image"), danger: true }))) return;
    try {
      setBusy(true);
      const r = await removeCountryImage(c.id);
      notify(r.message || tr("Country image removed."));
      onChanged();
    } catch (e: any) {
      setError(e.message || tr("The image could not be removed."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="cmsGroup">
      <h4 className="cmsGroupTitle">{tr("Country image")}</h4>
      <p className="cmsFieldHelp">{tr("Shown on the country card and behind the country page header. Saved as soon as you upload or remove it.")}</p>
      <div className="countryImageRow">
        <div className="countryImagePreview">
          {preview ? <img src={preview} alt={`Current image for ${c.nameEn}`} /> : <span>{tr("No image. The website shows the branded background.")}</span>}
        </div>
        <div className="countryImageActions">
          <label className={`btnReviewAction ${busy ? "isDisabled" : ""}`}>
            {busy ? tr("Working...") : preview ? tr("Replace image") : tr("Upload image")}
            <input type="file" accept={IMAGE_TYPES.join(",")} disabled={busy} className="visuallyHiddenInput" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {preview && <button type="button" className="cmsLinkBtn" disabled={busy} onClick={onRemove}>{tr("Remove image")}</button>}
          <span className="cmsFieldHelp">{tr("JPEG, PNG or WebP, up to 5MB. A wide landscape photo works best.")}{c.heroImage?.name ? ` Current file: ${c.heroImage.name}.` : ""}</span>
          {error && <div className="cmsSaveError" role="alert">{error}</div>}
        </div>
      </div>
    </section>
  );
}

export function CountryEditor({ c, onChanged, defaultOpen = false }: { c: CountryContentRow; onChanged: () => void; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const ed = useEditor({
    id: `country-${c.id}`,
    initial: {
      nameEn: c.nameEn, nameAr: c.nameAr, summaryEn: c.summaryEn ?? "", summaryAr: c.summaryAr ?? "", sortOrder: String(c.sortOrder),
      isActive: c.isActive, isGuidePublished: c.isGuidePublished, isGcc: c.isGcc, showInDirectory: c.showInDirectory,
      populationEn: c.populationEn ?? "", populationAr: c.populationAr ?? "", currencyEn: c.currencyEn ?? "", currencyAr: c.currencyAr ?? "",
    },
    successMessage: `${c.nameEn} saved.`,
    validate: (d) => (sortError(d.sortOrder) ? { field: "sortOrder", message: sortError(d.sortOrder)! } : null),
    confirmBeforeSave: (d, s) =>
      s.isActive && !d.isActive
        ? { title: `Make ${c.nameEn} unavailable?`, message: tr("It will disappear from registration, job forms and job search. Jobs and records that use it are kept."), confirmLabel: tr("Make unavailable"), danger: true }
        : s.showInDirectory && !d.showInDirectory
        ? { title: tr("Remove {name} from the Countries page?", { name: c.nameEn }), message: tr("Its card and page will no longer be shown to visitors. Nothing is deleted, and job search is not affected."), confirmLabel: tr("Remove from Countries page"), danger: true }
        : s.isGuidePublished && !d.isGuidePublished
        ? { title: tr("Hide the {name} guide?", { name: c.nameEn }), message: tr("Visitors will no longer see this country’s guide until you publish it again."), confirmLabel: tr("Hide guide"), danger: true }
        : null,
    save: (d) =>
      updateCountry(c.id, {
        nameEn: d.nameEn, nameAr: d.nameAr, summaryEn: d.summaryEn || null, summaryAr: d.summaryAr || null, sortOrder: num(d.sortOrder),
        isActive: d.isActive, isGuidePublished: d.isGuidePublished, isGcc: d.isGcc, showInDirectory: d.showInDirectory,
        populationEn: d.populationEn || null, populationAr: d.populationAr || null, currencyEn: d.currencyEn || null, currencyAr: d.currencyAr || null,
      }),
  });
  const d = ed.draft;
  const err = (n: string) => (ed.error?.field === n ? ed.error.message : null);
  const add = useAdder({ locale: "EN", title: "", body: "" }, (v) => addGuideSection(c.id, { ...v, sortOrder: c.sections.filter((s) => s.locale === v.locale).length }), "Guide section added.", onChanged);
  const addErr = (n: string) => (add.error?.field === n ? add.error.message : null);
  return (
    <div className={`contentCard p4bCountryEditor ${open ? "p4bAccOpen" : ""}`}>
      <button type="button" className="p4bAccHeader" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="p4bAccText"><strong className="p4bAccTitle">{c.nameEn}</strong><span className="p4bAccHelp">{c.sections.length} {tr("guide section")}{c.sections.length === 1 ? "" : "s"}</span></span>
        <span className="cmsHeaderBadges">{ed.dirty && <span className="cmsUnsavedBadge">{tr("Unsaved")}</span>}{shown(d.isActive, "Available", "Unavailable")}<span className="uiVisuallyHidden">{open ? tr("Close") : tr("Edit")}</span><svg className="p4bChevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></span>
      </button>
      {open && (
        <div className="cmsForm p4bCountryForm">
          <section className="cmsGroup" id="country-details">
            <h4 className="cmsGroupTitle">{tr("Country details")}</h4>
            <div className="cmsFields cmsRow">
              <Field label={tr("Name (English)")} error={err("nameEn")}><input className="cmsInput" value={d.nameEn} onChange={(e) => ed.setDraft({ ...d, nameEn: e.target.value })} /></Field>
              <Field label={tr("Name (Arabic)")} error={err("nameAr")}><input className="cmsInput" dir="rtl" value={d.nameAr} onChange={(e) => ed.setDraft({ ...d, nameAr: e.target.value })} /></Field>
            </div>
            <Field label={tr("Short summary (English)")} help={tr("Shown on the country card.")} error={err("summaryEn")}><textarea className="cmsInput cmsTextarea" rows={3} value={d.summaryEn} onChange={(e) => ed.setDraft({ ...d, summaryEn: e.target.value })} /></Field>
            <Field label={tr("Short summary (Arabic)")} error={err("summaryAr")}><textarea className="cmsInput cmsTextarea" rows={3} dir="rtl" value={d.summaryAr} onChange={(e) => ed.setDraft({ ...d, summaryAr: e.target.value })} /></Field>
          </section>
          <section className="cmsGroup" id="country-facts">
            <h4 className="cmsGroupTitle">{tr("Key facts")}</h4>
            <p className="cmsFieldHelp">{tr("Optional. Shown in the country page header only when filled in; leave a field empty to hide it. Enter approved wording, for example the population figure and exchange rates.")}</p>
            <div className="cmsFields cmsRow">
              <Field label={tr("Population (English)")} error={err("populationEn")}><input className="cmsInput" value={d.populationEn} onChange={(e) => ed.setDraft({ ...d, populationEn: e.target.value })} /></Field>
              <Field label={tr("Population (Arabic)")} error={err("populationAr")}><input className="cmsInput" dir="rtl" value={d.populationAr} onChange={(e) => ed.setDraft({ ...d, populationAr: e.target.value })} /></Field>
            </div>
            <div className="cmsFields cmsRow">
              <Field label={tr("Currency (English)")} error={err("currencyEn")}><input className="cmsInput" value={d.currencyEn} onChange={(e) => ed.setDraft({ ...d, currencyEn: e.target.value })} /></Field>
              <Field label={tr("Currency (Arabic)")} error={err("currencyAr")}><input className="cmsInput" dir="rtl" value={d.currencyAr} onChange={(e) => ed.setDraft({ ...d, currencyAr: e.target.value })} /></Field>
            </div>
          </section>
          <section className="cmsGroup">
            <h4 className="cmsGroupTitle">{tr("Display on the website")}</h4>
            <Toggle checked={d.showInDirectory} onChange={(v) => ed.setDraft({ ...d, showInDirectory: v })} label={tr("List on the Countries page")} help={tr("Shows this country’s card and page on the public Countries page. This does not change job search or forms.")} />
            <Toggle checked={d.isGuidePublished} onChange={(v) => ed.setDraft({ ...d, isGuidePublished: v })} label={tr("Show the country guide")} help={tr("When off, the country page shows “Guide in preparation” instead of the guide sections.")} />
            <Field label={tr("Position in the list")} help={tr("Lower numbers appear first.")} error={err("sortOrder")} grow={false}><input className="cmsInput" style={{ maxWidth: 120 }} value={d.sortOrder} onChange={(e) => ed.setDraft({ ...d, sortOrder: e.target.value })} /></Field>
          </section>
          <section className="cmsGroup">
            <h4 className="cmsGroupTitle">{tr("Registration, job forms and job search")}</h4>
            <Toggle checked={d.isActive} onChange={(v) => ed.setDraft({ ...d, isActive: v })} label={tr("Country is available")} help={tr("Turn off to remove it from registration, job forms and job search without deleting it.")} />
            <Toggle checked={d.isGcc} onChange={(v) => ed.setDraft({ ...d, isGcc: v })} label={tr("GCC destination")} help={tr("Available GCC destinations appear in job search and the Request Medical Staff form. Other available countries still appear in registration and job forms.")} />
          </section>
          <SaveBar dirty={ed.dirty} saving={ed.saving} error={ed.error} onSave={ed.submit} onDiscard={ed.discard} saveLabel={tr("Save country")} fieldNames={["nameEn", "nameAr", "summaryEn", "summaryAr", "sortOrder", "populationEn", "populationAr", "currencyEn", "currencyAr"]} />
          <div id="country-image"><CountryImageManager c={c} onChanged={onChanged} /></div>
          <div id="country-gallery"><CountryGalleryManager countryId={c.id} countryName={c.nameEn} /></div>
          <section className="cmsGroup" id="country-sections">
            <h4 className="cmsGroupTitle">{tr("Guide sections")}</h4>
            {c.sections.length === 0 && <p className="cmsFieldHelp">{tr("No guide sections yet.")}</p>}
            {c.sections.map((s) => <SectionEditor key={s.id} s={s} />)}
            <div className="cmsRepeatCard cmsAddCard">
              <div className="cmsRepeatHeader"><strong>{tr("Add a guide section")}</strong></div>
              <div className="cmsForm">
                <Field label={tr("Language")} grow={false}><select className="cmsInput" value={add.v.locale} onChange={(e) => add.setV({ ...add.v, locale: e.target.value })}><option value="EN">{tr("English")}</option><option value="AR">{tr("Arabic (right-to-left)")}</option></select></Field>
                <Field label={tr("Section title")} error={addErr("title")}><input className="cmsInput" dir={add.v.locale === "AR" ? "rtl" : undefined} value={add.v.title} onChange={(e) => add.setV({ ...add.v, title: e.target.value })} /></Field>
                <Field label={tr("Section text")} error={addErr("body")}><textarea className="cmsInput cmsTextarea" rows={3} dir={add.v.locale === "AR" ? "rtl" : undefined} value={add.v.body} onChange={(e) => add.setV({ ...add.v, body: e.target.value })} /></Field>
                {add.error && !["title", "body"].includes(add.error.field ?? "") && <div className="cmsSaveError" role="alert">{add.error.message}</div>}
                <div><button type="button" className="btnReviewAction" disabled={add.saving} onClick={add.submit}>{add.saving ? tr("Adding...") : tr("Add section")}</button></div>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

// ---------------- Cities, specialties, dropdown lists ----------------
function ListRowEditor({ list, r, showSymbol, columns }: { list: string; r: ListRow; showSymbol: boolean; columns: number }) {
  const ed = useEditor({
    id: `list-${list}-${r.id}`,
    initial: { nameEn: r.nameEn, nameAr: r.nameAr, sortOrder: String(r.sortOrder), isActive: r.isActive, symbol: r.symbol ?? "" },
    successMessage: `“${r.nameEn}” saved.`,
    validate: (d) => (sortError(d.sortOrder) ? { field: "sortOrder", message: sortError(d.sortOrder)! } : null),
    confirmBeforeSave: (d, s) => (s.isActive && !d.isActive ? { title: `Stop offering “${r.nameEn}”?`, message: tr("It will no longer appear in forms and filters. Records that already use it keep it, and you can turn it back on at any time."), confirmLabel: tr("Stop offering"), danger: true } : null),
    save: (d) => updateListItem(list, r.id, { nameEn: d.nameEn, nameAr: d.nameAr, sortOrder: num(d.sortOrder), isActive: d.isActive, ...(showSymbol ? { symbol: d.symbol || null } : {}) }),
  });
  const d = ed.draft;
  const bad = (n: string) => (ed.error?.field === n ? "cmsFieldError" : "");
  return (
    <>
      <tr className={ed.dirty ? "cmsRowDirty" : ""}>
        <td style={{ minWidth: 140 }}><div className="appsCell"><span className="uiCellPrimary">{r.country && !r.code ? r.country : r.code ? codeLabel(r.code) : ""}</span>{r.country && r.code && <span className="uiCellSecondary">{r.country}</span>}</div></td>
        <td><input className={`cmsInput ${bad("nameEn")}`} aria-label={`English name for ${r.nameEn}`} value={d.nameEn} onChange={(e) => ed.setDraft({ ...d, nameEn: e.target.value })} /></td>
        <td><input className={`cmsInput ${bad("nameAr")}`} dir="rtl" aria-label={`Arabic name for ${r.nameEn}`} value={d.nameAr} onChange={(e) => ed.setDraft({ ...d, nameAr: e.target.value })} /></td>
        {showSymbol && <td><input className={`cmsInput ${bad("symbol")}`} style={{ width: 70 }} aria-label={`Symbol for ${r.nameEn}`} value={d.symbol} onChange={(e) => ed.setDraft({ ...d, symbol: e.target.value })} /></td>}
        <td><input className={`cmsInput ${bad("sortOrder")}`} style={{ width: 70 }} inputMode="numeric" aria-label={`Position of ${r.nameEn}`} value={d.sortOrder} onChange={(e) => ed.setDraft({ ...d, sortOrder: e.target.value })} /></td>
        <td><Toggle checked={d.isActive} onChange={(v) => ed.setDraft({ ...d, isActive: v })} label={d.isActive ? tr("Offered") : tr("Not offered")} /></td>
        <td>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
            {ed.dirty && <span className="cmsUnsavedBadge">{tr("Unsaved")}</span>}
            <Button compact variant={ed.dirty ? "primary" : "secondary"} disabled={!ed.dirty} loading={ed.saving} onClick={ed.submit}>{ed.saving ? tr("Saving...") : tr("Save")}</Button>
            {ed.dirty && <button type="button" className="cmsLinkBtn" onClick={ed.discard}>{tr("Discard")}</button>}
          </div>
        </td>
      </tr>
      {ed.error && <tr><td colSpan={columns}><div className="cmsSaveError" role="alert">{ed.error.message}</div></td></tr>}
    </>
  );
}

export function ListSection({ list, title, help, rows, countries, onCreated }: { list: string; title: string; help: string; rows: ListRow[]; countries?: Array<{ id: string; nameEn: string }>; onCreated: () => void }) {
  const needsCode = !["cities", "specialties"].includes(list);
  const isCur = list === "currencies";
  const blankNew = { nameEn: "", nameAr: "", code: "", symbol: "", countryId: countries?.[0]?.id ?? "" };
  const add = useAdder(blankNew, (v) => createListItem(list, { nameEn: v.nameEn, nameAr: v.nameAr, sortOrder: rows.length, ...(needsCode ? { code: v.code } : {}), ...(isCur ? { symbol: v.symbol || null } : {}), ...(list === "cities" ? { countryId: v.countryId } : {}) }), `${title}: new entry added.`, onCreated);
  useEffect(() => { if (list === "cities" && !add.v.countryId && countries?.[0]) add.setV({ ...add.v, countryId: countries[0].id }); }, [countries]);
  const columns = 6 + (isCur ? 1 : 0);
  const e = (n: string) => (add.error?.field === n ? add.error.message : null);
  return (
    <Card title={<>{title} <span className="p4bTitleCount">{rows.length}</span></>} subtitle={help} flush className="p4bListCard">
      <div className="uiTableWrap">
        <table className="uiTable p4bEditTable">
          <thead><tr><th>{needsCode ? tr("Reference") : list === "cities" ? tr("Country") : tr("Name")}</th><th>{tr("English name")}</th><th>{tr("Arabic name")}</th>{isCur && <th>{tr("Symbol")}</th>}<th>{tr("Position")}</th><th>{tr("On the website")}</th><th>{tr("Save")}</th></tr></thead>
          <tbody>{rows.map((r) => <ListRowEditor key={r.id} list={list} r={r} showSymbol={isCur} columns={columns} />)}</tbody>
        </table>
      </div>
      <div className="p4bAddRow">
        <div className="p4bAddRowTitle">{tr("Add a new entry")}</div>
        <div className="cmsFields cmsRow">
          {list === "cities" && <Field label={tr("Country")}><select className="cmsInput" value={add.v.countryId} onChange={(ev) => add.setV({ ...add.v, countryId: ev.target.value })}>{countries?.map((c) => <option key={c.id} value={c.id}>{c.nameEn}</option>)}</select></Field>}
          {needsCode && <Field label={tr("Reference")} help={isCur ? tr("3 letters, e.g. SAR") : tr("Capital letters, e.g. PART_TIME")} error={e("code")}><input className="cmsInput" value={add.v.code} onChange={(ev) => add.setV({ ...add.v, code: ev.target.value })} /></Field>}
          <Field label={tr("English name")} error={e("nameEn")}><input className="cmsInput" value={add.v.nameEn} onChange={(ev) => add.setV({ ...add.v, nameEn: ev.target.value })} /></Field>
          <Field label={tr("Arabic name")} error={e("nameAr")}><input className="cmsInput" dir="rtl" value={add.v.nameAr} onChange={(ev) => add.setV({ ...add.v, nameAr: ev.target.value })} /></Field>
          {isCur && <Field label={tr("Symbol")} error={e("symbol")}><input className="cmsInput" value={add.v.symbol} onChange={(ev) => add.setV({ ...add.v, symbol: ev.target.value })} /></Field>}
        </div>
        {add.error && !["code", "nameEn", "nameAr", "symbol"].includes(add.error.field ?? "") && <div className="cmsSaveError" role="alert">{add.error.message}</div>}
        <div><Button loading={add.saving} onClick={add.submit}>{add.saving ? tr("Adding...") : tr("Add entry")}</Button></div>
      </div>
    </Card>
  );
}

function SpecialtiesMoved() {
  const { navigate } = useRouter();
  return (
    <Card title={tr("Specialties are managed by Healthcare Type")} subtitle={tr("Each Healthcare Type has its own specialties. Add, edit, reassign or deactivate them on the Specialties page.")}>
      <Button variant="primary" onClick={() => navigate("/specialties")}>{tr("Open Specialties")}</Button>
    </Card>
  );
}

function ListsTab({ which }: { which: "cities" | "specialties" | "options" }) {
  const [lists, setLists] = useState<Record<string, ListRow[]> | null>(null);
  const [countries, setCountries] = useState<Array<{ id: string; nameEn: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const load = () => getContentLists().then(setLists).catch((e) => setError(e.message));
  useEffect(() => { load(); getCountryContent().then((c) => setCountries(c.map((x) => ({ id: x.id, nameEn: x.nameEn })))).catch(() => undefined); }, []);
  if (error) return <LoadError message={error} />;
  if (!lists) return <Loading text={tr("Loading lists...")} />;
  if (which === "cities") return <ListSection list="cities" title={tr("Cities")} help={tr("Cities offered in job and registration forms.")} rows={lists.cities} countries={countries} onCreated={load} />;
  if (which === "specialties") return <SpecialtiesMoved />;
  return (
    <>
      <p className="p4bHint">{tr("“Notice period” and “How did you hear about us” choices are not editable here yet: they are waiting for values approved by the client.")}</p>
      <ListSection list="employment-types" title={tr("Employment types")} help={tr("For example Permanent or Contract.")} rows={lists["employment-types"]} onCreated={load} />
      <ListSection list="salary-periods" title={tr("Salary periods")} help={tr("For example per month or per year.")} rows={lists["salary-periods"]} onCreated={load} />
      <ListSection list="currencies" title={tr("Currencies")} help={tr("Currencies offered for salaries.")} rows={lists.currencies} onCreated={load} />
      <ListSection list="contact-subjects" title={tr("Contact form subjects")} help={tr("Subjects visitors can choose when they write to you.")} rows={lists["contact-subjects"]} onCreated={load} />
    </>
  );
}

function ContentInner() {
  const { navigate, search } = useRouter();
  const { hasUnsaved, confirm } = useContentCtx();
  const tab = new URLSearchParams(search).get("tab") || "blocks";
  useEffect(() => { if (tab === "countries") navigate("/countries", { replace: true }); }, [tab]);
  const go = async (k: string) => {
    if (k === tab) return;
    if (hasUnsaved() && !(await confirm({ title: tr("Leave without saving?"), message: tr("You have unsaved changes. They will be lost if you switch now."), confirmLabel: tr("Leave without saving"), danger: true }))) return;
    navigate(`/reference-data?tab=${k}`);
  };
  return (
    <div className="appsPage p4bPage">
      <PageHeader title={tr("Site content & lists")} subtitle={tr("Edit the wording and choices visitors see on the website. Nothing is ever deleted: you can hide content or stop offering a choice and turn it back on later. Every change is saved to the activity history.")} />
      <div className="p4bTabsBar">
        <Tabs ariaLabel={tr("Content section")} active={tab} onChange={go} items={TABS.map(([k, l]) => ({ id: k, label: l }))} />
      </div>
      {tab === "blocks" && <BlocksTab />}
      {tab === "faqs" && <FaqsTab />}
      {tab === "cities" && <ListsTab which="cities" />}
      {tab === "specialties" && <ListsTab which="specialties" />}
      {tab === "options" && <ListsTab which="options" />}
    </div>
  );
}

export function ContentPage({ onActionComplete }: { onActionComplete: (message: string) => void }) {
  return (
    <ContentProvider notify={onActionComplete}>
      <ContentInner />
    </ContentProvider>
  );
}
