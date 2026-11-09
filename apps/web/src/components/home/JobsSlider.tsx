"use client";

import { ArrowLeft, ArrowRight, Building4, Flash, Location, Moneys } from "iconsax-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { JobSummary, LatestJobsData } from "@/lib/home-content";
import styles from "./home.module.css";

const AUTOPLAY_MS = 4500;

function formatSalary(salary: NonNullable<JobSummary["salary"]>) {
  const format = (value: string | null) =>
    value ? Number(value).toLocaleString("en-US", { maximumFractionDigits: 0 }) : null;
  const range = [format(salary.min), format(salary.max)].filter(Boolean).join("–");
  return [salary.currency, range].filter(Boolean).join(" ") + (salary.period ? ` / ${salary.period}` : "");
}

export function JobCard({ job, labels }: { job: JobSummary; labels: LatestJobsData }) {
  const location = [job.city, job.country].filter(Boolean).join(", ");
  return (
    <article className={styles.jobCard}>
      <div className={styles.jobTop}>
        <div className={styles.jobBadges}>
          {job.employmentType ? <span className={styles.jobBadge}>{job.employmentType}</span> : null}
          {job.isUrgent ? (
            <span className={styles.jobUrgentBadge}>
              <Flash size={13} color="currentColor" variant="Bold" />
              {labels.urgentLabel}
            </span>
          ) : null}
        </div>
        <span className={styles.jobRef}>
          {labels.referencePrefix} JO{String(job.referenceNumber).padStart(10, "0")}
        </span>
      </div>
      <h3 className={styles.jobTitle}>{job.title}</h3>
      <p className={styles.jobFacility}>
        <Building4 size={16} color="currentColor" variant="Bulk" />
        {job.facilityName}
      </p>
      {job.description ? <p className={styles.jobDescription}>{job.description}</p> : null}
      <div className={styles.jobMeta}>
        {location ? (
          <span className={styles.jobChip}>
            <Location size={16} color="currentColor" variant="Bulk" />
            {location}
          </span>
        ) : null}
        {job.salary ? (
          <span className={`${styles.jobChip} ${styles.jobChipSalary}`}>
            <Moneys size={16} color="currentColor" variant="Bulk" />
            {formatSalary(job.salary)}
          </span>
        ) : null}
      </div>
      <div className={styles.jobFooter}>
        {/* The whole card is clickable through this one link (its ::after covers the card) */}
        <Link href={`/jobs/${job.id}`} className={styles.jobDetails}>
          {labels.viewDetailsLabel}
          <span className={styles.jobDetailsIcon} aria-hidden="true">
            <ArrowRight size={16} color="currentColor" variant="Outline" />
          </span>
        </Link>
      </div>
    </article>
  );
}

// Latest jobs carousel: three cards per view on desktop (two on tablets, one on phones). It advances on its own while
// it is on screen, pauses while hovered or focused, loops back to the start, and never autoplays for reduced motion.
export function JobsSlider({ jobs, labels }: { jobs: JobSummary[]; labels: LatestJobsData }) {
  const trackRef = useRef<HTMLUListElement>(null);
  const paused = useRef(false);
  const [page, setPage] = useState({ index: 0, count: 1 });

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const card = track.querySelector("li");
    const step = card ? card.getBoundingClientRect().width : track.clientWidth;
    const perView = Math.max(1, Math.round(track.clientWidth / step));
    const count = Math.max(1, jobs.length - perView + 1);
    const index = Math.min(count - 1, Math.round(track.scrollLeft / (step + 24)));
    setPage({ index, count });
  }, [jobs.length]);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  const go = useCallback((direction: 1 | -1) => {
    const track = trackRef.current;
    if (!track) return;
    const card = track.querySelector("li");
    const step = card ? card.getBoundingClientRect().width + 24 : track.clientWidth;
    const atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
    const atStart = track.scrollLeft <= 2;
    if (direction === 1 && atEnd) track.scrollTo({ left: 0, behavior: "smooth" });
    else if (direction === -1 && atStart) track.scrollTo({ left: track.scrollWidth, behavior: "smooth" });
    else track.scrollBy({ left: direction * step, behavior: "smooth" });
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let visible = false;
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    }, { threshold: 0.35 });
    io.observe(track);
    const id = window.setInterval(() => {
      if (!visible || paused.current || document.hidden) return;
      if (track.scrollWidth <= track.clientWidth + 2) return;
      go(1);
    }, AUTOPLAY_MS);
    return () => {
      io.disconnect();
      window.clearInterval(id);
    };
  }, [go]);

  const scrollable = page.count > 1;

  return (
    <div
      className={styles.jobSlider}
      onMouseEnter={() => (paused.current = true)}
      onMouseLeave={() => (paused.current = false)}
      onFocus={() => (paused.current = true)}
      onBlur={() => (paused.current = false)}
      role="region"
      aria-roledescription="carousel"
      aria-label="Latest opportunities"
    >
      <ul ref={trackRef} className={styles.jobTrack} onScroll={measure}>
        {jobs.map((job) => (
          <li key={job.id} className={styles.jobSlide}>
            <JobCard job={job} labels={labels} />
          </li>
        ))}
      </ul>
      {scrollable ? (
        <div className={styles.jobSliderBar}>
          <div className={styles.jobDots} aria-hidden="true">
            {Array.from({ length: page.count }, (_, i) => (
              <span key={i} className={`${styles.jobDot} ${i === page.index ? styles.jobDotActive : ""}`} />
            ))}
          </div>
          <div className={styles.carouselControls}>
            <button type="button" className={styles.carouselPrev} onClick={() => go(-1)} aria-label="Previous jobs">
              <ArrowLeft size={22} color="currentColor" variant="Outline" />
            </button>
            <button type="button" className={styles.carouselNext} onClick={() => go(1)} aria-label="Next jobs">
              <ArrowRight size={22} color="currentColor" variant="Outline" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
