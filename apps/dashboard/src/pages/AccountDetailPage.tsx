import { useEffect, useState, type ReactNode } from "react";
import type { AccountDetail } from "../types";
import { getAccountDetail, approveAccount, rejectAccount, suspendAccount, unsuspendAccount, getFileDownloadUrl, setFacilityPublicListing } from "../api";
import { useRouter } from "../router";
import { HospitalPlanCard } from "../components/HospitalPlanCard";
import { Button, Card, ConfirmDialog, DetailLayout, ErrorState, LoadingState, PageHeader, StatusPill, Timeline, type TimelineItem } from "../components/ui";
import { FileRow, Fields, MetaList, codeText, fileSize } from "../components/ListSearch";
import { formatDate, formatDateTime } from "../lib/format";
import { humanize, statusLabel, type StatusTone } from "../status";

interface AccountDetailPageProps {
  accountId: string;
  onActionComplete?: (message: string) => void;
}

type Dialog = "approve" | "reject" | "suspend" | "unsuspend" | null;
const HISTORY_PREVIEW = 8;

function auditTone(action: string): StatusTone {
  if (/APPROV|UNSUSPEND|ENABLE|ACTIVAT/.test(action)) return "success";
  if (/REJECT|SUSPEND|DISABLE|DELET|REVOK/.test(action)) return "danger";
  if (/SUBMIT|REQUEST/.test(action)) return "warning";
  return "info";
}

function buildTimeline(account: AccountDetail): TimelineItem[] {
  return (account.auditLogs ?? []).map((log) => {
    const m = log.metadata ?? {};
    const status = m.previousStatus && m.newStatus ? `${statusLabel(String(m.previousStatus), "account")} → ${statusLabel(String(m.newStatus), "account")}` : null;
    const reason = m.reason || m.note ? `Reason: ${m.reason || m.note}` : null;
    return {
      id: log.id,
      title: humanize(log.action),
      time: formatDateTime(log.createdAt),
      meta: [log.actor ? `by ${log.actor}` : null, status, reason].filter(Boolean).join(" · "),
      tone: auditTone(log.action),
    };
  });
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="uiMuted">{children}</p>;
}

