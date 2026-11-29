import { tr } from "../i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getConversations, getUnreadConversations } from "../api";
import { Button, Card, EmptyState, ErrorState, PageHeader } from "../components/ui";
import { ConversationModal } from "../components/ConversationModal";
import { formatDateTime } from "../lib/format";

type Filter = "all" | "unread" | "readonly";
const ROLE_LABEL: Record<string, string> = { DOCTOR: "Doctor", FACILITY: "Hospital", PLATFORM: "Admin", PLATFORM_ADMIN: "Admin" };

/**
 * Admin Messages: every coordination chat the admin may open (same API, permissions and sender labels as the chat window).
 * Unread counts come from GET /conversations/unread (counts only) and refresh on a timer, on focus and when a chat is read.
 */
export function MessagesPage() {
  const [list, setList] = useState<any[] | null>(null);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [c, u] = await Promise.all([getConversations(), getUnreadConversations()]);
      setList(c.conversations ?? []);
      setUnread(u.byConversation ?? {});
      setError(null);
    } catch (e: any) {
      setError(e.message || tr("Could not load messages."));
    }
  }, []);

  useEffect(() => {
    void load();
    const tick = () => document.visibilityState === "visible" && void load();
    const t = window.setInterval(tick, 15000);
    window.addEventListener("focus", tick);
    window.addEventListener("ha:chat-read", tick);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("focus", tick);
      window.removeEventListener("ha:chat-read", tick);
    };
  }, [load]);

  const unreadTotal = Object.values(unread).reduce((a, b) => a + b, 0);
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (list ?? []).filter((c) => {
      if (filter === "unread" && !(unread[c.id] > 0)) return false;
      if (filter === "readonly" && c.status !== "READ_ONLY") return false;
      if (!needle) return true;
      const hay = [c.job?.title, c.job?.ref, c.facilityName, c.doctorName, c.lastMessage?.body, ...(c.participants ?? []).map((p: any) => p.name)].filter(Boolean).join(" ").toLowerCase();
      return hay.includes(needle);
    });
  }, [list, q, filter, unread]);

  const FILTERS: Array<[Filter, string]> = [["all", tr("All")], ["unread", `${tr("Unread")}${unreadTotal ? ` (${unreadTotal})` : ""}`], ["readonly", tr("Read only")]];

  return (
    <div className="appsPage">
      <PageHeader title={tr("Messages")} subtitle={tr("Coordination chats between doctors, hospitals and the platform.")} />
      <Card>
        <div className="rwFilters" role="search">
          <input type="search" className="appsSearchInput jcSearch" placeholder={tr("Search job, hospital, doctor or message")} aria-label={tr("Search messages")} value={q} onChange={(e) => setQ(e.target.value)} />
          <div role="group" aria-label={tr("Filter messages")} style={{ display: "inline-flex", gap: 8 }}>
            {FILTERS.map(([id, label]) => (
              <button key={id} type="button" className={`rjChip${filter === id ? "" : " msgChipOff"}`} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>
            ))}
          </div>
          <button type="button" className="rjReset" onClick={() => { setQ(""); setFilter("all"); }} disabled={!q && filter === "all"}>{tr("Reset filters")}</button>
        </div>
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : !list ? (
          <p className="uiMuted" role="status">{tr("Loading messages...")}</p>
        ) : rows.length === 0 ? (
          <EmptyState title={q || filter !== "all" ? tr("No conversation matches these filters") : tr("No conversations yet")} text={q || filter !== "all" ? undefined : tr("A chat opens when a doctor agrees to share their profile with a hospital.")} />
        ) : (
          <ul className="msgList" data-testid="admin-conversation-list">
            {rows.map((c) => {
              const n = unread[c.id] ?? 0;
              return (
                <li key={c.id} className={`msgItem${n ? " msgItemUnread" : ""}`}>
                  <div className="msgMain">
                    <div className="msgTitle">
                      <strong>{c.job?.title ?? tr("Conversation")}</strong>
                      {c.job?.ref && <bdi className="uiCellSecondary"> · {c.job.ref}</bdi>}
                      {c.status === "READ_ONLY" && <span className="rjChip msgChipOff" style={{ marginInlineStart: 8, cursor: "default" }}>{tr("Read only")}</span>}
                    </div>
                    <div className="uiCellSecondary">
                      {(c.participants ?? []).map((p: any) => `${p.name} (${tr(ROLE_LABEL[p.role] ?? "Participant")})`).join(" · ")}
                    </div>
                    <div className="msgPreview">
                      {c.lastMessage ? <><strong>{c.lastMessage.senderName}:</strong> {c.lastMessage.body}</> : <span className="uiMuted">{tr("No messages have been sent yet.")}</span>}
                    </div>
                  </div>
                  <div className="msgSide">
                    {c.lastMessage && <span className="uiCellSecondary">{formatDateTime(c.lastMessage.createdAt)}</span>}
                    {n > 0 && <span className="msgBadge" role="status" aria-label={`${n} ${tr("unread")}`}>{n}</span>}
                    <Button compact variant={n ? "primary" : "secondary"} onClick={() => setOpenId(c.id)}>{tr("Open chat")}</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {openId && <ConversationModal conversationId={openId} onClose={() => { setOpenId(null); void load(); }} />}
    </div>
  );
}
