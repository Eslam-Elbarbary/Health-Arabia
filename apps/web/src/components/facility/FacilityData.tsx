"use client";

import { getSession } from "@/lib/session-client";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import dynamic from "next/dynamic";
// The chat modal is only rendered after the user opens a conversation: load its code then, not with the page.
const ThreePartyChatModal = dynamic(() => import("@/components/chat/ThreePartyChatModal").then((m) => m.ThreePartyChatModal), { ssr: false });
import { RevealedProfileModal } from "./RevealedProfileModal";

/** CLOSED = closed without hire (one neutral status for the archive; the API never says who closed it or why). */
export type CandidateStatus = "FORWARDED" | "SELECTED" | "HIRED" | "CLOSED";
export type RecruitmentStage = "MATCHING" | "DISCUSSION" | "OFFER" | "COMPLETED";

export interface CandidateRequestProgress {
  id: string;
  quantity: number;
  note: string | null;
  requestedAt: string;
  delivered: number;
  fulfilled: boolean;
}

export interface FacilityCandidate {
  candidateId: string;
  candidateCode: string;
  title: string;
  specialty: string;
  // Professional level (not identifying) and how it relates to the level the job asks for; null = unknown (legacy)
  level?: string | null;
  levelMatchesJob?: boolean | null;
  yearsOfExperience: number;
  status: CandidateStatus;
  receivedAt: string;
  isIdentityReleased?: boolean;
  hireRequestItemId?: string | null;
  hireRequestStatus?: string | null;
  offerStatus?: "PENDING" | "ACCEPTED" | "DECLINED" | "WITHDRAWN" | null;
  offeredAt?: string | null;
  offerRespondedAt?: string | null;
  identityReleaseStatus?: string | null;
  conversationId?: string | null;
  conversationStatus?: string | null;
  completedAt?: string | null;
  // Recruitment V2 state, derived by the API (lib/recruitment.ts). Actions are hints; the API re-checks.
  stage: RecruitmentStage;
  outcome: "HIRED" | "CLOSED_WITHOUT_HIRE" | null;
  permissions: { doctorIdentityVisible: boolean; hospitalIdentityVisible: boolean; communicationEnabled: boolean };
  waitingFor: "ADMIN" | "HOSPITAL" | "DOCTOR" | null;
  nextAction: string | null;
  availableActions: string[];
  // Added on the client
  jobId: string;
  jobTitle: string;
  jobRef: string;
  jobStatus: string;
}

export interface FacilityJob {
  id: string;
  referenceNumber: string;
  title: string;
  status: string;
  reviewNote: string | null;
  submittedAt: string | null;
  publishedAt: string | null;
  specialty: string;
  location: string;
  positions: number | null;
  salary: string;
  employmentType: string;
  isUrgent: boolean;
  applicantsCount: number;
  moreCandidatesRequestedAt?: string | null;
  candidateRequest?: CandidateRequestProgress | null;
}

export interface FacilityNotification {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  readAt: string | null;
  type: string;
}

interface DashboardJson {
  facility: { id: string; name: string; officerName: string; logoUrl: string | null };
  accountStatus?: string;
  canManageApplicants?: boolean;
  notifications: FacilityNotification[];
  lastAddedJobs: Array<{ id: string; moreCandidatesRequestedAt?: string | null }>;
  jobsWithApplicants: Array<{
    jobId: string;
    jobRef: string;
    jobTitle: string;
    jobStatus: string;
    moreCandidatesRequestedAt: string | null;
    applicants: Omit<FacilityCandidate, "jobId" | "jobTitle" | "jobRef" | "jobStatus">[];
  }>;
}

// A hospital may ask for more candidates on a job once every 24 hours.
export const MORE_CANDIDATES_COOLDOWN_MS = 24 * 60 * 60 * 1000;

type Toast = { tone: "ok" | "error"; text: string } | null;

