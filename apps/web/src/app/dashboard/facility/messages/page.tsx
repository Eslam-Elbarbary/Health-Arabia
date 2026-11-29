"use client";

import { useEffect, useState } from "react";
import { useUnreadMessages } from "@/lib/useUnreadMessages";
import { useFacility } from "@/components/facility/FacilityData";
import { Badge, Empty, Skeleton, timeAgo } from "@/components/facility/ui";
import s from "@/components/facility/facility.module.css";

interface Conversation {
  id: string;
  status: string;
  readOnlyAt: string | null;
  job: { id: string; title: string; ref: string } | null;
  doctorName: string;
  lastMessage: { body: string; senderName: string; createdAt: string; senderId: string } | null;
  myLastReadAt: string | null;
}

export default function FacilityMessagesPage() {
  const { openChat } = useFacility();
  const [list, setList] = useState<Conversation[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { byConversation, total } = useUnreadMessages();

  useEffect(() => {
    fetch("/api/conversations", { credentials: "include" })
      .then(async (r) => {
        const json = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(json.message || "Could not load messages.");
        setList(json.conversations ?? []);
      })
      .catch((e) => setErr(e.message));
  }, [total]); // new/read messages change the total: reload the list preview

  const unread = (c: Conversation) => (byConversation[c.id] ?? 0) > 0;

  return (
    <>
      <div className={s.pageHead}>
        <div>
          <h2 className={s.pageTitle}>Messages</h2>
          <p className={s.pageSub}>Chats with doctors who agreed to share their profile. Our team is in every chat.</p>
        </div>
      </div>
      <section className={s.card}>
        {err ? (
          <div className={s.cardPad}>
            <div className={`${s.banner} ${s.bannerError}`}>
              <p className={s.bannerText}>{err}</p>
            </div>
          </div>
        ) : !list ? (
          <div className={s.cardPad}>
            <Skeleton rows={2} />
          </div>
        ) : list.length === 0 ? (
          <Empty
            title="No chats yet"
            text="A chat opens when a doctor agrees to your hire request. You, the doctor and our team talk there."
          />
        ) : (
          <ul className={s.actionList} data-testid="conversation-list">
            {list.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className={s.actionItem}
                  style={{ width: "100%", background: "none", border: 0, textAlign: "left", cursor: "pointer", font: "inherit" }}
                  onClick={() => openChat(c.id)}
                >
                  <span className={s.actionIcon}>{c.doctorName.charAt(0)}</span>
                  <span className={s.actionText}>
                    <div className={s.actionTitle}>
                      {c.doctorName}
                      {c.job && <span className={s.hint}> · {c.job.title}</span>}
                    </div>
                    <div className={s.actionMeta} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {c.lastMessage ? `${c.lastMessage.senderName}: ${c.lastMessage.body}` : "No messages yet"}
                    </div>
                  </span>
                  <span style={{ display: "grid", justifyItems: "end", gap: 4 }}>
                    {c.lastMessage && <span className={s.hint}>{timeAgo(c.lastMessage.createdAt)}</span>}
                    {c.readOnlyAt ? <Badge tone="gray">Closed</Badge> : unread(c) ? <Badge tone="blue">{byConversation[c.id]} new</Badge> : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
