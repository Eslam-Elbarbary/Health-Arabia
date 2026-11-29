import { tr } from "../i18n";
import { Fields as SharedFields } from "../components/ListSearch";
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
  ACCOUNT_APPROVED: { label: tr("Registration approved"), tone: "success" },
  ACCOUNT_REJECTED: { label: tr("Registration rejected"), tone: "danger" },
  ACCOUNT_SUSPENDED: { label: tr("Account suspended"), tone: "danger" },
  ACCOUNT_REACTIVATED: { label: tr("Account reactivated"), tone: "success" },
  CANDIDATE_RECOMMENDED: { label: tr("Recommended to a job"), tone: "info" },
  CANDIDATE_FORWARDED: { label: tr("Forwarded to the hospital"), tone: "info" },
  CANDIDATE_REJECTED: { label: tr("Rejected by the platform"), tone: "danger" },
  HEALTHCARE_LIST_MEMBERS_ADDED: { label: tr("Added to a list"), tone: "neutral" },
  HEALTHCARE_LIST_MEMBER_REMOVED: { label: tr("Removed from a list"), tone: "neutral" },
  PLACEMENT_COMPLETED: { label: tr("Placement completed"), tone: "success" },
};

const years = (n: number | null) => (n == null ? null : n === 1 ? tr("1 year") : tr("{n} years", { n }));

