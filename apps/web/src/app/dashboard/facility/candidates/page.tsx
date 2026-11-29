"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useFacility, type RecruitmentStage } from "@/components/facility/FacilityData";
import { CandidateWorkspace, STAGES } from "@/components/facility/CandidatesTable";
import { Skeleton } from "@/components/facility/ui";
import s from "@/components/facility/facility.module.css";

// Old links (?tab=new|selected|hired) map onto the four stages.
const LEGACY_TAB: Record<string, RecruitmentStage> = { new: "MATCHING", selected: "DISCUSSION", hired: "COMPLETED" };

export default function FacilityCandidatesPage() {
  const params = useSearchParams();
  const { loading, candidates, canManage } = useFacility();
  const [job, setJob] = useState(params.get("job") ?? "");
  const raw = (params.get("stage") ?? params.get("tab") ?? "").toLowerCase();
  const initialStage = STAGES.find((st) => st.key.toLowerCase() === raw)?.key ?? LEGACY_TAB[raw];

  const jobOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of candidates) m.set(c.jobId, c.jobTitle);
    return [...m];
  }, [candidates]);

  const rows = candidates.filter((c) => !job || c.jobId === job);

  return (
    <>
      <div className={s.pageHead}>
        <div>
          <h2 className={s.pageTitle}>Candidates</h2>
          <p className={s.pageSub}>Doctors our team sent you. Profiles stay anonymous until Health Arabia shares them with you.</p>
        </div>
        <select className={s.select} aria-label="Filter by job" value={job} onChange={(e) => setJob(e.target.value)}>
          <option value="">All jobs</option>
          {jobOptions.map(([id, title]) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </select>
      </div>

      <section className={s.card}>
        {loading ? (
          <div className={s.cardPad}>
            <Skeleton rows={2} />
          </div>
        ) : (
          <CandidateWorkspace
            key={job || "all"}
            rows={rows}
            initialStage={initialStage}
            emptyText={
              !canManage
                ? "Candidates appear here once your account is approved."
                : "When your jobs are live, our team reviews doctors and sends you the best matches here."
            }
          />
        )}
      </section>
    </>
  );
}
