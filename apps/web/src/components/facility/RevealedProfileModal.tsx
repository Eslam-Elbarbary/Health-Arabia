"use client";

import React, { useEffect } from "react";
import { CloseCircle, DocumentDownload, Messages1 } from "iconsax-react";
import styles from "@/components/portal/portal.module.css";

/**
 * Doctor profile, only reachable after Health Arabia disclosed the doctor's identity for this case.
 * The API never sends contact details; the CV and CERTIFICATE / DATAFLOW documents come only on an open case.
 */
export function RevealedProfileModal({
  profile,
  onClose,
  onChat,
}: {
  profile: any;
  onClose: () => void;
  onChat: (conversationId: string) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const field = (label: string, value?: string | null) => (
    <div>
      <dt className={styles.detailLabel}>{label}</dt>
      <dd className={styles.detailValue}>{value || "Not provided"}</dd>
    </div>
  );

  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div
        className={`${styles.modalCard} ${styles.candidateDialog}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="revealed-candidate-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.modalHeader}>
          <div>
            <span className={styles.consentRef}>Candidate ID: {profile.candidateCode}</span>
            <h2 className={styles.modalTitle} id="revealed-candidate-title">
              {profile.fullName}
            </h2>
            <p className={styles.modalSubtitle}>
              {profile.currentJobTitle} • {profile.yearsOfExperience} years experience
            </p>
          </div>
          <button type="button" onClick={onClose} className={styles.modalCloseBtn} aria-label="Close" autoFocus>
            <CloseCircle size={22} color="currentColor" />
          </button>
        </div>

        <section className={styles.dialogSection}>
          <h3 className={styles.dialogSectionTitle}>Profile</h3>
          <dl className={styles.detailGrid}>
            {field("Nationality", profile.nationality)}
            {field("Location", profile.currentLocation)}
            {field("Specialties", profile.specialties?.join(", "))}
          </dl>
        </section>

        <section className={styles.dialogSection} data-testid="profile-documents">
          <h3 className={styles.dialogSectionTitle}>CV and documents</h3>
          {profile.documentsAvailable === false ? (
            <p className={styles.modalDesc}>Documents are available only while the case is open.</p>
          ) : (
            <>
              {profile.cv ? (
                <div>
                  <a href={profile.cv.viewUrl} target="_blank" rel="noreferrer" className={styles.btnSolidTeal}>
                    <DocumentDownload size={20} color="currentColor" />
                    <span>Open CV ({profile.cv.originalName})</span>
                  </a>
                </div>
              ) : (
                <p className={styles.modalDesc}>No CV on the profile yet.</p>
              )}
              {profile.supportingDocuments?.length > 0 && (
                <ul className={styles.detailList}>
                  {profile.supportingDocuments.map((d: any) => (
                    <li key={d.id}>
                      <a href={d.viewUrl} target="_blank" rel="noreferrer">
                        {d.title || d.originalName}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        {profile.educations?.length > 0 && (
          <section className={styles.dialogSection}>
            <h3 className={styles.dialogSectionTitle}>Education</h3>
            <ul className={styles.detailList}>
              {profile.educations.map((e: any, i: number) => (
                <li key={i}>
                  <strong>{e.degree}</strong>
                  {e.institution ? `, ${e.institution}` : ""}
                  {e.graduationYear ? ` (${e.graduationYear})` : ""}
                </li>
              ))}
            </ul>
          </section>
        )}

        {profile.experiences?.length > 0 && (
          <section className={styles.dialogSection}>
            <h3 className={styles.dialogSectionTitle}>Experience</h3>
            <ul className={styles.detailList}>
              {profile.experiences.map((exp: any, i: number) => (
                <li key={i}>
                  <strong>{exp.position}</strong> at {exp.organization}
                </li>
              ))}
            </ul>
          </section>
        )}

        {profile.licenses?.length > 0 && (
          <section className={styles.dialogSection}>
            <h3 className={styles.dialogSectionTitle}>Licenses</h3>
            <ul className={styles.detailList}>
              {profile.licenses.map((lic: any, i: number) => (
                <li key={i}>
                  <strong>{lic.licenseType}</strong>
                  {lic.issuingAuthority ? ` (${lic.issuingAuthority})` : ""}
                  {lic.expiryDate ? ` • Expires ${new Date(lic.expiryDate).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}` : ""}
                </li>
              ))}
            </ul>
          </section>
        )}

        {profile.conversationId && (
          <div className={styles.dialogFooter}>
            <button type="button" onClick={() => onChat(profile.conversationId)} className={styles.btnNavy}>
              <Messages1 size={18} color="currentColor" />
              <span>Open chat</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