/** Label/value grid; empty values show a dash so every data point stays visible. */
function Fields({ rows }: { rows: Array<[string, ReactNode]> }) {
  return <SharedFields rows={rows} />;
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
      .catch((e) => setError(e.message || tr("Could not load the profile.")))
      .finally(() => setLoading(false));
  }, [profileId]);
  useEffect(load, [load]);

  const backLink = { label: tr("Talent pool"), to: back };
  if (loading && !profile) return <div className="appsPage"><PageHeader title={tr("Professional")} back={backLink} /><Card><LoadingState text={tr("Loading profile...")} /></Card></div>;
  if (error || !profile) return <div className="appsPage"><PageHeader title={tr("Professional")} back={backLink} /><ErrorState message={error || tr("Profile not found.")} onRetry={load} /></div>;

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
    return { id: a.id, title: `${known?.label ?? humanize(a.action)}${what}`, time: formatDateTime(a.createdAt), meta: a.actor ? tr("by {name}", { name: a.actor }) : undefined, tone: known?.tone ?? "neutral" };
  });
  if (p.submittedAt) timeline.push({ id: "submitted", title: tr("Registration submitted for review"), time: formatDateTime(p.submittedAt), tone: "info" });

  const side = (
    <>
      <Card title={tr("Actions")}>
        <div className="appActions">
          {pending && (
            <>
              <p className="appActionText">{tr("This registration is waiting for review.")}</p>
              <TextLink to={`/healthcare-registrations/${p.userId}`}>{tr("Open registration review")}</TextLink>
            </>
          )}
          <Button variant="primary" className="appBlockBtn" onClick={() => setDialog("recommend")} disabled={!approved}>{tr("Recommend to a job")}</Button>
          <Button className="appBlockBtn" onClick={() => setDialog("add")} disabled={!approved}>{tr("Add to list")}</Button>
          {!approved && <p className="appHint">{tr("Only approved professionals can be added to lists or recommended. Registration:")} {statusLabel(p.registrationStatus, "account").toLowerCase()}.</p>}
          {!pending && <TextLink to={`/healthcare-registrations/${p.userId}`}>{tr("Registration record")}</TextLink>}
        </div>
      </Card>
      <Card title={tr("Lists")} subtitle={p.lists.length ? undefined : tr("Not in any list.")}>
        {p.lists.length > 0 ? (
          <ul className="talentProfileLists">
            {p.lists.map((l) => (
              <li key={l.id}>
                <div className="appsCell">
                  <TextLink to={`/healthcare-database?list=${l.id}`}>{l.name}</TextLink>
                  <span className="uiCellSecondary">{tr("Added")} {formatDate(l.addedAt)}</span>
                </div>
                <button type="button" className="talentIconBtn talentIconBtnDanger" onClick={() => setDialog({ remove: { id: l.id, name: l.name } })} aria-label={tr("Remove from {name}", { name: l.name })}>{tr("Remove")}</button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="uiMuted">{tr("Use \"Add to list\" to group this professional with others.")}</p>
        )}
      </Card>
    </>
  );

  const main = (
    <>
      <Card title={tr("Professional details")}>
        <Fields
          rows={[
            [tr("Healthcare type"), p.healthcareType?.name],
            [tr("Professional level"), p.rank?.name ?? tr("Not set")],
            [tr("Specialty"), p.specialty],
            [tr("Additional specialties"), p.additionalSpecialties.join(", ")],
            [tr("Job title"), p.jobTitle],
            [tr("Current position"), p.currentPosition],
            [tr("Years of experience"), years(p.yearsOfExperience) ?? "Not recorded"],
            [tr("Country of residence"), p.residence],
            [tr("Nationality"), p.nationality],
            [tr("Wants to work in"), p.destinations.join(", ")],
            [tr("Availability"), p.isAvailable ? "Available" : "Not available"],
            [tr("DataFlow"), <StatusPill value={p.dataflowStatus} kind="dataflow" />],
            [tr("Gender"), p.gender ? humanize(p.gender) : null],
            [tr("Date of birth"), p.dateOfBirth ? formatDate(p.dateOfBirth) : null],
            [tr("Email"), p.email],
            [tr("Mobile"), p.mobile],
            [tr("Submitted for review"), p.submittedAt ? formatDate(p.submittedAt) : null],
            [tr("Reviewed"), p.reviewedAt ? `${formatDate(p.reviewedAt)}${p.reviewedBy ? ` by ${p.reviewedBy}` : ""}` : null],
          ]}
        />
        {p.reviewNote && <div className="appBlock"><h3 className="appSubheading">{tr("Review note")}</h3><p className="appNote">{p.reviewNote}</p></div>}
        {p.about && <div className="appBlock"><h3 className="appSubheading">{tr("About")}</h3><p className="appNote">{p.about}</p></div>}
      </Card>

      <Card title={tr("Applications and candidacies")} subtitle={candidacies.length ? tr("{n} jobs", { n: candidacies.length }) : undefined}>
        {candidacies.length === 0 ? (
          <p className="uiMuted">{tr("Not a candidate on any job yet.")}</p>
        ) : (
          <ul className="talentCandidacies">
            {candidacies.map((c) => (
              <li key={c.id}>
                <div className="appsCell">
                  <TextLink to={c.applicationId ? `/applications/${c.applicationId}` : `/jobs/${c.job.id}`}>{c.job.title}</TextLink>
                  <span className="uiCellSecondary">{c.job.hospital} · {c.source === "APPLIED" ? tr("Applied") : tr("Recommended")} {formatDate(c.createdAt)}{c.job.status !== "PUBLISHED" ? ` · Job ${statusLabel(c.job.status, "job").toLowerCase()}` : ""}</span>
                </div>
                <StatusPill value={c.status} kind="candidate" />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={tr("Experience and education")}>
        <Section title={tr("Work experience ({n})", { n: p.experiences.length })}>
          <Items empty={tr("None listed.")} items={p.experiences.map((x) => ({ id: x.id, title: x.position, sub: `${x.organization} · ${formatDate(x.startDate)} to ${x.endDate ? formatDate(x.endDate) : tr("now")}` }))} />
        </Section>
        <Section title={tr("Qualifications ({n})", { n: p.educations.length })}>
          <Items empty={tr("None listed.")} items={p.educations.map((e) => ({ id: e.id, title: e.degree, sub: `${e.institution}${e.graduationYear ? ` · ${e.graduationYear}` : ""}` }))} />
        </Section>
      </Card>

      <Card title={tr("Licences and languages")}>
        <Section title={tr("Licences ({n})", { n: p.licenses.length })}>
          <Items
            empty={tr("None listed.")}
            items={p.licenses.map((l) => ({ id: l.id, title: l.licenseType, sub: `${l.registrationNumber} · ${l.issuingAuthority}${l.expiryDate ? ` · Expires ${formatDate(l.expiryDate)}` : ""}` }))}
          />
        </Section>
        <Section title={tr("Languages ({n})", { n: p.languages.length })}>
          <Items empty={tr("None listed.")} items={p.languages.map((l) => ({ id: l.language, title: l.language, sub: humanize(l.proficiency) }))} />
        </Section>
      </Card>

      <Card title={tr("Documents")} subtitle={tr("Opening a document is recorded in the activity history.")}>
        <Section title={tr("CV and photo")}>
          <div className="appFiles">
            {p.cv ? <FileRow file={p.cv} title="CV" sub={p.cv.name} /> : <p className="uiMuted">{tr("No CV on file.")}</p>}
            {p.photo ? <FileRow file={p.photo} title={tr("Profile photo")} sub={p.photo.name} /> : <p className="uiMuted">{tr("No photo on file.")}</p>}
          </div>
        </Section>
        <Section title={tr("Certificates ({n})", { n: certificates.length })}>
          {certificates.length === 0 ? <p className="uiMuted">{tr("No certificates.")}</p> : (
            <div className="appFiles">
              {certificates.map((d) => (
                <FileRow key={d.id} file={d.file} title={d.title} sub={[d.issuer, d.issueDate ? tr("Issued {date}", { date: formatDate(d.issueDate) }) : null, d.expiryDate ? tr("Expires {date}", { date: formatDate(d.expiryDate) }) : null].filter(Boolean).join(" · ") || undefined} />
              ))}
            </div>
          )}
        </Section>
        <Section title={tr("DataFlow documents ({n})", { n: dataflowDocs.length })}>
          {dataflowDocs.length === 0 ? <p className="uiMuted">{tr("No DataFlow documents.")}</p> : (
            <div className="appFiles">
              {dataflowDocs.map((d) => (
                <FileRow key={d.id} file={d.file} title={d.title} sub={[d.issuer, d.issueDate ? tr("Issued {date}", { date: formatDate(d.issueDate) }) : null].filter(Boolean).join(" · ") || undefined} />
              ))}
            </div>
          )}
        </Section>
      </Card>

      <Card title={tr("Activity")}>
        {timeline.length ? <Timeline items={timeline} /> : <EmptyState title={tr("No activity yet")} />}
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
            <StatusPill label={p.isAvailable ? tr("Available") : tr("Not available")} tone={p.isAvailable ? "success" : "neutral"} />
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
        <RecommendToJobDialog doctorIds={[p.id]} onClose={() => setDialog(null)} onDone={(text) => { setNotice({ tone: "success", text: tr("Recommended to {what}", { what: text }) }); load(); }} />
      )}
      {dialog && typeof dialog === "object" && (
        <ConfirmAction
          title={tr("Remove from “{name}”?", { name: dialog.remove.name })} confirmLabel={tr("Remove")} danger
          message={tr("{name} is removed from this list only. The profile is not changed.", { name: p.name })}
          onClose={() => setDialog(null)}
          onConfirm={async () => { await removeFromHcList(dialog.remove.id, p.id); setNotice({ tone: "success", text: tr("Removed from “{name}”.", { name: dialog.remove.name }) }); load(); }}
        />
      )}
    </div>
  );
}
