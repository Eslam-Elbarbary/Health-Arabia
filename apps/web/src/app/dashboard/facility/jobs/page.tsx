"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Add } from "iconsax-react";
import { useFacility } from "@/components/facility/FacilityData";
import { Empty, JobStatus, Skeleton, Tabs, fmtDate } from "@/components/facility/ui";
import s from "@/components/facility/facility.module.css";

const TABS = [
  { key: "all", label: "All", match: () => true },
  { key: "live", label: "Live", match: (st: string) => st === "PUBLISHED" },
  { key: "review", label: "In review", match: (st: string) => st === "PENDING_REVIEW" || st === "DRAFT" },
  { key: "changes", label: "Needs changes", match: (st: string) => st === "CHANGES_REQUESTED" || st === "REJECTED" },
  { key: "closed", label: "Closed", match: (st: string) => st === "CLOSED" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export default function FacilityJobsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { loading, jobs } = useFacility();
  const initial = (TABS.find((t) => t.key === params.get("tab"))?.key ?? "all") as TabKey;
  const [tab, setTab] = useState<TabKey>(initial);
  const [q, setQ] = useState("");

  const rows = useMemo(() => {
    const match = TABS.find((t) => t.key === tab)!.match;
    const needle = q.trim().toLowerCase();
    return jobs.filter(
      (j) => match(j.status) && (!needle || `${j.title} ${j.referenceNumber} ${j.specialty}`.toLowerCase().includes(needle))
    );
  }, [jobs, tab, q]);

  return (
    <>
      <div className={s.pageHead}>
        <div>
          <h2 className={s.pageTitle}>Jobs</h2>
          <p className={s.pageSub}>Every job you posted. Open a job to see its candidates.</p>
        </div>
        <Link href="/dashboard/facility/jobs/new" className={s.btnPrimary}>
          <Add size={18} color="currentColor" />
          Post a job
        </Link>
      </div>

      <section className={s.card}>
        <div className={s.toolbar}>
          <Tabs
            tabs={TABS.map((t) => ({ key: t.key, label: t.label, count: jobs.filter((j) => t.match(j.status)).length }))}
            value={tab}
            onChange={setTab}
          />
          <input
            className={s.search}
            type="search"
            placeholder="Search jobs"
            aria-label="Search jobs"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>

        {loading ? (
          <div className={s.cardPad}>
            <Skeleton rows={2} />
          </div>
        ) : rows.length === 0 ? (
          <Empty
            title={jobs.length === 0 ? "No jobs yet" : "No jobs here"}
            text={jobs.length === 0 ? "Post your first job. Our team reviews it and sends you matching candidates." : "Try another tab or search."}
            action={
              jobs.length === 0 ? (
                <Link href="/dashboard/facility/jobs/new" className={s.btnPrimary}>
                  Post a job
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className={s.tableWrap}>
            <table className={s.table} data-testid="jobs-table">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Status</th>
                  <th>Candidates</th>
                  <th>Location</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((j) => (
                  <tr key={j.id} className={s.rowLink} onClick={() => router.push(`/dashboard/facility/jobs/${j.id}`)}>
                    <td>
                      <Link href={`/dashboard/facility/jobs/${j.id}`} className={s.cellMain} onClick={(e) => e.stopPropagation()}>
                        {j.title}
                      </Link>
                      <div className={s.cellSub}>
                        {j.referenceNumber} · {j.specialty}
                      </div>
                    </td>
                    <td>
                      <JobStatus status={j.status} />
                    </td>
                    <td className={s.num}>{j.applicantsCount}</td>
                    <td>{j.location}</td>
                    <td>{fmtDate(j.publishedAt ?? j.submittedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
