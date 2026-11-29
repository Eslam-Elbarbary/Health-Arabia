"use client";

import { getImageProps } from "next/image";
import { optimizableSrc } from "@/components/site/OptimizedImg";

import { ArrowLeft2, ArrowRight, ArrowRight2, Pause, Play, ShieldTick } from "iconsax-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { HeroSlideLink } from "@/lib/home-content";
import styles from "./hero-slider.module.css";

// Home hero: one slide (the static hero from Site content) or the Admin-managed slides. "3D" is layered depth in
// CSS: each slide stacks a photo, a faint Gulf skyline, a glowing ECG line, a glass medical cross and light streaks;
// a fine pointer sets --px/--py (-1..1) on the hero and every layer shifts by its own depth (--d), so near layers
// move more. On a slide change the outgoing slide recedes (translateZ + scale + blur + fade) and the incoming one
// comes forward while its copy rises in. Coarse pointers get no parallax; reduced motion gets an instant
// crossfade, no parallax and no autoplay. Copy is real HTML; the photo and decoration are hidden from assistive tech.

export type HeroSlideView = {
  id: string;
  title: string;
  body: string | null;
  trustLine: string | null;
  primary: HeroSlideLink | null;
  secondary: HeroSlideLink | null;
  desktopImageUrl: string;
  mobileImageUrl: string | null;
  // Intrinsic sizes when known (bundled photos); uploaded images fill the hero with object-fit: cover
  desktopSize?: { width: number; height: number };
  mobileSize?: { width: number; height: number };
};

const AUTOPLAY_MS = 6500;
const SWIPE_PX = 48;

function Skyline() {
  // Simplified Gulf skyline: low blocks, Kingdom Centre (opening at the top), Burj Khalifa, Burj Al Arab sail
  return (
    <svg viewBox="0 0 640 220" preserveAspectRatio="xMidYMax meet" focusable="false">
      <path
        fillRule="evenodd"
        d="M0 220V170H18V150H30V170H42V128H58V170H70V110L78 100L86 110V170H96V140H120V170H130V90H136V70H140V90H146V170H158V120Q170 100 182 120V170H192V60L200 40L208 60V170H222L228 30Q245 120 262 30L268 170H280V120H300V170H322V150H328V110H334V70H340V30L345 0L350 30V70H356V110H362V150H368V170H380V130L392 118L404 130V170H414V96H432V170H446V70Q476 92 482 170H494V140H510V112H524V170H536V100L544 90L552 100V170H566V136H590V170H604V150H620V170H640V220Z M236 84H254V90H236Z"
      />
    </svg>
  );
}

const ECG_PATH = "M0 34H90L100 34L106 22L112 34H128L134 44L142 6L150 54L156 34H190L196 26L202 34H300";
const CROSS_PATH =
  "M22 4h20a4 4 0 0 1 4 4v14h14a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4H46v14a4 4 0 0 1-4 4H22a4 4 0 0 1-4-4V42H4a4 4 0 0 1-4-4V26a4 4 0 0 1 4-4h14V8a4 4 0 0 1 4-4z";

function Decor({ uid }: { uid: string }) {
  return (
    <>
      <div className={`${styles.layer} ${styles.skyline}`} style={{ "--d": 14 } as React.CSSProperties}>
        <Skyline />
      </div>
      <div className={`${styles.layer} ${styles.streaks}`} style={{ "--d": 40 } as React.CSSProperties}>
        <svg viewBox="0 0 1440 640" preserveAspectRatio="none" focusable="false">
          <defs>
            <linearGradient id={`${uid}-streak`} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#5fe3dc" stopOpacity="0" />
              <stop offset="0.45" stopColor="#5fe3dc" stopOpacity="0.85" />
              <stop offset="1" stopColor="#5fe3dc" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path className={styles.streakGlow} d="M-60 600C260 560 560 560 900 380" stroke={`url(#${uid}-streak)`} />
          <path className={styles.streakLine} d="M-60 600C260 560 560 560 900 380" stroke={`url(#${uid}-streak)`} />
          <path className={styles.streakSpark} d="M-60 600C260 560 560 560 900 380" pathLength={100} />
          <path className={styles.streakLine} d="M-40 150C80 90 170 40 250 -30" stroke={`url(#${uid}-streak)`} />
          <path className={styles.streakFaint} d="M-80 520C300 470 700 520 1500 300" stroke={`url(#${uid}-streak)`} />
        </svg>
      </div>
      <div className={`${styles.layer} ${styles.ecg}`} style={{ "--d": 24 } as React.CSSProperties}>
        <svg viewBox="0 0 300 60" focusable="false">
          <path className={styles.ecgBase} d={ECG_PATH} />
          <path className={styles.ecgPulse} d={ECG_PATH} pathLength={100} />
        </svg>
      </div>
      <div className={`${styles.layer} ${styles.cross}`} style={{ "--d": 32 } as React.CSSProperties}>
        <span className={styles.crossGlass} />
        <svg viewBox="-2 2 68 64" focusable="false">
          <path d={CROSS_PATH} />
        </svg>
      </div>
    </>
  );
}

