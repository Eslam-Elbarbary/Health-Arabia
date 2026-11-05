"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Briefcase,
  People,
  Profile2User,
  Location,
  Moneys,
  ArrowRight,
  TickCircle,
  CloseCircle,
  Messages1,
  Eye,
  DocumentDownload,
} from "iconsax-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { PortalError, PortalLoading } from "@/components/portal/PortalStates";
import { SiteFooter } from "@/components/site/SiteFooter";
import { defaultFooterContent, portalHeaderContent } from "@/lib/home-content";
import { ThreePartyChatModal } from "@/components/chat/ThreePartyChatModal";
import { FacilityPlanPanel } from "@/components/plans/FacilityPlanPanel";
import styles from "@/components/portal/portal.module.css";

type CandidateStatus = "FORWARDED" | "SELECTED" | "HIRED";

// A hospital may ask for more candidates on a job once every 24 hours.
const MORE_CANDIDATES_COOLDOWN_MS = 24 * 60 * 60 * 1000;

const formatRetryAt = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

interface FacilityDashboardData {
  facility: {
    id: string;
    name: string;
    officerName: string;
    logoUrl: string | null;
  };
  stats: {
    activeJobs: number;
    totalApplicants: number;
    recentApplicants: number;
  };
  // Last 6 calendar months, oldest first. admitted = candidates received that month;
  // completed = of those, candidates hired (the only final outcome a hospital sees).
  analytics: Array<{
    month: string;
    label: string;
    year: number;
    admitted: number;
    completed: number;
  }>;
  lastAddedJobs: Array<{
    id: string;
    ref: string;
    title: string;
    status?: string;
    reviewNote?: string | null;
    submittedAt?: string | null;
    publishedAt?: string | null;
    facilityName: string;
    description: string;
    location: string;
    salary: string;
    employmentType: string;
    isUrgent: boolean;
    applicantsCount: number;
    moreCandidatesRequestedAt?: string | null;
  }>;
  // Candidates the platform sent to this hospital (FORWARDED / SELECTED / HIRED), anonymous fields only.
  availableApplicants: Array<{
    candidateId: string;
    jobId: string;
    jobTitle: string;
    candidateCode: string;
    title: string;
    specialty: string;
    yearsOfExperience: number;
    experienceText: string;
    status: CandidateStatus;
    receivedAt: string;
  }>;
  jobsWithApplicants: Array<{
    jobId: string;
    jobRef: string;
    jobTitle: string;
    jobStatus: string;
    moreCandidatesRequestedAt: string | null;
    totalApplicants: number;
    applicants: Array<{
      candidateId: string;
      candidateCode: string;
      title: string;
      specialty: string;
      yearsOfExperience: number;
      status: CandidateStatus;
      receivedAt: string;
      hireRequestItemId?: string | null;
      isIdentityReleased?: boolean;
      hireRequestStatus?: string | null;
      doctorConsentStatus?: string | null;
      identityReleaseStatus?: string | null;
      conversationId?: string | null;
      conversationStatus?: string | null;
    }>;
  }>;
  accountStatus?: string;
  canManageApplicants?: boolean;
  notifications: Array<{
    id: string;
    title: string;
    body: string;
    createdAt: string;
    readAt: string | null;
    type: string;
  }>;
}

