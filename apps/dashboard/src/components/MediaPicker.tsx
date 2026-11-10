import { tr } from "../i18n";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { contentImageUrl, getMedia, uploadMedia } from "../api";
import type { MediaItem } from "../types";
import { HcDialog } from "./HcDialog";
import { Button, Card, PageHeader } from "./ui";

// Website images: upload from the computer (button or drag and drop), reuse one from the Media library,
// or (advanced) paste a link. Uploads are JPEG, PNG or WebP up to 5MB and return a site path.
export const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";
const MAX_BYTES = 5 * 1024 * 1024;
const WEB_URL = import.meta.env.VITE_WEB_URL || "http://localhost:3000";

/** Address the dashboard can display for any stored image value. */
export const imagePreviewUrl = (value: string | null | undefined): string | null => {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("/api/")) return contentImageUrl(value);
  return value.startsWith("/") ? `${WEB_URL}${value}` : null;
};

export const sizeText = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** Checks and uploads one file. Throws a readable message on failure. */
export async function uploadImageFile(file: File): Promise<MediaItem> {
  if (!IMAGE_ACCEPT.split(",").includes(file.type)) throw new Error(`${file.name}: use a JPEG, PNG or WebP image.`);
  if (file.size > MAX_BYTES) throw new Error(`${file.name}: the image is larger than 5MB.`);
  const base64Data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`${file.name}: the file could not be read.`));
    reader.readAsDataURL(file);
  });
  const r = await uploadMedia({ filename: file.name, mimeType: file.type, base64Data });
  return r.image;
}

