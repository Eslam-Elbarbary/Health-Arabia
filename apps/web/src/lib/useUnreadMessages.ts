"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Fired by the chat window after it loads or sends, so counters update without waiting for the next poll. */
export const CHAT_READ_EVENT = "ha:chat-read";
export const notifyChatRead = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHAT_READ_EVENT));
};

type Unread = { total: number; byConversation: Record<string, number> };
const EMPTY: Unread = { total: 0, byConversation: {} };

/**
 * Real unread message counters from GET /api/conversations/unread (counts only, no text or names).
 * Refreshes every 15 s while the tab is visible, on focus, and right after the chat window reads or sends.
 * `onNew(n)` runs when the total goes up after the first load (a message arrived).
 */
export function useUnreadMessages(onNew?: (added: number) => void) {
  const [unread, setUnread] = useState<Unread>(EMPTY);
  const prev = useRef<number | null>(null);
  const cb = useRef(onNew);
  cb.current = onNew;

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/conversations/unread", { credentials: "include", cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json();
      const next: Unread = { total: Number(json.total) || 0, byConversation: json.byConversation ?? {} };
      if (prev.current !== null && next.total > prev.current) cb.current?.(next.total - prev.current);
      prev.current = next.total;
      setUnread(next);
    } catch {
      // non-blocking: keep the last known counts
    }
  }, []);

  useEffect(() => {
    refresh();
    const tick = () => document.visibilityState === "visible" && refresh();
    const t = window.setInterval(tick, 15_000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener(CHAT_READ_EVENT, refresh);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener(CHAT_READ_EVENT, refresh);
    };
  }, [refresh]);

  return { ...unread, refresh };
}
