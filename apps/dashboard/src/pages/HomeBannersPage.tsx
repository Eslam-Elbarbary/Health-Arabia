import { tr } from "../i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import type { HeroSlide, HeroSlideText } from "../types";
import {
  contentImageUrl,
  createHeroSlide,
  deleteHeroSlide,
  getHeroSlides,
  removeHeroSlideImage,
  reorderHeroSlides,
  updateHeroSlide,
  uploadHeroSlideImage,
} from "../api";
import { Button, Card, EmptyState, ErrorState, LoadingState, PageHeader, StatusPill } from "../components/ui";
import { ContentProvider, SaveBar, WEB_URL, useContentCtx, useEditor } from "../components/contentUi";

// Home page banner slides: the slider at the top of the home page.
// Text is saved with the Save button; photos, order and showing/hiding are saved as soon as they change.

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 5 * 1024 * 1024;
const DESKTOP_MIN_WIDTH = 1600;

const LIMITS = { title: 120, body: 400, trustLine: 120, primaryLabel: 40, primaryHref: 500, secondaryLabel: 40, secondaryHref: 500 } as const;
type TextKey = keyof typeof LIMITS;
type Draft = Record<TextKey, string>;
const TEXT_KEYS = Object.keys(LIMITS) as TextKey[];

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(file);
  });

const imageWidth = (dataUrl: string) =>
  new Promise<number | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });

const toDraft = (s: HeroSlide | null): Draft =>
  Object.fromEntries(TEXT_KEYS.map((k) => [k, (s?.[k] as string | null) ?? ""])) as Draft;

const toPayload = (d: Draft): HeroSlideText => {
  const v = (k: TextKey) => d[k].trim() || null;
  return { title: d.title.trim(), body: v("body"), trustLine: v("trustLine"), primaryLabel: v("primaryLabel"), primaryHref: v("primaryHref"), secondaryLabel: v("secondaryLabel"), secondaryHref: v("secondaryHref") };
};

const linkOk = (href: string) => !/\s/.test(href) && ((href.startsWith("/") && !href.startsWith("//") && !href.startsWith("/\\")) || /^https:\/\/[^/\s]+/i.test(href));

// Same rules as the server, checked first so the admin gets the message next to the field at once
function validate(d: Draft) {
  const p = toPayload(d);
  if (!p.title) return { field: "title", message: tr("Add a title for this slide.") };
  for (const k of TEXT_KEYS) if (d[k].trim().length > LIMITS[k]) return { field: k, message: tr("This text is too long (max {n} characters).", { n: LIMITS[k] }) };
  for (const [label, href, name] of [["primaryLabel", "primaryHref", "Main"], ["secondaryLabel", "secondaryHref", "Second"]] as const) {
    if (p[href] && !linkOk(p[href]!)) return { field: href, message: tr("The link must start with / (a page on this site, for example /jobs) or https://.") };
    if (!!p[label] !== !!p[href]) return { field: p[label] ? href : label, message: `${name} button needs both its text and its link (or leave both empty).` };
  }
  return null;
}

function TextInput({ id, k, label, help, draft, onChange, error, long, placeholder, inputMode, autoFocus }: {
  id: string; k: TextKey; label: string; help?: string; draft: Draft; onChange: (k: TextKey, v: string) => void; error: string | null; long?: boolean; placeholder?: string; inputMode?: "url"; autoFocus?: boolean;
}) {
  const value = draft[k];
  const max = LIMITS[k];
  const showCount = max <= 400;
  const over = value.trim().length > max;
  const helpId = `${id}-help`;
  const errId = `${id}-err`;
  const describedBy = [help ? helpId : "", error ? errId : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className={`cmsField ${error ? "cmsFieldError" : ""}`}>
      <span className="hbLabelRow">
        <label className="cmsFieldLabel" htmlFor={id}>{label}</label>
        {showCount && <span className={`hbCount ${over ? "hbCountOver" : ""}`} aria-live="polite">{value.length}/{max}</span>}
      </span>
      {help && <span className="cmsFieldHelp" id={helpId}>{help}</span>}
      {long ? (
        <textarea id={id} className="cmsInput cmsTextarea" rows={3} value={value} maxLength={max + 50} aria-invalid={!!error} aria-describedby={describedBy} onChange={(e) => onChange(k, e.target.value)} />
      ) : (
        <input id={id} className="cmsInput" value={value} maxLength={max + 50} placeholder={placeholder} inputMode={inputMode} aria-invalid={!!error} aria-describedby={describedBy} autoFocus={autoFocus} onChange={(e) => onChange(k, e.target.value)} />
      )}
      {error && <span className="cmsFieldErrorText" id={errId} role="alert">{error}</span>}
    </div>
  );
}

