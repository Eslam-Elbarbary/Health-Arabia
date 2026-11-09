import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { addToHcList, createHcList, getHcLists, getJobSubmissions, recommendToJob } from "../api";
import type { HcAddResult, HcList, JobSubmissionItem } from "../types";
import { HcDialog } from "./HcDialog";
import { recommendResultText } from "./JobCandidatesTab";

// Dialogs used by the Talent pool page and the professional profile page.

const people = (n: number) => `${n} ${n === 1 ? "professional" : "professionals"}`;

function DialogActions({ children }: { children: ReactNode }) {
  return <div className="talentDialogActions">{children}</div>;
}

function ErrorLine({ error }: { error: string | null }) {
  return error ? <div className="appInlineError" role="alert">{error}</div> : null;
}

/** Plain-language summary of an add-to-list result. */
export function addResultText(r: HcAddResult, listName: string): string {
  return (
    `Added ${r.added} to "${listName}".` +
    (r.alreadyInList ? ` ${r.alreadyInList} already in the list.` : "") +
    (r.notApproved.length ? ` ${r.notApproved.length} not added: registration not approved.` : "") +
    (r.notFound.length ? ` ${r.notFound.length} not found.` : "")
  );
}

const NEW = "__new__";

/** Adds professionals to an existing list, or to a new list created in the same step. */
export function AddToListDialog({ profileIds, excludeListId, onClose, onDone }: { profileIds: string[]; excludeListId?: string | null; onClose: () => void; onDone: (result: HcAddResult, list: HcList) => void }) {
  const [lists, setLists] = useState<HcList[] | null>(null);
  const [choice, setChoice] = useState("");
  const [newName, setNewName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getHcLists()
      .then((all) => {
        const l = all.filter((x) => x.id !== excludeListId);
        setLists(l);
        setChoice(l.length ? l[0].id : NEW);
      })
      .catch((e) => setError(e.message || "Could not load the lists."));
  }, [excludeListId]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (choice === NEW && !newName.trim()) return setError("Give the new list a name.");
    setBusy(true);
    try {
      const list = choice === NEW ? await createHcList({ name: newName.trim() }) : lists?.find((l) => l.id === choice);
      if (!list) return setBusy(false);
      onDone(await addToHcList(list.id, profileIds), list);
    } catch (err: any) {
      setError(err.code === "NAME_EXISTS" ? "A list with this name already exists. Pick it from the list instead." : err.message || "Could not add to the list.");
      setBusy(false);
    }
  };

  return (
    <HcDialog title={`Add ${people(profileIds.length)} to a list`} onClose={onClose} labelledBy="talent-add-title">
      <form onSubmit={submit} className="talentDialogBody">
        <p className="appHint">Only approved professionals can be added. Someone already in the list is not added twice.</p>
        {lists === null && !error ? (
          <p className="uiMuted">Loading lists...</p>
        ) : (
          <fieldset className="talentChoiceList">
            <legend className="appLabel">List</legend>
            {(lists ?? []).map((l) => (
              <label key={l.id} className={`talentChoice ${choice === l.id ? "talentChoiceOn" : ""}`}>
                <input type="radio" name="talent-add-list" value={l.id} checked={choice === l.id} onChange={() => setChoice(l.id)} />
                <span className="talentChoiceName">{l.name}</span>
                <span className="talentChoiceMeta">{l.memberCount}</span>
              </label>
            ))}
            <label className={`talentChoice ${choice === NEW ? "talentChoiceOn" : ""}`}>
              <input type="radio" name="talent-add-list" value={NEW} checked={choice === NEW} onChange={() => setChoice(NEW)} />
              <span className="talentChoiceName">New list</span>
            </label>
            {choice === NEW && (
              <input className="talentInput" aria-label="New list name" placeholder="Name of the new list" maxLength={80} value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />
            )}
          </fieldset>
        )}
        <ErrorLine error={error} />
        <DialogActions>
          <button type="button" className="secondaryButton" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btnApproveAction" disabled={busy || lists === null} aria-busy={busy || undefined}>{busy ? "Adding..." : "Add to list"}</button>
        </DialogActions>
      </form>
    </HcDialog>
  );
}

