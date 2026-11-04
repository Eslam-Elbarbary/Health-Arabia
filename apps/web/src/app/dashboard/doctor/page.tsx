"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Save2,
  Briefcase,
  Location,
  Moneys,
  ArrowRight,
  Eye,
  Notification as NotificationIcon,
  Messages1,
  TickCircle,
  CloseCircle,
  ShieldSecurity,
} from "iconsax-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { PortalError, PortalLoading } from "@/components/portal/PortalStates";
import { defaultFooterContent, portalHeaderContent } from "@/lib/home-content";
import { SiteFooter } from "@/components/site/SiteFooter";
import { ThreePartyChatModal } from "@/components/chat/ThreePartyChatModal";
import styles from "@/components/portal/portal.module.css";

// Status the professional sees (derived by the API). Never reveals who decided or how they became a candidate.
type DisplayStatus = "UNDER_REVIEW" | "CONSENT_NEEDED" | "HIRED" | "NOT_SELECTED" | "WITHDRAWN";

const DISPLAY_STATUS: Record<DisplayStatus, { label: string; className: string }> = {
  UNDER_REVIEW: { label: "Under review", className: styles.statusUnderReview },
  CONSENT_NEEDED: { label: "Your consent is needed", className: styles.statusHireRequested },
  HIRED: { label: "Hired", className: styles.statusCompleted },
  NOT_SELECTED: { label: "Not selected", className: styles.statusMuted },
  WITHDRAWN: { label: "Withdrawn", className: styles.statusMuted },
};

interface DoctorDashboardData {
  doctor: {
    id: string;
    fullName: string;
    jobTitle: string | null;
    yearsOfExperience: number | null;
    photoUrl: string | null;
  };
  stats: {
    savedJobs: number;
    applications: number;
  };
  // `id` may be a candidate id (no Application behind it): never build Application links from it.
  applications: Array<{
    id: string;
    candidateId: string;
    jobId: string;
    jobTitle: string;
    facilityName: string;
    location: string;
    appliedAt: string;
    displayStatus: DisplayStatus;
    status: string;
  }>;
  consentRequests: Array<{
    id: string;
    hireRequestItemId: string;
    candidateId: string;
    candidateCode: string;
    jobId: string;
    jobRef: string;
    jobTitle: string;
    job: { title: string; facilityName: string; country: string; city: string };
    location: string;
    doctorConsentStatus: string;
    doctorConsentAt: string | null;
    doctorConsentRevokedAt: string | null;
    identityReleaseStatus: string;
    decidedAt: string | null;
    requestedAt: string;
    conversationId: string | null;
    conversationStatus: string | null;
    /** Grant/Decline allowed (item open, release and consent PENDING). */
    isOpen?: boolean;
    itemClosed?: boolean;
  }>;
  recommendedOpportunities: Array<{
    id: string;
    ref: string;
    title: string;
    facilityName: string;
    description: string;
    location: string;
    salary: string;
    employmentType: string;
    isUrgent: boolean;
  }>;
  savedOpportunities: Array<{
    id: string;
    ref: string;
    title: string;
    facilityName: string;
    description: string;
    location: string;
    salary: string;
    employmentType: string;
    isUrgent: boolean;
  }>;
  accountStatus?: string;
  canAccessJobFeatures?: boolean;
  notifications: Array<{
    id: string;
    title: string;
    body: string;
    createdAt: string;
    readAt: string | null;
    type: string;
  }>;
}

