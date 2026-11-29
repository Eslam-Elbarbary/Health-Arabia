"use client";

import { OptimizedImg } from "@/components/site/OptimizedImg";
import { ArrowLeft2, ArrowRight2, CloseCircle, SearchZoomIn1 } from "iconsax-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CountryGalleryPhoto } from "@/lib/public-content";
import cc from "./countries.module.css";

function Attribution({ photo, linked = false }: { photo: CountryGalleryPhoto; linked?: boolean }) {
  if (!photo.credit && !photo.licence) return null;
  const text = `Photo: ${[photo.credit, photo.licence].filter(Boolean).join(" · ")}`;
  return linked && photo.sourceUrl ? (
    <a href={photo.sourceUrl} target="_blank" rel="noopener noreferrer" className={cc.lbLink}>
      {text}
    </a>
  ) : (
    <>{text}</>
  );
}

// Bento layout: the first photo of a larger gallery is featured; very wide and tall photos span extra cells.
function tileClass(photo: CountryGalleryPhoto, index: number, total: number) {
  if (index === 0 && total >= 4) return cc.tileFeature;
  const ratio = photo.width && photo.height ? photo.width / photo.height : 1.5;
  if (ratio >= 1.9) return cc.tileWide;
  if (ratio <= 0.85) return cc.tileTall;
  return "";
}

