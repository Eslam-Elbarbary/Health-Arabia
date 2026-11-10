import { tr } from "../i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import type { GalleryPhoto } from "../types";
import { contentImageUrl, getCountryGallery, removeGalleryPhoto, reorderGallery, updateGalleryPhoto, uploadGalleryPhoto } from "../api";
import { useContentCtx } from "./contentUi";
import { HcDialog } from "./HcDialog";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 5 * 1024 * 1024;

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(file);
  });

function EditDialog({ countryId, photo, onClose, onSaved }: { countryId: string; photo: GalleryPhoto; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({
    captionEn: photo.captionEn ?? "",
    captionAr: photo.captionAr ?? "",
    credit: photo.credit ?? "",
    licence: photo.licence ?? "",
    sourceUrl: photo.sourceUrl ?? "",
    isPublished: photo.isPublished,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof v, value: string | boolean) => setV((p) => ({ ...p, [k]: value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await updateGalleryPhoto(countryId, photo.id, { ...v });
      onSaved();
    } catch (err: any) {
      setError(err.message || tr("The photo could not be saved."));
      setBusy(false);
    }
  };

  return (
    <HcDialog title={tr("Photo details")} onClose={onClose} labelledBy="gal-edit-title" wide>
      <form onSubmit={submit}>
        {error && <div className="modalErrorMessage" role="alert">{error}</div>}
        <div className="galEditPreview">
          {photo.url && <img src={contentImageUrl(photo.url) ?? ""} alt="" />}
        </div>
        <div className="galFormGrid">
          <div className="formGroup">
            <label className="formLabel" htmlFor="gal-cap-en">{tr("Caption (English)")}</label>
            <input id="gal-cap-en" className="formInput" maxLength={200} value={v.captionEn} onChange={(e) => set("captionEn", e.target.value)} data-autofocus />
          </div>
          <div className="formGroup">
            <label className="formLabel" htmlFor="gal-cap-ar">{tr("Caption (Arabic)")}</label>
            <input id="gal-cap-ar" className="formInput" dir="rtl" lang="ar" maxLength={200} value={v.captionAr} onChange={(e) => set("captionAr", e.target.value)} />
          </div>
          <div className="formGroup">
            <label className="formLabel" htmlFor="gal-credit">{tr("Credit (photographer or source)")}</label>
            <input id="gal-credit" className="formInput" maxLength={200} value={v.credit} onChange={(e) => set("credit", e.target.value)} />
          </div>
          <div className="formGroup">
            <label className="formLabel" htmlFor="gal-licence">{tr("Licence")}</label>
            <input id="gal-licence" className="formInput" maxLength={80} value={v.licence} onChange={(e) => set("licence", e.target.value)} />
          </div>
        </div>
        <div className="formGroup">
          <label className="formLabel" htmlFor="gal-source">{tr("Source link")}</label>
          <input id="gal-source" className="formInput" inputMode="url" maxLength={500} placeholder="https://" value={v.sourceUrl} onChange={(e) => set("sourceUrl", e.target.value)} />
        </div>
        <label className="galCheck">
          <input type="checkbox" checked={v.isPublished} onChange={(e) => set("isPublished", e.target.checked)} />
          <span>{tr("Show this photo on the country page")}</span>
        </label>
        <p className="galHelp">{tr("For photos taken from other sources, fill in the credit and licence.")}</p>
        <div className="hcDialogActions">
          <button type="button" className="secondaryButton" onClick={onClose} disabled={busy}>{tr("Cancel")}</button>
          <button type="submit" className="confirmApproveBtn" disabled={busy}>{busy ? tr("Saving…") : tr("Save details")}</button>
        </div>
      </form>
    </HcDialog>
  );
}

export function CountryGalleryManager({ countryId, countryName }: { countryId: string; countryName: string }) {
  const { notify, confirm } = useContentCtx();
  const [photos, setPhotos] = useState<GalleryPhoto[] | null>(null);
  const [max, setMax] = useState(40);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [editing, setEditing] = useState<GalleryPhoto | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const live = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const r = await getCountryGallery(countryId);
      setPhotos(r.data);
      setMax(r.max);
    } catch (e: any) {
      setLoadError(e.message || tr("The gallery could not be loaded."));
    }
  }, [countryId]);

  useEffect(() => {
    setPhotos(null);
    load();
  }, [load]);

  const announce = (message: string) => {
    if (live.current) live.current.textContent = message;
  };

  const onFiles = async (list: FileList | null) => {
    if (!list || !list.length || !photos) return;
    setError(null);
    const files = Array.from(list);
    const room = max - photos.length;
    if (files.length > room) {
      setError(room <= 0 ? tr("The gallery is full ({n} photos). Remove one first.", { n: max }) : `Only ${room} more photo${room === 1 ? "" : "s"} fit. Choose fewer files.`);
      return;
    }
    const problems: string[] = [];
    let added = 0;
    let lastAdded: GalleryPhoto | null = null;
    setBusy(true);
    for (const [i, file] of files.entries()) {
      setProgress(tr("Uploading {n} of {total}: {name}", { n: i + 1, total: files.length, name: file.name }));
      if (!IMAGE_TYPES.includes(file.type)) { problems.push(`${file.name}: use a JPEG, PNG or WebP image.`); continue; }
      if (file.size > MAX_BYTES) { problems.push(`${file.name}: larger than 5MB.`); continue; }
      try {
        const base64Data = await readAsDataUrl(file);
        const r = await uploadGalleryPhoto(countryId, { filename: file.name, mimeType: file.type, base64Data });
        added += 1;
        lastAdded = r.image;
      } catch (e: any) {
        problems.push(`${file.name}: ${e.message || tr("could not be uploaded.")}`);
      }
    }
    setProgress(null);
    setBusy(false);
    if (problems.length) setError(problems.join(" "));
    if (added) {
      notify(added === 1 ? "Photo added to the gallery." : `${added} photos added to the gallery.`);
      await load();
      if (added === 1 && lastAdded) setEditing(lastAdded);
    }
  };

  const saveOrder = async (ids: string[], message: string) => {
    if (!photos) return;
    const previous = photos;
    setPhotos(ids.map((id, i) => ({ ...previous.find((p) => p.id === id)!, sortOrder: i + 1 })));
    try {
      await reorderGallery(countryId, ids);
      announce(message);
    } catch (e: any) {
      setPhotos(previous);
      setError(e.message || tr("The order could not be saved."));
    }
  };

  const move = (index: number, delta: number) => {
    if (!photos) return;
    const target = index + delta;
    if (target < 0 || target >= photos.length) return;
    const ids = photos.map((p) => p.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    saveOrder(ids, tr("Moved to position {n} of {total}.", { n: target + 1, total: ids.length }));
  };

  const dropOn = (targetId: string) => {
    if (!photos || !dragId || dragId === targetId) return;
    const ids = photos.map((p) => p.id);
    const from = ids.indexOf(dragId);
    const to = ids.indexOf(targetId);
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    saveOrder(ids, tr("Moved to position {n} of {total}.", { n: to + 1, total: ids.length }));
  };

  const toggle = async (p: GalleryPhoto) => {
    try {
      await updateGalleryPhoto(countryId, p.id, { isPublished: !p.isPublished });
      notify(p.isPublished ? "Photo hidden from the country page." : "Photo shown on the country page.");
      await load();
    } catch (e: any) {
      setError(e.message || tr("The photo could not be updated."));
    }
  };

  const remove = async (p: GalleryPhoto) => {
    if (!(await confirm({ title: tr("Remove this photo from the gallery?"), message: tr("The photo leaves the gallery and the country page. The file is kept."), confirmLabel: tr("Remove photo"), danger: true }))) return;
    try {
      await removeGalleryPhoto(countryId, p.id);
      notify(tr("Photo removed from the gallery."));
      await load();
    } catch (e: any) {
      setError(e.message || tr("The photo could not be removed."));
    }
  };

  const count = photos?.length ?? 0;

  return (
    <section className="cmsGroup" aria-labelledby="gal-title">
      <h4 className="cmsGroupTitle" id="gal-title">{tr("Photo gallery")}</h4>
      <p className="cmsFieldHelp">{tr("Photos shown in the gallery on the")} {countryName} {tr("page, in the order below. Changes are saved as soon as you make them.")}</p>
      <div className="galToolbar">
        <span className="galCount" role="status">{photos ? tr("{n} of {total} photos", { n: count, total: max }) : tr("Loading…")}</span>
        <label className={`btnReviewAction ${busy || !photos || count >= max ? "isDisabled" : ""}`}>
          {busy ? tr("Uploading…") : tr("Add photos")}
          <input type="file" multiple accept={IMAGE_TYPES.join(",")} disabled={busy || !photos || count >= max} className="visuallyHiddenInput" onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
        </label>
      </div>
      <p className="galHelp">{tr("JPEG, PNG or WebP, up to 5MB each. For photos taken from other sources, fill in the credit and licence.")}</p>
      {progress && <div className="galProgress" role="status">{progress}</div>}
      {error && <div className="cmsSaveError" role="alert">{error}</div>}
      <div ref={live} className="visuallyHiddenInput" aria-live="polite" />

      {loadError ? (
        <div className="alertBox" role="alert">
          <div className="alertContentWithRetry">
            <span>{loadError}</span>
            <button type="button" className="retryButton" onClick={load}>{tr("Retry")}</button>
          </div>
        </div>
      ) : photos === null ? (
        <div className="galGrid" aria-busy="true">
          {[1, 2, 3].map((i) => <div key={i} className="galCard galSkeleton" />)}
        </div>
      ) : photos.length === 0 ? (
        <p className="galEmpty">{tr("No photos yet. Photos you add appear in the gallery on the country page.")}</p>
      ) : (
        <ul className="galGrid">
          {photos.map((p, index) => (
            <li
              key={p.id}
              className={`galCard ${p.isPublished ? "" : "galHidden"} ${overId === p.id && dragId !== p.id ? "galDropTarget" : ""} ${dragId === p.id ? "galDragging" : ""}`}
              draggable={!busy}
              onDragStart={(e) => { setDragId(p.id); e.dataTransfer.effectAllowed = "move"; }}
              onDragOver={(e) => { if (dragId) { e.preventDefault(); setOverId(p.id); } }}
              onDragLeave={() => setOverId((o) => (o === p.id ? null : o))}
              onDrop={(e) => { e.preventDefault(); dropOn(p.id); setDragId(null); setOverId(null); }}
              onDragEnd={() => { setDragId(null); setOverId(null); }}
            >
              <div className="galThumb">
                {p.url ? <img src={contentImageUrl(p.url) ?? ""} alt={p.captionEn || p.fileName} loading="lazy" decoding="async" draggable={false} /> : <span>{tr("No image")}</span>}
                <span className="galOrder" aria-label={`Position ${index + 1}`}>{index + 1}</span>
                <span className={`statusPill ${p.isPublished ? "statusPill-approved" : "statusPill-draft"} galPill`}>{p.isPublished ? tr("Published") : tr("Hidden")}</span>
              </div>
              <div className="galBody">
                <div className="galCaption">{p.captionEn || <span className="hcMuted">{tr("No English caption")}</span>}</div>
                <div className="galCaption galCaptionAr" dir="rtl" lang="ar">{p.captionAr || <span className="hcMuted">بدون تعليق عربي</span>}</div>
                {(p.credit || p.licence) && (
                  <div className="galCredit" title={[p.credit, p.licence].filter(Boolean).join(" · ")}>
                    {[p.credit, p.licence].filter(Boolean).join(" · ")}
                  </div>
                )}
                <div className="galActions">
                  <button type="button" className="secondaryButton btnCompact" onClick={() => setEditing(p)}>{tr("Edit details")}</button>
                  <button type="button" className="secondaryButton btnCompact" onClick={() => toggle(p)}>{p.isPublished ? tr("Hide") : tr("Show")}</button>
                  <button type="button" className="secondaryButton btnCompact hcDanger" onClick={() => remove(p)}>{tr("Remove")}</button>
                </div>
                <div className="galMove" role="group" aria-label={`Move photo ${index + 1}`}>
                  <button type="button" className="secondaryButton btnCompact" onClick={() => move(index, -1)} disabled={index === 0 || busy}>{tr("Move earlier")}</button>
                  <button type="button" className="secondaryButton btnCompact" onClick={() => move(index, 1)} disabled={index === photos.length - 1 || busy}>{tr("Move later")}</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {photos && photos.length > 1 && <p className="galHelp">{tr("You can also drag a photo onto another to change the order.")}</p>}

      {editing && (
        <EditDialog
          countryId={countryId}
          photo={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            notify(tr("Photo details saved."));
            await load();
          }}
        />
      )}
    </section>
  );
}
