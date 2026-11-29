"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

// Controls the branded preloader and the short page-to-page transition (markup in components/site/Preloader.tsx, styles in
// globals.css) and the scroll position on page changes. State lives in data attributes on <html> so React never re-renders it:
//   data-preloader            absent: first visit, preloader visible (CSS lifts it on its own at the hard cap)
//                             "done": lifted; "skip": already seen in this session (set before first paint by the inline
//                             script in app/layout.tsx; `?preloader=1` in the address always shows it again)
//   data-route="go"           a client navigation is in flight: a quick branded veil (never takes clicks or focus)

// Tune here. The preloader (first visit of a tab session only) lifts as soon as the page is hydrated and its fonts
// are ready, never later than the hard cap. No fixed minimum: it used to hold a ready page for 700 ms.
export const PRELOADER_MIN_MS = 0;
const PRELOADER_MIN_REDUCED_MS = 0;
const PRELOADER_PREVIEW_MS = 700; // ?preloader=1 (design preview) keeps the old visible minimum
const PRELOADER_HARD_CAP_MS = 3000; // never block longer than this, however slow the page is (CSS has the same cap)
const MAX_FONT_WAIT_MS = 1200;
// No minimum: the veil is only revealed (by CSS, after a short delay) when a navigation is actually slow, and it
// goes the moment the new page is ready. A fixed minimum used to hold every ready page behind the veil for ~250 ms.
const ROUTE_MIN_MS = 0;
const ROUTE_FAILSAFE_MS = 10000; // a stalled or failed navigation can never leave the veil up
const SEEN_KEY = "ha-preloader-seen";

export function RouteTransitions() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}?${searchParams.toString()}`;

  const failsafeTimer = useRef<number | undefined>(undefined);
  const hideTimer = useRef<number | undefined>(undefined);
  const routeStarted = useRef(0);
  const fromHistory = useRef(false);
  const previousPathname = useRef(pathname);

  // Initial load: lift the preloader once hydrated, fonts are ready (capped) and the minimum time has passed
  useEffect(() => {
    const root = document.documentElement;
    if (root.dataset.preloader === "skip" || root.dataset.preloader === "done") return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const preview = /[?&]preloader=1/.test(window.location.search);
    const min = preview ? PRELOADER_PREVIEW_MS : reduce ? PRELOADER_MIN_REDUCED_MS : PRELOADER_MIN_MS;
    root.style.setProperty("--pl-min", `${min}ms`);

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      root.dataset.preloader = "done";
      try {
        sessionStorage.setItem(SEEN_KEY, "1");
      } catch {
        // storage unavailable: the preloader simply shows again next visit
      }
    };

    const fontsReady = "fonts" in document ? document.fonts.ready : Promise.resolve();
    const fonts = Promise.race([fontsReady, new Promise((resolve) => window.setTimeout(resolve, MAX_FONT_WAIT_MS))]);
    // Time is counted from the moment the preloader first appeared (set by the inline script in layout.tsx), not from the
    // start of the navigation, so a slow first response never uses up the time the visitor is meant to see it.
    const shownFor = () => performance.now() - ((window as unknown as { __plStart?: number }).__plStart ?? 0);
    const minimum = new Promise((resolve) => window.setTimeout(resolve, Math.max(0, min - shownFor())));
    Promise.all([fonts, minimum]).then(finish);
    const cap = window.setTimeout(finish, Math.max(0, PRELOADER_HARD_CAP_MS - shownFor()));

    return () => {
      window.clearTimeout(cap);
      // React strict mode re-runs the effect: the next run starts its own timers
      finished = true;
    };
  }, []);

  // Navigation start: internal link clicks show the quick veil; back/forward is remembered so its restored
  // scroll position is left alone
  useEffect(() => {
    const root = document.documentElement;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // Same page (including in-page #section links): nothing to load
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;

      fromHistory.current = false;
      if (reduce) return;
      // Inside a dashboard app moves between its own pages feel instant: no branded veil.
      if (url.pathname.startsWith("/dashboard/") && window.location.pathname.startsWith("/dashboard/")) return;
      window.clearTimeout(hideTimer.current);
      window.clearTimeout(failsafeTimer.current);
      routeStarted.current = performance.now();
      root.dataset.route = "go";
      failsafeTimer.current = window.setTimeout(() => root.removeAttribute("data-route"), ROUTE_FAILSAFE_MS);
    };

    const onPopState = () => {
      fromHistory.current = true;
    };

    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.clearTimeout(hideTimer.current);
      window.clearTimeout(failsafeTimer.current);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  // Navigation end: the veil goes as soon as the new page is rendered; a new page starts at the top unless it
  // came from history or targets a section
  useEffect(() => {
    const root = document.documentElement;
    window.clearTimeout(failsafeTimer.current);
    if (root.dataset.route === "go") {
      const wait = Math.max(0, ROUTE_MIN_MS - (performance.now() - routeStarted.current));
      window.clearTimeout(hideTimer.current);
      hideTimer.current = window.setTimeout(() => root.removeAttribute("data-route"), wait);
    }

    const pageChanged = previousPathname.current !== pathname;
    previousPathname.current = pathname;
    if (!pageChanged) return;

    if (fromHistory.current) {
      fromHistory.current = false;
      return;
    }

    const hash = window.location.hash.slice(1);
    const target = hash ? document.getElementById(decodeURIComponent(hash)) : null;
    if (target) {
      target.scrollIntoView();
    } else {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }, [pathname, routeKey]);

  return null;
}