export function CountryGallery({ photos, countryName }: { photos: CountryGalleryPhoto[]; countryName: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  if (photos.length === 0) return null;
  const single = photos.length === 1;

  const show = (index: number, el: HTMLElement) => {
    opener.current = el;
    setOpen(index);
  };

  return (
    <section className={cc.gallerySection} aria-labelledby="country-gallery-title" id="gallery">
      <div className="container">
        <div className={cc.galleryHead} data-reveal>
          <div>
            <h2 className={cc.galleryTitle} id="country-gallery-title">
              {countryName} in photos
            </h2>
            <p className={cc.galleryLead}>
              A look at the places you could call home. Select a photo to see it full size.
            </p>
          </div>
          <span className={cc.galleryCount}>
            {photos.length} {photos.length === 1 ? "photo" : "photos"}
          </span>
        </div>

        {single ? (
          <div data-reveal>
            <button
              type="button"
              className={`${cc.tile} ${cc.single}`}
              onClick={(e) => show(0, e.currentTarget)}
              aria-label={`Open photo: ${photos[0].alt}`}
            >
              <OptimizedImg src={photos[0].url} alt={photos[0].alt} className={cc.tileImg} loading="lazy" decoding="async" sizes="(max-width: 720px) 100vw, 1248px" />
              <span className={cc.tileShade} aria-hidden="true" />
              <span className={cc.tileCaption}>
                {photos[0].caption ? <span className={cc.tileCaptionText}>{photos[0].caption}</span> : null}
                <span className={cc.tileCredit}>
                  <Attribution photo={photos[0]} />
                </span>
              </span>
            </button>
          </div>
        ) : (
          <div className={cc.grid} data-reveal-stagger>
            {photos.map((photo, i) => (
              <button
                key={photo.id}
                type="button"
                className={`${cc.tile} ${tileClass(photo, i, photos.length)}`}
                style={{ ["--reveal-i" as string]: Math.min(i, 8) }}
                onClick={(e) => show(i, e.currentTarget)}
                aria-label={`Open photo ${i + 1} of ${photos.length}: ${photo.alt}`}
              >
                <OptimizedImg
                  src={photo.url}
                  alt={photo.alt}
                  className={cc.tileImg}
                  loading="lazy"
                  decoding="async"
                  width={photo.width ?? undefined}
                  height={photo.height ?? undefined}
                  sizes="(max-width: 720px) 50vw, (max-width: 1100px) 33vw, 25vw"
                />
                <span className={cc.tileShade} aria-hidden="true" />
                <span className={cc.tileZoom} aria-hidden="true">
                  <SearchZoomIn1 size={20} color="currentColor" variant="Outline" />
                </span>
                <span className={cc.tileCaption}>
                  {photo.caption ? <span className={cc.tileCaptionText}>{photo.caption}</span> : null}
                  <span className={cc.tileCredit}>
                    <Attribution photo={photo} />
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Attribution stays readable without opening a photo or running scripts */}
        {photos.some((p) => p.credit || p.licence) ? (
          <details className={cc.credits}>
            <summary>Photo credits and licences</summary>
            <ul>
              {photos.map((p) => (
                <li key={p.id}>
                  {p.caption ? `${p.caption}: ` : ""}
                  {p.sourceUrl ? (
                    <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer">
                      {[p.credit, p.licence].filter(Boolean).join(" · ") || "Source"}
                    </a>
                  ) : (
                    [p.credit, p.licence].filter(Boolean).join(" · ")
                  )}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>

      {open !== null ? (
        <Lightbox
          photos={photos}
          start={open}
          countryName={countryName}
          onClose={() => {
            setOpen(null);
            const el = opener.current;
            // Focus returns to the photo that opened the viewer
            window.setTimeout(() => el?.focus(), 0);
          }}
        />
      ) : null}
    </section>
  );
}

function Lightbox({ photos, start, countryName, onClose }: { photos: CountryGalleryPhoto[]; start: number; countryName: string; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const [dir, setDir] = useState<"next" | "prev">("next");
  const [closing, setClosing] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const total = photos.length;
  const multi = total > 1;

  const go = useCallback(
    (delta: number) => {
      if (!multi) return;
      setDir(delta > 0 ? "next" : "prev");
      setIndex((i) => (i + delta + total) % total);
    },
    [multi, total],
  );

  const close = useCallback(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return onClose();
    setClosing(true);
    window.setTimeout(onClose, 200);
  }, [onClose]);

  // Scroll lock without layout jump
  useEffect(() => {
    const body = document.body;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    const prevOverflow = body.style.overflow;
    const prevPadding = body.style.paddingRight;
    body.style.overflow = "hidden";
    if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;
    return () => {
      body.style.overflow = prevOverflow;
      body.style.paddingRight = prevPadding;
    };
  }, []);

  // Keyboard: Escape, arrows, focus trap
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      } else if (event.key === "ArrowRight") go(1);
      else if (event.key === "ArrowLeft") go(-1);
      else if (event.key === "Tab" && root.current) {
        const focusable = Array.from(root.current.querySelectorAll<HTMLElement>("button, a[href]")).filter((el) => !el.hasAttribute("disabled"));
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
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close, go]);

  // Focus the close button on open
  useEffect(() => {
    root.current?.querySelector<HTMLElement>("[data-lb-close]")?.focus();
  }, []);

  // Preload the neighbours so arrow navigation is instant
  useEffect(() => {
    if (!multi) return;
    for (const offset of [1, -1]) {
      const img = new Image();
      img.src = photos[(index + offset + total) % total].url;
    }
  }, [index, multi, photos, total]);

  // Keep the active thumbnail in view
  useEffect(() => {
    root.current?.querySelector<HTMLElement>("[aria-current=true]")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [index]);

  const photo = photos[index];

  return createPortal(
    <div
      ref={root}
      className={`${cc.lb} ${closing ? cc.lbClosing : ""} ${dir === "prev" ? cc.lbPrevDir : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={`${countryName} photo gallery`}
      onPointerDown={(e) => {
        touch.current = e.pointerType === "touch" ? { x: e.clientX, y: e.clientY } : null;
      }}
      onPointerUp={(e) => {
        const start = touch.current;
        touch.current = null;
        if (!start) return;
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
      }}
    >
      <div className={cc.lbTop}>
        <span className={cc.lbCounter} aria-live="polite">
          {index + 1} / {total}
        </span>
        <button type="button" className={cc.lbBtn} onClick={close} aria-label="Close gallery" data-lb-close>
          <CloseCircle size={26} color="currentColor" variant="Outline" />
        </button>
      </div>

      <div
        className={cc.lbStage}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        {multi ? (
          <button type="button" className={`${cc.lbBtn} ${cc.lbNav} ${cc.lbPrev}`} onClick={() => go(-1)} aria-label="Previous photo">
            <ArrowLeft2 size={24} color="currentColor" variant="Outline" />
          </button>
        ) : null}

        <figure className={cc.lbFigure}>
          <OptimizedImg key={photo.id} src={photo.url} alt={photo.alt} sizes="100vw" eager className={cc.lbImg} draggable={false} />
          <figcaption className={cc.lbCaption}>
            {photo.caption ? <div className={cc.lbCaptionText}>{photo.caption}</div> : null}
            <div className={cc.lbAttribution}>
              <Attribution photo={photo} linked />
            </div>
          </figcaption>
        </figure>

        {multi ? (
          <button type="button" className={`${cc.lbBtn} ${cc.lbNav} ${cc.lbNext}`} onClick={() => go(1)} aria-label="Next photo">
            <ArrowRight2 size={24} color="currentColor" variant="Outline" />
          </button>
        ) : null}
      </div>

      {multi ? (
        <div className={cc.lbThumbs} role="group" aria-label="Photos">
          {photos.map((p, i) => (
            <button
              key={p.id}
              type="button"
              className={`${cc.lbThumb} ${i === index ? cc.lbThumbActive : ""}`}
              aria-label={`Show photo ${i + 1}: ${p.alt}`}
              aria-current={i === index ? "true" : undefined}
              onClick={() => {
                setDir(i > index ? "next" : "prev");
                setIndex(i);
              }}
            >
              <OptimizedImg src={p.url} alt="" sizes="96px" loading="lazy" decoding="async" />
            </button>
          ))}
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
