"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useUnreadMessages } from "@/lib/useUnreadMessages";
import {
  Save2,
  Briefcase,
  Location,
  Moneys,
  ArrowRight,
  ShieldSecurity,
} from "iconsax-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { PortalError, PortalLoading } from "@/components/portal/PortalStates";
import { defaultFooterContent, portalHeaderContent } from "@/lib/home-content";
import { SiteFooter } from "@/components/site/SiteFooter";
import { getSession } from "@/lib/session-client";
import { MyOpportunities } from "@/components/doctor/MyOpportunities";
import styles from "@/components/portal/portal.module.css";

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
  // Applications and hiring cases are listed by <MyOpportunities unreadBy={unreadBy} /> from GET /api/doctor/opportunities.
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
  profileNeedsRank?: boolean;
  rankRequestPending?: boolean;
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
  const [msgToast, setMsgToast] = useState<string | null>(null);
  const { byConversation: unreadBy, total: unreadTotal } = useUnreadMessages((n) => {
    setMsgToast(n === 1 ? "You have a new message." : `You have ${n} new messages.`);
    window.setTimeout(() => setMsgToast(null), 6000);
  });
  const [notifications, setNotifications] = useState<DoctorDashboardData["notifications"]>([]);

  useEffect(() => {
    async function loadDashboard() {
      try {
        setLoading(true);
        setError(null);

        // Session check and dashboard data in parallel (the dashboard API authorizes on its own and answers 401/403
        // without a doctor session); the role decides the redirect exactly as before.
        const [session, res] = await Promise.all([
          getSession(),
          fetch("/api/doctor/dashboard", { credentials: "include" }),
        ]);
        if (!session.ok || session.user?.role !== "DOCTOR") {
          router.replace("/login/doctor?returnTo=/dashboard/doctor");
          return;
        }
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

            {msgToast && (
              <div className={`${styles.notice} ${styles.noticeInfo}`} role="status" aria-live="polite">
                {msgToast}
              </div>
            )}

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

            {/* Legacy profiles: guide the professional to add the missing level before applying */}
            {data.profileNeedsRank && (
              <div className={`${styles.notice} ${styles.noticeInfo}`} role="status" data-testid="rank-banner">
                <ShieldSecurity size={22} color="currentColor" variant="Bold" />
                <div className={styles.noticeBody}>
                  <h3 className={styles.noticeTitle}>{data.rankRequestPending ? "Your professional level is waiting for approval" : "Add your professional level"}</h3>
                  <p className={styles.noticeText}>
                    {data.rankRequestPending
                      ? "You can apply to jobs as soon as our team approves the level you sent."
                      : "Your profile has no professional level yet. Add it to apply to jobs; our team approves the change first."}{" "}
                    {!data.rankRequestPending && <Link href="/profile/doctor?complete=rank">Add my level</Link>}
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

                {/* My Opportunities: applications and authorized recruitment cases, one row per job (Recruitment V2 stages) */}
                {data.canAccessJobFeatures === false ? (
                  <p className={styles.emptyInline}>Opportunity tracking requires platform account approval.</p>
                ) : (
                  <MyOpportunities />
                )}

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
                    <span className={styles.panelTitle}>
                      Notifications
                      {unreadTotal > 0 && <span role="status" aria-label={`${unreadTotal} unread messages`} style={{ marginLeft: 8, minWidth: 20, padding: "0 6px", borderRadius: 10, background: "#dc2626", color: "#fff", fontSize: 12, fontWeight: 700, lineHeight: "20px", display: "inline-block", textAlign: "center" }}>{unreadTotal}</span>}
                    </span>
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

      <SiteFooter content={defaultFooterContent} />
    </div>
  );
}
