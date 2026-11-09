import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "../router";
import { getFileDownloadUrl, getHcProfile, removeFromHcList } from "../api";
import type { HcFileRef, HcProfile } from "../types";
import { formatBytes, safeBack } from "../healthcare";
import { formatDate, formatDateTime } from "../lib/format";
import { humanize, statusLabel, type StatusTone } from "../status";
import { Button, Card, DetailLayout, EmptyState, ErrorState, LoadingState, PageHeader, StatusPill, Timeline, type TimelineItem } from "../components/ui";
import { AddToListDialog, ConfirmAction, RecommendToJobDialog, addResultText } from "../components/TalentDialogs";
import { Notice } from "../components/JobCandidatesTab";

// Professional profile (/healthcare-database/:id), opened from the Talent pool, applications and job pages.

const ACTIVITY: Record<string, { label: string; tone: StatusTone }> = {
  ACCOUNT_APPROVED: { label: "Registration approved", tone: "success" },
  ACCOUNT_REJECTED: { label: "Registration rejected", tone: "danger" },
  ACCOUNT_SUSPENDED: { label: "Account suspended", tone: "danger" },
  ACCOUNT_REACTIVATED: { label: "Account reactivated", tone: "success" },
  CANDIDATE_RECOMMENDED: { label: "Recommended to a job", tone: "info" },
  CANDIDATE_FORWARDED: { label: "Forwarded to the hospital", tone: "info" },
  CANDIDATE_REJECTED: { label: "Rejected by the platform", tone: "danger" },
  HEALTHCARE_LIST_MEMBERS_ADDED: { label: "Added to a list", tone: "neutral" },
  HEALTHCARE_LIST_MEMBER_REMOVED: { label: "Removed from a list", tone: "neutral" },
  PLACEMENT_COMPLETED: { label: "Placement completed", tone: "success" },
};

const years = (n: number | null) => (n == null ? null : `${n} ${n === 1 ? "year" : "years"}`);

/** Label/value grid; empty values show a dash so every data point stays visible. */
function Fields({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className="appFields">
      {rows.map(([k, v]) => (
        <div key={k} className="appField">
          <dt>{k}</dt>
          <dd>{v === null || v === undefined || v === "" ? <span className="talentDash">—</span> : v}</dd>
        </div>
      ))}
    </dl>
  );
}

function FileRow({ file, title, sub }: { file: HcFileRef; title: string; sub?: string }) {
  return (
    <a className="appFileLink" href={getFileDownloadUrl(file.id)} target="_blank" rel="noopener noreferrer">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /></svg>
      <span className="appFileName">{title}{sub ? <span className="talentFileSub"> · {sub}</span> : null}</span>
      {file.sizeBytes != null && <span className="appFileMeta">{formatBytes(file.sizeBytes)}</span>}
    </a>
  );
}

function Items({ items, empty }: { items: Array<{ id: string; title: ReactNode; sub?: ReactNode }>; empty: string }) {
  if (!items.length) return <p className="uiMuted">{empty}</p>;
  return (
    <ul className="talentItems">
      {items.map((it) => (
        <li key={it.id}>
          <span className="talentItemTitle">{it.title}</span>
          {it.sub && <span className="talentItemSub">{it.sub}</span>}
        </li>
      ))}
    </ul>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="talentSection">
      <h3 className="appSubheading">{title}</h3>
      {children}
    </div>
  );
}

function TextLink({ to, children }: { to: string; children: ReactNode }) {
  const { navigate } = useRouter();
  return (
    <a className="appLink" href={to} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); navigate(to); }}>
      {children}
    </a>
  );
}