export default function FacilityDashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<FacilityDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Applicant Selection & Batch Hire Request
  const [selectedApplicantIds, setSelectedApplicantIds] = useState<string[]>([]);
  const [submittingHireRequest, setSubmittingHireRequest] = useState(false);
  const [hireRequestSuccess, setHireRequestSuccess] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<FacilityDashboardData["notifications"]>([]);
  const [activeChatConversationId, setActiveChatConversationId] = useState<string | null>(null);
  const [revealedCandidateModal, setRevealedCandidateModal] = useState<any | null>(null);
  const [loadingRevealedCandidate, setLoadingRevealedCandidate] = useState(false);
  // Per-job "Request more candidates" retry time learned this session (from a send or a 429).
  const [moreRetryAt, setMoreRetryAt] = useState<Record<string, string>>({});
  const [jobActionBusy, setJobActionBusy] = useState<string | null>(null);

  useEffect(() => {
    async function loadDashboard() {
      try {
        setLoading(true);
        setError(null);

        // Verify active session & role
        const sessionRes = await fetch("/api/auth/me", { credentials: "include" });
        if (!sessionRes.ok) {
          router.replace("/login/facility?returnTo=/dashboard/facility");
          return;
        }
        const sessionData = await sessionRes.json();
        if (sessionData.user?.role !== "FACILITY") {
          router.replace("/login/facility?returnTo=/dashboard/facility");
          return;
        }

        const res = await fetch("/api/facility/dashboard", { credentials: "include" });
        if (!res.ok) {
          throw new Error("Unable to load facility dashboard.");
        }
        const json = await res.json();
        setData(json);
        setNotifications(json.notifications || []);
      } catch (err: any) {
        console.error(err);
        setError(err.message || "An unexpected error occurred.");
      } finally {
        setLoading(false);
      }
    }

    loadDashboard();
  }, [router]);

  const toggleSelectApplicant = (candidateId: string) => {
    setSelectedApplicantIds((prev) =>
      prev.includes(candidateId) ? prev.filter((id) => id !== candidateId) : [...prev, candidateId]
    );
  };

  const refreshDashboard = async () => {
    const refreshRes = await fetch("/api/facility/dashboard", { credentials: "include" });
    if (refreshRes.ok) {
      const json = await refreshRes.json();
      setData(json);
    }
  };

  const handleSubmitHireRequest = async (candidateIds: string[], jobId: string) => {
    if (!data || candidateIds.length === 0 || !jobId) return;
    try {
      setSubmittingHireRequest(true);

      const res = await fetch("/api/facility/hire-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          jobId,
          candidateIds,
          note: "Standard clinical hire request initiated via Facility Portal.",
        }),
      });

      const resData = await res.json();
      if (!res.ok) {
        throw new Error(resData.message || "Failed to submit hire request.");
      }

      const n = candidateIds.length;
      setHireRequestSuccess(
        `Hire request sent for ${n} candidate${n === 1 ? "" : "s"}. The platform coordination team has been notified.`
      );
      setSelectedApplicantIds((prev) => prev.filter((id) => !candidateIds.includes(id)));
      await refreshDashboard();
    } catch (err: any) {
      alert(err.message || "An error occurred while submitting the hire request.");
    } finally {
      setSubmittingHireRequest(false);
    }
  };

  // When the job can next ask for more candidates (ISO), or null when it can ask now.
  const moreCandidatesRetryAt = (jobId: string): string | null => {
    // Jobs with no candidates are not in jobsWithApplicants; fall back to the jobs list.
    const requestedAt =
      data?.jobsWithApplicants.find((g) => g.jobId === jobId)?.moreCandidatesRequestedAt ??
      data?.lastAddedJobs.find((j) => j.id === jobId)?.moreCandidatesRequestedAt;
    const fromServer = requestedAt ? new Date(requestedAt).getTime() + MORE_CANDIDATES_COOLDOWN_MS : 0;
    const fromSession = moreRetryAt[jobId] ? new Date(moreRetryAt[jobId]).getTime() : 0;
    const retryAt = Math.max(fromServer, fromSession);
    return retryAt > Date.now() ? new Date(retryAt).toISOString() : null;
  };

  const handleRequestMoreCandidates = async (jobId: string) => {
    try {
      setJobActionBusy(jobId);
      const res = await fetch(`/api/facility/jobs/${jobId}/request-more-candidates`, {
        method: "POST",
        credentials: "include",
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 429 && json.retryAt) {
        setMoreRetryAt((prev) => ({ ...prev, [jobId]: json.retryAt }));
        return;
      }
      if (!res.ok) throw new Error(json.message || "Unable to request more candidates.");
      const requestedAt = json.moreCandidatesRequestedAt || new Date().toISOString();
      setMoreRetryAt((prev) => ({
        ...prev,
        [jobId]: new Date(new Date(requestedAt).getTime() + MORE_CANDIDATES_COOLDOWN_MS).toISOString(),
      }));
      setHireRequestSuccess("Request sent. The platform team will look for more candidates for this job.");
    } catch (err: any) {
      alert(err.message || "Unable to request more candidates.");
    } finally {
      setJobActionBusy(null);
    }
  };

  const handleCloseJob = async (jobId: string, jobTitle: string) => {
    if (!confirm(`Close "${jobTitle}"? The job stops taking candidates and this cannot be undone.`)) return;
    try {
      setJobActionBusy(jobId);
      const res = await fetch(`/api/facility/jobs/${jobId}/close`, { method: "POST", credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || "Unable to close the job.");
      setHireRequestSuccess(`Job closed. "${jobTitle}" no longer takes new candidates.`);
      await refreshDashboard();
    } catch (err: any) {
      alert(err.message || "Unable to close the job.");
    } finally {
      setJobActionBusy(null);
    }
  };

  // "Request more candidates" + "Close job" for a PUBLISHED job.
  const renderJobActions = (jobId: string, jobTitle: string) => {
    const retryAt = moreCandidatesRetryAt(jobId);
    const busy = jobActionBusy === jobId;
    const locked = busy || data?.canManageApplicants === false;
    return (
      <div className={styles.jobActionsRow}>
        <button
          type="button"
          className={styles.hireRequestBtn}
          disabled={locked || retryAt !== null}
          onClick={() => handleRequestMoreCandidates(jobId)}
        >
          Request more candidates
        </button>
        <button
          type="button"
          className={styles.btnDangerOutline}
          disabled={locked}
          onClick={() => handleCloseJob(jobId, jobTitle)}
        >
          Close job
        </button>
        {retryAt && (
          <span className={styles.applicantMeta}>Next request available {formatRetryAt(retryAt)}</span>
        )}
      </div>
    );
  };

  const handleOpenRevealedCandidate = async (candidateId: string) => {
    try {
      setLoadingRevealedCandidate(true);
      const res = await fetch(`/api/facility/candidates/${candidateId}/revealed-profile`, {
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Unable to load candidate details.");
      setRevealedCandidateModal(json.revealedProfile);
    } catch (err: any) {
      alert(err.message || "Failed to load candidate revealed profile.");
    } finally {
      setLoadingRevealedCandidate(false);
    }
  };

  // Escape closes the revealed-candidate dialog
  useEffect(() => {
    if (!revealedCandidateModal) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setRevealedCandidateModal(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [revealedCandidateModal]);

  const formatTimeAgo = (dateStr: string) => {
    const diffHours = Math.round((Date.now() - new Date(dateStr).getTime()) / (1000 * 60 * 60));
    if (diffHours < 1) return "Just now";
    if (diffHours === 1) return "1 hour ago";
    if (diffHours < 24) return `${diffHours} hours ago`;
    const diffDays = Math.round(diffHours / 24);
    if (diffDays === 1) return "1 day ago";
    return `${diffDays} days ago`;
  };


  return (
    <div className={styles.portalContainer}>
      <SiteHeader content={portalHeaderContent} activeHref="/dashboard/facility" />

      <main className={styles.portalMain}>
        {loading ? (
          <PortalLoading label="Loading institutional dashboard..." />
        ) : error ? (
          <PortalError title="Unable to load dashboard" message={error} />
        ) : data ? (
          <>
            {/* Success Alert Banner for Hire Request */}
            {hireRequestSuccess && (
              <div className={`${styles.notice} ${styles.noticeSuccess}`} role="status">
                <TickCircle size={22} color="currentColor" variant="Bold" />
                <p className={`${styles.noticeBody} ${styles.noticeText}`}>{hireRequestSuccess}</p>
                <button
                  type="button"
                  onClick={() => setHireRequestSuccess(null)}
                  className={styles.noticeDismiss}
                  aria-label="Dismiss message"
                >
                  <CloseCircle size={20} color="currentColor" />
                </button>
              </div>
            )}

            {/* Welcome Banner matching Figma 440:2294 */}
            <div className={styles.pageHeader}>
              <h1 className={styles.pageTitle}>Welcome, {data.facility.name}</h1>
              <p className={styles.pageSubtitle}>
                Manage your healthcare hiring process and connect with qualified medical professionals.
              </p>
            </div>

            {/* 3 Stat Cards Across Top */}
            <div className={styles.statCardsGrid} data-reveal-stagger>
              <div className={styles.statCard}>
                <div className={styles.statIconWrap}>
                  <Briefcase size={24} color="currentColor" variant="Outline" />
                </div>
                <div className={styles.statInfo}>
                  <span className={styles.statLabel}>Active Jobs</span>
                  <span className={styles.statValue}>{data.stats.activeJobs}</span>
                </div>
              </div>

              <div className={styles.statCard}>
                <div className={styles.statIconWrap}>
                  <People size={24} color="currentColor" variant="Outline" />
                </div>
                <div className={styles.statInfo}>
                  <span className={styles.statLabel}>Total Candidates</span>
                  <span className={styles.statValue}>{data.stats.totalApplicants}</span>
                </div>
              </div>

              <div className={styles.statCard}>
                <div className={styles.statIconWrap}>
                  <Profile2User size={24} color="currentColor" variant="Outline" />
                </div>
                <div className={styles.statInfo}>
                  <span className={styles.statLabel}>Recent Candidates</span>
                  <span className={styles.statValue}>{data.stats.recentApplicants}</span>
                </div>
              </div>
            </div>

            {/* Hospital plan: hospitals work under a plan (not in Figma; reuses the portal card styling) */}
            <FacilityPlanPanel />

            {/* Main 2-Column Grid */}
            <div className={`${styles.dashboardGrid} ${styles.dashboardGridFacility}`}>
              {/* Left Column */}
              <div className={styles.mainColumn}>
                {/* CANDIDATES OVERVIEW Card */}
                <div className={`${styles.panelCard} ${styles.chartPanel}`}>
                  <div className={styles.chartPanelHead}>
                    <div>
                      <h2 className={styles.panelTitle}>
                        Candidates Overview
                      </h2>
                      <p className={styles.chartSubtitle}>
                        Candidates received per month
                        {data.analytics.length > 0
                          ? ` (${data.analytics[0].label} ${data.analytics[0].year} – ${
                              data.analytics[data.analytics.length - 1].label
                            } ${data.analytics[data.analytics.length - 1].year})`
                          : ""}
                      </p>
                    </div>

                    <div className={styles.chartLegend}>
                      <div>
                        <span className={styles.legendDotTeal} /> Received
                      </div>
                      <div>
                        <span className={styles.legendDotSlate} /> Hired
                      </div>
                    </div>
                  </div>

                  {/* Visual Bar Chart: real monthly counts, scaled to the largest month */}
                  {(() => {
                    const totalAdmitted = data.analytics.reduce((sum, m) => sum + m.admitted, 0);
                    if (totalAdmitted === 0) {
                      return (
                        <div className={`${styles.barChartContainer} ${styles.barChartEmpty}`} role="status">
                          <p className={styles.mutedText}>
                            {data.analytics.length === 0
                              ? "Candidate analytics are available once your facility account is approved."
                              : "No candidates received in this period yet."}
                          </p>
                        </div>
                      );
                    }
                    const maxVal = Math.max(1, ...data.analytics.map((m) => Math.max(m.admitted, m.completed)));
                    const summary = data.analytics
                      .map((m) => `${m.label} ${m.year}: ${m.admitted} received, ${m.completed} hired`)
                      .join("; ");
                    return (
                      <div className={styles.barChartContainer} role="img" aria-label={`Candidates per month. ${summary}`}>
                        {data.analytics.map((item) => {
                          const tealHeight = Math.round((item.admitted / maxVal) * 100);
                          const slateHeight = Math.round((item.completed / maxVal) * 100);
                          return (
                            <div key={item.month} className={styles.chartColumn}>
                              <div className={styles.barsGroup}>
                                <div
                                  className={styles.barTeal}
                                  style={{ height: `${tealHeight}%` }}
                                  title={`${item.label} ${item.year} · Admitted (received): ${item.admitted}`}
                                />
                                <div
                                  className={styles.barSlate}
                                  style={{ height: `${slateHeight}%` }}
                                  title={`${item.label} ${item.year} · Completed (final outcome): ${item.completed}`}
                                />
                              </div>
                              <span className={styles.chartDayLabel}>{item.label}</span>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>

                {/* LAST ADDED JOBS Section */}
                <div>
                  <div className={styles.sectionHeader}>
                    <h2 className={styles.sectionTitle}>Last Added Jobs</h2>
                    <Link href="/jobs" className={styles.sectionActionLink}>
                      View all
                    </Link>
                  </div>

                  {data.lastAddedJobs.length === 0 ? (
                    <p className={styles.emptyInline}>
                      No jobs yet. <Link href="/request-medical-staff">Request medical staff</Link> to post your first job.
                    </p>
                  ) : (
                  <div className={styles.jobCardsList} data-reveal-stagger>
                    {data.lastAddedJobs.map((job) => (
                      <div key={job.id} className={styles.jobCard}>
                        <div className={styles.jobCardTopRow}>
                          <div className={styles.jobStatusRow}>
                            <span className={styles.jobRef}>{job.ref}</span>
                            {job.status === "PENDING_REVIEW" && <span className={`${styles.badge} ${styles.badgeWarning}`}>Pending platform review</span>}
                            {job.status === "PUBLISHED" && <span className={`${styles.badge} ${styles.badgeSuccess}`}>Published</span>}
                            {job.status === "CHANGES_REQUESTED" && <span className={`${styles.badge} ${styles.badgeWarning}`}>Changes requested</span>}
                            {job.status === "REJECTED" && <span className={`${styles.badge} ${styles.badgeDanger}`}>Rejected</span>}
                            {job.status === "CLOSED" && <span className={`${styles.badge} ${styles.badgeNeutral}`}>Closed</span>}
                          </div>
                          <span className={styles.jobTypePill}>{job.employmentType}</span>
                        </div>

                        {job.status === "CHANGES_REQUESTED" && job.reviewNote && (
                          <div role="note" className={`${styles.notice} ${styles.noticeWarning} ${styles.noticeCompact}`}>
                            <p className={styles.noticeText}>
                              <strong>The platform asked for changes:</strong> {job.reviewNote}
                            </p>
                          </div>
                        )}

                        {job.status === "REJECTED" && job.reviewNote && (
                          <div role="note" className={`${styles.notice} ${styles.noticeDanger} ${styles.noticeCompact}`}>
                            <p className={styles.noticeText}>
                              <strong>Review Feedback:</strong> {job.reviewNote}
                            </p>
                          </div>
                        )}

                        <div className={styles.jobCardMain}>
                          <h3 className={styles.jobTitle}>{job.title}</h3>
                          <span className={styles.jobFacilityName}>{job.facilityName}</span>
                          <p className={styles.jobDescription}>{job.description}</p>
                        </div>

                        <div className={styles.jobMetaRow}>
                          <div className={styles.jobMetaItem}>
                            <Location size={18} color="#5b6e84" variant="Outline" />
                            <span>{job.location}</span>
                          </div>
                          <div className={styles.jobMetaItem}>
                            <Moneys size={18} color="#5b6e84" variant="Outline" />
                            <span>{job.salary}</span>
                          </div>
                        </div>

                        <div className={styles.jobCardFooter}>
                          {job.isUrgent ? (
                            <span className={styles.urgentBadge}>
                              <span>🔥</span> Urgently Hiring
                            </span>
                          ) : (
                            <div />
                          )}
                          {job.status === "PUBLISHED" ? (
                            <Link href={`/jobs/${job.id}`} className={styles.jobActionLink}>
                              View public details <ArrowRight size={16} color="currentColor" />
                            </Link>
                          ) : job.status === "CHANGES_REQUESTED" ? (
                            <Link href={`/dashboard/facility/jobs/${job.id}/edit`} className={styles.jobActionLink}>
                              Edit and resubmit <ArrowRight size={16} color="currentColor" />
                            </Link>
                          ) : (
                            <span className={styles.jobStateText}>
                              {job.status === "PENDING_REVIEW"
                                ? "Under platform review"
                                : job.status === "REJECTED"
                                  ? "Submission rejected"
                                  : job.status === "CLOSED"
                                    ? "Closed"
                                    : "Not published"}
                            </span>
                          )}
                        </div>

                        {/* Jobs with candidates carry these actions in the Candidates panel instead. */}
                        {job.status === "PUBLISHED" &&
                          !data.jobsWithApplicants.some((g) => g.jobId === job.id) &&
                          renderJobActions(job.id, job.title)}
                      </div>
                    ))}
                  </div>
                  )}
                </div>
              </div>

              {/* Right Column */}
              <div className={styles.sidebarColumn}>
                {/* Notifications Panel */}
                <div className={styles.panelCard}>
                  <div className={styles.panelHeader}>
                    <span className={styles.panelTitle}>Notifications</span>
                    {notifications.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setNotifications([])}
                        className={styles.panelActionBtn}
                      >
                        Clear All
                      </button>
                    )}
                  </div>

                  {notifications.length === 0 ? (
                    <p className={styles.emptyInline}>No new notifications.</p>
                  ) : (
                    <div className={styles.notificationList} data-reveal-stagger>
                      {notifications.map((n) => (
                        <div key={n.id} className={styles.notificationItem}>
                          <div className={styles.notificationTop}>
                            {!n.readAt && <span className={styles.unreadDot} />}
                            <span className={styles.notificationText}>{n.title}</span>
                          </div>
                          <span className={styles.notificationTime}>{formatTimeAgo(n.createdAt)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* CANDIDATES Panel (grouped under each job). Only candidates the platform sent; no source shown. */}
                <div className={styles.panelCard} id="applicants">
                  <div className={styles.panelHeader}>
                    <span className={styles.panelTitle}>Candidates</span>
                    <span className={styles.panelHint}>Grouped by Job Requisition</span>
                  </div>

                  {/* Account Status Alert if not approved */}
                  {data.canManageApplicants === false && (
                    <div className={`${styles.notice} ${styles.noticeWarning} ${styles.noticeCompact}`} role="status">
                      <p className={styles.noticeText}>
                        Your facility account is awaiting platform approval. Candidates appear here once it is approved.
                      </p>
                    </div>
                  )}

                  {data.jobsWithApplicants && data.jobsWithApplicants.length > 0 ? (
                    <div className={styles.applicantGroups} data-reveal-stagger>
                      {data.jobsWithApplicants.map((jobGroup) => {
                        // Only FORWARDED candidates can still be selected for a hire request.
                        const jobAppIds = jobGroup.applicants
                          .filter((a) => a.status === "FORWARDED")
                          .map((a) => a.candidateId);
                        const isPublished = jobGroup.jobStatus === "PUBLISHED";
                        const selectedInJob = selectedApplicantIds.filter((id) => jobAppIds.includes(id));
                        const allSelectedForJob = jobAppIds.length > 0 && selectedInJob.length === jobAppIds.length;

                        const handleSelectAllForJob = () => {
                          if (allSelectedForJob) {
                            setSelectedApplicantIds((prev) => prev.filter((id) => !jobAppIds.includes(id)));
                          } else {
                            setSelectedApplicantIds((prev) =>
                              Array.from(new Set([...prev.filter((id) => !jobAppIds.includes(id)), ...jobAppIds]))
                            );
                          }
                        };

                        return (
                          <div
                            key={jobGroup.jobId}
                            className={styles.applicantGroup}
                            data-testid="candidate-group"
                            data-job-id={jobGroup.jobId}
                          >
                            {/* Job Group Header: requisition, candidate count, Select All, selected count and Request Hire stay together */}
                            <div className={styles.applicantGroupHeader}>
                              <div className={styles.applicantGroupTitleBlock}>
                                <div className={styles.applicantGroupTitleRow}>
                                  <span className={styles.candidateCodeTag}>{jobGroup.jobRef}</span>
                                  <h3 className={styles.applicantGroupTitle}>{jobGroup.jobTitle}</h3>
                                  {jobGroup.jobStatus === "CLOSED" && (
                                    <span className={`${styles.badge} ${styles.badgeNeutral}`}>Closed</span>
                                  )}
                                </div>
                                <span className={styles.applicantMeta}>
                                  {jobGroup.totalApplicants} candidate{jobGroup.totalApplicants === 1 ? "" : "s"}
                                </span>
                              </div>

                              {/* Per-job Batch Action Bar */}
                              {isPublished && (
                                <div className={styles.applicantGroupActions}>
                                  <label className={styles.selectAllLabel}>
                                    <input
                                      type="checkbox"
                                      className={styles.applicantCheckbox}
                                      checked={allSelectedForJob}
                                      onChange={handleSelectAllForJob}
                                      disabled={data.canManageApplicants === false || jobAppIds.length === 0}
                                    />
                                    <span>Select All ({jobAppIds.length})</span>
                                  </label>

                                  <button
                                    type="button"
                                    className={styles.batchButton}
                                    disabled={
                                      selectedInJob.length === 0 ||
                                      submittingHireRequest ||
                                      data.canManageApplicants === false
                                    }
                                    onClick={() => handleSubmitHireRequest(selectedInJob, jobGroup.jobId)}
                                  >
                                    Request Hire ({selectedInJob.length})
                                  </button>
                                </div>
                              )}
                            </div>

                            {isPublished && renderJobActions(jobGroup.jobId, jobGroup.jobTitle)}

                            {/* Candidates under this specific job requisition */}
                            <div className={styles.applicantRowsList}>
                              {jobGroup.applicants.map((applicant) => {
                                const isSelected = selectedApplicantIds.includes(applicant.candidateId);
                                const canSelect = isPublished && applicant.status === "FORWARDED";
                                const isRequested = applicant.status !== "FORWARDED";
                                const releaseStatus =
                                  applicant.status === "HIRED"
                                    ? { label: "Hired", tone: styles.releaseReleased }
                                    : applicant.isIdentityReleased
                                      ? { label: "Identity released", tone: styles.releaseReleased }
                                      : isRequested
                                        ? applicant.doctorConsentStatus === "DECLINED"
                                          ? { label: "Declined by doctor", tone: styles.releaseDeclined }
                                          : { label: "Awaiting consent", tone: styles.releasePending }
                                        : { label: "Not requested", tone: styles.releaseNone };

                                return (
                                  <div
                                    key={applicant.candidateId}
                                    data-testid="candidate-row"
                                    className={`${styles.applicantCardRow} ${isSelected ? styles.applicantCardRowSelected : ""}`}
                                  >
                                    <div className={styles.applicantRowLeft}>
                                      <input
                                        type="checkbox"
                                        className={styles.applicantCheckbox}
                                        checked={isSelected}
                                        onChange={() => toggleSelectApplicant(applicant.candidateId)}
                                        disabled={data.canManageApplicants === false || !canSelect}
                                        aria-label={`Select ${applicant.candidateCode}`}
                                      />
                                      <div className={styles.applicantInfo}>
                                        <h4 className={styles.applicantJobTitle}>{applicant.title}</h4>
                                        <span className={styles.applicantMeta}>
                                          {applicant.specialty} • {applicant.yearsOfExperience} yrs
                                        </span>
                                        <div className={styles.applicantTagRow}>
                                          <span className={styles.candidateCodeTag}>ID: {applicant.candidateCode}</span>
                                          <span className={`${styles.releaseStatus} ${releaseStatus.tone}`}>{releaseStatus.label}</span>
                                        </div>
                                      </div>
                                    </div>

                                    <div className={styles.applicantActions}>
                                      {applicant.isIdentityReleased ? (
                                        <>
                                          <button
                                            type="button"
                                            className={styles.hireRequestBtn}
                                            onClick={() => handleOpenRevealedCandidate(applicant.candidateId)}
                                            disabled={loadingRevealedCandidate}
                                          >
                                            View Details & CV
                                          </button>
                                          {applicant.conversationId && (
                                            <button
                                              type="button"
                                              className={`${styles.hireRequestBtn} ${styles.chatBtn}`}
                                              onClick={() => setActiveChatConversationId(applicant.conversationId || null)}
                                            >
                                              Chat
                                            </button>
                                          )}
                                        </>
                                      ) : canSelect ? (
                                        <button
                                          type="button"
                                          className={styles.hireRequestBtn}
                                          disabled={submittingHireRequest || data.canManageApplicants === false}
                                          onClick={() => handleSubmitHireRequest([applicant.candidateId], jobGroup.jobId)}
                                        >
                                          Request to hire
                                        </button>
                                      ) : null}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className={styles.emptyInline}>
                      No candidates yet. The platform sends suitable candidates here once they are reviewed.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : null}
      </main>

      {/* Revealed Candidate Profile Modal (only reachable once identity release is approved with consent) */}
      {revealedCandidateModal && (
        <div className={styles.modalBackdrop} onClick={() => setRevealedCandidateModal(null)}>
          <div
            className={`${styles.modalCard} ${styles.candidateDialog}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="revealed-candidate-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.modalHeader}>
              <div>
                <span className={styles.consentRef}>Candidate ID: {revealedCandidateModal.candidateCode}</span>
                <h2 className={styles.modalTitle} id="revealed-candidate-title">
                  {revealedCandidateModal.fullName}
                </h2>
                <p className={styles.modalSubtitle}>
                  {revealedCandidateModal.currentJobTitle} • {revealedCandidateModal.yearsOfExperience} years experience
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRevealedCandidateModal(null)}
                className={styles.modalCloseBtn}
                aria-label="Close candidate details"
                autoFocus
              >
                <CloseCircle size={22} color="currentColor" />
              </button>
            </div>

            {/* Contact Details */}
            <section className={styles.dialogSection}>
              <h3 className={styles.dialogSectionTitle}>Contact Information</h3>
              <dl className={styles.detailGrid}>
                <div>
                  <dt className={styles.detailLabel}>Email</dt>
                  <dd className={styles.detailValue}>{revealedCandidateModal.email || "N/A"}</dd>
                </div>
                <div>
                  <dt className={styles.detailLabel}>Phone</dt>
                  <dd className={styles.detailValue}>{revealedCandidateModal.phone || "N/A"}</dd>
                </div>
                <div>
                  <dt className={styles.detailLabel}>Nationality</dt>
                  <dd className={styles.detailValue}>{revealedCandidateModal.nationality || "N/A"}</dd>
                </div>
                <div>
                  <dt className={styles.detailLabel}>Location</dt>
                  <dd className={styles.detailValue}>{revealedCandidateModal.currentLocation || "N/A"}</dd>
                </div>
              </dl>
            </section>

            {/* CV Download Button */}
            {revealedCandidateModal.cv && (
              <div>
                <a
                  href={revealedCandidateModal.cv.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={styles.btnSolidTeal}
                >
                  <DocumentDownload size={20} color="currentColor" />
                  <span>Download Verified CV ({revealedCandidateModal.cv.originalName})</span>
                </a>
              </div>
            )}

            {/* Experiences */}
            {revealedCandidateModal.experiences && revealedCandidateModal.experiences.length > 0 && (
              <section className={styles.dialogSection}>
                <h3 className={styles.dialogSectionTitle}>Clinical Experience</h3>
                <ul className={styles.detailList}>
                  {revealedCandidateModal.experiences.map((exp: any, idx: number) => (
                    <li key={idx}>
                      <strong>{exp.position}</strong> at {exp.organization}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Licenses */}
            {revealedCandidateModal.licenses && revealedCandidateModal.licenses.length > 0 && (
              <section className={styles.dialogSection}>
                <h3 className={styles.dialogSectionTitle}>Licenses & Accreditations</h3>
                <ul className={styles.detailList}>
                  {revealedCandidateModal.licenses.map((lic: any, idx: number) => (
                    <li key={idx}>
                      <strong>{lic.licenseType}</strong> ({lic.issuingAuthority}) • Reg: {lic.registrationNumber}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Launch chat action */}
            {revealedCandidateModal.conversationId && (
              <div className={styles.dialogFooter}>
                <button
                  type="button"
                  onClick={() => {
                    const cid = revealedCandidateModal.conversationId;
                    setRevealedCandidateModal(null);
                    setActiveChatConversationId(cid);
                  }}
                  className={styles.btnNavy}
                >
                  <Messages1 size={18} color="currentColor" />
                  <span>Open 3-Party Coordination Chat</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3-Party Chat Modal */}
      {activeChatConversationId && (
        <ThreePartyChatModal
          conversationId={activeChatConversationId}
          currentUserRole="FACILITY"
          onClose={() => setActiveChatConversationId(null)}
        />
      )}

      <SiteFooter content={defaultFooterContent} />
    </div>
  );
}
