"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

// One small client component that powers the site's motion layer (styles: src/styles/motion.css).
// It is mounted once in the root layout and, on every page, does five things:
//   1. scroll progress bar, and a header that tucks away while reading down
//   2. headline word reveal   [data-split]
//   3. count-up numbers       [data-countup]
//   4. pointer effects        [data-tilt] [data-magnetic] [data-parallax]   (real mouse only)
//   5. tags existing buttons and cards with the right effect (see TAGS) so pages need no extra markup
// Progressive enhancement: nothing here is needed to read the page. With reduced motion only the progress
// bar runs; without IntersectionObserver or scripts every element simply shows its final state.

const hasLocalClass = (el: Element, local: string) =>
  new RegExp(`(^|[\\s_])${local}(__|\\s|$)`).test(typeof el.className === "string" ? el.className : "");

// Existing elements that get an effect, matched by the CSS-module class name they already have.
const TAGS: { attr: string; selector: string; locals: string[]; skipIfStretched?: boolean }[] = [
  {
    attr: "data-shine",
    selector: "a, button",
    locals: ["heroAction_primary", "heroAction_outline", "searchButton", "cvBannerButton", "teamCtaButton", "solutionButton", "joinButton", "btnPrimary", "applyButton", "authSubmitBtn", "submitBtn", "startNowBtnDoctor", "startNowBtnFacility", "guideCtaButton", "modalActionBtn"],
    skipIfStretched: true,
  },
  {
    attr: "data-tilt",
    selector: "article, div, li",
    locals: ["solutionCard", "whyCard", "visionMissionCard", "stepCard", "startNowCard", "infoCard", "jobCard"],
  },
  { attr: "data-magnetic", selector: "a, button", locals: ["heroAction_primary", "cvBannerButton", "teamCtaButton"] },
];

const fine = () => window.matchMedia("(hover: hover) and (pointer: fine)").matches;

function parseCount(text: string) {
  const match = text.match(/^([^\d-]*)(\d[\d,]*(?:\.\d+)?)(.*)$/);
  if (!match) return null;
  const [, prefix, digits, suffix] = match;
  const decimals = digits.includes(".") ? digits.split(".")[1].length : 0;
  const value = Number(digits.replace(/,/g, ""));
  if (!Number.isFinite(value)) return null;
  return { prefix, suffix, value, decimals, commas: digits.includes(",") };
}

function formatCount(n: number, decimals: number, commas: boolean) {
  const fixed = n.toFixed(decimals);
  if (!commas) return fixed;
  const [int, dec] = fixed.split(".");
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (dec ? `.${dec}` : "");
}

