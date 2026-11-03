"use client";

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

  return (
    <section className={styles.testimonials}>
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
        <ul ref={trackRef} className={styles.testimonialTrack} data-reveal-stagger onScroll={updateEdges}>
          {testimonials.map((item) => (
            <li key={item.id} className={styles.testimonialCard}>
              <blockquote className={styles.testimonialQuote}>&ldquo;{item.quote}&rdquo;</blockquote>
              <div className={styles.testimonialAuthor}>
                {item.photoUrl ? (
                  <img
                    src={item.photoUrl}
                    alt={item.authorName}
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
