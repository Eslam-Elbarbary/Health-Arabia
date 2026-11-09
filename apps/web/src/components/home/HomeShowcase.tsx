"use client";

import { ArrowLeft, ArrowRight, Award, Briefcase, Global, Location, Profile2User, TickCircle } from "iconsax-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { JobSummary, LatestJobsData, LinkItem, ReadyProfessional } from "@/lib/home-content";
import { JobCard } from "./JobsSlider";
import s from "./showcase.module.css";

const AUTOPLAY_MS = 5000;

// Two cards per view (one on phones). Advances on its own while on screen, pauses on hover/focus, loops, and never
// autoplays for reduced motion.
function CardSlider({ label, count, children }: { label: string; count: number; children: ReactNode[] }) {
  const trackRef = useRef<HTMLUListElement>(null);
  const paused = useRef(false);
  const [page, setPage] = useState({ index: 0, pages: 1 });

  const measure = useCallback(() => {
    const t = trackRef.current;
    const card = t?.querySelector("li");
    if (!t || !card) return;
    const step = card.getBoundingClientRect().width;
    const perView = Math.max(1, Math.round(t.clientWidth / step));
    const pages = Math.max(1, count - perView + 1);
    setPage({ index: Math.min(pages - 1, Math.round(t.scrollLeft / (step + 20))), pages });
  }, [count]);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  const go = useCallback((dir: 1 | -1) => {
    const t = trackRef.current;
    const card = t?.querySelector("li");
    if (!t || !card) return;
    const step = card.getBoundingClientRect().width + 20;
    if (dir === 1 && t.scrollLeft + t.clientWidth >= t.scrollWidth - 2) t.scrollTo({ left: 0, behavior: "smooth" });
    else if (dir === -1 && t.scrollLeft <= 2) t.scrollTo({ left: t.scrollWidth, behavior: "smooth" });
    else t.scrollBy({ left: dir * step, behavior: "smooth" });
  }, []);

  useEffect(() => {
    const t = trackRef.current;
    if (!t || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let visible = false;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting), { threshold: 0.35 });
    io.observe(t);
    const id = window.setInterval(() => {
      if (visible && !paused.current && !document.hidden && t.scrollWidth > t.clientWidth + 2) go(1);
    }, AUTOPLAY_MS);
    return () => {
      io.disconnect();
      window.clearInterval(id);
    };
  }, [go]);

  return (
    <div
      className={s.slider}
      role="region"
      aria-roledescription="carousel"
      aria-label={label}
      onMouseEnter={() => (paused.current = true)}
      onMouseLeave={() => (paused.current = false)}
      onFocus={() => (paused.current = true)}
      onBlur={() => (paused.current = false)}
    >
      <ul ref={trackRef} className={s.track} onScroll={measure}>
        {children.map((child, i) => (
          <li key={i} className={s.slide}>
            {child}
          </li>
        ))}
      </ul>
      {page.pages > 1 ? (
        <div className={s.bar}>
          <div className={s.dots} aria-hidden="true">
            {Array.from({ length: page.pages }, (_, i) => (
              <span key={i} className={`${s.dot} ${i === page.index ? s.dotActive : ""}`} />
            ))}
          </div>
          <div className={s.arrows}>
            <button type="button" className={s.arrow} onClick={() => go(-1)} aria-label={`Previous ${label}`}>
              <ArrowLeft size={20} color="currentColor" />
            </button>
            <button type="button" className={`${s.arrow} ${s.arrowPrimary}`} onClick={() => go(1)} aria-label={`Next ${label}`}>
              <ArrowRight size={20} color="currentColor" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ProCard({ pro }: { pro: ReadyProfessional }) {
  const role = pro.title || pro.specialty || "Healthcare professional";
  const facts = [
    pro.yearsOfExperience != null ? { icon: <Award size={16} color="currentColor" variant="Bulk" />, text: `${pro.yearsOfExperience} yrs experience` } : null,
    pro.residence ? { icon: <Location size={16} color="currentColor" variant="Bulk" />, text: `Based in ${pro.residence}` } : null,
    pro.nationality ? { icon: <Global size={16} color="currentColor" variant="Bulk" />, text: pro.nationality } : null,
  ].filter(Boolean) as { icon: ReactNode; text: string }[];
  return (
    <article className={s.proCard}>
      <div className={s.proTop}>
        <span className={s.proAvatar} aria-hidden="true">
          <Profile2User size={28} color="currentColor" variant="Bulk" />
        </span>
        <span className={s.available}>
          <span className={s.availableDot} aria-hidden="true" />
          Available now
        </span>
      </div>
      <h3 className={s.proRole}>{role}</h3>
      <p className={s.proSpecialty}>
        {[pro.specialty !== role ? pro.specialty : null, pro.healthcareType].filter(Boolean).join(" · ") || "Verified professional"}
      </p>
      <ul className={s.proFacts}>
        {facts.map((f) => (
          <li key={f.text}>
            {f.icon}
            {f.text}
          </li>
        ))}
        <li>
          <TickCircle size={16} color="currentColor" variant="Bulk" />
          Credentials checked by Health Arabia
        </li>
      </ul>
      {pro.preferredCountries.length > 0 ? (
        <p className={s.proPrefers}>
          Open to <strong>{pro.preferredCountries.join(", ")}</strong>
        </p>
      ) : null}
      <div className={s.proFooter}>
        <span className={s.proCode}>{pro.code}</span>
        {/* Hospitals request staff through the existing flow; the professional's identity stays private until they agree */}
        <Link href="/request-medical-staff" className={s.proCta}>
          Request profile
          <span className={s.proCtaIcon} aria-hidden="true">
            <ArrowRight size={16} color="currentColor" />
          </span>
        </Link>
      </div>
    </article>
  );
}

function ColumnHead({ eyebrow, title, text, link }: { eyebrow: string; title: string; text: string; link: LinkItem }) {
  return (
    <div className={s.head}>
      <div>
        <p className={s.eyebrow}>{eyebrow}</p>
        <h2 className={s.title}>{title}</h2>
        <p className={s.text}>{text}</p>
      </div>
      <Link href={link.href ?? "/"} className={s.seeMore}>
        {link.label}
        <ArrowRight size={18} color="currentColor" />
      </Link>
    </div>
  );
}

// Directly under the hero: available professionals (left) and latest published jobs (right), two cards per slider.
export function HomeShowcase({
  pros,
  jobs,
  jobLabels,
  jobsTitle,
}: {
  pros: ReadyProfessional[];
  jobs: JobSummary[];
  jobLabels: LatestJobsData;
  jobsTitle: string | null;
}) {
  if (pros.length === 0 && jobs.length === 0) return null;
  return (
    <section className={s.showcase}>
      <div className={`container ${s.grid}`}>
        {pros.length > 0 ? (
          <div className={`${s.column} ${s.columnPros}`}>
            <ColumnHead
              eyebrow="Talent pool"
              title="Ready to Work"
              text="Verified clinicians available now. Profiles stay anonymous until the professional agrees."
              link={{ label: "Request staff", href: "/request-medical-staff" }}
            />
            <CardSlider label="available professionals" count={pros.length}>
              {pros.map((p) => (
                <ProCard key={p.code} pro={p} />
              ))}
            </CardSlider>
          </div>
        ) : null}
        {jobs.length > 0 ? (
          <div className={`${s.column} ${s.columnJobs}`}>
            <ColumnHead
              eyebrow={jobLabels.eyebrow ?? "Immediate vacancies"}
              title={jobsTitle ?? "Latest Opportunities"}
              text="Published roles across the GCC. Apply in minutes; we handle the introduction."
              link={jobLabels.seeMore ?? { label: "See all jobs", href: "/jobs" }}
            />
            <CardSlider label="latest jobs" count={jobs.length}>
              {jobs.map((job) => (
                <JobCard key={job.id} job={job} labels={jobLabels} />
              ))}
            </CardSlider>
          </div>
        ) : null}
      </div>
    </section>
  );
}
