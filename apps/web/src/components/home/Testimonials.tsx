"use client";
import { OptimizedImg } from "@/components/site/OptimizedImg";

import { ArrowLeft, ArrowRight } from "iconsax-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Section, SectionIntro, Testimonial } from "@/lib/home-content";
import { SectionHeader } from "./HomeSections";
import styles from "./home.module.css";

export function Testimonials({
  section,
  testimonials,
}: {
  section: Section<SectionIntro>;
  testimonials: Testimonial[];
}) {
  const trackRef = useRef<HTMLUListElement>(null);
  // Gentle autoplay: runs only while the carousel is on screen, never while hovered or focused, and stops for good
  // as soon as the visitor uses it. Switched off entirely for reduced motion.
  const paused = useRef(false);
  const stopped = useRef(false);
  const [edges, setEdges] = useState({ atStart: true, atEnd: false });

  // Disable the arrow that has nowhere to go, so the controls reflect the carousel position
  const updateEdges = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    setEdges({
      atStart: track.scrollLeft <= 2,
      atEnd: track.scrollLeft + track.clientWidth >= track.scrollWidth - 2,
    });
  }, []);

  useEffect(() => {
    updateEdges();
    window.addEventListener("resize", updateEdges);
    return () => window.removeEventListener("resize", updateEdges);
  }, [updateEdges]);

  const scroll = (direction: 1 | -1) => {
    const track = trackRef.current;
    if (!track) return;
    const card = track.querySelector("li");
    const step = card ? card.getBoundingClientRect().width + 24 : track.clientWidth;
    track.scrollBy({ left: direction * step, behavior: "smooth" });
  };

  useEffect(() => {
    const track = trackRef.current;
    if (!track || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let visible = false;
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    }, { threshold: 0.4 });
    io.observe(track);
    const id = window.setInterval(() => {
      if (!visible || paused.current || stopped.current || document.hidden) return;
      const atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
      if (atEnd) track.scrollTo({ left: 0, behavior: "smooth" });
      else scroll(1);
    }, 6500);
    return () => {
      io.disconnect();
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section
      className={styles.testimonials}
      onMouseEnter={() => (paused.current = true)}
      onMouseLeave={() => (paused.current = false)}
      onFocus={() => (paused.current = true)}
      onBlur={() => (paused.current = false)}
      onPointerDown={() => (stopped.current = true)}
      onKeyDown={() => (stopped.current = true)}
    >
      <div className="container">
        <SectionHeader
          intro={section.data}
          title={section.title}
          aside={
            <div className={styles.carouselControls}>
              <button type="button" className={styles.carouselPrev} onClick={() => scroll(-1)} aria-label="Previous" disabled={edges.atStart}>
                <ArrowLeft size={24} color="currentColor" variant="Outline" />
              </button>
              <button type="button" className={styles.carouselNext} onClick={() => scroll(1)} aria-label="Next" disabled={edges.atEnd}>
                <ArrowRight size={24} color="currentColor" variant="Outline" />
              </button>
            </div>
          }
        />
        <ul ref={trackRef} className={styles.testimonialTrack} data-reveal-stagger="left" onScroll={updateEdges}>
          {testimonials.map((item) => (
            <li key={item.id} className={styles.testimonialCard}>
              <blockquote className={styles.testimonialQuote}>&ldquo;{item.quote}&rdquo;</blockquote>
              <div className={styles.testimonialAuthor}>
                {item.photoUrl ? (
                  <OptimizedImg
                    src={item.photoUrl}
                    alt={item.authorName}
                    sizes="48px"
                    className={styles.testimonialAvatar}
                    width={48}
                    height={48}
                  />
                ) : (
                  <span className={styles.testimonialAvatar} aria-hidden="true" />
                )}
                <div>
                  <p className={styles.testimonialName}>{item.authorName}</p>
                  <p className={styles.testimonialRole}>
                    {[item.authorTitle, item.authorLocation].filter(Boolean).join(" — ")}
                  </p>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
