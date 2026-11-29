import { tr } from "../i18n";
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
    const reason = m.reason || m.note ? tr("Reason: {reason}", { reason: m.reason || m.note }) : null;
    return {
      id: log.id,
      title: humanize(log.action),
      time: formatDateTime(log.createdAt),
      meta: [log.actor ? tr("by {name}", { name: log.actor }) : null, status, reason].filter(Boolean).join(" · "),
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
      setError(err.message || tr("Could not load this registration. It may have been removed."));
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
  const backLabel = queuePath === "/healthcare-registrations" ? tr("Healthcare registrations") : tr("Facility registrations");

  if (loading) {
    return <div className="appsPage"><LoadingState text={tr("Loading registration...")} /></div>;
  }
  if (error || !account) {
    return (
      <div className="appsPage">
        <PageHeader title={tr("Registration")} back={{ label: backLabel, to: queuePath }} />
        <ErrorState message={error || tr("This registration could not be found.")} onRetry={fetchDetail} />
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
      setActionError(tr("Please give a reason of at least 3 characters."));
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      let msg = "";
      if (dialog === "approve") {
        await approveAccount(account.id, text || undefined);
        msg = tr("{name} is approved.", { name });
      } else if (dialog === "reject") {
        await rejectAccount(account.id, text);
        msg = tr("{name} was rejected.", { name });
      } else if (dialog === "suspend") {
        await suspendAccount(account.id, text);
        msg = tr("{name} is suspended.", { name });
      } else {
        await unsuspendAccount(account.id, text);
        msg = `${name} is approved again. The user must sign in again${account.role === "FACILITY" ? "; the public directory listing stays off until you turn it on" : ""}.`;
      }
      setDialog(null);
      setNotice(msg);
      onActionComplete?.(msg);
      await fetchDetail();
    } catch (err: any) {
      setActionError(err.message || tr("The action failed. Please try again."));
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
      setListingError(err.message || tr("Could not update the public listing."));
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
      title: isRejected ? tr("Approve this rejected registration?") : tr("Approve this registration?"),
      message: <>{tr("The account becomes approved and")} <strong>{name}</strong> {tr("gets access to the platform. Your decision is saved in the history.")}</>,
      confirm: isRejected ? tr("Approve again") : tr("Approve"),
      reasonLabel: isRejected ? tr("Reason for approving again") : tr("Note"),
      required: isRejected,
    },
    reject: {
      title: tr("Reject this registration?"),
      message: <>{tr("The account is declined and any open sessions are signed out. The reason is saved and shown to the applicant.")}</>,
      confirm: tr("Reject"),
      danger: true,
      reasonLabel: tr("Reason for rejection"),
      required: true,
    },
    suspend: {
      title: tr("Suspend this account?"),
      message: <><strong>{name}</strong> {tr("will be signed out everywhere and blocked from signing in.")}{account.role === "FACILITY" ? tr(" If the facility is shown on the website it is hidden.") : ""} {tr("Applications, hire requests, chats and history are kept.")}</>,
      confirm: tr("Suspend account"),
      danger: true,
      reasonLabel: tr("Reason for suspension"),
      required: true,
    },
    unsuspend: {
      title: tr("Lift the suspension?"),
      message: <><strong>{name}</strong> {tr("will be approved again and can sign in with a new session.")}{account.role === "FACILITY" ? tr(" The facility stays hidden from the website until you show it again.") : ""} {tr("The suspension stays in the history.")}</>,
      confirm: tr("Unsuspend account"),
      reasonLabel: tr("Reason for lifting the suspension"),
      required: true,
    },
  };

  const actionsCard = (
    <Card title={tr("Actions")}>
      <div className="p4aSideActions">
        {isPending && (
          <>
            <p className="appActionText">{tr("Check the details and documents, then approve or reject this registration.")}</p>
            <Button variant="primary" onClick={() => openDialog("approve")}>{tr("Approve")}</Button>
            <Button variant="danger" onClick={() => openDialog("reject")}>{tr("Reject")}</Button>
          </>
        )}
        {isRejected && (
          <>
            <p className="appActionText">{tr("Rejected by")} {reviewer} on {formatDate(account.reviewedAt)}.</p>
            <Button variant="primary" onClick={() => openDialog("approve")}>{tr("Review again and approve")}</Button>
          </>
        )}
        {isApproved && (
          <>
            <p className="appActionText">{tr("Approved by")} {reviewer} on {formatDate(account.reviewedAt)}.</p>
            <Button variant="danger" onClick={() => openDialog("suspend")}>{tr("Suspend account")}</Button>
          </>
        )}
        {isSuspended && (
          <>
            <p className="appActionText">{tr("Suspended by")} {reviewer} on {formatDate(account.reviewedAt)}{tr(". Sign-in is blocked until the suspension is lifted.")}</p>
            <Button variant="primary" onClick={() => openDialog("unsuspend")}>{tr("Unsuspend account")}</Button>
          </>
        )}
        {account.status === "DEACTIVATED" && <p className="appActionText">{tr("Closed through an account deletion request. Records are kept; this is final.")}</p>}
        {account.status === "DRAFT" && <p className="appActionText">{tr("The applicant has not submitted this registration yet.")}</p>}

        {f && (
          <div className="appPlacement">
            <span className="appLabel">{tr("Public website")}</span>
            <span className="appHint">{listed ? `Shown on the website${f.publicListing?.enabledAt ? ` since ${formatDate(f.publicListing.enabledAt)}` : ""}.` : tr("Hidden from the website.")}</span>
            {listingError && <div className="appInlineError" role="alert">{listingError}</div>}
            {listed ? (
              <Button onClick={() => toggleListing(false)} loading={listingBusy}>{listingBusy ? tr("Updating...") : tr("Hide from website")}</Button>
            ) : (
              <Button onClick={() => toggleListing(true)} loading={listingBusy} disabled={!isApproved} title={!isApproved ? tr("Approve the facility first.") : undefined}>
                {listingBusy ? tr("Updating...") : tr("Show on website")}
              </Button>
            )}
            {!isApproved && !listed && <span className="appHint">{tr("Available after the facility is approved.")}</span>}
          </div>
        )}
      </div>
    </Card>
  );

  const side = (
    <>
      {actionsCard}
      <Card title={tr("Account")}>
        <MetaList rows={[
          [tr("Status"), <StatusPill value={account.status} kind="account" />],
          [tr("Email"), account.email],
          account.role === "DOCTOR" ? [tr("Mobile"), account.mobileE164] : null,
          [tr("Registered"), formatDate(account.createdAt)],
          account.submittedForReviewAt ? ["Submitted", formatDate(account.submittedForReviewAt)] : null,
          account.reviewedAt ? ["Reviewed", tr("{date} by {name}", { date: formatDate(account.reviewedAt), name: reviewer })] : null,
        ]} />
        {account.reviewNote && (
          <div className="appBlock">
            <h3 className="appSubheading">{tr("Decision note")}</h3>
            <p className="appNote">{account.reviewNote}</p>
          </div>
        )}
      </Card>
      <Card title={tr("History")}>
        <Timeline items={showAllHistory ? history : history.slice(0, HISTORY_PREVIEW)} empty={tr("No events recorded yet.")} />
        {history.length > HISTORY_PREVIEW && (
          <button type="button" className="appsLinkButton p4aMore" onClick={() => setShowAllHistory((v) => !v)}>
            {showAllHistory ? tr("Show fewer") : tr("Show all {n} events", { n: history.length })}
          </button>
        )}
      </Card>
    </>
  );

  const officerPhone = f ? (f.officerPhone ? (f.officerPhone.startsWith("+") ? f.officerPhone : `${f.officerPhoneCountryCode || ""} ${f.officerPhone}`.trim()) : null) : null;
  const initials = (f?.officerName || account.email || "?").split(/s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  const facilityMain = f && (
    <>
      {/* Recruitment officer first: the person the platform works with for this facility */}
      <section className="officerCard" aria-labelledby="officer-title">
        <div className="officerHead">
          <span className="officerAvatar" aria-hidden="true">{initials}</span>
          <div className="officerWho">
            <span className="officerEyebrow">{tr("Recruitment officer")}</span>
            <h2 className="officerName" id="officer-title">{f.officerName || tr("Name not provided")}</h2>
            <span className="officerSub">{tr("Signs in and manages jobs for")} {f.name}</span>
          </div>
        </div>
        <div className="officerContacts">
          <div className="officerContact">
            <span className="officerLabel">{tr("Officer email (contact)")}</span>
            {f.officerEmail ? <a className="officerValue" href={`mailto:${f.officerEmail}`}>{f.officerEmail}</a> : <span className="officerValue officerMuted">{tr("Not provided")}</span>}
          </div>
          <div className="officerContact">
            <span className="officerLabel">{tr("Officer phone")}</span>
            {officerPhone ? <a className="officerValue" href={`tel:${officerPhone.replace(/\s+/g, "")}`}>{officerPhone}</a> : <span className="officerValue officerMuted">{tr("Not provided")}</span>}
          </div>
        </div>
        <div className="officerActions">
          {f.officerEmail && <a className="officerBtn" href={`mailto:${f.officerEmail}`}>{tr("Email officer")}</a>}
          {officerPhone && <a className="officerBtn" href={`tel:${officerPhone.replace(/\s+/g, "")}`}>{tr("Call")}</a>}
        </div>
      </section>

      <Card title={tr("Facility details")}>
        <Fields rows={[
          [tr("Hospital / clinic name"), f.name],
          [tr("Organization type"), codeText(f.type) || tr("Not set")],
          [tr("No. of employees"), f.employeeCount ? String(f.employeeCount) : null],
          [tr("Hospital email (login)"), account.email || f.hospitalEmail || "Not provided"],
          [tr("City"), [f.city, f.country].filter(Boolean).join(", ")],
          [tr("Location"), f.address, "wide"],
          f.locationUrl ? ["Location URL", <a className="appLink" href={f.locationUrl} target="_blank" rel="noreferrer noopener">{f.locationUrl}</a>, "wide"] : null,
          f.description ? ["Hospital details", <span className="appNote">{f.description}</span>, "wide"] : null,
          [tr("Logo"), f.logo ? <div className="appFiles"><FileRow href={getFileDownloadUrl(f.logo.id)} name={f.logo.name} meta={fileSize(f.logo.sizeBytes)} /></div> : "No logo attached", "wide"],
        ]} />
      </Card>

      <HospitalPlanCard account={account} onChanged={fetchDetail} onNotify={onActionComplete} />

      {f.inquiryMessage && (
        <Card title={tr("Message from the facility")}>
          <p className="appNote">{f.inquiryMessage}</p>
          <p className="appHint" style={{ marginTop: 8 }}>{tr("Sent by")} {f.officerName || tr("the recruitment officer")} {tr("during registration.")}</p>
        </Card>
      )}
    </>
  );

  const doctorMain = account.role === "DOCTOR" && (
    <>
      <Card title={tr("Professional profile")}>
        <Fields rows={[
          [tr("Full name"), d?.fullName || account.displayName],
          [tr("Healthcare type"), d?.healthcareType?.name || tr("Not set")],
          [tr("Job title"), d?.jobTitle],
          [tr("Specialty"), d?.specialty],
          [tr("Other specialties"), d?.additionalSpecialties?.length ? d.additionalSpecialties.join(", ") : null],
          [tr("Experience"), d?.yearsOfExperience != null ? tr("{n} years", { n: d.yearsOfExperience }) : null],
          [tr("Current position"), d?.currentPosition],
          [tr("DataFlow"), d?.dataflowStatus ? <StatusPill value={d.dataflowStatus} kind="dataflow" /> : null],
          [tr("Preferred countries"), d?.preferredCountries?.length ? d.preferredCountries.join(", ") : null],
          [tr("Country of residence"), d?.residenceCountry],
          [tr("Nationality"), d?.nationality],
          [tr("Gender"), codeText(d?.gender)],
          [tr("Date of birth"), d?.dateOfBirth],
          d?.about ? ["About", <span className="appNote">{d.about}</span>, "wide"] : null,
        ]} />
      </Card>
      <Card title={tr("Private documents")} subtitle={tr("Opening a document is recorded in this account's history. Only the owner and platform admins can open these files.")}>
        <div className="appFiles">
          {d?.cv ? <FileRow href={getFileDownloadUrl(d.cv.id)} name={tr("CV: {name}", { name: d.cv.name })} meta={fileSize(d.cv.sizeBytes)} /> : <Empty>{tr("No CV on file.")}</Empty>}
          {d?.photo && <FileRow href={getFileDownloadUrl(d.photo.id)} name={tr("Photo: {name}", { name: d.photo.name })} />}
        </div>
        {(["CERTIFICATE", "DATAFLOW"] as const).map((kind) => {
          const docs = (d?.documents ?? []).filter((doc) => doc.type === kind);
          return (
            <div key={kind} className="appBlock">
              <h3 className="appSubheading">{kind === "CERTIFICATE" ? tr("Certificates") : tr("DataFlow documents")} ({docs.length})</h3>
              {docs.length === 0 ? (
                <Empty>{kind === "CERTIFICATE" ? tr("No certificates were uploaded.") : tr("No DataFlow documents were uploaded.")}</Empty>
              ) : (
                <div className="appFiles">
                  {docs.map((doc) => (
                    <FileRow
                      key={doc.id}
                      href={getFileDownloadUrl(doc.file.id)}
                      name={doc.title}
                      meta={[doc.issuer, doc.issueDate ? tr("Issued {date}", { date: formatDate(doc.issueDate) }) : null, doc.expiryDate ? tr("Expires {date}", { date: formatDate(doc.expiryDate) }) : null, fileSize(doc.file.sizeBytes)].filter(Boolean).join(" · ")}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </Card>
      <Card title={tr("Licenses")}>
        {d?.licenses?.length ? (
          <div className="p4aDiffWrap">
            <table className="p4aDiff">
              <thead><tr><th>{tr("License")}</th><th>{tr("Registration no.")}</th><th>{tr("Issued by")}</th><th>{tr("Expires")}</th></tr></thead>
              <tbody>
                {d.licenses.map((lic) => (
                  <tr key={lic.id}><td>{codeText(lic.licenseType)}</td><td>{lic.registrationNumber}</td><td>{lic.issuingAuthority}</td><td>{formatDate(lic.expiryDate)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>{tr("No licenses entered.")}</Empty>}
      </Card>
      <Card title={tr("Education")}>
        {d?.educations?.length ? (
          <Timeline items={d.educations.map((edu) => ({ id: edu.id, title: edu.degree, time: String(edu.graduationYear ?? ""), meta: [edu.institution, edu.isPrimary ? "Main qualification" : null].filter(Boolean).join(" · "), tone: "info" as const }))} />
        ) : <Empty>{tr("No education recorded.")}</Empty>}
      </Card>
      <Card title={tr("Experience")}>
        {d?.experiences?.length ? (
          <Timeline items={d.experiences.map((exp) => ({ id: exp.id, title: `${exp.position} · ${exp.organization}`, time: `${formatDate(exp.startDate)} – ${exp.endDate ? formatDate(exp.endDate) : tr("Present")}`, meta: exp.responsibilities || undefined, tone: "info" as const }))} />
        ) : <Empty>{tr("No experience entered.")}</Empty>}
      </Card>
      <Card title={tr("Languages")}>
        {d?.languages?.length ? (
          <Fields rows={d.languages.map((l) => [l.language, codeText(l.proficiency)] as [string, string])} />
        ) : <Empty>{tr("No languages entered.")}</Empty>}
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
        subtitle={`${account.role === "DOCTOR" ? d?.healthcareType?.name ?? tr("Healthcare professional") : codeText(f?.type) || tr("Hospital / clinic")} · ${tr("registered")} ${formatDate(account.createdAt)}`}
      />

      {notice && (
        <div className="appsNotice" role="status">
          <span>{notice}</span>
          <button type="button" className="appsLinkButton" onClick={() => setNotice(null)}>{tr("Dismiss")}</button>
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