export function HealthcareProfilePage({ profileId }: { profileId: string }) {
  const { search } = useRouter();
  const back = safeBack(new URLSearchParams(search).get("back"), "/healthcare-database");
  const [profile, setProfile] = useState<HcProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [dialog, setDialog] = useState<"add" | "recommend" | { remove: { id: string; name: string } } | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    getHcProfile(profileId)
      .then(setProfile)
      .catch((e) => setError(e.message || "Could not load the profile."))
      .finally(() => setLoading(false));
  }, [profileId]);
  useEffect(load, [load]);

  const backLink = { label: "Talent pool", to: back };
  if (loading && !profile) return <div className="appsPage"><PageHeader title="Professional" back={backLink} /><Card><LoadingState text="Loading profile..." /></Card></div>;
  if (error || !profile) return <div className="appsPage"><PageHeader title="Professional" back={backLink} /><ErrorState message={error || "Profile not found."} onRetry={load} /></div>;

  const p = profile;
  const approved = p.registrationStatus === "APPROVED";
  const pending = p.registrationStatus === "PENDING_REVIEW";
  const certificates = p.documents.filter((d) => d.type === "CERTIFICATE");
  const dataflowDocs = p.documents.filter((d) => d.type === "DATAFLOW");
  const candidacies = p.candidacies ?? [];
  const jobByCandidate = new Map(candidacies.map((c) => [c.id, c.job.title]));

  const timeline: TimelineItem[] = (p.activity ?? []).map((a) => {
    const known = ACTIVITY[a.action];
    const job = jobByCandidate.get(a.entityId);
    const what = a.listName ? `: ${a.listName}` : job ? `: ${job}` : "";
    return { id: a.id, title: `${known?.label ?? humanize(a.action)}${what}`, time: formatDateTime(a.createdAt), meta: a.actor ? `by ${a.actor}` : undefined, tone: known?.tone ?? "neutral" };
  });
  if (p.submittedAt) timeline.push({ id: "submitted", title: "Registration submitted for review", time: formatDateTime(p.submittedAt), tone: "info" });

  const side = (
    <>
      <Card title="Actions">
        <div className="appActions">
          {pending && (
            <>
              <p className="appActionText">This registration is waiting for review.</p>
              <TextLink to={`/healthcare-registrations/${p.userId}`}>Open registration review</TextLink>
            </>
          )}
          <Button variant="primary" className="appBlockBtn" onClick={() => setDialog("recommend")} disabled={!approved}>Recommend to a job</Button>
          <Button className="appBlockBtn" onClick={() => setDialog("add")} disabled={!approved}>Add to list</Button>
          {!approved && <p className="appHint">Only approved professionals can be added to lists or recommended. Registration: {statusLabel(p.registrationStatus, "account").toLowerCase()}.</p>}
          {!pending && <TextLink to={`/healthcare-registrations/${p.userId}`}>Registration record</TextLink>}
        </div>
      </Card>
      <Card title="Lists" subtitle={p.lists.length ? undefined : "Not in any list."}>
        {p.lists.length > 0 ? (
          <ul className="talentProfileLists">
            {p.lists.map((l) => (
              <li key={l.id}>
                <div className="appsCell">
                  <TextLink to={`/healthcare-database?list=${l.id}`}>{l.name}</TextLink>
                  <span className="uiCellSecondary">Added {formatDate(l.addedAt)}</span>
                </div>
                <button type="button" className="talentIconBtn talentIconBtnDanger" onClick={() => setDialog({ remove: { id: l.id, name: l.name } })} aria-label={`Remove from ${l.name}`}>Remove</button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="uiMuted">Use "Add to list" to group this professional with others.</p>
        )}
      </Card>
    </>
  );

  const main = (
    <>
      <Card title="Professional details">
        <Fields
          rows={[
            ["Healthcare type", p.healthcareType?.name],
            ["Specialty", p.specialty],
            ["Additional specialties", p.additionalSpecialties.join(", ")],
            ["Job title", p.jobTitle],
            ["Current position", p.currentPosition],
            ["Years of experience", years(p.yearsOfExperience) ?? "Not recorded"],
            ["Country of residence", p.residence],
            ["Nationality", p.nationality],
            ["Wants to work in", p.destinations.join(", ")],
            ["Availability", p.isAvailable ? "Available" : "Not available"],
            ["DataFlow", <StatusPill value={p.dataflowStatus} kind="dataflow" />],
            ["Gender", p.gender ? humanize(p.gender) : null],
            ["Date of birth", p.dateOfBirth ? formatDate(p.dateOfBirth) : null],
            ["Email", p.email],
            ["Mobile", p.mobile],
            ["Submitted for review", p.submittedAt ? formatDate(p.submittedAt) : null],
            ["Reviewed", p.reviewedAt ? `${formatDate(p.reviewedAt)}${p.reviewedBy ? ` by ${p.reviewedBy}` : ""}` : null],
          ]}
        />
        {p.reviewNote && <div className="appBlock"><h3 className="appSubheading">Review note</h3><p className="appNote">{p.reviewNote}</p></div>}
        {p.about && <div className="appBlock"><h3 className="appSubheading">About</h3><p className="appNote">{p.about}</p></div>}
      </Card>

      <Card title="Applications and candidacies" subtitle={candidacies.length ? `${candidacies.length} ${candidacies.length === 1 ? "job" : "jobs"}` : undefined}>
        {candidacies.length === 0 ? (
          <p className="uiMuted">Not a candidate on any job yet.</p>
        ) : (
          <ul className="talentCandidacies">
            {candidacies.map((c) => (
              <li key={c.id}>
                <div className="appsCell">
                  <TextLink to={c.applicationId ? `/applications/${c.applicationId}` : `/jobs/${c.job.id}`}>{c.job.title}</TextLink>
                  <span className="uiCellSecondary">{c.job.hospital} · {c.source === "APPLIED" ? "Applied" : "Recommended"} {formatDate(c.createdAt)}{c.job.status !== "PUBLISHED" ? ` · Job ${statusLabel(c.job.status, "job").toLowerCase()}` : ""}</span>
                </div>
                <StatusPill value={c.status} kind="candidate" />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Experience and education">
        <Section title={`Work experience (${p.experiences.length})`}>
          <Items empty="None listed." items={p.experiences.map((x) => ({ id: x.id, title: x.position, sub: `${x.organization} · ${formatDate(x.startDate)} to ${x.endDate ? formatDate(x.endDate) : "now"}` }))} />
        </Section>
        <Section title={`Qualifications (${p.educations.length})`}>
          <Items empty="None listed." items={p.educations.map((e) => ({ id: e.id, title: e.degree, sub: `${e.institution}${e.graduationYear ? ` · ${e.graduationYear}` : ""}` }))} />
        </Section>
      </Card>

      <Card title="Licences and languages">
        <Section title={`Licences (${p.licenses.length})`}>
          <Items
            empty="None listed."
            items={p.licenses.map((l) => ({ id: l.id, title: l.licenseType, sub: `${l.registrationNumber} · ${l.issuingAuthority}${l.expiryDate ? ` · Expires ${formatDate(l.expiryDate)}` : ""}` }))}
          />
        </Section>
        <Section title={`Languages (${p.languages.length})`}>
          <Items empty="None listed." items={p.languages.map((l) => ({ id: l.language, title: l.language, sub: humanize(l.proficiency) }))} />
        </Section>
      </Card>

      <Card title="Documents" subtitle="Opening a document is recorded in the activity history.">
        <Section title="CV and photo">
          <div className="appFiles">
            {p.cv ? <FileRow file={p.cv} title="CV" sub={p.cv.name} /> : <p className="uiMuted">No CV on file.</p>}
            {p.photo ? <FileRow file={p.photo} title="Profile photo" sub={p.photo.name} /> : <p className="uiMuted">No photo on file.</p>}
          </div>
        </Section>
        <Section title={`Certificates (${certificates.length})`}>
          {certificates.length === 0 ? <p className="uiMuted">No certificates.</p> : (
            <div className="appFiles">
              {certificates.map((d) => (
                <FileRow key={d.id} file={d.file} title={d.title} sub={[d.issuer, d.issueDate ? `Issued ${formatDate(d.issueDate)}` : null, d.expiryDate ? `Expires ${formatDate(d.expiryDate)}` : null].filter(Boolean).join(" · ") || undefined} />
              ))}
            </div>
          )}
        </Section>
        <Section title={`DataFlow documents (${dataflowDocs.length})`}>
          {dataflowDocs.length === 0 ? <p className="uiMuted">No DataFlow documents.</p> : (
            <div className="appFiles">
              {dataflowDocs.map((d) => (
                <FileRow key={d.id} file={d.file} title={d.title} sub={[d.issuer, d.issueDate ? `Issued ${formatDate(d.issueDate)}` : null].filter(Boolean).join(" · ") || undefined} />
              ))}
            </div>
          )}
        </Section>
      </Card>

      <Card title="Activity">
        {timeline.length ? <Timeline items={timeline} /> : <EmptyState title="No activity yet" />}
      </Card>
    </>
  );

  return (
    <div className="appsPage talentProfilePage">
      <PageHeader
        back={backLink}
        title={p.name}
        meta={
          <span className="talentHeaderPills">
            <StatusPill value={p.registrationStatus} kind="account" />
            <StatusPill label={p.isAvailable ? "Available" : "Not available"} tone={p.isAvailable ? "success" : "neutral"} />
          </span>
        }
        subtitle={[p.jobTitle, p.healthcareType?.name, p.specialty, years(p.yearsOfExperience)].filter(Boolean).join(" · ") || "No job title"}
      />
      {notice && <Notice tone={notice.tone} onDismiss={() => setNotice(null)}>{notice.text}</Notice>}
      <DetailLayout main={main} side={side} />

      {dialog === "add" && (
        <AddToListDialog
          profileIds={[p.id]}
          onClose={() => setDialog(null)}
          onDone={(r, list) => { setDialog(null); setNotice({ tone: "success", text: addResultText(r, list.name) }); load(); }}
        />
      )}
      {dialog === "recommend" && (
        <RecommendToJobDialog doctorIds={[p.id]} onClose={() => setDialog(null)} onDone={(text) => { setNotice({ tone: "success", text: `Recommended to ${text}` }); load(); }} />
      )}
      {dialog && typeof dialog === "object" && (
        <ConfirmAction
          title={`Remove from "${dialog.remove.name}"?`} confirmLabel="Remove" danger
          message={`${p.name} is removed from this list only. The profile is not changed.`}
          onClose={() => setDialog(null)}
          onConfirm={async () => { await removeFromHcList(dialog.remove.id, p.id); setNotice({ tone: "success", text: `Removed from "${dialog.remove.name}".` }); load(); }}
        />
      )}
    </div>
  );
}
