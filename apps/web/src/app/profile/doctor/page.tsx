"use client";

import { fetchSessionResponse } from "@/lib/session-client";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Location,
  Teacher,
  DocumentDownload,
  DocumentText,
  Edit2,
  CloseCircle,
  InfoCircle,
  TickCircle,
  Warning2,
} from "iconsax-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { PortalError, PortalLoading } from "@/components/portal/PortalStates";
import { defaultFooterContent, portalHeaderContent } from "@/lib/home-content";
import { SiteFooter } from "@/components/site/SiteFooter";
import { DoctorProfileEditModal } from "@/components/pages/DoctorProfileEditModal";
import styles from "@/components/portal/portal.module.css";

interface DoctorProfileData {
  id: string;
  fullName: string;
  jobTitle: string;
  yearsOfExperience: number;
  currentPosition: string;
  about: string;
  isAvailable: boolean;
  primarySpecialtyName: string;
  rank?: { id: string; name: string } | null;
  location: string | null;
  photoUrl: string | null;
  cv: {
    id: string;
    originalName: string;
    sizeBytes: number;
    downloadUrl: string;
  } | null;
  specialties: string[];
  experiences: Array<{
    id: string;
    positionTitle: string;
    hospitalName: string;
    duration: string;
    description: string;
  }>;
  educations: Array<{
    id: string;
    degree: string;
    institution: string;
    year: string | null;
  }>;
  licenses: Array<{
    id: string;
    licenseType: string;
    registrationNumber: string;
    issuingAuthority: string;
    expiryDate: number | null;
  }>;
  languages: Array<{
    language: string;
    proficiency: string;
  }>;
}

