import { useEffect, useState } from "react";
import type { FacilityChangeDetail } from "../types";
import { getFacilityChangeRequestDetail, approveFacilityChangeRequest, rejectFacilityChangeRequest } from "../api";
import { useRouter } from "../router";
import { ErrorState, LoadingState, PageHeader, StatusPill } from "../components/ui";
import { ChangeRequestPage, DiffTable } from "../components/ChangeRequestView";
import { formatDateTime } from "../lib/format";

interface Props {
  requestId: string;
  onActionComplete: (msg: string) => void;
}

export function FacilityChangeDetailPage({ requestId, onActionComplete }: Props) {
  const { navigate } = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<FacilityChangeDetail | null>(null);

  const fetchDetail = async () => {
    setLoading(true);
    setError(null);
    try {
      setDetail(await getFacilityChangeRequestDetail(requestId));
    } catch (err: any) {
      setError(err.message || "Could not load this change request.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDetail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestId]);

  if (loading) return <div className="appsPage"><LoadingState text="Loading change request..." /></div>;
  if (error || !detail) {
    return (
      <div className="appsPage">
        <PageHeader title="Hospital profile change" back={{ label: "Hospital profile changes", to: "/facility-changes" }} />
        <ErrorState message={error || "Change request not found."} onRetry={fetchDetail} />
      </div>
    );
  }

  const { facility, comparisons } = detail;
  const changed = comparisons.filter((c) => c.hasChanged).length;

  return (
    <ChangeRequestPage
      backLabel="Hospital profile changes"
      backTo="/facility-changes"
      title={facility.name}
      subtitle={`${changed} of ${comparisons.length} fields changed · sent ${formatDateTime(detail.createdAt)}`}
      status={detail.status}
      createdAt={detail.createdAt}
      reviewedAt={detail.reviewedAt}
      reviewerName={detail.reviewer?.name}
      rejectionReason={detail.rejectionReason}
      details={[
        ["Hospital", facility.name],
        ["Officer", facility.currentOfficerName],
        ["Officer email", facility.officerEmail],
        ["Account", <StatusPill value={facility.accountStatus} kind="account" />],
        ["Sent", formatDateTime(detail.createdAt)],
      ]}
      approveText={<>The proposed changes for <strong>{facility.name}</strong> will be applied to the live hospital profile. This is saved in the history.</>}
      onApprove={async () => {
        await approveFacilityChangeRequest(requestId);
        onActionComplete("Hospital profile changes approved and made live.");
        navigate("/facility-changes");
      }}
      onReject={async (reason) => {
        await rejectFacilityChangeRequest(requestId, reason);
        onActionComplete("Hospital profile changes rejected. The live profile did not change.");
        navigate("/facility-changes");
      }}
    >
      <DiffTable comparisons={comparisons} />
    </ChangeRequestPage>
  );
}