interface FacilityCtx {
  loading: boolean;
  error: string | null;
  facility: DashboardJson["facility"] | null;
  accountStatus: string;
  canManage: boolean;
  jobs: FacilityJob[];
  candidates: FacilityCandidate[];
  notifications: FacilityNotification[];
  moreRequestedAt: Record<string, string | null>;
  /** Quantity-based requests are live (prepared migration applied). */
  quantityRequests: boolean;
  refresh: () => Promise<void>;
  toast: Toast;
  setToast: (t: Toast) => void;
  busy: string | null;
  requestHire: (candidateIds: string[]) => Promise<boolean>;
  markNotInterested: (candidateId: string, reason: string) => Promise<boolean>;
  makeOffer: (itemId: string, note: string) => Promise<boolean>;
  withdrawOffer: (itemId: string) => Promise<boolean>;
  requestMore: (jobId: string, quantity?: number, note?: string) => Promise<boolean>;
  closeJob: (jobId: string, title: string) => Promise<void>;
  moreRetryAt: (jobId: string) => string | null;
  openProfile: (candidateId: string) => void;
  openChat: (conversationId: string) => void;
}

const Ctx = createContext<FacilityCtx | null>(null);

export function useFacility() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useFacility must be used inside FacilityDataProvider");
  return v;
}

async function readJson(res: Response) {
  return res.json().catch(() => ({}));
}

