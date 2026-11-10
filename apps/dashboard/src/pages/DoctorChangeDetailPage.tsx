import { tr } from "../i18n";
import { useEffect, useState } from "react";
import type { DoctorChangeDetail } from "../types";
import { getDoctorChangeRequestDetail, approveDoctorChangeRequest, rejectDoctorChangeRequest } from "../api";
import { useRouter } from "../router";
import { ErrorState, LoadingState, PageHeader, StatusPill } from "../components/ui";
import { ChangeRequestPage, DiffTable, ListDiff } from "../components/ChangeRequestView";
import { codeText } from "../components/ListSearch";
import { formatDate, formatDateTime } from "../lib/format";

interface Props {
  requestId: string;
  onActionComplete: (msg: string) => void;
}

const year = (d?: string | null) => (d ? String(new Date(d).getFullYear()) : "");

export function DoctorChangeDetailPage({ requestId, onActionComplete }: Props) {
  const { navigate } = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<DoctorChangeDetail | null>(null);

  const fetchDetail = async () => {
    setLoading(true);
    setError(null);
    try {
      setDetail(await getDoctorChangeRequestDetail(requestId));
    } catch (err: any) {
      setError(err.message || tr("Could not load this change request."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDetail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestId]);

  if (loading) return <div className="appsPage"><LoadingState text={tr("Loading change request...")} /></div>;
  if (error || !detail) {
    return (
      <div className="appsPage">
        <PageHeader title={tr("Doctor profile change")} back={{ label: tr("Doctor profile changes"), to: "/doctor-changes" }} />
        <ErrorState message={error || tr("Change request not found.")} onRetry={fetchDetail} />
      </div>
    );
  }

  const { doctor, comparisons, listComparisons: lists } = detail;
  const changed = comparisons.filter((c) => c.hasChanged).length + Object.values(lists).filter((l) => l.hasChanged).length;

  return (
    <ChangeRequestPage
      backLabel="Doctor profile changes"
      backTo="/doctor-changes"
      title={doctor.fullName}
      subtitle={`${doctor.jobTitle || "Healthcare professional"} · ${changed} ${changed === 1 ? "section" : "sections"} changed · sent ${formatDateTime(detail.createdAt)}`}
      status={detail.status}
      createdAt={detail.createdAt}
      reviewedAt={detail.reviewedAt}
      reviewerName={detail.reviewer?.name}
      rejectionReason={detail.rejectionReason}
      details={[
        [tr("Doctor"), doctor.fullName],
        [tr("Email"), doctor.email],
        [tr("Mobile"), doctor.mobileE164],
        [tr("Account"), <StatusPill value={doctor.accountStatus} kind="account" />],
        [tr("Sent"), formatDateTime(detail.createdAt)],
      ]}
      approveText={<>{tr("All proposed details, qualifications, licenses, experience, languages and files for")} <strong>{doctor.fullName}</strong> {tr("will be applied to the live profile. This is saved in the history.")}</>}
      onApprove={async () => {
        await approveDoctorChangeRequest(requestId);
        onActionComplete(tr("Doctor profile changes approved and made live."));
        navigate("/doctor-changes");
      }}
      onReject={async (reason) => {
        await rejectDoctorChangeRequest(requestId, reason);
        onActionComplete(tr("Doctor profile changes rejected. The live profile did not change."));
        navigate("/doctor-changes");
      }}
    >
      <DiffTable comparisons={comparisons} />
      <ListDiff title={tr("Preferred countries")} diff={lists.preferredCountries} render={(c) => c} />
      <ListDiff title={tr("Additional specialties")} diff={lists.additionalSpecialties} render={(s) => s} />
      <ListDiff
        title={tr("Education")}
        diff={lists.educations}
        render={(e: any) => <><strong>{e.degree}</strong><span className="uiCellSecondary">{[e.institution, e.graduationYear ? tr("Graduated {year}", { year: e.graduationYear }) : null, e.isPrimary ? "Main qualification" : null].filter(Boolean).join(" · ")}</span></>}
      />
      <ListDiff
        title={tr("Licenses")}
        diff={lists.licenses}
        render={(l: any) => <><strong>{codeText(l.licenseType)}</strong><span className="uiCellSecondary">{[tr("No. {n}", { n: l.registrationNumber }), l.issuingAuthority, l.expiryDate ? tr("Expires {date}", { date: formatDate(l.expiryDate) }) : null].filter(Boolean).join(" · ")}</span></>}
      />
      <ListDiff
        title={tr("Experience")}
        diff={lists.experiences}
        render={(x: any) => <><strong>{x.position}</strong><span className="uiCellSecondary">{x.organization} · {year(x.startDate) || "—"} – {year(x.endDate) || tr("Present")}</span>{x.responsibilities && <span className="uiCellSecondary">{x.responsibilities}</span>}</>}
      />
      <ListDiff title={tr("Languages")} diff={lists.languages} render={(l: any) => `${l.language} (${codeText(l.proficiency)})`} />
    </ChangeRequestPage>
  );
}
