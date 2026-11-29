"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

// Reveals content as it scrolls into view:
//   [data-reveal]          the element fades and rises in
//   [data-reveal-stagger]  its children rise in one after another (index in --reveal-i)
// Progressive enhancement: content is only hidden once this script has run (html[data-reveal-ready]),
// elements already on screen are shown immediately without an entrance animation, and nothing is hidden when the visitor prefers
// reduced motion, IntersectionObserver is unavailable, or the page is printed.
const SELECTOR = "[data-reveal], [data-reveal-stagger]";

export function ScrollReveal() {
  const pathname = usePathname();

  useEffect(() => {
    const root = document.documentElement;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion || !("IntersectionObserver" in window)) {
      delete root.dataset.revealReady;
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-revealed");
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );

    const track = (el: Element) => {
      if (el.hasAttribute("data-reveal-stagger")) {
        Array.from(el.children).forEach((child, index) => {
          (child as HTMLElement).style.setProperty("--reveal-i", String(Math.min(index, 8)));
        });
      }
      if (el.classList.contains("is-revealed")) return;
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight && rect.bottom > 0) {
        // Already on screen: show it as it is (no replayed fade), so above-the-fold content never waits
        el.classList.add("is-revealed", "reveal-instant");
      } else {
        observer.observe(el);
      }
    };

    document.querySelectorAll(SELECTOR).forEach(track);
    root.dataset.revealReady = "";

    // Pick up sections rendered after navigation or by client components.
    const mutations = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (!(node instanceof Element)) return;
          if (node.matches(SELECTOR)) track(node);
          node.querySelectorAll(SELECTOR).forEach(track);
        });
      }
    });
    mutations.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      mutations.disconnect();
    };
  }, [pathname]);

  return null;
}