export function FacilityDataProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dash, setDash] = useState<DashboardJson | null>(null);
  const [jobs, setJobs] = useState<FacilityJob[]>([]);
  const [quantityRequests, setQuantityRequests] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sessionRetry, setSessionRetry] = useState<Record<string, string>>({});
  const [profile, setProfile] = useState<{ candidateId: string; data: any } | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [dRes, jRes] = await Promise.all([
      fetch("/api/facility/dashboard", { credentials: "include" }),
      fetch("/api/facility/jobs", { credentials: "include" }),
    ]);
    if (!dRes.ok) throw new Error("Unable to load your dashboard. Please refresh the page.");
    setDash(await dRes.json());
    if (jRes.ok) {
      const jj = await jRes.json();
      setJobs(jj.jobs ?? []);
      setQuantityRequests(!!jj.candidateRequestsEnabled);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Session check and dashboard data in parallel; the data APIs authorize on their own. A failed load only
        // matters once the session is confirmed to be a hospital (otherwise we redirect, as before).
        const [session, loadError] = await Promise.all([getSession(), load().then(() => null, (e: unknown) => e)]);
        if (session.user?.role !== "FACILITY") {
          router.replace(`/login/facility?returnTo=${encodeURIComponent(pathname || "/dashboard/facility")}`);
          return;
        }
        if (loadError) throw loadError;
      } catch (e: any) {
        if (!cancelled) setError(e.message || "Something went wrong.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Load once for the whole dashboard; pages call refresh() after actions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refresh = useCallback(async () => {
    try {
      await load();
    } catch (e: any) {
      setToast({ tone: "error", text: e.message });
    }
  }, [load]);

  // Keep numbers fresh when moving between dashboard pages (e.g. after posting a job).
  const firstPath = React.useRef(pathname);
  useEffect(() => {
    if (firstPath.current === pathname) return;
    firstPath.current = pathname;
    load().catch(() => {});
  }, [pathname, load]);

  // Permissions can be revoked at any time. Refresh on focus and every minute, and drop private data the fresh
  // state no longer allows (an open profile, an open chat) instead of leaving it on screen.
  useEffect(() => {
    const tick = () => document.visibilityState === "visible" && load().catch(() => {});
    document.addEventListener("visibilitychange", tick);
    const t = window.setInterval(tick, 60_000);
    return () => {
      document.removeEventListener("visibilitychange", tick);
      window.clearInterval(t);
    };
  }, [load]);

  const candidates = useMemo<FacilityCandidate[]>(
    () =>
      (dash?.jobsWithApplicants ?? []).flatMap((g) =>
        g.applicants.map((a) => ({ ...a, jobId: g.jobId, jobTitle: g.jobTitle, jobRef: g.jobRef, jobStatus: g.jobStatus }))
      ),
    [dash]
  );

  const knownChats = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!dash) return;
    const now = new Set(candidates.map((c) => c.conversationId).filter((x): x is string => !!x));
    setChatId((id) => (id && knownChats.current.has(id) && !now.has(id) ? null : id));
    knownChats.current = now;
    setProfile((p) => {
      if (!p) return p;
      const c = candidates.find((x) => x.candidateId === p.candidateId);
      const allowed = !!c && (c.availableActions.includes("VIEW_PROFILE") || (c.outcome === "HIRED" && c.permissions.doctorIdentityVisible));
      return allowed ? p : null;
    });
  }, [dash, candidates]);

  const moreRequestedAt = useMemo(() => {
    const out: Record<string, string | null> = {};
    for (const j of dash?.lastAddedJobs ?? []) out[j.id] = j.moreCandidatesRequestedAt ?? null;
    for (const g of dash?.jobsWithApplicants ?? []) out[g.jobId] = g.moreCandidatesRequestedAt ?? out[g.jobId] ?? null;
    for (const j of jobs) out[j.id] = j.moreCandidatesRequestedAt ?? out[j.id] ?? null;
    return out;
  }, [dash, jobs]);

  const moreRetryAt = useCallback(
    (jobId: string) => {
      const server = moreRequestedAt[jobId] ? new Date(moreRequestedAt[jobId]!).getTime() + MORE_CANDIDATES_COOLDOWN_MS : 0;
      const local = sessionRetry[jobId] ? new Date(sessionRetry[jobId]).getTime() : 0;
      const at = Math.max(server, local);
      return at > Date.now() ? new Date(at).toISOString() : null;
    },
    [moreRequestedAt, sessionRetry]
  );

  // One hire request per job (the API takes a single jobId).
  const requestHire = useCallback(
    async (candidateIds: string[]) => {
      const byJob = new Map<string, string[]>();
      for (const id of candidateIds) {
        const c = candidates.find((x) => x.candidateId === id);
        if (!c) continue;
        byJob.set(c.jobId, [...(byJob.get(c.jobId) ?? []), id]);
      }
      setBusy("hire");
      try {
        for (const [jobId, ids] of byJob) {
          const res = await fetch("/api/facility/hire-requests", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ jobId, candidateIds: ids }),
          });
          const json = await readJson(res);
          if (!res.ok) throw new Error(json.message || "Could not send the hire request.");
        }
        const n = candidateIds.length;
        setToast({
          tone: "ok",
          text: `Marked ${n} candidate${n === 1 ? "" : "s"} as interested. Health Arabia will review and share the profile with you here.`,
        });
        await refresh();
        return true;
      } catch (e: any) {
        setToast({ tone: "error", text: e.message });
        await refresh();
        return false;
      } finally {
        setBusy(null);
      }
    },
    [candidates, refresh]
  );

  // Final for this job: the candidate moves to the Completed archive. The reason stays internal.
  const markNotInterested = useCallback(
    async (candidateId: string, reason: string) => {
      setBusy(`ni:${candidateId}`);
      try {
        const res = await fetch(`/api/facility/candidates/${candidateId}/not-interested`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ reason: reason || undefined }),
        });
        const json = await readJson(res);
        if (!res.ok) throw new Error(json.message || "Could not save your decision.");
        setToast({ tone: "ok", text: "Marked as not interested." });
        await refresh();
        return true;
      } catch (e: any) {
        setToast({ tone: "error", text: e.message });
        await refresh();
        return false;
      } finally {
        setBusy(null);
      }
    },
    [refresh]
  );

  // Employment offer to a candidate Health Arabia disclosed. Only the candidate answers it.
  const makeOffer = useCallback(
    async (itemId: string, note: string) => {
      setBusy(`offer:${itemId}`);
      try {
        const res = await fetch(`/api/facility/hire-requests/items/${itemId}/offer`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ note }),
        });
        const json = await readJson(res);
        if (!res.ok) throw new Error(json.message || "Could not send the offer.");
        setToast({ tone: "ok", text: "Offer sent. The candidate will accept or decline it from their account." });
        await refresh();
        return true;
      } catch (e: any) {
        setToast({ tone: "error", text: e.message });
        return false;
      } finally {
        setBusy(null);
      }
    },
    [refresh]
  );

  const withdrawOffer = useCallback(
    async (itemId: string) => {
      setBusy(`offer:${itemId}`);
      try {
        const res = await fetch(`/api/facility/hire-requests/items/${itemId}/offer/withdraw`, { method: "POST", credentials: "include" });
        const json = await readJson(res);
        if (!res.ok) throw new Error(json.message || "Could not withdraw the offer.");
        setToast({ tone: "ok", text: "Offer withdrawn." });
        await refresh();
        return true;
      } catch (e: any) {
        setToast({ tone: "error", text: e.message });
        await refresh();
        return false;
      } finally {
        setBusy(null);
      }
    },
    [refresh]
  );

  const requestMore = useCallback(
    async (jobId: string, quantity?: number, note?: string) => {
      setBusy(`more:${jobId}`);
      try {
        const res = await fetch(`/api/facility/jobs/${jobId}/request-more-candidates`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(quantity ? { quantity, note: note || undefined } : {}),
        });
        const json = await readJson(res);
        if (res.status === 429 && json.retryAt) {
          setSessionRetry((p) => ({ ...p, [jobId]: json.retryAt }));
          throw new Error(json.message || "You can ask again later.");
        }
        if (!res.ok) throw new Error(json.message || "Could not request more candidates.");
        const at = new Date(json.moreCandidatesRequestedAt || Date.now()).getTime() + MORE_CANDIDATES_COOLDOWN_MS;
        setSessionRetry((p) => ({ ...p, [jobId]: new Date(at).toISOString() }));
        setToast({
          tone: "ok",
          text: quantity
            ? `Request sent for ${quantity} more candidate${quantity === 1 ? "" : "s"}. You can follow the progress on this job.`
            : "Request sent. Our team will look for more candidates for this job.",
        });
        await refresh();
        return true;
      } catch (e: any) {
        setToast({ tone: "error", text: e.message });
        return false;
      } finally {
        setBusy(null);
      }
    },
    [refresh]
  );

  const closeJob = useCallback(
    async (jobId: string, title: string) => {
      if (!confirm(`Close "${title}"? It stops receiving candidates. This cannot be undone.`)) return;
      setBusy(`close:${jobId}`);
      try {
        const res = await fetch(`/api/facility/jobs/${jobId}/close`, { method: "POST", credentials: "include" });
        const json = await readJson(res);
        if (!res.ok) throw new Error(json.message || "Could not close the job.");
        setToast({ tone: "ok", text: `"${title}" is closed.` });
        await refresh();
      } catch (e: any) {
        setToast({ tone: "error", text: e.message });
      } finally {
        setBusy(null);
      }
    },
    [refresh]
  );

  const openProfile = useCallback(async (candidateId: string) => {
    setBusy(`profile:${candidateId}`);
    try {
      const res = await fetch(`/api/facility/candidates/${candidateId}/revealed-profile`, { credentials: "include" });
      const json = await readJson(res);
      if (!res.ok) throw new Error(json.message || "Could not load the candidate profile.");
      setProfile({ candidateId, data: json.revealedProfile });
    } catch (e: any) {
      setToast({ tone: "error", text: e.message });
    } finally {
      setBusy(null);
    }
  }, []);

  const value: FacilityCtx = {
    loading,
    error,
    facility: dash?.facility ?? null,
    accountStatus: dash?.accountStatus ?? "APPROVED",
    canManage: dash?.canManageApplicants !== false,
    jobs,
    candidates,
    notifications: dash?.notifications ?? [],
    moreRequestedAt,
    quantityRequests,
    refresh,
    toast,
    setToast,
    busy,
    requestHire,
    markNotInterested,
    makeOffer,
    withdrawOffer,
    requestMore,
    closeJob,
    moreRetryAt,
    openProfile,
    openChat: setChatId,
  };

  return (
    <Ctx.Provider value={value}>
      {children}
      {profile && (
        <RevealedProfileModal
          profile={profile.data}
          onClose={() => setProfile(null)}
          onChat={(id) => {
            setProfile(null);
            setChatId(id);
          }}
        />
      )}
      {chatId && <ThreePartyChatModal conversationId={chatId} currentUserRole="FACILITY" onClose={() => setChatId(null)} />}
    </Ctx.Provider>
  );
}