export default function DoctorProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<DoctorProfileData | null>(null);
  const [options, setOptions] = useState<{ countries: any[]; specialties: any[]; worldCountries?: { isoCode: string; name: string }[] }>({
    countries: [],
    specialties: [],
  });
  const [activeChangeRequest, setActiveChangeRequest] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Edit Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  const loadProfile = async () => {
    try {
      setLoading(true);
      setError(null);

      // Verify active session & role
      const sessionRes = await fetchSessionResponse();
      if (!sessionRes.ok) {
        router.replace("/login/doctor?returnTo=/profile/doctor");
        return;
      }
      const sessionData = await sessionRes.json();
      if (sessionData.user?.role !== "DOCTOR") {
        router.replace("/login/doctor?returnTo=/profile/doctor");
        return;
      }

      const res = await fetch("/api/doctor/profile", { credentials: "include" });
      if (!res.ok) {
        throw new Error("Unable to load doctor profile.");
      }
      const json = await res.json();
      setProfile(json.profile);
      if (json.options) setOptions(json.options);
      setActiveChangeRequest(json.activeChangeRequest || null);
    } catch (err: any) {
      console.error(err);
      setError(err.message || "An unexpected error occurred.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, [router]);

  // /profile/doctor?complete=rank (from the dashboard banner or a blocked application): open the edit form on the Professional step
  const [openedForRank, setOpenedForRank] = useState(false);
  useEffect(() => {
    if (openedForRank || !profile || typeof window === "undefined") return;
    if (new URLSearchParams(window.location.search).get("complete") === "rank") {
      setOpenedForRank(true);
      setIsEditModalOpen(true);
    }
  }, [profile, openedForRank]);

  const getInitials = (name: string) => {
    // Ignore titles and bracketed notes such as "Dr." or "(Demo)"; keep letters only.
    const parts = name
      .replace(/\([^)]*\)/g, " ")
      .replace(/^\s*Dr\.?\s+/i, "")
      .split(/\s+/)
      .map((part) => part.replace(/[^\p{L}]/gu, ""))
      .filter(Boolean);
    if (parts.length === 0) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };


  return (
    <div className={styles.portalContainer}>
      <SiteHeader content={portalHeaderContent} activeHref="/profile/doctor" />

      {loading ? (
        <div className={styles.portalStateWrap}>
          <PortalLoading label="Loading your candidate profile..." />
        </div>
      ) : error ? (
        <div className={styles.portalStateWrap}>
          <PortalError title="Unable to load profile" message={error} />
        </div>
      ) : profile ? (
        <>
          {(toastMessage || activeChangeRequest?.status === "PENDING" || activeChangeRequest?.status === "REJECTED") && (
          <div className={`container ${styles.profileNotices}`}>
          {/* Toast Notification */}
          {toastMessage && (
            <div className={`${styles.notice} ${styles.noticeSuccess}`} role="status">
              <TickCircle size={20} color="currentColor" variant="Bold" />
              <p className={`${styles.noticeBody} ${styles.noticeText}`}>{toastMessage}</p>
            </div>
          )}

          {/* Pending / Rejected Profile Change Status Banners */}
          {activeChangeRequest?.status === "PENDING" && (
            <div className={`${styles.notice} ${styles.noticeInfo}`} role="status">
              <InfoCircle size={24} color="currentColor" variant="Bold" />
              <div className={styles.noticeBody}>
                <strong className={styles.noticeTitle}>
                  Profile Changes Under Platform Review
                </strong>
                <p className={styles.noticeText}>
                  You submitted updates to your profile on{" "}
                  {new Date(activeChangeRequest.createdAt).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                  . Our platform administrators are reviewing your submitted credentials. Your live approved profile
                  remains active for healthcare facilities and active job opportunities until changes are approved.
                </p>
              </div>
            </div>
          )}

          {activeChangeRequest?.status === "REJECTED" && (
            <div className={`${styles.notice} ${styles.noticeDanger}`} role="status">
              <Warning2 size={24} color="currentColor" variant="Bold" />
              <div className={styles.noticeBody}>
                <strong className={styles.noticeTitle}>
                  Recent Profile Change Request Declined
                </strong>
                <p className={styles.noticeText}>
                  Your recent profile changes were reviewed and declined by the platform administration:
                </p>
                <div className={styles.noticeQuote}>&ldquo;{activeChangeRequest.rejectionReason}&rdquo;</div>
                <p className={styles.noticeText}>
                  Your live profile remained completely unchanged. You can click &ldquo;Edit Profile&rdquo; to review your credentials and submit an updated request.
                </p>
              </div>
            </div>
          )}
          </div>
          )}

          {/* Top Navy Hero Section matching Figma 430:2811 */}
          <section className={styles.profileHero}>
            <div className={styles.profileHeroContent}>
              <div className={styles.profileHeroIdentity}>
                <div className={styles.doctorAvatarWrap}>
                  {profile.photoUrl ? (
                    <img src={profile.photoUrl} alt={profile.fullName} className={styles.avatarImage} />
                  ) : (
                    <span>{getInitials(profile.fullName)}</span>
                  )}
                </div>

                <div className={styles.profileHeroDetails}>
                  <div className={styles.profileHeroNameRow}>
                    <h1 className={styles.profileHeroName}>{profile.fullName}</h1>
                    {profile.isAvailable && (
                      <span className={styles.availablePill}>Available for Opportunities</span>
                    )}
                  </div>
                  <p className={styles.profileHeroSubtitle}>
                    {[profile.jobTitle, `${profile.yearsOfExperience} Years Experience`].filter(Boolean).join(" • ")}
                  </p>
                  <div className={styles.profileHeroMeta}>
                    {profile.location && (
                      <div className={styles.profileHeroMetaItem}>
                        <Location size={16} color="currentColor" variant="Outline" />
                        <span>{profile.location}</span>
                      </div>
                    )}
                    {profile.primarySpecialtyName && (
                      <div className={styles.profileHeroMetaItem}>
                        <Teacher size={16} color="currentColor" variant="Outline" />
                        <span>{profile.primarySpecialtyName}</span>
                      </div>
                    )}
                    {profile.rank && (
                      <div className={styles.profileHeroMetaItem}>
                        <Teacher size={16} color="currentColor" variant="Outline" />
                        <span>{profile.rank.name}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className={styles.profileHeroActions}>
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(true)}
                  className={styles.btnOutlineWhite}
                >
                  Edit Profile
                </button>
                {profile.cv && (
                  <a
                    href={profile.cv.downloadUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={styles.btnSolidTeal}
                  >
                    <DocumentDownload size={18} color="currentColor" />
                    Download CV
                  </a>
                )}
              </div>
            </div>
          </section>

          {/* Main 2-Column Profile Content matching Figma 430:2811 */}
          <main className={`${styles.portalMain} ${styles.profileMain}`}>
            <div className={styles.profileSectionsGrid}>
              {/* Left Column */}
              <div className={styles.profileColumn} data-reveal-stagger>
                {/* ABOUT ME Card */}
                <div className={styles.profileCard}>
                  <h2 className={styles.profileCardHeading}>About Me</h2>
                  {profile.about ? (
                    <p className={styles.profileBodyText}>{profile.about}</p>
                  ) : (
                    <p className={styles.mutedText}>No professional summary added.</p>
                  )}
                </div>

                {/* PROFESSIONAL EXPERIENCE Card */}
                <div className={styles.profileCard}>
                  <h2 className={styles.profileCardHeading}>Professional Experience</h2>
                  {profile.experiences.length === 0 ? (
                    <p className={styles.mutedText}>No experience records added.</p>
                  ) : (
                    profile.experiences.map((exp) => (
                      <div key={exp.id} className={styles.experienceItem}>
                        <div className={styles.experienceTopRow}>
                          <h3 className={styles.experienceTitle}>{exp.positionTitle}</h3>
                          <span className={styles.experienceDuration}>{exp.duration}</span>
                        </div>
                        <span className={styles.experienceOrg}>{exp.hospitalName}</span>
                        {exp.description && <p className={styles.experienceDesc}>{exp.description}</p>}
                      </div>
                    ))
                  )}
                </div>

                {/* EDUCATION Card */}
                <div className={styles.profileCard}>
                  <h2 className={styles.profileCardHeading}>Education</h2>
                  {profile.educations.length === 0 ? (
                    <p className={styles.mutedText}>No education credentials listed.</p>
                  ) : (
                    profile.educations.map((edu) => (
                      <div key={edu.id} className={styles.experienceItem}>
                        <h3 className={styles.experienceTitle}>{edu.degree}</h3>
                        <span className={styles.experienceOrg}>
                          {edu.year ? `${edu.institution} — ${edu.year}` : edu.institution}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Right Column */}
              <div className={styles.profileColumn} data-reveal-stagger>
                {/* MEDICAL SPECIALTIES Card */}
                <div className={styles.profileCard}>
                  <h2 className={styles.profileCardHeading}>Medical Specialties</h2>
                  <div className={styles.tagsCloud}>
                    {profile.specialties.length === 0 ? (
                      <p className={styles.mutedText}>No specialties listed.</p>
                    ) : (
                      profile.specialties.map((spec, idx) => (
                        <span key={idx} className={styles.specialtyPill}>
                          {spec}
                        </span>
                      ))
                    )}
                  </div>
                </div>

                {/* CURRENT POSITION Card */}
                <div className={styles.profileCard}>
                  <h2 className={styles.profileCardHeading}>Current Position</h2>
                  {profile.currentPosition ? (
                    <p className={styles.currentPositionText}>{profile.currentPosition}</p>
                  ) : (
                    <p className={styles.mutedText}>No current position added.</p>
                  )}
                </div>

                {/* LICENSES & CERTIFICATIONS Card */}
                <div className={styles.profileCard}>
                  <h2 className={styles.profileCardHeading}>Licenses &amp; Certifications</h2>
                  {profile.licenses.length === 0 ? (
                    <p className={styles.mutedText}>No licenses registered.</p>
                  ) : (
                    profile.licenses.map((lic) => (
                      <div key={lic.id} className={styles.licenseItem}>
                        <h3 className={styles.licenseTitle}>{lic.licenseType}</h3>
                        <span className={styles.licenseMeta}>
                          Reg No: {lic.registrationNumber}
                          {lic.expiryDate ? ` • Expiry: ${lic.expiryDate}` : ""}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                {/* LANGUAGES Card */}
                <div className={styles.profileCard}>
                  <h2 className={styles.profileCardHeading}>Languages</h2>
                  {profile.languages.length === 0 ? (
                    <p className={styles.mutedText}>Arabic, English</p>
                  ) : (
                    profile.languages.map((lang, idx) => (
                      <div key={idx} className={styles.languageRow}>
                        <span className={styles.langName}>{lang.language}</span>
                        <span className={styles.langProficiency}>
                          {lang.proficiency.charAt(0).toUpperCase() + lang.proficiency.slice(1).toLowerCase()}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                {/* UPLOADED CV Card */}
                <div className={styles.profileCard}>
                  <h2 className={styles.profileCardHeading}>Uploaded CV</h2>
                  {profile.cv ? (
                    <div className={styles.cvFileRow}>
                      <div className={styles.cvFileInfo}>
                        <DocumentText size={20} color="#1b8a8a" variant="Outline" />
                        <span style={{ maxWidth: "200px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {profile.cv.originalName}
                        </span>
                      </div>
                      <a
                        href={profile.cv.downloadUrl}
                        target="_blank"
                        rel="noreferrer"
                        className={styles.cvDownloadLink}
                      >
                        Download
                      </a>
                    </div>
                  ) : (
                    <p className={styles.mutedText}>No CV currently attached.</p>
                  )}
                </div>
              </div>
            </div>
          </main>

          {/* Doctor Profile Full 6-Step Edit Modal */}
          {isEditModalOpen && (
            <DoctorProfileEditModal
              isOpen={isEditModalOpen}
              onClose={() => setIsEditModalOpen(false)}
              onSuccess={(msg) => {
                setToastMessage(msg);
                loadProfile();
              }}
              initialData={profile}
              options={options}
              initialStep={openedForRank ? 2 : 1}
            />
          )}
        </>
      ) : null}

      <SiteFooter content={defaultFooterContent} />
    </div>
  );
}
