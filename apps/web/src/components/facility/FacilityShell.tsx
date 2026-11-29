"use client";

import { useUnreadMessages } from "@/lib/useUnreadMessages";
import { clearSessionCache } from "@/lib/session-client";
import React, { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home2,
  Briefcase,
  People,
  Messages2,
  Building,
  Crown1,
  Logout,
  Notification,
  HambergerMenu,
  CloseCircle,
  InfoCircle,
  TickCircle,
  Global,
} from "iconsax-react";
import { FacilityShellFlag } from "./shell-flag";
import { FacilityDataProvider, useFacility } from "./FacilityData";
import { timeAgo } from "./ui";
import s from "./facility.module.css";

const NAV = [
  { href: "/dashboard/facility", label: "Overview", icon: Home2, exact: true },
  { href: "/dashboard/facility/jobs", label: "Jobs", icon: Briefcase },
  { href: "/dashboard/facility/candidates", label: "Candidates", icon: People },
  { href: "/dashboard/facility/messages", label: "Messages", icon: Messages2 },
  { href: "/dashboard/facility/profile", label: "Hospital profile", icon: Building },
  { href: "/dashboard/facility/plan", label: "Plan", icon: Crown1 },
];

function titleFor(path: string) {
  if (path.startsWith("/dashboard/facility/jobs/new")) return "Post a job";
  const item = [...NAV].reverse().find((n) => (n.exact ? path === n.href : path.startsWith(n.href)));
  return item?.label ?? "Dashboard";
}

const ACCOUNT_BANNER: Record<string, { title: string; text: string; tone: "warn" | "error" }> = {
  PENDING_REVIEW: {
    title: "Your account is under review",
    text: "Candidates, hiring and profile changes open once our team approves your account. We will email you.",
    tone: "warn",
  },
  DRAFT: {
    title: "Your registration is not finished",
    text: "Please complete your registration so our team can review it.",
    tone: "warn",
  },
  SUSPENDED: {
    title: "Your account is suspended",
    text: "Please contact the Health Arabia team.",
    tone: "error",
  },
  REJECTED: {
    title: "Your account was not approved",
    text: "Please contact the Health Arabia team for details.",
    tone: "error",
  },
};

function Bell({ unreadMessages }: { unreadMessages: number }) {
  const { notifications } = useFacility();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const unread = notifications.filter((n) => !n.readAt).length + unreadMessages;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        type="button"
        className={s.iconBtn}
        aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Notification size={20} color="currentColor" />
        {unread > 0 && <span className={s.dot} />}
      </button>
      {open && (
        <div className={s.popover} role="dialog" aria-label="Notifications">
          <div className={s.popoverTitle}>Notifications</div>
          {notifications.length === 0 ? (
            <div className={s.noteItem}>
              <span className={s.noteBody}>Nothing new. Updates about your jobs and candidates show up here.</span>
            </div>
          ) : (
            notifications.map((n) => (
              <div key={n.id} className={s.noteItem}>
                <span className={s.noteTitle}>{n.title}</span>
                {n.body && <span className={s.noteBody}>{n.body}</span>}
                <span className={s.noteTime}>{timeAgo(n.createdAt)}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function ShellInner({ children }: { children: React.ReactNode }) {
  const path = usePathname() || "";
  const { facility, accountStatus, candidates, toast, setToast, error } = useFacility();
  const [menu, setMenu] = useState(false);
  const newCount = candidates.filter((c) => c.stage === "MATCHING" && c.availableActions.includes("MARK_INTERESTED")).length;
  const banner = ACCOUNT_BANNER[accountStatus];
  const { total: unreadMessages } = useUnreadMessages((n) => setToast({ tone: "ok", text: n === 1 ? "You have a new message." : `You have ${n} new messages.` }));

  useEffect(() => setMenu(false), [path]);
  useEffect(() => {
    if (toast?.tone !== "ok") return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast, setToast]);

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
    clearSessionCache();
    window.location.href = "/";
  };

  return (
    <div className={s.shell}>
      {menu && <div className={s.scrim} onClick={() => setMenu(false)} />}
      <aside className={`${s.sidebar} ${menu ? s.sidebarOpen : ""}`} aria-label="Dashboard">
        <Link href="/" className={s.brand} aria-label="Health Arabia home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/health-arabia-logo.png" alt="Health Arabia" />
        </Link>
        {facility && (
          <div className={s.facilityCard}>
            {facility.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className={s.facilityLogo} src={facility.logoUrl} alt="" />
            ) : (
              <span className={s.facilityLogo}>{facility.name.charAt(0)}</span>
            )}
            <span className={s.facilityName}>{facility.name}</span>
          </div>
        )}
        <nav className={s.nav}>
          {NAV.map(({ href, label, icon: Icon, exact }) => {
            const active = exact ? path === href : path.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={`${s.navItem} ${active ? s.navItemActive : ""}`}
                aria-current={active ? "page" : undefined}
              >
                <Icon size={20} color="currentColor" variant={active ? "Bold" : "Linear"} />
                {label}
                {href.endsWith("/candidates") && newCount > 0 && <span className={s.navCount}>{newCount}</span>}
                {href.endsWith("/messages") && unreadMessages > 0 && <span className={s.navCount} role="status" aria-label={`${unreadMessages} unread messages`}>{unreadMessages}</span>}
              </Link>
            );
          })}
        </nav>
        <div className={s.navFooter}>
          <Link href="/" className={s.navItem}>
            <Global size={20} color="currentColor" />
            Back to website
          </Link>
          <button type="button" className={s.navButton} onClick={logout}>
            <Logout size={20} color="currentColor" />
            Sign out
          </button>
        </div>
      </aside>

      <div className={s.main}>
        <header className={s.topbar}>
          <button type="button" className={`${s.iconBtn} ${s.menuBtn}`} aria-label="Open menu" onClick={() => setMenu(true)}>
            <HambergerMenu size={20} color="currentColor" />
          </button>
          <h1 className={s.topTitle}>{titleFor(path)}</h1>
          <Bell unreadMessages={unreadMessages} />
        </header>

        <main className={s.content}>
          {banner && (
            <div className={`${s.banner} ${banner.tone === "error" ? s.bannerError : s.bannerWarn}`} role="status">
              <InfoCircle size={20} color="currentColor" />
              <p className={s.bannerText}>
                <strong>{banner.title}</strong>
                {banner.text}
              </p>
            </div>
          )}
          {toast && (
            <div className={`${s.banner} ${toast.tone === "ok" ? s.bannerOk : s.bannerError}`} role="status" aria-live="polite">
              {toast.tone === "ok" ? <TickCircle size={20} color="currentColor" /> : <InfoCircle size={20} color="currentColor" />}
              <p className={s.bannerText}>{toast.text}</p>
              <button type="button" className={s.bannerClose} aria-label="Dismiss" onClick={() => setToast(null)}>
                <CloseCircle size={18} color="currentColor" />
              </button>
            </div>
          )}
          {error ? (
            <div className={`${s.banner} ${s.bannerError}`} role="alert">
              <InfoCircle size={20} color="currentColor" />
              <p className={s.bannerText}>{error}</p>
            </div>
          ) : (
            <Suspense>{children}</Suspense>
          )}
        </main>
      </div>
    </div>
  );
}

export function FacilityShell({ children }: { children: React.ReactNode }) {
  return (
    <FacilityShellFlag.Provider value={true}>
      <FacilityDataProvider>
        <ShellInner>{children}</ShellInner>
      </FacilityDataProvider>
    </FacilityShellFlag.Provider>
  );
}
