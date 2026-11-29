"use client";

import RequestMedicalStaffPage from "@/app/request-medical-staff/page";
import s from "@/components/facility/facility.module.css";

export default function FacilityNewJobRoute() {
  return (
    <div className={s.embedded}>
      <RequestMedicalStaffPage />
    </div>
  );
}
