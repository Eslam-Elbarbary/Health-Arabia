"use client";

import { OptimizedImg } from "@/components/site/OptimizedImg";
import { useEffect, useState } from "react";
import cc from "./countries.module.css";

const SLIDE_MS = 7000;

// Hero background: the country image, then the first gallery photos, crossfading with a slow Ken-Burns zoom.
// Pauses while the tab is hidden; with prefers-reduced-motion only the first image is shown, still.
export function CountryHeroSlideshow({ images }: { images: string[] }) {
  const unique = Array.from(new Set(images.filter(Boolean))).slice(0, 4);
  const [index, setIndex] = useState(0);
  const [previous, setPrevious] = useState<number | null>(null);
  const [animate, setAnimate] = useState(false);
  const count = unique.length;

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    setAnimate(!reduced.matches && count > 1);
    const onChange = () => setAnimate(!reduced.matches && count > 1);
    reduced.addEventListener("change", onChange);
    return () => reduced.removeEventListener("change", onChange);
  }, [count]);

  useEffect(() => {
    if (!animate) return;
    let timer: number | undefined;
    const start = () => {
      stop();
      timer = window.setInterval(() => {
        setIndex((current) => {
          setPrevious(current);
          return (current + 1) % count;
        });
      }, SLIDE_MS);
    };
    const stop = () => {
      if (timer !== undefined) window.clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [animate, count]);

  if (count === 0) return null;

  return (
    <div className={cc.heroMedia} aria-hidden="true" style={{ ["--slide-ms" as string]: `${SLIDE_MS}ms` }}>
      {unique.map((src, i) => (
        <OptimizedImg
          key={src}
          src={src}
          alt=""
          sizes="100vw"
          className={`${cc.slide} ${i === index ? cc.slideActive : ""} ${i === previous && i !== index ? cc.slidePrev : ""}`}
          // The first image paints immediately; the rest load once the page is idle
          loading={i === 0 ? "eager" : "lazy"}
          decoding="async"
          // In reduced-motion mode the first image stays; others are never visible
          style={!animate && i !== 0 ? { display: "none" } : i === 0 && !animate ? { opacity: 1 } : undefined}
        />
      ))}
      {animate ? (
        <div className={cc.heroDots}>
          {unique.map((src, i) => (
            <span key={src} className={`${cc.heroDot} ${i === index ? cc.heroDotActive : ""} ${i < index ? cc.heroDotDone : ""}`}>
              <span key={i === index ? `on-${index}` : `off-${i}`} className={cc.heroDotFill} />
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