/** Pick a live job, confirm, then show "n sent, m skipped (...)". Same rules as recommending from a job page. */
export function RecommendToJobDialog({ doctorIds, onClose, onDone }: { doctorIds: string[]; onClose: () => void; onDone?: (message: string) => void }) {
  const [query, setQuery] = useState("");
  const [jobs, setJobs] = useState<JobSubmissionItem[] | null>(null);
  const [choice, setChoice] = useState("");
  const [step, setStep] = useState<"pick" | "confirm" | "done">("pick");
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      setError(null);
      getJobSubmissions({ status: "PUBLISHED", search: query.trim(), limit: 20 })
        .then((r) => {
          if (cancelled) return;
          setJobs(r.jobs);
          setChoice((c) => (r.jobs.some((j) => j.id === c) ? c : r.jobs[0]?.id ?? ""));
        })
        .catch((e) => !cancelled && setError(e.message || "Could not load live jobs."));
    }, query ? 300 : 0);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query]);

  const job = jobs?.find((j) => j.id === choice) ?? null;

  const send = async () => {
    if (!job) return;
    setBusy(true);
    setError(null);
    try {
      const r = await recommendToJob(job.id, doctorIds);
      const text = recommendResultText(r.created, r.skipped);
      setResult(text);
      setStep("done");
      onDone?.(`${job.title}: ${text}`);
    } catch (err: any) {
      setError(err.message || "Could not recommend.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <HcDialog title={step === "done" ? "Recommendation sent" : `Recommend ${people(doctorIds.length)} to a job`} onClose={onClose} labelledBy="talent-rec-title" wide>
      <div className="talentDialogBody">
        {step === "pick" && (
          <>
            <p className="appHint">Only live jobs are shown. Professionals who are not approved, not available, without recorded experience or already candidates are skipped.</p>
            <div className="appsSearch talentDialogSearch">
              <svg className="appsSearchIcon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
              <input type="search" className="appsSearchInput" placeholder="Search job title or hospital" aria-label="Search live jobs" value={query} onChange={(e) => setQuery(e.target.value)} data-autofocus />
            </div>
            {jobs === null && !error ? (
              <p className="uiMuted">Loading live jobs...</p>
            ) : jobs && jobs.length === 0 ? (
              <p className="uiMuted">No live jobs{query ? " match this search" : ""}.</p>
            ) : (
              <fieldset className="talentChoiceList talentJobList">
                <legend className="uiVisuallyHidden">Live job</legend>
                {(jobs ?? []).map((j) => (
                  <label key={j.id} className={`talentChoice ${choice === j.id ? "talentChoiceOn" : ""}`}>
                    <input type="radio" name="talent-rec-job" value={j.id} checked={choice === j.id} onChange={() => setChoice(j.id)} />
                    <span className="talentChoiceText">
                      <span className="talentChoiceName">{j.title}</span>
                      <span className="talentChoiceSub">{j.facility.name} · {j.specialty} · {j.location}</span>
                    </span>
                    <span className="talentChoiceMeta">{j.referenceNumber}</span>
                  </label>
                ))}
              </fieldset>
            )}
            <ErrorLine error={error} />
            <DialogActions>
              <button type="button" className="secondaryButton" onClick={onClose}>Cancel</button>
              <button type="button" className="btnApproveAction" disabled={!job} onClick={() => setStep("confirm")}>Continue</button>
            </DialogActions>
          </>
        )}
        {step === "confirm" && job && (
          <>
            <p className="talentConfirmText">
              Send {people(doctorIds.length)} to <strong>{job.facility.name}</strong> for <strong>{job.title}</strong>?
            </p>
            <p className="appHint">They appear anonymously: the hospital sees a candidate code, job title, specialty and years of experience, never the name. Anyone who is not eligible is skipped.</p>
            <ErrorLine error={error} />
            <DialogActions>
              <button type="button" className="secondaryButton" onClick={() => setStep("pick")} disabled={busy}>Back</button>
              <button type="button" className="btnApproveAction" onClick={send} disabled={busy} aria-busy={busy || undefined}>{busy ? "Sending..." : "Send to hospital"}</button>
            </DialogActions>
          </>
        )}
        {step === "done" && (
          <>
            <div className="jobNotice jobNotice-success" role="status"><span>{result}</span></div>
            <DialogActions>
              <button type="button" className="btnApproveAction" onClick={onClose} data-autofocus>Done</button>
            </DialogActions>
          </>
        )}
      </div>
    </HcDialog>
  );
}

/** Name (+ optional description) form, used for new list, rename list, save search and rename search. */
export function NameDialog({
  title, label = "Name", initial = "", description, submitLabel, onClose, onSubmit,
}: {
  title: string; label?: string; initial?: string; description?: { initial: string } | null; submitLabel: string;
  onClose: () => void; onSubmit: (name: string, description?: string) => Promise<void>;
}) {
  const [name, setName] = useState(initial);
  const [desc, setDesc] = useState(description?.initial ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(name.trim(), description ? desc.trim() : undefined);
      onClose();
    } catch (err: any) {
      setError(err.code === "NAME_EXISTS" ? "This name is already used. Choose another one." : err.message || "Something went wrong.");
      setBusy(false);
    }
  };
  return (
    <HcDialog title={title} onClose={onClose} labelledBy="talent-name-title">
      <form onSubmit={submit} className="talentDialogBody">
        <label className="appLabel" htmlFor="talent-name">{label}</label>
        <input id="talent-name" className="talentInput" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required data-autofocus />
        {description && (
          <>
            <label className="appLabel" htmlFor="talent-desc">Description (optional)</label>
            <textarea id="talent-desc" className="appTextarea" rows={2} maxLength={500} value={desc} onChange={(e) => setDesc(e.target.value)} />
          </>
        )}
        <ErrorLine error={error} />
        <DialogActions>
          <button type="button" className="secondaryButton" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btnApproveAction" disabled={busy || !name.trim()} aria-busy={busy || undefined}>{busy ? "Saving..." : submitLabel}</button>
        </DialogActions>
      </form>
    </HcDialog>
  );
}

/** Yes/no confirmation that runs an async action and shows its error inline. */
export function ConfirmAction({ title, message, confirmLabel, danger, onClose, onConfirm }: { title: string; message: ReactNode; confirmLabel: string; danger?: boolean; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (err: any) {
      setError(err.message || "Something went wrong.");
      setBusy(false);
    }
  };
  return (
    <HcDialog title={title} onClose={onClose} labelledBy="talent-confirm-title">
      <div className="talentDialogBody">
        <div className="talentConfirmText">{message}</div>
        <ErrorLine error={error} />
        <DialogActions>
          <button type="button" className="secondaryButton" onClick={onClose} disabled={busy} data-autofocus>Cancel</button>
          <button type="button" className={danger ? "confirmRejectBtn" : "btnApproveAction"} onClick={run} disabled={busy} aria-busy={busy || undefined}>{busy ? "Working..." : confirmLabel}</button>
        </DialogActions>
      </div>
    </HcDialog>
  );
}
