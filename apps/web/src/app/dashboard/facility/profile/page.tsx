"use client";

import FacilityProfileView from "@/components/facility/FacilityProfileView";
import s from "@/components/facility/facility.module.css";

export default function FacilityProfileRoute() {
  return (
    <div className={s.embedded}>
      <FacilityProfileView />
    </div>
  );
}
