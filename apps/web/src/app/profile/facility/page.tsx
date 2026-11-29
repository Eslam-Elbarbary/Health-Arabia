import { redirect } from "next/navigation";

// Moved into the hospital dashboard.
export default function OldFacilityProfileRoute() {
  redirect("/dashboard/facility/profile");
}
