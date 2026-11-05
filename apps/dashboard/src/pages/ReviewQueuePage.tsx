import { useState, useEffect, useCallback, useMemo } from "react";
import type { ReviewQueueAccount, ReviewQueueMeta } from "../types";
import { getReviewAccounts } from "../api";
import { KpiStatsBar } from "../components/KpiStatsBar";
import { FilterBar } from "../components/FilterBar";
import { ReviewQueueTable } from "../components/ReviewQueueTable";
import { useRouter } from "../router";

const DEFAULT_META: ReviewQueueMeta = {
  page: 1,
  limit: 10,
  total: 0,
  totalPages: 1,
  counts: {
    pending: 0,
    approved: 0,
    rejected: 0,
    doctorsPending: 0,
    facilitiesPending: 0,
  },
};

type Status = "ALL" | "PENDING_REVIEW" | "APPROVED" | "REJECTED" | "SUSPENDED" | "DRAFT";

// "healthcare": healthcare professional registrations only (role DOCTOR); "hospitals": hospital/clinic registrations only.
export function ReviewQueuePage({ scope = "hospitals" }: { scope?: "healthcare" | "hospitals" }) {
  const { search: currentSearchQuery, navigate } = useRouter();
  const basePath = scope === "healthcare" ? "/healthcare-registrations" : "/accounts";
  const lockedRole: "DOCTOR" | "FACILITY" = scope === "healthcare" ? "DOCTOR" : "FACILITY";

  const queryParams = useMemo(() => new URLSearchParams(currentSearchQuery), [currentSearchQuery]);

  // Old links to the combined doctor queue (/accounts?role=DOCTOR) now open the healthcare registrations queue
  useEffect(() => {
    if (scope === "hospitals" && queryParams.get("role") === "DOCTOR") {
      const next = new URLSearchParams(queryParams);
      next.delete("role");
      const qs = next.toString();
      navigate(qs ? `/healthcare-registrations?${qs}` : "/healthcare-registrations", { replace: true });
    }
  }, [scope, queryParams, navigate]);

  const [status, setStatus] = useState<Status>((queryParams.get("status") as Status) || "PENDING_REVIEW");
  const [healthcareType, setHealthcareType] = useState(queryParams.get("healthcareType") || "all");
  const [search, setSearch] = useState(queryParams.get("q") || "");
  const [page, setPage] = useState(parseInt(queryParams.get("page") || "1", 10) || 1);

  // Sync state when the URL changes (sidebar clicks, browser back/forward)
  useEffect(() => {
    const q = new URLSearchParams(currentSearchQuery);
    setStatus((q.get("status") as Status) || "PENDING_REVIEW");
    setHealthcareType(q.get("healthcareType") || "all");
    setSearch(q.get("q") || "");
    setPage(parseInt(q.get("page") || "1", 10) || 1);
  }, [currentSearchQuery]);

  const [accounts, setAccounts] = useState<ReviewQueueAccount[]>([]);
  const [meta, setMeta] = useState<ReviewQueueMeta>(DEFAULT_META);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const updateUrl = (next: { status: string; healthcareType: string; search: string; page: number }) => {
    const params = new URLSearchParams();
    if (next.status !== "PENDING_REVIEW") params.set("status", next.status);
    if (scope === "healthcare" && next.healthcareType !== "all") params.set("healthcareType", next.healthcareType);
    if (next.search.trim()) params.set("q", next.search.trim());
    if (next.page > 1) params.set("page", String(next.page));
    const qs = params.toString();
    navigate(qs ? `${basePath}?${qs}` : basePath);
  };

  const fetchQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getReviewAccounts({
        role: lockedRole,
        status,
        search: search.trim() || undefined,
        healthcareType: scope === "healthcare" ? healthcareType : undefined,
        page,
        limit: 10,
      });
      setAccounts(res.data);
      setMeta(res.meta);
    } catch (err: any) {
      setError(err.message || "Failed to load the review queue");
    } finally {
      setLoading(false);
    }
  }, [lockedRole, scope, status, search, healthcareType, page]);

  useEffect(() => {
    fetchQueue();
  }, [fetchQueue]);

  const current = { status, healthcareType, search, page };

  const handleResetFilters = () => {
    setStatus("PENDING_REVIEW");
    setHealthcareType("all");
    setSearch("");
    setPage(1);
    navigate(basePath);
  };

  const pendingHere = scope === "healthcare" ? meta.counts.doctorsPending : meta.counts.facilitiesPending;

  return (
    <div className="queuePageWrapper">
      <div className="queueHeaderRow">
        <div>
          <h1 className="queueTitle">{scope === "healthcare" ? "Healthcare registrations" : "Hospital registrations"}</h1>
          <p className="queueSubtitle">
            {scope === "healthcare"
              ? "Review submitted professional profiles and their private documents, then approve or reject each registration."
              : "Review submitted hospital and clinic registrations, then approve or reject each one."}
          </p>
        </div>

        <div className="queueHeaderStatsPill">
          <span className="liveBadgeDot" />
          <span>{pendingHere} Awaiting Review</span>
        </div>
      </div>

      {error && (
        <div className="alertBox" role="alert" style={{ marginBottom: "20px" }}>
          <div className="alertContentWithRetry">
            <span>{error}</span>
            <button type="button" className="retryButton" onClick={fetchQueue}>
              Retry Load
            </button>
          </div>
        </div>
      )}

      <KpiStatsBar
        scope={scope}
        counts={meta.counts}
        activeRole={lockedRole}
        activeStatus={status}
        onSelectFilter={(_role, newStatus) => {
          setStatus(newStatus);
          setPage(1);
          updateUrl({ ...current, status: newStatus, page: 1 });
        }}
      />

      <FilterBar
        scope={scope}
        role={lockedRole}
        status={status}
        search={search}
        loading={loading}
        healthcareType={healthcareType}
        onHealthcareTypeChange={(slug) => {
          setHealthcareType(slug);
          setPage(1);
          updateUrl({ ...current, healthcareType: slug, page: 1 });
        }}
        onRoleChange={() => {}}
        onStatusChange={(newStatus) => {
          setStatus(newStatus);
          setPage(1);
          updateUrl({ ...current, status: newStatus, page: 1 });
        }}
        onSearchChange={(txt) => {
          setSearch(txt);
          setPage(1);
          updateUrl({ ...current, search: txt, page: 1 });
        }}
        onRefresh={fetchQueue}
      />

      <ReviewQueueTable
        scope={scope}
        accounts={accounts}
        meta={meta}
        loading={loading}
        onPageChange={(newPage) => {
          setPage(newPage);
          updateUrl({ ...current, page: newPage });
        }}
        onSelectAccount={(acc) => navigate(`${basePath}/${acc.id}`)}
        onResetFilters={handleResetFilters}
      />
    </div>
  );
}