export default function DoctorDashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DoctorDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<DoctorDashboardData["notifications"]>([]);
  const [activeChatConversationId, setActiveChatConversationId] = useState<string | null>(null);
  const [processingConsentId, setProcessingConsentId] = useState<string | null>(null);
  const [consentAlert, setConsentAlert] = useState<string | null>(null);

  useEffect(() => {
    async function loadDashboard() {
      try {
        setLoading(true);
        setError(null);

        // Verify active session & role
        const sessionRes = await fetch("/api/auth/me", { credentials: "include" });
        if (!sessionRes.ok) {
          router.replace("/login/doctor?returnTo=/dashboard/doctor");
          return;
        }
        const sessionData = await sessionRes.json();
        if (sessionData.user?.role !== "DOCTOR") {
          router.replace("/login/doctor?returnTo=/dashboard/doctor");
          return;
        }

        // Fetch dashboard data
        const res = await fetch("/api/doctor/dashboard", { credentials: "include" });
        if (!res.ok) {
          throw new Error("Unable to load doctor dashboard.");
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

  const handleClearNotifications = () => {
    setNotifications([]);
  };

  const handleGrantConsent = async (releaseId: string) => {
    try {
      setProcessingConsentId(releaseId);
      const res = await fetch(`/api/doctor/consent/${releaseId}/grant`, {
        method: "POST",
        credentials: "include",
      });
      const resJson = await res.json();
      if (!res.ok) throw new Error(resJson.message || "Failed to grant consent.");
      setConsentAlert("Consent granted successfully! Platform administrators will review the release and unlock group coordination.");
      const dashRes = await fetch("/api/doctor/dashboard", { credentials: "include" });
      if (dashRes.ok) setData(await dashRes.json());
    } catch (err: any) {
      alert(err.message || "An error occurred.");
    } finally {
      setProcessingConsentId(null);
    }
  };

  const handleDeclineConsent = async (releaseId: string) => {
    if (!confirm("Are you sure you wish to decline this hiring inquiry? The inquiry will be closed.")) return;
    try {
      setProcessingConsentId(releaseId);
      const res = await fetch(`/api/doctor/consent/${releaseId}/decline`, {
        method: "POST",
        credentials: "include",
      });
      const resJson = await res.json();
      if (!res.ok) throw new Error(resJson.message || "Failed to decline consent.");
      setConsentAlert("You have declined this hiring inquiry.");
      const dashRes = await fetch("/api/doctor/dashboard", { credentials: "include" });
      if (dashRes.ok) setData(await dashRes.json());
    } catch (err: any) {
      alert(err.message || "An error occurred.");
    } finally {
      setProcessingConsentId(null);
    }
  };

  const handleRevokeConsent = async (releaseId: string) => {
    if (!confirm("Warning: Revoking consent will immediately terminate active coordination with the healthcare facility and make the conversation read-only. Do you wish to proceed?")) return;
    try {
      setProcessingConsentId(releaseId);
      const res = await fetch(`/api/doctor/consent/${releaseId}/revoke`, {
        method: "POST",
        credentials: "include",
      });
      const resJson = await res.json();
      if (!res.ok) throw new Error(resJson.message || "Failed to revoke consent.");
      setConsentAlert("Identity release consent has been revoked. Conversation is now read-only and facility access to your profile has been terminated.");
      const dashRes = await fetch("/api/doctor/dashboard", { credentials: "include" });
      if (dashRes.ok) setData(await dashRes.json());
    } catch (err: any) {
      alert(err.message || "An error occurred.");
    } finally {
      setProcessingConsentId(null);
    }
  };

  const formatTimeAgo = (dateStr: string) => {
    const diffHours = Math.round((Date.now() - new Date(dateStr).getTime()) / (1000 * 60 * 60));
    if (diffHours < 1) return "Just now";
    if (diffHours === 1) return "1 hour ago";
    if (diffHours < 24) return `${diffHours} hours ago`;
    const diffDays = Math.round(diffHours / 24);
    if (diffDays === 1) return "1 day ago";
    return `${diffDays} days ago`;
  };

  // Unknown values fall back to "Under review" so a raw pipeline status is never shown.
  const displayStatusOf = (app: DoctorDashboardData["applications"][number]) =>
    DISPLAY_STATUS[(app.displayStatus ?? app.status) as DisplayStatus] ?? DISPLAY_STATUS.UNDER_REVIEW;


  return (
    <div className={styles.portalContainer}>
      <SiteHeader content={portalHeaderContent} activeHref="/dashboard/doctor" />

      <main className={styles.portalMain}>
        {loading ? (
          <PortalLoading label="Loading your candidate dashboard..." />
        ) : error ? (
          <PortalError title="Unable to load dashboard" message={error} />
        ) : data ? (
          <>
            {/* Welcome Banner matching Figma 430:3164 */}
            <div className={styles.pageHeader}>
              <h1 className={styles.pageTitle}>Welcome, {data.doctor.fullName}</h1>
              <p className={styles.pageSubtitle}>
                Track your active applications, explore tailored matches, and manage your GCC credentials.
              </p>
            </div>

            {/* Profile Under Review Banner matching Figma Pop 473:2723 */}
            {data.canAccessJobFeatures === false && (
              <div className={`${styles.notice} ${styles.noticeInfo}`} role="status">
                <ShieldSecurity size={22} color="currentColor" variant="Bold" />
                <div className={styles.noticeBody}>
                  <h3 className={styles.noticeTitle}>Your Profile Is Under Review</h3>
                  <p className={styles.noticeText}>
                    Your medical credentials and licensing documents are currently being verified by the platform administration team. Job applications, saved opportunities, and GCC credential matching will be enabled once your profile has been approved.
                  </p>
                </div>
              </div>
            )}

            {/* Main 2-Column Grid */}
            <div className={styles.dashboardGrid}>
              <div className={styles.mainColumn}>
                {/* Stat Cards (Saved Jobs & Applications) */}
                <div className={styles.statCardsGrid} data-reveal-stagger>
                  <div className={styles.statCard}>
                    <div className={styles.statIconWrap}>
                      <Save2 size={24} color="currentColor" variant="Outline" />
                    </div>
                    <div className={styles.statInfo}>
                      <span className={styles.statLabel}>Saved Jobs</span>
                      <span className={styles.statValue}>{data.stats.savedJobs}</span>
                    </div>
                  </div>

                  <div className={styles.statCard}>
                    <div className={styles.statIconWrap}>
                      <Briefcase size={24} color="currentColor" variant="Outline" />
                    </div>
                    <div className={styles.statInfo}>
                      <span className={styles.statLabel}>Applications</span>
                      <span className={styles.statValue}>{data.stats.applications}</span>
                    </div>
                  </div>
                </div>

                {/* Consent Alert Banner */}
                {consentAlert && (
                  <div className={`${styles.notice} ${styles.noticeSuccess}`} role="status">
                    <TickCircle size={22} color="currentColor" variant="Bold" />
                    <p className={`${styles.noticeBody} ${styles.noticeText}`}>{consentAlert}</p>
                    <button
                      type="button"
                      onClick={() => setConsentAlert(null)}
                      className={styles.noticeDismiss}
                      aria-label="Dismiss message"
                    >
                      <CloseCircle size={20} color="currentColor" />
                    </button>
                  </div>
                )}

                {/* Hiring Inquiries & Consent Decisions Section */}
                {data.consentRequests && data.consentRequests.length > 0 && (
                  <section className={styles.consentSection} aria-labelledby="consent-heading">
                    <div className={styles.sectionHeader}>
                      <h2 className={styles.sectionTitle} id="consent-heading">
                        Hiring Inquiries & Identity Consent ({data.consentRequests.length})
                      </h2>
                    </div>
                    <div className={styles.consentSection} data-reveal-stagger>
                      {data.consentRequests.map((req) => {
                        // Grant/Decline only while the server says the request is open.
                        const isPending = req.isOpen ?? req.doctorConsentStatus === "PENDING";
                        const isGranted = req.doctorConsentStatus === "GRANTED";
                        const isRevoked = req.doctorConsentStatus === "REVOKED";
                        const isDeclined = req.doctorConsentStatus === "DECLINED";
                        const isApproved = req.identityReleaseStatus === "APPROVED";
                        const itemClosed = req.itemClosed === true;
                        const isAwaitingReview = isGranted && req.identityReleaseStatus === "PENDING" && !itemClosed;
                        const isActive = isApproved && !isRevoked && !itemClosed;
                        // Anything else that is not declined/revoked is closed (e.g. release rejected, cancelled, hired).
                        const isClosed = !isPending && !isAwaitingReview && !isActive && !isRevoked && !isDeclined;
                        const isBusy = processingConsentId === req.id;

                        return (
                          <article
                            key={req.id}
                            data-testid="consent-card"
                            className={`${styles.consentCard} ${isPending || isActive ? styles.consentCardActive : ""}`}
                          >
                            <div className={styles.consentHead}>
                              <div>
                                <div className={styles.consentTitleRow}>
                                  <span className={styles.consentRef}>{req.jobRef}</span>
                                  <h3 className={styles.consentTitle}>{req.job?.title ?? req.jobTitle}</h3>
                                </div>
                                {/* Job details: for some professionals this card is the first time they see the job. */}
                                <span className={styles.consentMeta}>
                                  Hospital: {req.job?.facilityName ?? "Confidential Client Institution"} • Location:{" "}
                                  {req.job ? `${req.job.city}, ${req.job.country}` : req.location} • Candidate ID: {req.candidateCode}
                                </span>
                              </div>
                              <div>
                                {isPending && <span className={`${styles.badge} ${styles.badgeWarning}`}>Consent decision required</span>}
                                {isAwaitingReview && (
                                  <span className={`${styles.badge} ${styles.badgeInfo}`}>Consent granted • Awaiting platform review</span>
                                )}
                                {isActive && (
                                  <span className={`${styles.badge} ${styles.badgeSuccess}`}>Identity released • Coordination active</span>
                                )}
                                {isRevoked && <span className={`${styles.badge} ${styles.badgeDanger}`}>Consent revoked (read-only)</span>}
                                {isDeclined && <span className={`${styles.badge} ${styles.badgeNeutral}`}>Consent declined</span>}
                                {isClosed && <span className={`${styles.badge} ${styles.badgeNeutral}`} data-testid="consent-closed">Closed</span>}
                              </div>
                            </div>

                            <p className={styles.consentBody}>
                              {isPending
                                ? "A verified healthcare facility has reviewed your anonymous qualifications and requested to connect with you. Granting consent allows platform administrators to reveal your name, verified profile, and CV to the facility for direct coordination."
                                : isActive
                                ? "Your identity and credentials have been securely released to the requesting healthcare facility. You may coordinate directly in the confidential 3-party group chat."
                                : isAwaitingReview
                                ? "You have granted consent for this opportunity. Our platform coordination team is conducting institutional verification before revealing your credentials."
                                : "This hiring inquiry is currently closed."}
                            </p>

                            {(isPending || (isApproved && req.conversationId) || isActive) && (
                              <div className={styles.consentActions}>
                                {isPending && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleGrantConsent(req.id)}
                                      className={styles.btnSolidTeal}
                                    >
                                      {isBusy ? "Processing..." : "Grant Consent"}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleDeclineConsent(req.id)}
                                      className={styles.btnQuiet}
                                    >
                                      Decline Inquiry
                                    </button>
                                  </>
                                )}
                                {isApproved && req.conversationId && (
                                  <button
                                    type="button"
                                    onClick={() => setActiveChatConversationId(req.conversationId)}
                                    className={styles.btnNavy}
                                  >
                                    <Messages1 size={18} color="currentColor" variant="Bold" />
                                    <span>{isRevoked ? "View Archived Chat" : "Open 3-Party Chat"}</span>
                                  </button>
                                )}
                                {isActive && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleRevokeConsent(req.id)}
                                    className={styles.btnDangerOutline}
                                  >
                                    Revoke Consent
                                  </button>
                                )}
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* My Applications Section */}
                <div>
                  <div className={styles.sectionHeader}>
                    <h2 className={styles.sectionTitle}>My Applications</h2>
                  </div>

                  {data.canAccessJobFeatures === false ? (
                    <p className={styles.emptyInline}>Application tracking requires platform account approval.</p>
                  ) : data.applications.length === 0 ? (
                    <div className={styles.emptyStateWrap}>
                      <span className={styles.stateIcon} aria-hidden="true">
                        <Briefcase size={26} color="currentColor" variant="Outline" />
                      </span>
                      <p className={styles.stateText}>You have not submitted any applications yet.</p>
                      <Link href="/jobs" className={`${styles.btnSolidTeal} ${styles.stateAction}`}>
                        Explore Open Jobs
                      </Link>
                    </div>
                  ) : (
                    <div className={styles.applicationList} data-reveal-stagger>
                      {data.applications.map((app) => (
                        <div key={app.candidateId ?? app.id} className={styles.applicationCard} data-testid="application-card">
                          <div className={styles.appCardInfo}>
                            <h3 className={styles.appJobTitle}>{app.jobTitle}</h3>
                            <div className={styles.appMetaRow}>
                              <span>{app.facilityName}</span>
                              <span className={styles.dotSeparator} />
                              <span>{app.location}</span>
                            </div>
                          </div>

                          <div className={styles.appCardRight}>
                            {/* Neutral date wording: the same for every candidate, however they joined the job. */}
                            <span className={styles.appAppliedDate}>
                              Since {new Date(app.appliedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                            </span>
                            <span className={`${styles.statusPill} ${displayStatusOf(app).className}`}>
                              {displayStatusOf(app).label}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Recommended Opportunities Section */}
                <div>
                  <div className={styles.sectionHeader}>
                    <h2 className={styles.sectionTitle}>Recommended Opportunities</h2>
                    <Link href="/jobs" className={styles.sectionActionLink}>
                      Browse All
                      <ArrowRight size={16} color="currentColor" />
                    </Link>
                  </div>

                  {data.recommendedOpportunities.length === 0 ? (
                    <p className={styles.emptyInline}>
                      No recommendations yet. <Link href="/jobs">Browse all available jobs</Link>.
                    </p>
                  ) : (
                  <div className={styles.jobCardsList} data-reveal-stagger>
                    {data.recommendedOpportunities.map((job) => (
                      <div key={job.id} className={styles.jobCard}>
                        <div className={styles.jobCardTopRow}>
                          <span className={styles.jobRef}>{job.ref}</span>
                          <span className={styles.jobTypePill}>{job.employmentType}</span>
                        </div>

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
                          <Link href={`/jobs/${job.id}`} className={styles.jobActionLink}>
                            View details <ArrowRight size={16} color="currentColor" />
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                  )}
                </div>

                {/* Saved Opportunities Section */}
                {data.savedOpportunities.length > 0 && (
                  <div>
                    <div className={styles.sectionHeader}>
                      <h2 className={styles.sectionTitle}>
                        Saved Opportunities ({data.savedOpportunities.length})
                      </h2>
                    </div>

                    <div className={styles.jobCardsList} data-reveal-stagger>
                      {data.savedOpportunities.map((job) => (
                        <div key={job.id} className={styles.jobCard}>
                          <div className={styles.jobCardTopRow}>
                            <span className={styles.jobRef}>{job.ref}</span>
                            <span className={styles.jobTypePill}>{job.employmentType}</span>
                          </div>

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
                            <div />
                            <Link href={`/jobs/${job.id}`} className={styles.jobActionLink}>
                              View details <ArrowRight size={16} color="currentColor" />
                            </Link>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Sidebar Column: Notifications Panel */}
              <div className={styles.sidebarColumn}>
                <div className={styles.panelCard}>
                  <div className={styles.panelHeader}>
                    <span className={styles.panelTitle}>Notifications</span>
                    {notifications.length > 0 && (
                      <button type="button" onClick={handleClearNotifications} className={styles.panelActionBtn}>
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
              </div>
            </div>
          </>
        ) : null}
      </main>

      {/* 3-Party Group Coordination Chat Modal */}
      {activeChatConversationId && (
        <ThreePartyChatModal
          conversationId={activeChatConversationId}
          currentUserRole="DOCTOR"
          onClose={() => setActiveChatConversationId(null)}
        />
      )}

      <SiteFooter content={defaultFooterContent} />
    </div>
  );
}