export function MotionLayer() {
  const pathname = usePathname();
  const barRef = useRef<HTMLDivElement>(null);

  // 1. Progress bar, header, tab visibility ---------------------------------------------------
  useEffect(() => {
    const root = document.documentElement;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let lastY = window.scrollY;
    let frame = 0;

    const update = () => {
      frame = 0;
      const y = window.scrollY;
      const max = root.scrollHeight - window.innerHeight;
      if (barRef.current) barRef.current.style.transform = `scaleX(${max > 0 ? Math.min(1, y / max) : 0})`;
      if (y > 8) root.setAttribute("data-scrolled", "");
      else root.removeAttribute("data-scrolled");
      root.style.setProperty("--sy", String(Math.min(y, 900)));

      const header = document.querySelector<HTMLElement>("body > header");
      if (header && !reduce) {
        const delta = y - lastY;
        // Never hide a header that is being used: hovered, focused, or with an open menu
        const inUse = header.matches(":hover, :focus-within") || !!header.querySelector("details[open]");
        if (y > 260 && delta > 8 && !inUse) header.setAttribute("data-mo-hidden", "");
        else if (delta < -4 || y < 140 || inUse) header.removeAttribute("data-mo-hidden");
      }
      // Sticky bars under the header (country guide navigation, filters) follow it: header height while it is
      // visible, 0 while it is tucked away. The bars transition `top` with the header's own timing.
      if (header) root.style.setProperty("--header-offset", header.hasAttribute("data-mo-hidden") ? "0px" : `${header.offsetHeight}px`);
      lastY = y;
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const onVisibility = () => {
      if (document.hidden) root.setAttribute("data-mo-hidden-tab", "");
      else root.removeAttribute("data-mo-hidden-tab");
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      document.removeEventListener("visibilitychange", onVisibility);
      if (frame) cancelAnimationFrame(frame);
      root.removeAttribute("data-mo-hidden-tab");
      root.style.removeProperty("--sy");
      root.style.removeProperty("--header-offset");
    };
  }, []);

  // 2-5. Per-page enhancements ------------------------------------------------------------------
  useEffect(() => {
    const root = document.documentElement;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return; // static final states: nothing below is needed

    const canObserve = "IntersectionObserver" in window;
    const timers: number[] = [];

    // Headline words and count-up numbers share one observer
    const observer = canObserve
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (!entry.isIntersecting) continue;
              const el = entry.target as HTMLElement;
              observer?.unobserve(el);
              if (el.hasAttribute("data-split")) el.classList.add("is-split-in");
              if (el.hasAttribute("data-countup")) runCount(el);
            }
          },
          { threshold: 0.35 },
        )
      : null;

    const runCount = (el: HTMLElement) => {
      const parsed = parseCount(el.dataset.final ?? "");
      if (!parsed) return;
      const duration = 1400;
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = `${parsed.prefix}${formatCount(parsed.value * eased, parsed.decimals, parsed.commas)}${parsed.suffix}`;
        if (t < 1) requestAnimationFrame(step);
        else {
          el.textContent = el.dataset.final ?? el.textContent;
          el.setAttribute("data-count-done", "");
        }
      };
      requestAnimationFrame(step);
    };

    const prepare = (scope: ParentNode) => {
      // Split headlines into words (the full text stays available to screen readers via aria-label)
      scope.querySelectorAll<HTMLElement>("[data-split]").forEach((el) => {
        // Already split (this effect can run twice in development): only make sure it is being watched
        if (el.hasAttribute("data-split-ready")) {
          if (!el.classList.contains("is-split-in")) (observer ? observer.observe(el) : el.classList.add("is-split-in"));
          return;
        }
        const text = (el.textContent ?? "").trim();
        if (!text) return;
        // A headline already on screen (page titles, hero headings) is left as it is, so it is readable at once;
        // only headlines further down the page get the word-by-word reveal.
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight && rect.bottom > 0) {
          el.setAttribute("data-split-ready", "");
          el.classList.add("is-split-in");
          return;
        }
        el.setAttribute("data-split-ready", "");
        el.setAttribute("aria-label", text);
        el.textContent = "";
        text.split(/\s+/).forEach((word, i, all) => {
          const span = document.createElement("span");
          span.className = "mo-word";
          span.style.setProperty("--i", String(i));
          span.setAttribute("aria-hidden", "true");
          span.textContent = word;
          el.append(span);
          if (i < all.length - 1) el.append(" ");
        });
        if (observer) observer.observe(el);
        else el.classList.add("is-split-in");
      });

      // Count-up: only values that really are numbers; the final text is restored when done
      scope.querySelectorAll<HTMLElement>("[data-countup]").forEach((el) => {
        if (!observer || el.hasAttribute("data-count-done")) return;
        if (el.hasAttribute("data-count-ready")) {
          observer.observe(el);
          return;
        }
        const final = (el.textContent ?? "").trim();
        if (!parseCount(final)) return;
        el.setAttribute("data-count-ready", "");
        el.dataset.final = final;
        el.setAttribute("aria-label", final);
        const parsed = parseCount(final)!;
        el.textContent = `${parsed.prefix}${formatCount(0, parsed.decimals, parsed.commas)}${parsed.suffix}`;
        observer.observe(el);
      });

      // Buttons and cards are tagged on demand (see tagOnDemand below), never while React is still hydrating:
      // adding an attribute to server-rendered markup before hydration finishes causes a hydration mismatch.
    };

    // Hover/focus effects only matter once someone points at or focuses an element, which is always after hydration.
    let interactive = false;
    const enableTagging = () => {
      window.setTimeout(() => {
        interactive = true;
      }, 1200);
    };
    if (document.readyState === "complete") enableTagging();
    else window.addEventListener("load", enableTagging, { once: true });

    const tagOnDemand = (event: Event) => {
      if (!interactive) return;
      let el: Element | null = event.target instanceof Element ? event.target : null;
      for (let depth = 0; el && el !== document.body && depth < 8; depth++, el = el.parentElement) {
        for (const tag of TAGS) {
          if (!(el instanceof HTMLElement) || el.hasAttribute(tag.attr) || !el.matches(tag.selector)) continue;
          if (!tag.locals.some((local) => hasLocalClass(el!, local))) continue;
          if (tag.skipIfStretched && Array.from(el.classList).some((c) => /stretchedLink/.test(c))) continue;
          if (tag.attr === "data-shine") {
            const position = getComputedStyle(el).position;
            if (position === "absolute" || position === "fixed" || position === "sticky") continue;
          }
          el.setAttribute(tag.attr, "");
        }
      }
    };
    document.addEventListener("pointerover", tagOnDemand, true);
    document.addEventListener("focusin", tagOnDemand, true);

    prepare(document);
    root.setAttribute("data-motion-ready", "");

    const mutations = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (node instanceof Element) prepare(node);
        });
      }
    });
    mutations.observe(document.body, { childList: true, subtree: true });

    // Pointer effects: only with a real mouse
    const cleanups: (() => void)[] = [];
    if (fine()) {
      const maxTilt = () => Number(getComputedStyle(root).getPropertyValue("--mo-tilt")) || 5;
      let active: HTMLElement | null = null;

      const onMove = (event: PointerEvent) => {
        if (event.pointerType !== "mouse") return;
        const target = event.target instanceof Element ? event.target : null;

        // Hero parallax: pointer position relative to the section, -1..1
        const parallaxRoot = target?.closest<HTMLElement>("[data-surface='dark']");
        if (parallaxRoot) {
          const rect = parallaxRoot.getBoundingClientRect();
          const px = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
          const py = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
          parallaxRoot.querySelectorAll<HTMLElement>("[data-parallax]").forEach((el) => {
            el.style.setProperty("--px", px.toFixed(3));
            el.style.setProperty("--py", py.toFixed(3));
          });
        }

        const tilt = target?.closest<HTMLElement>("[data-tilt]");
        if (active && active !== tilt) {
          active.style.transform = "";
          active.style.boxShadow = "";
          active = null;
        }
        if (tilt) {
          const rect = tilt.getBoundingClientRect();
          const x = (event.clientX - rect.left) / rect.width - 0.5;
          const y = (event.clientY - rect.top) / rect.height - 0.5;
          const deg = maxTilt();
          tilt.style.transform = `perspective(900px) rotateX(${(-y * deg).toFixed(2)}deg) rotateY(${(x * deg).toFixed(2)}deg) translate3d(0, -6px, 0)`;
          tilt.style.boxShadow = `${(-x * 24).toFixed(0)}px ${(18 - y * 12).toFixed(0)}px 40px rgba(10, 38, 71, 0.14), 0 0 0 1px var(--mo-glow)`;
          active = tilt;
        }

        const magnet = target?.closest<HTMLElement>("[data-magnetic]");
        if (magnet) {
          const rect = magnet.getBoundingClientRect();
          const x = (event.clientX - (rect.left + rect.width / 2)) / rect.width;
          const y = (event.clientY - (rect.top + rect.height / 2)) / rect.height;
          magnet.style.transform = `translate3d(${(x * 10).toFixed(1)}px, ${(y * 8).toFixed(1)}px, 0)`;
        }
      };
      const onOut = (event: PointerEvent) => {
        const el = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-tilt], [data-magnetic]") : null;
        if (!el) return;
        if (el.contains(event.relatedTarget as Node | null)) return;
        el.style.transform = "";
        el.style.boxShadow = "";
        if (active === el) active = null;
      };
      document.addEventListener("pointermove", onMove, { passive: true });
      document.addEventListener("pointerout", onOut, { passive: true });
      cleanups.push(() => {
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerout", onOut);
      });
    }

    return () => {
      observer?.disconnect();
      mutations.disconnect();
      document.removeEventListener("pointerover", tagOnDemand, true);
      document.removeEventListener("focusin", tagOnDemand, true);
      window.removeEventListener("load", enableTagging);
      cleanups.forEach((fn) => fn());
      timers.forEach((t) => window.clearTimeout(t));
      root.removeAttribute("data-motion-ready");
    };
  }, [pathname]);

  return <div ref={barRef} className="mo-progress" aria-hidden="true" />;
}
