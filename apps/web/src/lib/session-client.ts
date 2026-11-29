"use client";

/**
 * One shared GET /api/auth/me per page view.
 *
 * The header and the signed-in pages each asked for the session on mount (twice in development because of React
 * strict mode), and the header asks again after every client navigation because each page renders its own header.
 * Concurrent callers now share one request, and a result is reused for a few seconds. This only decides what the UI
 * shows: every protected API call is still authorized by the server on its own, so a stale value can never grant
 * access. Logging in or out reloads the page (which clears this module), and clearSessionCache() is also called
 * on every login and logout path.
 *
 * Rules: only a signed-in (200) answer is reused, never 401/403, so a sign-in can never be hidden by an old
 * "signed out" result; the cache is cleared whenever the tab becomes visible or focused again (another tab may
 * have switched accounts); nothing here holds profiles, documents or recruitment data, only the /auth/me answer.
 */
export type SessionResult = { ok: boolean; status: number; user: any | null; body: any };

const REUSE_MS = 15_000;
let inflight: Promise<SessionResult> | null = null;
let cached: { at: number; value: SessionResult } | null = null;

export function getSession(): Promise<SessionResult> {
  if (cached && Date.now() - cached.at < REUSE_MS) return Promise.resolve(cached.value);
  if (inflight) return inflight;
  inflight = fetch("/api/auth/me", { credentials: "include" })
    .then(async (res) => {
      // The body is kept for error responses too (e.g. the 403 message for a suspended account)
      const body = await res.json().catch(() => null);
      const value: SessionResult = { ok: res.ok, status: res.status, user: res.ok ? body?.user ?? null : null, body };
      cached = res.ok ? { at: Date.now(), value } : null;
      return value;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function clearSessionCache() {
  cached = null;
  inflight = null;
}

if (typeof window !== "undefined") {
  window.addEventListener("focus", clearSessionCache);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") clearSessionCache();
  });
}

/**
 * Drop-in for `fetch("/api/auth/me", { credentials: "include" })` (ok, status, json()), backed by the shared request
 * above, so pages keep their existing checks while sharing one request with the header.
 */
export async function fetchSessionResponse(): Promise<{ ok: boolean; status: number; json: () => Promise<any> }> {
  const s = await getSession();
  return { ok: s.ok, status: s.status, json: async () => s.body ?? {} };
}
