import React from "react";
import type { HcMeta, HcRow } from "../types";
import { dataflowLabel, statusLabel } from "../healthcare";

export function StatusPill({ status }: { status: string }) {
  return <span className={`statusPill statusPill-${status.toLowerCase()}`}>{statusLabel(status)}</span>;
}

export interface Selection {
  selected: Set<string>;
  toggle: (id: string) => void;
  togglePage: () => void;
}

const experience = (y: number | null) => (y === null || y === undefined ? "—" : `${y} yr${y === 1 ? "" : "s"}`);

// Results table (desktop) and cards (mobile), shared by the database search and the list pages.
export function HcResults({
  rows,
  meta,
  loading,
  onPage,
  onOpen,
  selection,
  rowAction,
  actionLabel = "Action",
  empty,
}: {
  rows: HcRow[];
  meta: HcMeta;
  loading: boolean;
  onPage: (page: number) => void;
  onOpen: (row: HcRow) => void;
  selection?: Selection;
  rowAction?: (row: HcRow) => React.ReactNode;
  actionLabel?: string;
  empty: React.ReactNode;
}) {
  const selectable = rows.filter((r) => r.registrationStatus === "APPROVED");
  const allOnPage = selection && selectable.length > 0 && selectable.every((r) => selection.selected.has(r.id));

  const checkbox = (r: HcRow) =>
    selection ? (
      <input
        type="checkbox"
        className="hcCheck"
        checked={selection.selected.has(r.id)}
        disabled={r.registrationStatus !== "APPROVED"}
        title={r.registrationStatus === "APPROVED" ? undefined : "Only approved professionals can be added to a list"}
        aria-label={r.registrationStatus === "APPROVED" ? `Select ${r.name}` : `${r.name} cannot be selected: registration is ${statusLabel(r.registrationStatus).toLowerCase()}`}
        onClick={(e) => e.stopPropagation()}
        onChange={() => selection.toggle(r.id)}
      />
    ) : null;

  const listBadges = (r: HcRow) =>
    r.lists.length ? (
      <span className="hcBadges">
        {r.lists.map((l) => (
          <span key={l.id} className="hcListBadge">
            {l.name}
          </span>
        ))}
      </span>
    ) : (
      <span className="hcMuted">—</span>
    );

  return (
    <div className="tableContainer">
      {loading ? (
        <div className="tableSkeletonWrapper" aria-busy="true" aria-label="Loading results">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="tableSkeletonRow">
              <div className="skeletonBox avatarSkeleton" />
              <div className="skeletonBox textSkeleton" style={{ width: "25%" }} />
              <div className="skeletonBox badgeSkeleton" style={{ width: "12%" }} />
              <div className="skeletonBox textSkeleton" style={{ width: "20%" }} />
              <div className="skeletonBox badgeSkeleton" style={{ width: "15%" }} />
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="tableEmptyState">{empty}</div>
      ) : (
        <>
          <table className="desktopTable hcTable">
            <thead>
              <tr>
                {selection && (
                  <th className="hcCheckCell">
                    <input type="checkbox" className="hcCheck" checked={!!allOnPage} disabled={selectable.length === 0} onChange={selection.togglePage} aria-label="Select all approved professionals on this page" />
                  </th>
                )}
                <th>Professional</th>
                <th>Healthcare Type</th>
                <th>Medical specialty</th>
                <th>Experience</th>
                <th>Residence</th>
                <th>DataFlow</th>
                <th>Registration</th>
                <th>Availability</th>
                <th>Certificates</th>
                <th>Lists</th>
                {rowAction && <th style={{ textAlign: "right" }}>{actionLabel}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.id}
                  className="clickableTableRow"
                  tabIndex={0}
                  role="link"
                  aria-label={`Open profile of ${r.name}`}
                  onClick={() => onOpen(r)}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      onOpen(r);
                    }
                  }}
                >
                  {selection && <td className="hcCheckCell">{checkbox(r)}</td>}
                  <td>
                    <div className="hcName">{r.name}</div>
                    <div className="hcSub">{r.email || r.mobile || "—"}</div>
                  </td>
                  <td>{r.healthcareType ? <span className="roleBadge roleBadge-doctor">{r.healthcareType.name}</span> : <span className="hcMuted">Not set</span>}</td>
                  <td>{r.specialty ?? <span className="hcMuted">—</span>}</td>
                  <td>{experience(r.yearsOfExperience)}</td>
                  <td>{r.residence ?? <span className="hcMuted">—</span>}</td>
                  <td>{dataflowLabel(r.dataflowStatus)}</td>
                  <td>
                    <StatusPill status={r.registrationStatus} />
                  </td>
                  <td>{r.isAvailable ? "Available" : "Not available"}</td>
                  <td>{r.certificates}</td>
                  <td>{listBadges(r)}</td>
                  {rowAction && (
                    <td style={{ textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                      {rowAction(r)}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mobileCardList">
            {rows.map((r) => (
              <div key={r.id} className="mobileCard" onClick={() => onOpen(r)}>
                <div className="mobileCardHeader">
                  <div className="hcCardTitle">
                    {checkbox(r)}
                    <div>
                      <div className="hcName">{r.name}</div>
                      <div className="hcSub">{r.email || r.mobile || "—"}</div>
                    </div>
                  </div>
                  <StatusPill status={r.registrationStatus} />
                </div>
                <div className="mobileCardMetaRow">
                  {r.healthcareType ? <span className="roleBadge roleBadge-doctor">{r.healthcareType.name}</span> : <span className="hcMuted">Type not set</span>}
                  <span className="mobileLocationText">{r.residence ?? "Residence not set"}</span>
                </div>
                <div className="mobileDateText">Medical specialty: {r.specialty ?? "—"}</div>
                <div className="mobileDateText">
                  {experience(r.yearsOfExperience)} · DataFlow: {dataflowLabel(r.dataflowStatus)} · {r.isAvailable ? "Available" : "Not available"} · Certificates: {r.certificates}
                </div>
                {r.lists.length > 0 && <div>{listBadges(r)}</div>}
                <div className="hcCardActions" onClick={(e) => e.stopPropagation()}>
                  <button type="button" className="btnMobileInspect" onClick={() => onOpen(r)}>
                    <span>Open profile</span>
                  </button>
                  {rowAction?.(r)}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="paginationBar">
        <div className="pageInfo" role="status">
          Showing <strong>{rows.length}</strong> of <strong>{meta.total}</strong> professionals
          {meta.totalPages > 1 && ` (Page ${meta.page} of ${meta.totalPages})`}
        </div>
        <div className="pageButtons">
          <button type="button" className="pageBtn" disabled={meta.page <= 1 || loading} onClick={() => onPage(meta.page - 1)}>
            Previous
          </button>
          <span className="pageIndicator">
            {meta.page} / {Math.max(1, meta.totalPages)}
          </span>
          <button type="button" className="pageBtn" disabled={meta.page >= meta.totalPages || loading} onClick={() => onPage(meta.page + 1)}>
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