function PhotoPicker({ slide, kind, onSlide }: { slide: HeroSlide; kind: "desktop" | "mobile"; onSlide: (s: HeroSlide) => void }) {
  const { notify, confirm } = useContentCtx();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const img = kind === "desktop" ? slide.desktopImage : slide.mobileImage;
  const desktop = kind === "desktop";
  const id = `hb-${kind}-file`;

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setWarning(null);
    if (!IMAGE_TYPES.includes(file.type)) return setError(tr("Use a JPEG, PNG or WebP photo."));
    if (file.size > MAX_BYTES) return setError(tr("This photo is larger than 5MB. Choose a smaller file."));
    setBusy(true);
    try {
      const base64Data = await readAsDataUrl(file);
      if (desktop) {
        const w = await imageWidth(base64Data);
        if (w && w < DESKTOP_MIN_WIDTH) setWarning(tr("This photo is {w}px wide. It may look blurry on large screens; {min}px or wider is best.", { w, min: DESKTOP_MIN_WIDTH }));
      }
      const r = await uploadHeroSlideImage(slide.id, { kind, filename: file.name, mimeType: file.type, base64Data });
      onSlide(r.slide);
      notify(desktop ? "Desktop photo saved." : "Mobile photo saved.");
    } catch (e: any) {
      setError(e.message || tr("The photo could not be uploaded."));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (desktop && slide.isPublished) {
      setError(tr("This slide is shown on the website, so it needs a desktop photo. Hide the slide first, or choose a new photo to replace this one."));
      return;
    }
    if (!(await confirm({ title: `Remove the ${kind} photo?`, message: tr("The photo is taken off this slide. The file itself is kept."), confirmLabel: tr("Remove photo"), danger: true }))) return;
    setBusy(true);
    setError(null);
    try {
      const r = await removeHeroSlideImage(slide.id, kind);
      onSlide(r.slide);
      notify(r.message || tr("Photo removed."));
    } catch (e: any) {
      setError(e.message || tr("The photo could not be removed."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`hbPhoto ${desktop ? "" : "hbPhotoMobile"}`} data-testid={`photo-${kind}`}>
      <span className="cmsFieldLabel">{desktop ? tr("Desktop photo") : tr("Mobile photo")}</span>
      <span className="cmsFieldHelp">
        {desktop
          ? `Wide landscape photo for computers and tablets, at least ${DESKTOP_MIN_WIDTH}px wide. Required before the slide can be shown on the website.`
          : tr("Portrait (tall) photo for phones. Optional: without it, phones show the desktop photo.")}
      </span>
      <div className="hbPhotoPreview">
        {img?.url ? <img src={contentImageUrl(img.url) ?? ""} alt={`${desktop ? "Desktop" : "Mobile"} photo: ${img.fileName}`} /> : <span>{tr("No photo yet")}</span>}
      </div>
      {img && <span className="hbFileName" title={img.fileName}>{img.fileName}</span>}
      <div className="hbPhotoActions">
        <label className={`btnReviewAction ${busy ? "isDisabled" : ""}`} htmlFor={id}>
          {busy ? tr("Working…") : img ? tr("Replace photo") : tr("Choose photo")}
          <input id={id} type="file" accept={IMAGE_TYPES.join(",")} disabled={busy} className="visuallyHiddenInput" aria-label={`Choose ${kind} photo`} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {img && <button type="button" className="secondaryButton btnCompact hcDanger" disabled={busy} onClick={remove}>{tr("Remove")}</button>}
      </div>
      <span className="galHelp">{tr("JPEG, PNG or WebP, up to 5MB. Saved as soon as you choose it.")}</span>
      {warning && <span className="hbWarn" role="status">{warning}</span>}
      {error && <span className="cmsSaveError" role="alert">{error}</span>}
    </div>
  );
}

function SlideForm({ slide, onCreated, onSaved, onClose, onSlide }: { slide: HeroSlide | null; onCreated: (s: HeroSlide) => void; onSaved: () => void; onClose: () => void; onSlide: (s: HeroSlide) => void }) {
  const created = useRef<HeroSlide | null>(null);
  const ed = useEditor<Draft>({
    id: `hero-slide-${slide?.id ?? "new"}`,
    initial: toDraft(slide),
    successMessage: slide ? "Slide saved." : "Slide added. It stays hidden until you show it on the website.",
    validate,
    save: async (d) => {
      if (slide) return updateHeroSlide(slide.id, toPayload(d));
      const r = await createHeroSlide(toPayload(d));
      created.current = r.slide;
      return r;
    },
    onSaved: () => {
      if (created.current) onCreated(created.current);
      else onSaved();
    },
  });
  const d = ed.draft;
  const set = (k: TextKey, v: string) => {
    ed.setDraft({ ...d, [k]: v });
    if (ed.error?.field === k) ed.setError(null);
  };
  const err = (k: string) => (ed.error?.field === k ? ed.error.message : null);
  const common = { draft: d, onChange: set };

  return (
    <section className="contentCard hbForm" aria-labelledby="hb-form-title" data-testid="slide-form">
      <div className="cardHeader">
        <h2 className="cardTitle" id="hb-form-title">{slide ? tr("Edit slide") : tr("Add a slide")}</h2>
        <Button compact onClick={onClose}>{tr("Close")}</Button>
      </div>
      <form className="cmsForm" onSubmit={(e) => { e.preventDefault(); ed.submit(); }}>
        <section className="cmsGroup">
          <h3 className="cmsGroupTitle">{tr("Text on the slide")}</h3>
          <TextInput id="hb-title" k="title" label={tr("Title")} help={tr("The large heading. Keep it short.")} error={err("title")} autoFocus={!slide} {...common} />
          <TextInput id="hb-body" k="body" label={tr("Description")} help={tr("One or two sentences under the title.")} error={err("body")} long {...common} />
          <TextInput id="hb-trust" k="trustLine" label={tr("Trust line")} help={tr("A small line under the buttons, for example “Trusted by 200+ hospitals”. Optional.")} error={err("trustLine")} {...common} />
        </section>
        <section className="cmsGroup">
          <h3 className="cmsGroupTitle">{tr("Buttons")}</h3>
          <p className="cmsFieldHelp">{tr("Each button needs both its text and its link. Leave both empty to hide the button. Links start with / for a page on this site (for example /jobs) or https:// for another website.")}</p>
          <div className="hbPair">
            <TextInput id="hb-primary-label" k="primaryLabel" label={tr("Main button text")} error={err("primaryLabel")} {...common} />
            <TextInput id="hb-primary-href" k="primaryHref" label={tr("Main button link")} placeholder="/jobs" inputMode="url" error={err("primaryHref")} {...common} />
          </div>
          <div className="hbPair">
            <TextInput id="hb-secondary-label" k="secondaryLabel" label={tr("Second button text")} error={err("secondaryLabel")} {...common} />
            <TextInput id="hb-secondary-href" k="secondaryHref" label={tr("Second button link")} placeholder="/contact" inputMode="url" error={err("secondaryHref")} {...common} />
          </div>
        </section>
        <section className="cmsGroup">
          <h3 className="cmsGroupTitle">{tr("Photos")}</h3>
          {slide ? (
            <div className="hbPhotos">
              <PhotoPicker slide={slide} kind="desktop" onSlide={onSlide} />
              <PhotoPicker slide={slide} kind="mobile" onSlide={onSlide} />
            </div>
          ) : (
            <p className="cmsFieldHelp">{tr("Save the slide first. You can then add the desktop and mobile photos here.")}</p>
          )}
        </section>
        <SaveBar dirty={ed.dirty} saving={ed.saving} error={ed.error} onSave={ed.submit} onDiscard={ed.discard} saveLabel={slide ? tr("Save") : tr("Save slide")} fieldNames={TEXT_KEYS} />
      </form>
    </section>
  );
}

function SlideCard({ slide, index, count, busy, editing, onEdit, onMove, onToggle, onDelete }: {
  slide: HeroSlide; index: number; count: number; busy: boolean; editing: boolean; onEdit: () => void; onMove: (delta: number) => void; onToggle: () => void; onDelete: () => void;
}) {
  const thumb = slide.desktopImage?.url ? contentImageUrl(slide.desktopImage.url) : null;
  return (
    <li className={`hbCard ${slide.isPublished ? "" : "galHidden"} ${editing ? "hbCardEditing" : ""}`} data-testid="slide-card" data-slide-id={slide.id}>
      <div className="hbThumb">
        {thumb ? <img src={thumb} alt="" loading="lazy" decoding="async" /> : <span className="hbNoPhoto">{tr("No photo yet")}</span>}
        <span className="galOrder" aria-label={`Position ${index + 1}`}>{index + 1}</span>
      </div>
      <div className="hbCardBody">
        <div className="hbCardTop">
          <h3 className="hbCardTitle">{slide.title}</h3>
          <StatusPill label={slide.isPublished ? tr("Published") : tr("Hidden")} tone={slide.isPublished ? "success" : "neutral"} />
        </div>
        {slide.body && <p className="hbCardText">{slide.body}</p>}
        <div className="galActions">
          <button type="button" className="secondaryButton btnCompact" onClick={onEdit} aria-label={`Edit slide ${index + 1}`}>{tr("Edit")}</button>
          <button type="button" className="secondaryButton btnCompact" onClick={onToggle} disabled={busy}>{slide.isPublished ? tr("Hide") : tr("Show on website")}</button>
          <button type="button" className="secondaryButton btnCompact" onClick={() => onMove(-1)} disabled={busy || index === 0} aria-label={`Move slide ${index + 1} up`}>{tr("Move up")}</button>
          <button type="button" className="secondaryButton btnCompact" onClick={() => onMove(1)} disabled={busy || index === count - 1} aria-label={`Move slide ${index + 1} down`}>{tr("Move down")}</button>
          <button type="button" className="secondaryButton btnCompact hcDanger" onClick={onDelete} disabled={busy}>{tr("Delete")}</button>
        </div>
      </div>
    </li>
  );
}

function HomeBannersInner() {
  const { notify, confirm, hasUnsaved } = useContentCtx();
  const [slides, setSlides] = useState<HeroSlide[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // null = no form open, "new" = adding, otherwise the id of the slide being edited
  const [editing, setEditing] = useState<string | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const live = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setSlides(await getHeroSlides());
    } catch (e: any) {
      setLoadError(e.message || tr("The slides could not be loaded."));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const guard = async () =>
    !hasUnsaved() || (await confirm({ title: tr("Leave without saving?"), message: tr("You have unsaved changes to this slide. They will be lost."), confirmLabel: tr("Leave without saving"), danger: true }));

  const openForm = async (target: string | null) => {
    if (target === editing) return;
    if (!(await guard())) return;
    setError(null);
    setEditing(target);
    if (target) requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const replaceSlide = (s: HeroSlide) => setSlides((list) => (list ? list.map((x) => (x.id === s.id ? s : x)) : list));

  const move = async (index: number, delta: number) => {
    if (!slides) return;
    const target = index + delta;
    if (target < 0 || target >= slides.length) return;
    const previous = slides;
    const next = [...slides];
    [next[index], next[target]] = [next[target], next[index]];
    setSlides(next);
    setBusy(true);
    setError(null);
    try {
      setSlides(await reorderHeroSlides(next.map((s) => s.id)));
      if (live.current) live.current.textContent = tr("Moved to position {n} of {total}.", { n: target + 1, total: next.length });
    } catch (e: any) {
      setSlides(previous);
      setError(e.message || tr("The order could not be saved."));
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (s: HeroSlide) => {
    setError(null);
    if (!s.isPublished && !s.desktopImage) {
      setError(`“${s.title}” needs a desktop photo before it can be shown on the website. Open Edit to add one.`);
      return;
    }
    setBusy(true);
    try {
      const r = await updateHeroSlide(s.id, { isPublished: !s.isPublished });
      replaceSlide(r.slide);
      notify(s.isPublished ? "Slide hidden from the home page." : "Slide is now shown on the home page.");
    } catch (e: any) {
      setError(e.message || tr("The slide could not be updated."));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (s: HeroSlide) => {
    if (!(await confirm({ title: tr("Delete the slide “{name}”?", { name: s.title }), message: tr("The slide is removed from the home page and from this list. The photos are kept."), confirmLabel: tr("Delete slide"), danger: true }))) return;
    setBusy(true);
    setError(null);
    try {
      await deleteHeroSlide(s.id);
      if (editing === s.id) setEditing(null);
      setSlides((list) => (list ? list.filter((x) => x.id !== s.id) : list));
      notify(tr("Slide deleted."));
    } catch (e: any) {
      setError(e.message || tr("The slide could not be deleted."));
    } finally {
      setBusy(false);
    }
  };

  const editingSlide = editing && editing !== "new" ? slides?.find((s) => s.id === editing) ?? null : null;
  const published = slides?.filter((s) => s.isPublished).length ?? 0;

  return (
    <div className="appsPage p4bPage">
      <PageHeader
        title={tr("Home banners")}
        subtitle={tr("The large slides at the top of the home page. Slides are shown on the home page in the order below. When no slide is shown on the website, the home page shows the standard banner from Site content.")}
        actions={
          <div className="hbHeaderActions">
            <a className="secondaryButton" href={WEB_URL} target="_blank" rel="noreferrer">{tr("View home page")}</a>
            <Button variant="primary" onClick={() => openForm("new")} disabled={!slides}>{tr("Add slide")}</Button>
          </div>
        }
      />

      {slides && (
        <p className="hbSummary" role="status">
          {slides.length === 0
            ? tr("No slides yet.")
            : published === 0
              ? tr("{n} slides, none shown on the website. The home page shows the standard banner.", { n: slides.length })
              : tr("{n} of {total} slides shown on the website.", { n: published, total: slides.length })}
        </p>
      )}
      {error && <div className="cmsSaveError" role="alert">{error}</div>}
      <div ref={live} className="visuallyHiddenInput" aria-live="polite" />

      <div className={`p4bBanners ${editing ? "p4bBannersEditing" : ""}`}>
      <div ref={formRef} className="p4bBannersForm">
        {editing === "new" && (
          <SlideForm
            key="new"
            slide={null}
            onClose={() => openForm(null)}
            onSlide={replaceSlide}
            onSaved={() => undefined}
            onCreated={(s) => {
              setSlides((list) => [...(list ?? []), s]);
              setEditing(s.id);
            }}
          />
        )}
        {editingSlide && (
          <SlideForm key={editingSlide.id} slide={editingSlide} onClose={() => openForm(null)} onSlide={replaceSlide} onCreated={() => undefined} onSaved={load} />
        )}
      </div>

      <div className="p4bBannersList">
      {loadError ? (
        <Card><ErrorState message={loadError} onRetry={load} /></Card>
      ) : slides === null ? (
        <Card><LoadingState text={tr("Loading slides...")} /></Card>
      ) : slides.length === 0 ? (
        <Card><EmptyState title={tr("No slides yet")} text={tr("The home page shows the standard banner. Add a slide to start a slider; it stays hidden until you show it on the website.")} /></Card>
      ) : (
        <ul className="hbList" aria-label={tr("Home page slides, in display order")}>
          {slides.map((s, i) => (
            <SlideCard
              key={s.id}
              slide={s}
              index={i}
              count={slides.length}
              busy={busy}
              editing={editing === s.id}
              onEdit={() => openForm(s.id)}
              onMove={(d) => move(i, d)}
              onToggle={() => toggle(s)}
              onDelete={() => remove(s)}
            />
          ))}
        </ul>
      )}
      </div>
      </div>
    </div>
  );
}

export function HomeBannersPage({ onActionComplete }: { onActionComplete: (message: string) => void }) {
  return (
    <ContentProvider notify={onActionComplete}>
      <HomeBannersInner />
    </ContentProvider>
  );
}
