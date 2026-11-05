import { useCallback, useEffect, useState } from "react";
import { useRouter } from "../router";
import { getFileDownloadUrl, getHcProfile, getJobSubmissions, recommendCandidates, removeFromHcList } from "../api";
import type { HcAddResult, HcProfile, JobSubmissionItem } from "../types";
import { dataflowLabel, formatBytes, formatDate, safeBack, statusLabel } from "../healthcare";
import { StatusPill } from "../components/HcResults";
import { HcAddToListDialog } from "../components/HcAddToListDialog";
import { HcDialog } from "../components/HcDialog";

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="profileField">
    <div className="fieldLabel">{label}</div>
    <div className="fieldValue">{children ?? "—"}</div>
  </div>
);

// Picks a PUBLISHED job and recommends this professional to it (sent to the hospital right away).
function RecommendForJobDialog({
  profileId,
  name,
  onClose,
  onDone,
}: {
  profileId: string;
  name: string;
  onClose: () => void;
  onDone: (jobTitle: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [jobs, setJobs] = useState<JobSubmissionItem[] | null>(null);
  const [choice, setChoice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const searchJobs = useCallback((q: string) => {
    setJobs(null);
    setError(null);
    getJobSubmissions({ status: "PUBLISHED", search: q, limit: 50 })
      .then((r) => {
        setJobs(r.jobs);
        setChoice(r.jobs[0]?.id ?? "");
      })
      .catch((e) => setError(e.message || "Could not load published jobs."));
  }, []);
  useEffect(() => searchJobs(""), [searchJobs]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const job = jobs?.find((j) => j.id === choice);
    if (!job) return;
    setBusy(true);
    setError(null);
    try {
      await recommendCandidates(job.id, [profileId]);
      onDone(job.title);
    } catch (err: any) {
      setError(err.message || "Could not recommend this professional.");
      setBusy(false);
    }
  };

  return (
    <HcDialog title="Recommend for a job" onClose={onClose} labelledBy="hc-recommend-title">
      <p className="modalSubtitle" style={{ marginTop: 8 }}>
        {name} will be sent to the hospital as a candidate. The hospital is not told the platform recommended them.
      </p>
      {error && (
        <div className="modalErrorMessage" role="alert">
          {error}
        </div>
      )}
      <div className="formGroup">
        <label className="formLabel" htmlFor="hc-recommend-search">
          Search published jobs
        </label>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            id="hc-recommend-search"
            className="formInput"
            style={{ minWidth: 0, flex: 1 }}
            placeholder="Job title or hospital"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                searchJobs(query.trim());
              }
            }}
            data-autofocus
          />
          <button type="button" className="secondaryButton" onClick={() => searchJobs(query.trim())}>
            Search
          </button>
        </div>
      </div>
      <form onSubmit={submit}>
        <div className="formGroup">
          <label className="formLabel" htmlFor="hc-recommend-job">
            Job
          </label>
          {jobs === null && !error ? (
            <p className="hcMuted">Loading jobs…</p>
          ) : jobs && jobs.length === 0 ? (
            <p className="hcMuted">No published jobs match.</p>
          ) : (
            <select id="hc-recommend-job" className="filterSelect hcFull" value={choice} onChange={(e) => setChoice(e.target.value)}>
              {(jobs ?? []).map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title} · {j.facility.name} ({j.referenceNumber})
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="hcDialogActions">
          <button type="button" className="secondaryButton" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="confirmApproveBtn" disabled={busy || !choice}>
            {busy ? "Sending…" : "Recommend and send"}
          </button>
        </div>
      </form>
    </HcDialog>
  );
}

export function HealthcareProfilePage({ profileId }: { profileId: string }) {
  const { search, navigate } = useRouter();
  const back = safeBack(new URLSearchParams(search).get("back"), "/healthcare-database");
  const [profile, setProfile] = useState<HcProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [recommendOpen, setRecommendOpen] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    getHcProfile(profileId)
      .then(setProfile)
      .catch((e) => setError(e.message || "Could not load the profile."))
      .finally(() => setLoading(false));
  }, [profileId]);
  useEffect(load, [load]);

  const backButton = (
    <button type="button" className="btnBackToQueue" onClick={() => navigate(back)}>
      ← {back.startsWith("/healthcare-lists") ? "Back to list" : "Back to Healthcare database"}
    </button>
  );

  if (loading && !profile) {
    return (
      <div className="detailPageWrapper" aria-busy="true">
        {backButton}
        <div className="skeletonCard" style={{ height: 180, marginTop: 16 }} />
        <div className="skeletonCard" style={{ height: 320, marginTop: 16 }} />
      </div>
    );
  }
  if (error || !profile) {
    return (
      <div className="detailPageWrapper">
        {backButton}
        <div className="alertBox" role="alert" style={{ marginTop: 16 }}>
          <div className="alertContentWithRetry">
            <span>{error || "Profile not found."}</span>
            <button type="button" className="retryButton" onClick={load}>
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  const approved = profile.registrationStatus === "APPROVED";
  const certificates = profile.documents.filter((d) => d.type === "CERTIFICATE");
  const dataflowDocs = profile.documents.filter((d) => d.type === "DATAFLOW");
  const fileLink = (id: string, label: string) => (
    <a className="docFileLink hcOpenLink" href={getFileDownloadUrl(id)} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  );

  return (
    <div className="detailPageWrapper hcPage">
      {backButton}

      <header className="contentCard hcProfileHeader">
        <div>
          <h1 className="queueTitle">{profile.name}</h1>
          <div className="hcBadgeRow">
            {profile.healthcareType ? <span className="roleBadge roleBadge-doctor">{profile.healthcareType.name}</span> : <span className="hcMuted">Healthcare Type not set</span>}
            <StatusPill status={profile.registrationStatus} />
            <span className="hcMuted">Account registration status</span>
          </div>
          <p className="hcMuted hcHint">The registration status belongs to the account. It is separate from job application statuses.</p>
        </div>
        <div className="hcHeaderActions">
          <button type="button" className="btnReviewAction" onClick={() => navigate(`/healthcare-registrations/${profile.userId}`)}>
            Open registration review
          </button>
          <button type="button" className="confirmApproveBtn" onClick={() => setAddOpen(true)} disabled={!approved} title={approved ? undefined : "Only approved professionals can be added to a list"}>
            Add to list
          </button>
          <button type="button" className="confirmApproveBtn" onClick={() => setRecommendOpen(true)} disabled={!approved} title={approved ? undefined : "Only approved professionals can be recommended"}>
            Recommend for a job
          </button>
        </div>
      </header>

      {notice && (
        <div className="hcNotice" role="status">
          <span>{notice}</span>
          <button type="button" className="hcLinkButton" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}
      {actionError && (
        <div className="alertBox" role="alert">
          {actionError}
        </div>
      )}

      <div className="hcProfileGrid">
        <section className="contentCard" aria-labelledby="hc-prof-summary">
          <h2 className="cardTitle" id="hc-prof-summary">
            Professional profile
          </h2>
          <div className="hcFields">
            <Field label="Healthcare Type">{profile.healthcareType?.name}</Field>
            <Field label="Medical specialty">{profile.specialty}</Field>
            <Field label="Additional specialties">{profile.additionalSpecialties.length ? profile.additionalSpecialties.join(", ") : "—"}</Field>
            <Field label="Job title">{profile.jobTitle}</Field>
            <Field label="Current position">{profile.currentPosition}</Field>
            <Field label="Years of experience">{profile.yearsOfExperience ?? "—"}</Field>
            <Field label="Country of residence">{profile.residence}</Field>
            <Field label="Nationality">{profile.nationality}</Field>
            <Field label="Job destinations">{profile.destinations.length ? profile.destinations.join(", ") : "—"}</Field>
            <Field label="Availability">{profile.isAvailable ? "Available" : "Not available"}</Field>
            <Field label="DataFlow status">{dataflowLabel(profile.dataflowStatus)}</Field>
            <Field label="Gender">{profile.gender ? statusLabel(profile.gender) : "—"}</Field>
            <Field label="Date of birth">{formatDate(profile.dateOfBirth)}</Field>
            <Field label="Email">{profile.email}</Field>
            <Field label="Mobile">{profile.mobile}</Field>
            <Field label="Submitted for review">{formatDate(profile.submittedAt)}</Field>
          </div>
          {profile.about && <p className="hcAbout">{profile.about}</p>}
        </section>

        <section className="contentCard" aria-labelledby="hc-prof-docs">
          <h2 className="cardTitle" id="hc-prof-docs">
            Private documents
          </h2>
          <p className="hcHint hcMuted">Opening a document is recorded in the audit history. Only the owner and platform admins can open these files.</p>
          <ul className="hcDocList">
            <li>
              <div>
                <strong>CV</strong>
                <div className="hcSub">{profile.cv ? `${profile.cv.name} · ${formatBytes(profile.cv.sizeBytes)}` : "No CV on file"}</div>
              </div>
              {profile.cv && fileLink(profile.cv.id, "Open CV")}
            </li>
            <li>
              <div>
                <strong>Profile photo</strong>
                <div className="hcSub">{profile.photo ? profile.photo.name : "No photo on file"}</div>
              </div>
              {profile.photo && fileLink(profile.photo.id, "Open photo")}
            </li>
          </ul>
          <h3 className="hcSubHeading">Certificates ({certificates.length})</h3>
          {certificates.length === 0 ? (
            <p className="hcMuted">No certificates.</p>
          ) : (
            <ul className="hcDocList">
              {certificates.map((d) => (
                <li key={d.id}>
                  <div>
                    <strong>{d.title}</strong>
                    <div className="hcSub">
                      {[d.issuer, d.issueDate ? `Issued ${formatDate(d.issueDate)}` : null, d.expiryDate ? `Expires ${formatDate(d.expiryDate)}` : null].filter(Boolean).join(" · ") || d.file.name}
                    </div>
                  </div>
                  {fileLink(d.file.id, "Open")}
                </li>
              ))}
            </ul>
          )}
          <h3 className="hcSubHeading">DataFlow documents ({dataflowDocs.length})</h3>
          {dataflowDocs.length === 0 ? (
            <p className="hcMuted">No DataFlow documents.</p>
          ) : (
            <ul className="hcDocList">
              {dataflowDocs.map((d) => (
                <li key={d.id}>
                  <div>
                    <strong>{d.title}</strong>
                    <div className="hcSub">{[d.issuer, d.issueDate ? `Issued ${formatDate(d.issueDate)}` : null].filter(Boolean).join(" · ") || d.file.name}</div>
                  </div>
                  {fileLink(d.file.id, "Open")}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="contentCard" aria-labelledby="hc-prof-quals">
          <h2 className="cardTitle" id="hc-prof-quals">
            Qualifications and licences
          </h2>
          <h3 className="hcSubHeading">Qualifications ({profile.educations.length})</h3>
          {profile.educations.length === 0 ? (
            <p className="hcMuted">None listed.</p>
          ) : (
            <ul className="hcPlainList">
              {profile.educations.map((e) => (
                <li key={e.id}>
                  <strong>{e.degree}</strong>
                  <div className="hcSub">
                    {e.institution}
                    {e.graduationYear ? ` · ${e.graduationYear}` : ""}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <h3 className="hcSubHeading">Licences ({profile.licenses.length})</h3>
          {profile.licenses.length === 0 ? (
            <p className="hcMuted">None listed.</p>
          ) : (
            <ul className="hcPlainList">
              {profile.licenses.map((l) => (
                <li key={l.id}>
                  <strong>{l.licenseType}</strong>
                  <div className="hcSub">
                    {l.registrationNumber} · {l.issuingAuthority}
                    {l.expiryDate ? ` · Expires ${formatDate(l.expiryDate)}` : ""}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="contentCard" aria-labelledby="hc-prof-exp">
          <h2 className="cardTitle" id="hc-prof-exp">
            Experience and languages
          </h2>
          <h3 className="hcSubHeading">Work experience ({profile.experiences.length})</h3>
          {profile.experiences.length === 0 ? (
            <p className="hcMuted">None listed.</p>
          ) : (
            <ul className="hcPlainList">
              {profile.experiences.map((x) => (
                <li key={x.id}>
                  <strong>{x.position}</strong>
                  <div className="hcSub">
                    {x.organization} · {formatDate(x.startDate)} – {x.endDate ? formatDate(x.endDate) : "Present"}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <h3 className="hcSubHeading">Languages ({profile.languages.length})</h3>
          {profile.languages.length === 0 ? <p className="hcMuted">None listed.</p> : <p>{profile.languages.map((l) => `${l.language} (${statusLabel(l.proficiency)})`).join(", ")}</p>}
        </section>

        <section className="contentCard hcWide" aria-labelledby="hc-prof-lists">
          <h2 className="cardTitle" id="hc-prof-lists">
            Lists
          </h2>
          {profile.lists.length === 0 ? (
            <p className="hcMuted">Not in any list.</p>
          ) : (
            <ul className="hcPlainList">
              {profile.lists.map((l) => (
                <li key={l.id} className="hcListRow">
                  <div>
                    <button type="button" className="hcLinkButton" onClick={() => navigate(`/healthcare-lists/${l.id}`)}>
                      {l.name}
                    </button>
                    <div className="hcSub">Added {formatDate(l.addedAt)}</div>
                  </div>
                  <button type="button" className="secondaryButton btnCompact hcDanger" onClick={() => setRemoving({ id: l.id, name: l.name })}>
                    Remove from list
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!approved && <p className="hcMuted hcHint">Registration is {statusLabel(profile.registrationStatus).toLowerCase()}, so this professional cannot be added to more lists.</p>}
        </section>
      </div>

      {addOpen && (
        <HcAddToListDialog
          profileIds={[profile.id]}
          onClose={() => setAddOpen(false)}
          onDone={(r: HcAddResult, listName) => {
            setAddOpen(false);
            setNotice(r.added ? `Added to "${listName}".` : r.alreadyInList ? `Already in "${listName}".` : "Not added: registration is not approved.");
            load();
          }}
        />
      )}
      {recommendOpen && (
        <RecommendForJobDialog
          profileId={profile.id}
          name={profile.name}
          onClose={() => setRecommendOpen(false)}
          onDone={(jobTitle) => {
            setRecommendOpen(false);
            setNotice(`Recommended for "${jobTitle}" and sent to the hospital.`);
          }}
        />
      )}
      {removing && (
        <HcDialog title="Remove from list?" onClose={() => setRemoving(null)} labelledBy="hc-remove-title">
          <p className="modalSubtitle" style={{ marginTop: 8 }}>
            {profile.name} will be removed from “{removing.name}”. The profile itself is not changed.
          </p>
          <div className="hcDialogActions">
            <button type="button" className="secondaryButton" onClick={() => setRemoving(null)} data-autofocus>
              Cancel
            </button>
            <button
              type="button"
              className="confirmRejectBtn"
              onClick={async () => {
                try {
                  await removeFromHcList(removing.id, profile.id);
                  setRemoving(null);
                  setNotice(`Removed from "${removing.name}".`);
                  load();
                } catch (e: any) {
                  setRemoving(null);
                  setActionError(e.message || "Could not remove from the list.");
                }
              }}
            >
              Remove
            </button>
          </div>
        </HcDialog>
      )}
    </div>
  );
}