function Slide({
  slide,
  index,
  count,
  state,
  uid,
}: {
  slide: HeroSlideView;
  index: number;
  count: number;
  state: "active" | "leaving" | "idle";
  uid: string;
}) {
  const active = state === "active";
  const Title = index === 0 ? "h1" : "h2";
  return (
    <div
      className={styles.slide}
      data-state={state}
      role={count > 1 ? "group" : undefined}
      aria-roledescription={count > 1 ? "slide" : undefined}
      aria-label={count > 1 ? `${index + 1} of ${count}` : undefined}
      aria-hidden={active ? undefined : true}
      inert={active ? undefined : true}
    >
      <div className={styles.scene} aria-hidden="true">
        <div className={`${styles.layer} ${styles.photo}`} style={{ "--d": 8 } as React.CSSProperties}>
          <picture>
            {slide.mobileImageUrl ? (
              <source
                media="(max-width: 640px)"
                srcSet={optimizedSrcSet(slide.mobileImageUrl, "100vw")}
                sizes="100vw"
                width={slide.mobileSize?.width}
                height={slide.mobileSize?.height}
              />
            ) : null}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              {...optimizedDesktop(slide.desktopImageUrl)}
              alt=""
              width={slide.desktopSize?.width}
              height={slide.desktopSize?.height}
              fetchPriority={index === 0 ? "high" : undefined}
              loading={index === 0 ? "eager" : "lazy"}
              decoding="async"
            />
          </picture>
        </div>
        <div className={styles.shade} />
        <Decor uid={`${uid}-${index}`} />
      </div>

      <div className={`container ${styles.copy}`}>
        <Title className={`${styles.title} ${styles.rise}`} style={{ "--i": 0 } as React.CSSProperties}>
          {slide.title}
        </Title>
        {slide.body ? (
          <p className={`${styles.body} ${styles.rise}`} style={{ "--i": 1 } as React.CSSProperties}>
            {slide.body}
          </p>
        ) : null}
        {slide.trustLine ? (
          <p className={`${styles.trust} ${styles.rise}`} style={{ "--i": 2 } as React.CSSProperties}>
            <ShieldTick size={30} color="currentColor" variant="Linear" className={styles.trustIcon} />
            <span className={styles.trustRule} aria-hidden="true" />
            <span>{slide.trustLine}</span>
          </p>
        ) : null}
        {slide.primary || slide.secondary ? (
          <div className={`${styles.actions} ${styles.rise}`} style={{ "--i": 3 } as React.CSSProperties}>
            {slide.secondary ? (
              <Link href={slide.secondary.href} className={`${styles.action} ${styles.actionOutline}`}>
                {slide.secondary.label}
                <ArrowRight size={20} color="currentColor" variant="Outline" />
              </Link>
            ) : null}
            {slide.primary ? (
              <Link href={slide.primary.href} className={`${styles.action} ${styles.actionPrimary}`}>
                {slide.primary.label}
                <ArrowRight size={20} color="currentColor" variant="Outline" />
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function HeroSlider({ slides, label = "Featured" }: { slides: HeroSlideView[]; label?: string }) {
  const count = slides.length;
  const multi = count > 1;
  const rootRef = useRef<HTMLDivElement>(null);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [index, setIndex] = useState(0);
  const [leaving, setLeaving] = useState<number | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);

  const go = useCallback(
    (next: number) => {
      const target = ((next % count) + count) % count;
      if (target === index) return;
      setLeaving(index);
      setIndex(target);
    },
    [count, index],
  );

  // Reduced motion and tab visibility
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMedia = () => setReduced(media.matches);
    const onVisibility = () => setHidden(document.hidden);
    onMedia();
    onVisibility();
    media.addEventListener("change", onMedia);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      media.removeEventListener("change", onMedia);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const playing = multi && !reduced && !userPaused && !hovered && !focused && !hidden;

  // Autoplay: one timer per slide, restarted whenever the slide changes or playback resumes
  useEffect(() => {
    if (!playing) return;
    const id = window.setTimeout(() => go(index + 1), AUTOPLAY_MS);
    return () => window.clearTimeout(id);
  }, [playing, index, go]);

  // Clear the outgoing state once its depth transition is over
  useEffect(() => {
    if (leaving === null) return;
    const id = window.setTimeout(() => setLeaving(null), 1200);
    return () => window.clearTimeout(id);
  }, [leaving]);

  // Pointer parallax: rAF-throttled --px/--py on the hero, only for a fine pointer without reduced motion
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const fine = window.matchMedia("(pointer: fine)");
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let px = 0;
    let py = 0;
    const apply = () => {
      frame = 0;
      root.style.setProperty("--px", px.toFixed(3));
      root.style.setProperty("--py", py.toFixed(3));
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !fine.matches || calm.matches) return;
      const rect = root.getBoundingClientRect();
      px = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.5) * 2));
      py = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height - 0.5) * 2));
      if (!frame) frame = window.requestAnimationFrame(apply);
    };
    const onLeave = () => {
      px = 0;
      py = 0;
      if (!frame) frame = window.requestAnimationFrame(apply);
    };
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerleave", onLeave);
    return () => {
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!multi) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      go(index - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      go(index + 1);
    }
  };

  const onPointerDown = (event: React.PointerEvent) => {
    if (!multi || event.pointerType === "mouse") return;
    swipe.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
  };
  const onPointerUp = (event: React.PointerEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    go(dx < 0 ? index + 1 : index - 1);
  };

  return (
    <div
      ref={rootRef}
      className={styles.hero}
      data-hero-slider=""
      data-count={count}
      data-playing={playing ? "" : undefined}
      role={multi ? "region" : undefined}
      aria-roledescription={multi ? "carousel" : undefined}
      aria-label={multi ? label : undefined}
      onKeyDown={onKeyDown}
      onPointerEnter={(event) => event.pointerType === "mouse" && setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <div
        className={styles.stage}
        aria-live={multi && !playing ? "polite" : "off"}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (swipe.current = null)}
      >
        {slides.map((slide, i) => (
          <Slide
            key={slide.id}
            slide={slide}
            index={i}
            count={count}
            uid={uid}
            state={i === index ? "active" : i === leaving ? "leaving" : "idle"}
          />
        ))}
      </div>

      {multi ? (
        <div className={`container ${styles.controlsWrap}`}>
          <div className={styles.controls}>
            <button
              type="button"
              className={styles.control}
              onClick={() => setUserPaused((value) => !value)}
              aria-label={userPaused ? "Play slides" : "Pause slides"}
              data-hero-toggle=""
            >
              {userPaused ? (
                <Play size={16} color="currentColor" variant="Bold" />
              ) : (
                <Pause size={16} color="currentColor" variant="Bold" />
              )}
            </button>
            <button type="button" className={styles.control} onClick={() => go(index - 1)} aria-label="Previous slide" data-hero-prev="">
              <ArrowLeft2 size={18} color="currentColor" variant="Outline" />
            </button>
            <div className={styles.dots}>
              {slides.map((slide, i) => (
                <button
                  key={slide.id}
                  type="button"
                  className={styles.dot}
                  aria-label={`Go to slide ${i + 1} of ${count}`}
                  aria-current={i === index ? "true" : undefined}
                  onClick={() => go(i)}
                  data-hero-dot={i}
                />
              ))}
            </div>
            <button type="button" className={styles.control} onClick={() => go(index + 1)} aria-label="Next slide" data-hero-next="">
              <ArrowRight2 size={18} color="currentColor" variant="Outline" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// Slides are uploaded originals (often 1.5-2 MB PNG). The optimizer serves a resized WebP close to the displayed
// size (the photo takes about two thirds of a desktop screen, the full width on phones). Unknown sources stay as they are.
const SLIDE_SIZES = "(max-width: 640px) 100vw, (max-width: 1100px) 90vw, 66vw";
function optimizedDesktop(url: string): { src: string; srcSet?: string; sizes?: string } {
  const local = optimizableSrc(url);
  if (!local) return { src: url };
  const { props } = getImageProps({ src: local, alt: "", fill: true, sizes: SLIDE_SIZES });
  return { src: props.src, srcSet: props.srcSet, sizes: props.sizes };
}
function optimizedSrcSet(url: string, sizes: string): string {
  const local = optimizableSrc(url);
  return local ? getImageProps({ src: local, alt: "", fill: true, sizes }).props.srcSet ?? url : url;
}
