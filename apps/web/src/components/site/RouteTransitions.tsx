"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

// Controls the branded preloader (markup in app/layout.tsx, styles in globals.css) and the scroll
// position on page changes. State lives in data attributes on <html> so React never re-renders it:
//   no attribute            initial load: preloader visible (CSS fades it out on its own after ~3s)
//   data-preloader="done"   hidden
//   data-preloader="route"  shown during a navigation that takes longer than ROUTE_DELAY_MS

const MIN_INITIAL_MS = 500; // keeps the logo from flashing on fast loads
const MAX_FONT_WAIT_MS = 1200;
const ROUTE_DELAY_MS = 350; // instant navigations never show the overlay
const ROUTE_FAILSAFE_MS = 10000; // a stalled or failed navigation can never leave the overlay up

function setPreloader(state: "done" | "route") {
  document.documentElement.dataset.preloader = state;
}

export function RouteTransitions() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}?${searchParams.toString()}`;

  const showTimer = useRef<number | undefined>(undefined);
  const failsafeTimer = useRef<number | undefined>(undefined);
  const fromHistory = useRef(false);
  const previousPathname = useRef(pathname);

  // Initial load: hide once hydrated, fonts are ready (capped) and the minimum time has passed
  useEffect(() => {
    let cancelled = false;
    const fontsReady = "fonts" in document ? document.fonts.ready : Promise.resolve();
    const elapsed = performance.now();
    Promise.race([fontsReady, new Promise((resolve) => setTimeout(resolve, MAX_FONT_WAIT_MS))])
      .then(() => new Promise((resolve) => setTimeout(resolve, Math.max(0, MIN_INITIAL_MS - elapsed))))
      .then(() => {
        if (!cancelled && document.documentElement.dataset.preloader !== "route") setPreloader("done");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Navigation start: internal link clicks arm a delayed overlay; back/forward is remembered so its
  // restored scroll position is left alone
  useEffect(() => {
    const clearTimers = () => {
      window.clearTimeout(showTimer.current);
      window.clearTimeout(failsafeTimer.current);
    };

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
      clearTimers();
      showTimer.current = window.setTimeout(() => setPreloader("route"), ROUTE_DELAY_MS);
      failsafeTimer.current = window.setTimeout(() => setPreloader("done"), ROUTE_FAILSAFE_MS);
    };

    const onPopState = () => {
      fromHistory.current = true;
    };

    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPopState);
    return () => {
      clearTimers();
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  // Navigation end: hide the overlay; a new page starts at the top unless it came from history or
  // targets a section
  useEffect(() => {
    window.clearTimeout(showTimer.current);
    window.clearTimeout(failsafeTimer.current);
    if (document.documentElement.dataset.preloader === "route") setPreloader("done");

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
