"use client";

import { OptimizedImg } from "@/components/site/OptimizedImg";
import { useEffect, useRef, useState } from "react";
import cc from "./countries.module.css";

// Image layer of a country card: the country image, with a crossfade to the next gallery photo on hover or focus
// (mouse) and a slow autoplay while the card is on screen (touch). Static when prefers-reduced-motion is set.
export function CardMedia({ hero, previews }: { hero: string; previews: string[] }) {
  const images = [hero, ...previews.filter((p) => p && p !== hero)].slice(0, 4);
  const [active, setActive] = useState(false);
  const [index, setIndex] = useState(0);
  const [sheen, setSheen] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const hasMore = images.length > 1;

  useEffect(() => {
    const card = root.current?.closest("article");
    if (!card || !root.current) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches) return;
    const canHover = window.matchMedia("(hover: hover)").matches;

    let timer: number | undefined;
    const clear = () => {
      if (timer !== undefined) window.clearInterval(timer);
      timer = undefined;
    };
    const cycle = () => {
      clear();
      timer = window.setInterval(() => setIndex((i) => (i + 1) % images.length), canHover ? 1800 : 3800);
    };
    const enter = () => {
      setActive(true);
      setSheen((n) => n + 1);
      if (hasMore) {
        setIndex(1);
        cycle();
      }
    };
    const leave = () => {
      setActive(false);
      clear();
      setIndex(0);
    };

    let observer: IntersectionObserver | undefined;
    if (canHover) {
      card.addEventListener("mouseenter", enter);
      card.addEventListener("mouseleave", leave);
      card.addEventListener("focusin", enter);
      card.addEventListener("focusout", leave);
    } else if (hasMore) {
      // Touch screens: drift through the photos slowly while the card is in view
      observer = new IntersectionObserver(([entry]) => (entry.isIntersecting ? cycle() : clear()), { threshold: 0.6 });
      observer.observe(card);
    }
    return () => {
      clear();
      observer?.disconnect();
      card.removeEventListener("mouseenter", enter);
      card.removeEventListener("mouseleave", leave);
      card.removeEventListener("focusin", enter);
      card.removeEventListener("focusout", leave);
    };
    // images is derived from props that never change after render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMore, images.length]);

  return (
    <>
      <div ref={root} className={cc.media} data-active={active} aria-hidden="true">
        {images.map((src, i) => (
          <OptimizedImg
            key={src}
            src={src}
            alt=""
            sizes="(max-width: 720px) 100vw, 420px"
            className={`${cc.mediaImg} ${i > 0 ? cc.mediaAlt : ""} ${i > 0 && i === index ? cc.mediaAltOn : ""}`}
            loading={i === 0 ? "lazy" : "lazy"}
            decoding="async"
          />
        ))}
      </div>
      <span key={sheen} className={`${cc.sheen} ${sheen > 0 ? cc.sheenOn : ""}`} aria-hidden="true" />
    </>
  );
}
