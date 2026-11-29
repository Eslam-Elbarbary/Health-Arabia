"use client";

import Link from "next/link";
import { Add, Briefcase, People, Profile2User, TickCircle, Edit2, Warning2, ArrowRight2 } from "iconsax-react";
import { useFacility } from "@/components/facility/FacilityData";
import { Empty, JobStatus, Skeleton, fmtDate } from "@/components/facility/ui";
import s from "@/components/facility/facility.module.css";

export default function FacilityOverviewPage() {
  const { loading, jobs, candidates, canManage } = useFacility();

  if (loading) return <Skeleton rows={3} />;

  const live = jobs.filter((j) => j.status === "PUBLISHED");
  const fresh = candidates.filter((c) => c.stage === "MATCHING" && c.availableActions.includes("MARK_INTERESTED"));
  const inProgress = candidates.filter((c) => c.stage === "DISCUSSION" || c.stage === "OFFER");
  const hired = candidates.filter((c) => c.outcome === "HIRED");

  // Things only the hospital can move forward.
  const actions: Array<{ key: string; href: string; icon: React.ReactNode; warn?: boolean; title: string; meta: string }> = [];
  const freshByJob = new Map<string, { title: string; n: number }>();
  for (const c of fresh) freshByJob.set(c.jobId, { title: c.jobTitle, n: (freshByJob.get(c.jobId)?.n ?? 0) + 1 });
  for (const [jobId, g] of freshByJob)
    actions.push({
      key: `new-${jobId}`,
      href: `/dashboard/facility/candidates?job=${jobId}&tab=new`,
      icon: <People size={20} color="currentColor" />,
      title: `${g.n} new candidate${g.n === 1 ? "" : "s"} to review`,
      meta: g.title,
    });
  for (const c of inProgress.filter((x) => x.isIdentityReleased))
    actions.push({
      key: `rev-${c.candidateId}`,
      href: `/dashboard/facility/candidates?job=${c.jobId}&tab=selected`,
      icon: <Profile2User size={20} color="currentColor" />,
      title: `Doctor ${c.candidateCode} agreed: full profile is ready`,
      meta: c.jobTitle,
    });
  for (const j of jobs.filter((x) => x.status === "CHANGES_REQUESTED"))
    actions.push({
      key: `chg-${j.id}`,
      href: `/dashboard/facility/jobs/${j.id}`,
      icon: <Edit2 size={20} color="currentColor" />,
      warn: true,
      title: "Job needs changes before it goes live",
      meta: j.reviewNote ? `${j.title}: ${j.reviewNote}` : j.title,
    });

  const stats = [
    { label: "Live jobs", value: live.length, href: "/dashboard/facility/jobs?tab=live", icon: Briefcase },
    { label: "New candidates", value: fresh.length, href: "/dashboard/facility/candidates?stage=matching", icon: People },
    { label: "Hiring in progress", value: inProgress.length, href: "/dashboard/facility/candidates?stage=discussion", icon: Profile2User },
    { label: "Hired", value: hired.length, href: "/dashboard/facility/candidates?stage=completed", icon: TickCircle },
  ];

  const recentJobs = jobs.slice(0, 5);

  return (
    <>
      <div className={s.pageHead}>
        <div>
          <h2 className={s.pageTitle}>Overview</h2>
          <p className={s.pageSub}>Your jobs and candidates at a glance.</p>
        </div>
        <Link href="/dashboard/facility/jobs/new" className={s.btnPrimary}>
          <Add size={18} color="currentColor" />
          Post a job
        </Link>
      </div>

      <div className={s.stats}>
        {stats.map(({ label, value, href, icon: Icon }) => (
          <Link key={label} href={href} className={s.stat} data-testid="stat">
            <span className={s.statLabel}>
              <Icon size={18} color="currentColor" />
              {label}
            </span>
            <span className={`${s.statValue} ${s.num}`}>{value}</span>
          </Link>
        ))}
      </div>

      <div className={s.twoCol}>
        <section className={s.card}>
          <div className={s.cardHead}>
            <h3 className={s.cardTitle}>Needs your action</h3>
          </div>
          {actions.length === 0 ? (
            <Empty
              title="You're all caught up"
              text={
                canManage
                  ? "New candidates and updates that need you will show up here."
                  : "Once your account is approved, candidates our team sends you will show up here."
              }
            />
          ) : (
            <ul className={s.actionList} data-testid="action-list">
              {actions.map((a) => (
                <li key={a.key}>
                  <Link href={a.href} className={s.actionItem}>
                    <span className={`${s.actionIcon} ${a.warn ? s.actionIconWarn : ""}`}>{a.warn ? <Warning2 size={20} color="currentColor" /> : a.icon}</span>
                    <span className={s.actionText}>
                      <div className={s.actionTitle}>{a.title}</div>
                      <div className={s.actionMeta}>{a.meta}</div>
                    </span>
                    <ArrowRight2 size={18} color="currentColor" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={s.card}>
          <div className={s.cardHead}>
            <h3 className={s.cardTitle}>Recent jobs</h3>
            <Link href="/dashboard/facility/jobs" className={s.cardLink}>
              All jobs
            </Link>
          </div>
          {recentJobs.length === 0 ? (
            <Empty
              title="No jobs yet"
              text="Post your first job. Our team reviews it and sends you matching candidates."
              action={
                <Link href="/dashboard/facility/jobs/new" className={s.btnPrimary}>
                  Post a job
                </Link>
              }
            />
          ) : (
            <ul className={s.actionList}>
              {recentJobs.map((j) => (
                <li key={j.id}>
                  <Link href={`/dashboard/facility/jobs/${j.id}`} className={s.actionItem}>
                    <span className={s.actionText}>
                      <div className={s.actionTitle}>{j.title}</div>
                      <div className={s.actionMeta}>
                        {j.applicantsCount} candidate{j.applicantsCount === 1 ? "" : "s"} · {fmtDate(j.publishedAt ?? j.submittedAt)}
                      </div>
                    </span>
                    <JobStatus status={j.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
