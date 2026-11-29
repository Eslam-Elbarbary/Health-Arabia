"use client";

import { FacilityPlanPanel } from "@/components/plans/FacilityPlanPanel";
import s from "@/components/facility/facility.module.css";

export default function FacilityPlanPage() {
  return (
    <>
      <div className={s.pageHead}>
        <div>
          <h2 className={s.pageTitle}>Plan</h2>
          <p className={s.pageSub}>Your current plan, what you used, and how to upgrade.</p>
        </div>
      </div>
      <FacilityPlanPanel />
    </>
  );
}
