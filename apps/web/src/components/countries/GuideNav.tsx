"use client";

import { useEffect, useRef, useState } from "react";
import styles from "@/components/pages/pages.module.css";
import cc from "./countries.module.css";

// "On this page" bar for the country guide: highlights the section being read and fills a progress line as
// the visitor scrolls through the guide. The progress value is written to a CSS variable (no re-render per frame).
export function GuideNav({ sections, label }: { sections: { id: string; title: string }[]; label: string }) {
  const [active, setActive] = useState<string | null>(null);
  const nav = useRef<HTMLElement>(null);

  useEffect(() => {
    const targets = sections.map((s) => document.getElementById(`guide-${s.id}`)).filter((el): el is HTMLElement => !!el);
    if (targets.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        // the topmost section inside the reading band wins
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id.replace("guide-", ""));
      },
      { rootMargin: "-25% 0px -60% 0px", threshold: 0 },
    );
    targets.forEach((el) => observer.observe(el));

    const area = document.getElementById("country-guide");
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!area || !nav.current) return;
      const rect = area.getBoundingClientRect();
      const span = rect.height - window.innerHeight * 0.5;
      const done = span > 0 ? Math.min(1, Math.max(0, (window.innerHeight * 0.4 - rect.top) / span)) : 0;
      nav.current.style.setProperty("--guide-progress", done.toFixed(3));
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [sections]);

  return (
    <nav ref={nav} className={styles.guideNav} aria-label={label} style={{ position: "sticky", top: "var(--header-offset, var(--header-height))", transition: "top 0.4s cubic-bezier(0.22, 1, 0.36, 1)" }}>
      <div className={`container ${styles.guideNavInner}`}>
        <span className={styles.guideNavLabel}>On this page</span>
        <ul className={styles.guideNavList}>
          {sections.map((sec) => (
            <li key={sec.id}>
              <a
                href={`#guide-${sec.id}`}
                className={`${styles.guideNavLink} ${active === sec.id ? cc.navLinkActive : ""}`}
                aria-current={active === sec.id ? "location" : undefined}
              >
                {sec.title}
              </a>
            </li>
          ))}
        </ul>
      </div>
      <span className={cc.progress} aria-hidden="true">
        <span className={cc.progressFill} />
      </span>
    </nav>
  );
}