/** Drop area + "Browse" button. Calls onFiles with the chosen files. */
export function DropZone({ onFiles, multiple, busy, compact, label }: { onFiles: (files: File[]) => void; multiple?: boolean; busy?: boolean; compact?: boolean; label?: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length) onFiles(multiple ? files : files.slice(0, 1));
  };
  return (
    <div
      className={`mdDrop ${over ? "mdDropOver" : ""} ${compact ? "mdDropCompact" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
      </svg>
      <p className="mdDropTitle">{busy ? tr("Uploading...") : label ?? (multiple ? tr("Drop images here") : tr("Drop an image here"))}</p>
      <p className="mdDropHelp">{tr("JPEG, PNG or WebP · up to 5MB")}</p>
      <Button compact onClick={() => inputRef.current?.click()} disabled={busy}>
        {tr("Browse your computer")}
      </Button>
      <input
        ref={inputRef}
        type="file"
        hidden
        multiple={multiple}
        accept={IMAGE_ACCEPT}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
    </div>
  );
}

/** Grid of library images with search and upload. Used by the Media page and the picker dialog. */
export function MediaGrid({ onPick, selectedUrl }: { onPick?: (item: MediaItem) => void; selectedUrl?: string | null }) {
  const [items, setItems] = useState<MediaItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  // Index of the image open in the in-page preview (library page only)
  const [viewing, setViewing] = useState<number | null>(null);

  const load = useCallback((p: number, search: string, append: boolean) => {
    setError(null);
    getMedia({ q: search, page: p })
      .then((r) => {
        setItems((cur) => (append && cur ? [...cur, ...r.data] : r.data));
        setTotal(r.meta.total);
        setPage(p);
      })
      .catch((e) => setError(e.message || tr("Could not load the images.")));
  }, []);
  useEffect(() => {
    load(1, query, false);
  }, [load, query]);
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const onFiles = async (files: File[]) => {
    setBusy(true);
    setError(null);
    const added: MediaItem[] = [];
    const problems: string[] = [];
    for (const f of files) {
      try {
        added.push(await uploadImageFile(f));
      } catch (e: any) {
        problems.push(e.message);
      }
    }
    setBusy(false);
    if (problems.length) setError(problems.join(" "));
    if (added.length) {
      setItems((cur) => [...added.reverse(), ...(cur ?? [])]);
      setTotal((t) => t + added.length);
      if (onPick && added.length === 1 && files.length === 1) onPick(added[0]);
    }
  };

  const copy = async (item: MediaItem) => {
    try {
      await navigator.clipboard.writeText(item.url ?? "");
      setCopied(item.id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setError(tr("Could not copy the link."));
    }
  };

  return (
    <div className="mdLibrary">
      <DropZone onFiles={onFiles} multiple busy={busy} label={onPick ? tr("Drop a new image here") : undefined} />
      <div className="mdToolbar">
        <input type="search" className="cmsInput mdSearch" placeholder={tr("Search by file name")} aria-label={tr("Search images")} value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="mdCount" role="status">{items ? tr("{n} images", { n: total }) : tr("Loading...")}</span>
      </div>
      {error && <div className="appInlineError" role="alert">{error}</div>}
      {items && items.length === 0 ? (
        <p className="mdEmpty">{query ? tr("No images match this search.") : tr("No images yet. Upload the first one above.")}</p>
      ) : (
        <ul className="mdGrid">
          {(items ?? []).map((item, idx) => {
            const selected = !!selectedUrl && item.url === selectedUrl;
            return (
              <li key={item.id} className={`mdTile ${selected ? "mdTileSelected" : ""}`}>
                <button type="button" className="mdThumb" onClick={() => (onPick ? onPick(item) : setViewing(idx))} aria-label={onPick ? `Use ${item.name}` : `Preview ${item.name}`}>
                  <img src={imagePreviewUrl(item.url) ?? ""} alt="" loading="lazy" decoding="async" />
                  {selected && <span className="mdTileBadge">{tr("In use")}</span>}
                </button>
                <div className="mdTileMeta">
                  <span className="mdTileName" title={item.name}>{item.name}</span>
                  <span className="mdTileSize">{sizeText(item.sizeBytes)}</span>
                </div>
                {!onPick && (
                  <button type="button" className="appsLinkButton mdCopy" onClick={() => copy(item)}>
                    {copied === item.id ? tr("Copied") : tr("Copy link")}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {viewing !== null && items?.[viewing] && (
        <MediaPreview
          item={items[viewing]}
          position={tr("{n} of {total}", { n: viewing + 1, total: items.length })}
          copied={copied === items[viewing].id}
          onCopy={() => copy(items[viewing])}
          onPrev={viewing > 0 ? () => setViewing(viewing - 1) : undefined}
          onNext={viewing < items.length - 1 ? () => setViewing(viewing + 1) : undefined}
          onClose={() => setViewing(null)}
        />
      )}
      {items && items.length < total && (
        <div className="mdMore">
          <Button onClick={() => load(page + 1, query, true)}>{tr("Show more")}</Button>
        </div>
      )}
    </div>
  );
}

/** In-page preview of one library image: large view, details, copy link, previous/next (arrow keys too). */
function MediaPreview({ item, position, copied, onCopy, onPrev, onNext, onClose }: { item: MediaItem; position: string; copied: boolean; onCopy: () => void; onPrev?: () => void; onNext?: () => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && onPrev) onPrev();
      if (e.key === "ArrowRight" && onNext) onNext();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onPrev, onNext]);
  const src = imagePreviewUrl(item.url) ?? "";
  return (
    <HcDialog title={item.name} onClose={onClose} wide labelledBy="md-preview-title">
      <div className="mdPreview">
        <div className="mdPreviewStage">
          <img src={src} alt={item.name} />
          {onPrev && <button type="button" className="mdNav mdNavPrev" onClick={onPrev} aria-label={tr("Previous image")}>‹</button>}
          {onNext && <button type="button" className="mdNav mdNavNext" onClick={onNext} aria-label={tr("Next image")}>›</button>}
        </div>
        <div className="mdPreviewInfo">
          <dl className="mdPreviewMeta">
            <div><dt>{tr("File")}</dt><dd title={item.name}>{item.name}</dd></div>
            <div><dt>{tr("Type")}</dt><dd>{item.mimeType.replace("image/", "").toUpperCase()}</dd></div>
            <div><dt>{tr("Size")}</dt><dd>{sizeText(item.sizeBytes)}</dd></div>
            <div><dt>{tr("Uploaded")}</dt><dd>{new Date(item.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</dd></div>
          </dl>
          <div className="mdPreviewActions">
            <Button variant="primary" onClick={onCopy}>{copied ? tr("Link copied") : tr("Copy link")}</Button>
            <span className="mdPreviewPos">{position}</span>
          </div>
        </div>
      </div>
    </HcDialog>
  );
}

/** Dialog to choose (or upload) an image from the library. */
export function MediaLibraryDialog({ onPick, onClose, selectedUrl }: { onPick: (item: MediaItem) => void; onClose: () => void; selectedUrl?: string | null }) {
  return (
    <HcDialog title={tr("Choose an image")} onClose={onClose} wide labelledBy="md-dialog-title">
      <MediaGrid onPick={onPick} selectedUrl={selectedUrl} />
    </HcDialog>
  );
}

/** Image field for any form: preview, upload (button or drop), pick from library, remove, or paste a link. */
export function ImageField({ value, onChange, hint, wide = true }: { value: string; onChange: (url: string) => void; hint?: string; wide?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [library, setLibrary] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [broken, setBroken] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const preview = imagePreviewUrl(value);
  useEffect(() => setBroken(false), [value]);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const item = await uploadImageFile(file);
      if (item.url) onChange(item.url);
    } catch (e: any) {
      setError(e.message || tr("The image could not be uploaded."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mdField">
      <div
        className={`mdFieldBox ${wide ? "mdFieldWide" : "mdFieldSquare"} ${over ? "mdDropOver" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files?.[0]); }}
      >
        {preview && !broken ? (
          <img src={preview} alt="" onError={() => setBroken(true)} />
        ) : (
          <span className="mdFieldEmpty">{busy ? tr("Uploading...") : value && broken ? tr("Image not found") : tr("Drop an image here")}</span>
        )}
      </div>
      <div className="mdFieldSide">
        <div className="mdFieldActions">
          <Button variant="primary" compact onClick={() => inputRef.current?.click()} loading={busy}>
            {busy ? tr("Uploading...") : value ? tr("Replace") : tr("Upload")}
          </Button>
          <Button compact onClick={() => setLibrary(true)} disabled={busy}>{tr("From library")}</Button>
          {value && <Button variant="danger" compact onClick={() => onChange("")} disabled={busy}>{tr("Remove")}</Button>}
        </div>
        <p className="mdFieldHelp">{hint ?? tr("JPEG, PNG or WebP, up to 5MB.")}</p>
        {error && <p className="mdFieldError" role="alert">{error}</p>}
        <button type="button" className="appsLinkButton mdLinkToggle" onClick={() => setShowLink((v) => !v)} aria-expanded={showLink}>
          {showLink ? tr("Hide link") : tr("Use a link instead")}
        </button>
        {showLink && (
          <input className="cmsInput" inputMode="url" placeholder="https://… or /images/…" value={value} onChange={(e) => onChange(e.target.value)} aria-label={tr("Image link")} />
        )}
      </div>
      <input ref={inputRef} type="file" hidden accept={IMAGE_ACCEPT} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; upload(f); }} />
      {library && (
        <MediaLibraryDialog
          selectedUrl={value}
          onClose={() => setLibrary(false)}
          onPick={(item) => {
            if (item.url) onChange(item.url);
            setLibrary(false);
          }}
        />
      )}
    </div>
  );
}

/** Media library page. */
export function MediaPage() {
  return (
    <div className="appsPage">
      <PageHeader title={tr("Media library")} subtitle={tr("Every image uploaded for the website. Upload here, then choose it from any image field, or copy its link.")} />
      <Card className="mdPageCard">
        <MediaGrid />
      </Card>
    </div>
  );
}