export function AccountDetailPage({ accountId, onActionComplete }: AccountDetailPageProps) {
  const { navigate, path } = useRouter();

  const [account, setAccount] = useState<AccountDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [listingBusy, setListingBusy] = useState(false);
  const [listingError, setListingError] = useState<string | null>(null);
  const [showAllHistory, setShowAllHistory] = useState(false);

  const fetchDetail = async () => {
    setError(null);
    try {
      setAccount(await getAccountDetail(accountId));
    } catch (err: any) {
      setError(err.message || "Could not load this registration. It may have been removed.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    fetchDetail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId]);

  // Healthcare professionals are reviewed in their own queue; hospitals stay under /accounts
  useEffect(() => {
    if (!account) return;
    if (account.role === "DOCTOR" && path === "/accounts/:id") {
      navigate(`/healthcare-registrations/${account.id}`, { replace: true });
    } else if (account.role === "FACILITY" && path === "/healthcare-registrations/:id") {
      navigate(`/accounts/${account.id}`, { replace: true });
    }
  }, [account, path, navigate]);

  const queuePath = path === "/healthcare-registrations/:id" || account?.role === "DOCTOR" ? "/healthcare-registrations" : "/accounts";
  const backLabel = queuePath === "/healthcare-registrations" ? "Healthcare registrations" : "Hospital registrations";

  if (loading) {
    return <div className="appsPage"><LoadingState text="Loading registration..." /></div>;
  }
  if (error || !account) {
    return (
      <div className="appsPage">
        <PageHeader title="Registration" back={{ label: backLabel, to: queuePath }} />
        <ErrorState message={error || "This registration could not be found."} onRetry={fetchDetail} />
      </div>
    );
  }

  const name = account.displayName || (account.role === "FACILITY" ? account.facility?.name : account.doctorProfile?.fullName) || account.email || "Unnamed account";
  const isPending = account.status === "PENDING_REVIEW";
  const isApproved = account.status === "APPROVED";
  const isRejected = account.status === "REJECTED";
  const isSuspended = account.status === "SUSPENDED";
  const reviewer = account.reviewedBy?.displayName || account.reviewedBy?.email || "Platform admin";

  const openDialog = (d: Dialog) => { setActionError(null); setReason(""); setDialog(d); };

  const runAction = async () => {
    if (!dialog) return;
    const text = reason.trim();
    const needsReason = dialog !== "approve" || isRejected;
    if (needsReason && text.length < 3) {
      setActionError("Please give a reason of at least 3 characters.");
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      let msg = "";
      if (dialog === "approve") {
        await approveAccount(account.id, text || undefined);
        msg = `${name} is approved.`;
      } else if (dialog === "reject") {
        await rejectAccount(account.id, text);
        msg = `${name} was rejected.`;
      } else if (dialog === "suspend") {
        await suspendAccount(account.id, text);
        msg = `${name} is suspended.`;
      } else {
        await unsuspendAccount(account.id, text);
        msg = `${name} is approved again. The user must sign in again${account.role === "FACILITY" ? "; the public directory listing stays off until you turn it on" : ""}.`;
      }
      setDialog(null);
      setNotice(msg);
      onActionComplete?.(msg);
      await fetchDetail();
    } catch (err: any) {
      setActionError(err.message || "The action failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const toggleListing = async (enabled: boolean) => {
    setListingError(null);
    setListingBusy(true);
    try {
      const result = await setFacilityPublicListing(account.id, enabled);
      setNotice(result.message);
      onActionComplete?.(result.message);
      await fetchDetail();
    } catch (err: any) {
      setListingError(err.message || "Could not update the public listing.");
    } finally {
      setListingBusy(false);
    }
  };

  const history = buildTimeline(account);
  const f = account.facility;
  const d = account.doctorProfile;
  const listed = !!f?.publicListing?.isListedPublicly;

  const dialogs: Record<Exclude<Dialog, null>, { title: string; message: ReactNode; confirm: string; danger?: boolean; reasonLabel: string; required: boolean }> = {
    approve: {
      title: isRejected ? "Approve this rejected registration?" : "Approve this registration?",
      message: <>The account becomes approved and <strong>{name}</strong> gets access to the platform. Your decision is saved in the history.</>,
      confirm: isRejected ? "Approve again" : "Approve",
      reasonLabel: isRejected ? "Reason for approving again" : "Note",
      required: isRejected,
    },
    reject: {
      title: "Reject this registration?",
      message: <>The account is declined and any open sessions are signed out. The reason is saved and shown to the applicant.</>,
      confirm: "Reject",
      danger: true,
      reasonLabel: "Reason for rejection",
      required: true,
    },
    suspend: {
      title: "Suspend this account?",
      message: <><strong>{name}</strong> will be signed out everywhere and blocked from signing in.{account.role === "FACILITY" ? " If the hospital is listed publicly it is removed from the Hospitals directory." : ""} Applications, hire requests, chats and history are kept.</>,
      confirm: "Suspend account",
      danger: true,
      reasonLabel: "Reason for suspension",
      required: true,
    },
    unsuspend: {
      title: "Lift the suspension?",
      message: <><strong>{name}</strong> will be approved again and can sign in with a new session.{account.role === "FACILITY" ? " The hospital stays out of the public Hospitals directory until you turn the listing on again." : ""} The suspension stays in the history.</>,
      confirm: "Unsuspend account",
      reasonLabel: "Reason for lifting the suspension",
      required: true,
    },
  };

  const actionsCard = (
    <Card title="Actions">
      <div className="p4aSideActions">
        {isPending && (
          <>
            <p className="appActionText">Check the details and documents, then approve or reject this registration.</p>
            <Button variant="primary" onClick={() => openDialog("approve")}>Approve</Button>
            <Button variant="danger" onClick={() => openDialog("reject")}>Reject</Button>
          </>
        )}
        {isRejected && (
          <>
            <p className="appActionText">Rejected by {reviewer} on {formatDate(account.reviewedAt)}.</p>
            <Button variant="primary" onClick={() => openDialog("approve")}>Review again and approve</Button>
          </>
        )}
        {isApproved && (
          <>
            <p className="appActionText">Approved by {reviewer} on {formatDate(account.reviewedAt)}.</p>
            <Button variant="danger" onClick={() => openDialog("suspend")}>Suspend account</Button>
          </>
        )}
        {isSuspended && (
          <>
            <p className="appActionText">Suspended by {reviewer} on {formatDate(account.reviewedAt)}. Sign-in is blocked until the suspension is lifted.</p>
            <Button variant="primary" onClick={() => openDialog("unsuspend")}>Unsuspend account</Button>
          </>
        )}
        {account.status === "DEACTIVATED" && <p className="appActionText">Closed through an account deletion request. Records are kept; this is final.</p>}
        {account.status === "DRAFT" && <p className="appActionText">The applicant has not submitted this registration yet.</p>}

        {f && (
          <div className="appPlacement">
            <span className="appLabel">Public Hospitals directory</span>
            <span className="appHint">{listed ? "Listed in the public directory." : "Not listed in the public directory."}</span>
            {listingError && <div className="appInlineError" role="alert">{listingError}</div>}
            {listed ? (
              <Button onClick={() => toggleListing(false)} loading={listingBusy}>{listingBusy ? "Updating..." : "Remove from directory"}</Button>
            ) : (
              <Button onClick={() => toggleListing(true)} loading={listingBusy} disabled={!isApproved} title={!isApproved ? "Approve the hospital before listing it." : undefined}>
                {listingBusy ? "Updating..." : "List in public directory"}
              </Button>
            )}
            {!isApproved && !listed && <span className="appHint">Available after the hospital is approved.</span>}
          </div>
        )}
      </div>
    </Card>
  );

  const side = (
    <>
      {actionsCard}
      <Card title="Account">
        <MetaList rows={[
          ["Status", <StatusPill value={account.status} kind="account" />],
          ["Email", account.email],
          ["Mobile", account.mobileE164],
          ["Registered", formatDate(account.createdAt)],
          account.submittedForReviewAt ? ["Submitted", formatDate(account.submittedForReviewAt)] : null,
          account.reviewedAt ? ["Reviewed", `${formatDate(account.reviewedAt)} by ${reviewer}`] : null,
        ]} />
        {account.reviewNote && (
          <div className="appBlock">
            <h3 className="appSubheading">Decision note</h3>
            <p className="appNote">{account.reviewNote}</p>
          </div>
        )}
      </Card>
      <Card title="History">
        <Timeline items={showAllHistory ? history : history.slice(0, HISTORY_PREVIEW)} empty="No events recorded yet." />
        {history.length > HISTORY_PREVIEW && (
          <button type="button" className="appsLinkButton p4aMore" onClick={() => setShowAllHistory((v) => !v)}>
            {showAllHistory ? "Show fewer" : `Show all ${history.length} events`}
          </button>
        )}
      </Card>
    </>
  );

  const facilityMain = f && (
    <>
      <Card title="Hospital details">
        <Fields rows={[
          ["Name", f.name],
          ["Type", codeText(f.type)],
          ["Beds / staff", f.employeeCount ? String(f.employeeCount) : null],
          ["City", [f.city, f.country].filter(Boolean).join(", ")],
          ["Address", f.address, "wide"],
          f.locationUrl ? ["Website / map", <a className="appLink" href={f.locationUrl} target="_blank" rel="noreferrer noopener">{f.locationUrl}</a>, "wide"] : null,
          f.description ? ["About", <span className="appNote">{f.description}</span>, "wide"] : null,
        ]} />
      </Card>
      <Card title="Emails and contact person">
        <Fields rows={[
          ["Hospital email (official)", f.hospitalEmail || "Not provided"],
          ["Login email (recruitment officer)", account.email],
          ["Officer", f.officerName],
          ["Officer phone", f.officerPhone ? (f.officerPhone.startsWith("+") ? f.officerPhone : `${f.officerPhoneCountryCode || ""} ${f.officerPhone}`.trim()) : null],
        ]} />
      </Card>
      <HospitalPlanCard account={account} onChanged={fetchDetail} onNotify={onActionComplete} />
      <Card title="Public Hospitals directory" actions={<StatusPill label={listed ? "Listed" : "Not listed"} tone={listed ? "success" : "neutral"} />}>
        <Fields rows={[
          ["Listing", listed ? "Visible in the public Hospitals directory" : "Hidden from the public Hospitals directory"],
          ["Last turned on", f.publicListing?.enabledAt ? `${formatDateTime(f.publicListing.enabledAt)}${f.publicListing.enabledBy ? ` by ${f.publicListing.enabledBy.name}` : ""}` : "Never"],
        ]} />
        <p className="appHint" style={{ marginTop: 12 }}>Only approved hospitals can be listed. Job listings stay anonymous either way: the directory never links a hospital to its jobs or recruitment contact.</p>
      </Card>
      <Card title="Message from the hospital">
        {f.inquiryMessage ? (
          <>
            <p className="appNote">{f.inquiryMessage}</p>
            <p className="appHint" style={{ marginTop: 8 }}>Sent by {f.officerName || "the recruitment officer"} during registration.</p>
          </>
        ) : <Empty>No message was added during registration.</Empty>}
      </Card>
      <Card title="Logo">
        {f.logo ? (
          <div className="appFiles"><FileRow href={getFileDownloadUrl(f.logo.id)} name={f.logo.name} meta={fileSize(f.logo.sizeBytes)} /></div>
        ) : <Empty>No logo was attached.</Empty>}
      </Card>
    </>
  );

  const doctorMain = account.role === "DOCTOR" && (
    <>
      <Card title="Professional profile">
        <Fields rows={[
          ["Full name", d?.fullName || account.displayName],
          ["Healthcare type", d?.healthcareType?.name || "Not set"],
          ["Job title", d?.jobTitle],
          ["Specialty", d?.specialty],
          ["Other specialties", d?.additionalSpecialties?.length ? d.additionalSpecialties.join(", ") : null],
          ["Experience", d?.yearsOfExperience != null ? `${d.yearsOfExperience} years` : null],
          ["Current position", d?.currentPosition],
          ["DataFlow", d?.dataflowStatus ? <StatusPill value={d.dataflowStatus} kind="dataflow" /> : null],
          ["Preferred countries", d?.preferredCountries?.length ? d.preferredCountries.join(", ") : null],
          ["Country of residence", d?.residenceCountry],
          ["Nationality", d?.nationality],
          ["Gender", codeText(d?.gender)],
          ["Date of birth", d?.dateOfBirth],
          d?.about ? ["About", <span className="appNote">{d.about}</span>, "wide"] : null,
        ]} />
      </Card>
      <Card title="Private documents" subtitle="Opening a document is recorded in this account's history. Only the owner and platform admins can open these files.">
        <div className="appFiles">
          {d?.cv ? <FileRow href={getFileDownloadUrl(d.cv.id)} name={`CV: ${d.cv.name}`} meta={fileSize(d.cv.sizeBytes)} /> : <Empty>No CV on file.</Empty>}
          {d?.photo && <FileRow href={getFileDownloadUrl(d.photo.id)} name={`Photo: ${d.photo.name}`} />}
        </div>
        {(["CERTIFICATE", "DATAFLOW"] as const).map((kind) => {
          const docs = (d?.documents ?? []).filter((doc) => doc.type === kind);
          return (
            <div key={kind} className="appBlock">
              <h3 className="appSubheading">{kind === "CERTIFICATE" ? "Certificates" : "DataFlow documents"} ({docs.length})</h3>
              {docs.length === 0 ? (
                <Empty>{kind === "CERTIFICATE" ? "No certificates were uploaded." : "No DataFlow documents were uploaded."}</Empty>
              ) : (
                <div className="appFiles">
                  {docs.map((doc) => (
                    <FileRow
                      key={doc.id}
                      href={getFileDownloadUrl(doc.file.id)}
                      name={doc.title}
                      meta={[doc.issuer, doc.issueDate ? `Issued ${formatDate(doc.issueDate)}` : null, doc.expiryDate ? `Expires ${formatDate(doc.expiryDate)}` : null, fileSize(doc.file.sizeBytes)].filter(Boolean).join(" · ")}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </Card>
      <Card title="Licenses">
        {d?.licenses?.length ? (
          <div className="p4aDiffWrap">
            <table className="p4aDiff">
              <thead><tr><th>License</th><th>Registration no.</th><th>Issued by</th><th>Expires</th></tr></thead>
              <tbody>
                {d.licenses.map((lic) => (
                  <tr key={lic.id}><td>{codeText(lic.licenseType)}</td><td>{lic.registrationNumber}</td><td>{lic.issuingAuthority}</td><td>{formatDate(lic.expiryDate)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No licenses entered.</Empty>}
      </Card>
      <Card title="Education">
        {d?.educations?.length ? (
          <Timeline items={d.educations.map((edu) => ({ id: edu.id, title: edu.degree, time: String(edu.graduationYear ?? ""), meta: [edu.institution, edu.isPrimary ? "Main qualification" : null].filter(Boolean).join(" · "), tone: "info" as const }))} />
        ) : <Empty>No education recorded.</Empty>}
      </Card>
      <Card title="Experience">
        {d?.experiences?.length ? (
          <Timeline items={d.experiences.map((exp) => ({ id: exp.id, title: `${exp.position} · ${exp.organization}`, time: `${formatDate(exp.startDate)} – ${exp.endDate ? formatDate(exp.endDate) : "Present"}`, meta: exp.responsibilities || undefined, tone: "info" as const }))} />
        ) : <Empty>No experience entered.</Empty>}
      </Card>
      <Card title="Languages">
        {d?.languages?.length ? (
          <Fields rows={d.languages.map((l) => [l.language, codeText(l.proficiency)] as [string, string])} />
        ) : <Empty>No languages entered.</Empty>}
      </Card>
    </>
  );

  const cfg = dialog ? dialogs[dialog] : null;

  return (
    <div className="appsPage">
      <PageHeader
        back={{ label: backLabel, to: queuePath }}
        title={name}
        meta={<StatusPill value={account.status} kind="account" />}
        subtitle={`${account.role === "DOCTOR" ? d?.healthcareType?.name ?? "Healthcare professional" : codeText(f?.type) || "Hospital / clinic"} · registered ${formatDate(account.createdAt)}`}
      />

      {notice && (
        <div className="appsNotice" role="status">
          <span>{notice}</span>
          <button type="button" className="appsLinkButton" onClick={() => setNotice(null)}>Dismiss</button>
        </div>
      )}

      <DetailLayout main={<>{facilityMain}{doctorMain}</>} side={side} />

      {cfg && (
        <ConfirmDialog
          title={cfg.title}
          message={cfg.message}
          confirmLabel={cfg.confirm}
          danger={cfg.danger}
          busy={busy}
          error={actionError}
          reasonLabel={cfg.reasonLabel}
          reasonRequired={cfg.required}
          reason={reason}
          onReason={setReason}
          onConfirm={runAction}
          onCancel={() => setDialog(null)}
        />
      )}
    </div>
  );
}
