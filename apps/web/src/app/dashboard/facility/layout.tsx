import { FacilityShell } from "@/components/facility/FacilityShell";

export default function FacilityDashboardLayout({ children }: { children: React.ReactNode }) {
  return <FacilityShell>{children}</FacilityShell>;
}
