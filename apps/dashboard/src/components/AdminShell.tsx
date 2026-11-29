import React, { useEffect, useState } from "react";
import { getLang, setLang, t } from "../i18n";
import type { AdminUser } from "../types";
import { useRouter } from "../router";

interface AdminShellProps {
  user: AdminUser;
  pendingCount?: number;
  pendingHealthcareCount?: number;
  pendingHospitalsCount?: number;
  pendingSubscriptionsCount?: number;
  pendingChangesCount?: number;
  pendingDoctorChangesCount?: number;
  pendingJobsCount?: number;
  pendingHiresCount?: number;
  hiringDeskCount?: number;
  recruitmentCount?: number;
  newContactCount?: number;
  unreadMessages?: number;
  placementsReadyCount?: number;
  deletionOpenCount?: number;
  onLogout: () => void;
  children: React.ReactNode;
}

// Sidebar structure: a few clear groups. Each item is a real page; badges appear only where action is needed.
interface NavItem { to: string; label: string; icon: string; badge?: boolean }
interface NavGroup { title: string | null; items: NavItem[] }
const NAV_GROUPS: NavGroup[] = [
  { title: null, items: [{ to: "/overview", label: "Overview", icon: "M3 12l9-9 9 9M5 10v10h14V10" }] },
  {
    title: "Hiring",
    items: [
      // Recruitment V2: one workspace for every recruitment case (badge = cases needing the admin).
      // Hiring desk (/hiring) and Hire requests (/hire-requests) still work but are no longer in the sidebar.
      { to: "/recruitment", label: "Recruitment", icon: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11", badge: true },
      { to: "/messages", label: "Messages", icon: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z", badge: true },
      { to: "/jobs", label: "Jobs", icon: "M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2zM16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" },
    ],
  },
  {
    // Every professional with their status; Talent pool holds only the approved ones
    title: "Healthcare professionals",
    items: [
      { to: "/healthcare-registrations?status=ALL", label: "All professionals", icon: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 6h0M23 11h-6" },
      { to: "/healthcare-registrations", label: "New registrations", icon: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM17 11l2 2 4-4", badge: true },
      { to: "/healthcare-database", label: "Talent pool", icon: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" },
      { to: "/doctor-changes", label: "Profile edits", icon: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z", badge: true },
    ],
  },
  {
    // Hospitals, clinics and every other facility type
    title: "Healthcare facilities",
    items: [
      { to: "/directory", label: "All facilities", icon: "M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6M9 9h.01M15 9h.01M9 13h.01M15 13h.01" },
      { to: "/accounts", label: "New registrations", icon: "M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6M9 9h.01M15 9h.01M9 13h.01M15 13h.01", badge: true },
      { to: "/facility-changes", label: "Profile changes", icon: "M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6", badge: true },
      { to: "/plans", label: "Plans", icon: "M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" },
      { to: "/subscriptions", label: "Plan requests", icon: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11", badge: true },
    ],
  },
  {
    title: "Website",
    items: [
      { to: "/media", label: "Media library", icon: "M3 5h18v14H3zM3 15l5-5 4 4 3-3 6 6M15 9h.01" },
      { to: "/home-banners", label: "Home banners", icon: "M3 5h18v14H3zM3 15l5-5 4 4 3-3 6 6M15 9h.01" },
      { to: "/countries", label: "Countries", icon: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" },
      { to: "/reference-data", label: "Site content & lists", icon: "M4 6h16M4 12h16M4 18h10" },
      { to: "/settings", label: "Site settings & SEO", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" },
    ],
  },
  {
    title: "System",
    items: [
      { to: "/contact-submissions", label: "Contact messages", icon: "M4 4h16v12H5.2L4 17.2zM8 9h8M8 12h5", badge: true },
      { to: "/deletion-requests", label: "Deletion requests", icon: "M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v5M14 11v5", badge: true },
      { to: "/specialties", label: "Specialties", icon: "M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82zM7 7h.01" },
      { to: "/professional-levels", label: "Professional levels", icon: "M12 2l3 7h7l-5.5 4.5L18 21l-6-4-6 4 1.5-7.5L2 9h7z" },
      { to: "/audit", label: "Activity history", icon: "M12 8v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" },
    ],
  },
];
const DEFAULT_OPEN: Record<string, boolean> = Object.fromEntries(NAV_GROUPS.filter((g) => g.title).map((g) => [g.title!, true]));
const NAV_STORAGE_KEY = "ha_admin_nav_groups_v2";
// Titles for detail / create pages shown as the last breadcrumb
const DETAIL_TITLES: Record<string, string> = {
  "/accounts/:id": "Hospital review",
  "/healthcare-registrations/:id": "Registration review",
  "/facility-changes/:id": "Change review",
  "/doctor-changes/:id": "Edit review",
  "/jobs/:id": "Job details",
  "/hire-requests/:id": "Request details",
  "/applications/:id": "Application",
  "/contact-submissions/:id": "Message",
  "/countries/new": "Add country",
  "/countries/:id": "Country",
  "/deletion-requests/:id": "Request details",
  "/healthcare-database/:id": "Profile",
};
const NAV_TARGETS = NAV_GROUPS.flatMap((g) => g.items.map((i) => i.to));

// Applications are reached from the Hiring desk and job pages
const NAV_ALIASES: Record<string, string> = { "/recruitment/jobs": "/recruitment", "/applications": "/recruitment", "/hiring": "/recruitment", "/hire-requests": "/recruitment" };

function resolveActiveNav(path: string, search: string): string | null {
  const basePath = path.replace(/\/(:id|new)$/, "");
  const current = new URLSearchParams(search);
  let best: string | null = null;
  let bestSpecificity = -1;
  for (const target of NAV_TARGETS) {
    const [targetPath, query = ""] = target.split("?");
    if (targetPath !== basePath) continue;
    const params = Array.from(new URLSearchParams(query).entries());
    if (!params.every(([key, value]) => current.get(key) === value)) continue;
    if (params.length > bestSpecificity) {
      best = target;
      bestSpecificity = params.length;
    }
  }
  // Pages without their own sidebar item belong to the closest one
  return best ?? NAV_ALIASES[basePath] ?? null;
}

export function AdminShell({
  user,
  pendingCount = 0,
  pendingHealthcareCount,
  pendingHospitalsCount,
  pendingSubscriptionsCount = 0,
  pendingChangesCount = 0,
  pendingDoctorChangesCount = 0,
  pendingJobsCount = 0,
  pendingHiresCount = 0,
  hiringDeskCount = 0,
  recruitmentCount = 0,
  newContactCount = 0,
  unreadMessages = 0,
  placementsReadyCount = 0,
  deletionOpenCount = 0,
  onLogout,
  children,
}: AdminShellProps) {
  const { path, search, navigate } = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeNav = resolveActiveNav(path, search);
  // Breadcrumb: Group / Page / Detail, all derived from the nav so labels never drift
  const activeGroup = NAV_GROUPS.find((g) => g.items.some((i) => i.to === activeNav));
  const activeItem = activeGroup?.items.find((i) => i.to === activeNav);
  const detailTitle = DETAIL_TITLES[path] ?? (path.endsWith("/:id") ? "Details" : null);

  // Badge counts only where an administrator needs to act
  const badges: Record<string, number> = {
    "/jobs": pendingJobsCount,
    "/applications": placementsReadyCount,
    "/hire-requests": pendingHiresCount,
    "/hiring": hiringDeskCount,
    "/recruitment": recruitmentCount,
    "/messages": unreadMessages,
    "/accounts": pendingHospitalsCount ?? pendingCount,
    "/healthcare-registrations": pendingHealthcareCount ?? 0,
    "/subscriptions": pendingSubscriptionsCount,
    "/doctor-changes": pendingDoctorChangesCount,
    "/facility-changes": pendingChangesCount,
    "/contact-submissions": newContactCount,
    "/deletion-requests": deletionOpenCount,
  };

  // Group open/closed state is remembered; the group holding the current page is always open
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(NAV_STORAGE_KEY) || "{}");
      return { ...DEFAULT_OPEN, ...(saved && typeof saved === "object" ? saved : {}) };
    } catch {
      return { ...DEFAULT_OPEN };
    }
  });
  const toggleGroup = (title: string) =>
    setOpenGroups((prev) => {
      const next = { ...prev, [title]: !prev[title] };
      try {
        localStorage.setItem(NAV_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // storage unavailable: state still works for this session
      }
      return next;
    });
  useEffect(() => {
    const owner = NAV_GROUPS.find((g) => g.title && g.items.some((i) => i.to === activeNav));
    if (owner?.title && !openGroups[owner.title]) setOpenGroups((prev) => ({ ...prev, [owner.title!]: true }));
  }, [activeNav]);

  const renderItem = (item: NavItem) => (
    <button
      key={item.to}
      type="button"
      className={`navItem ${activeNav === item.to ? "navItemActive" : ""}`}
      aria-current={activeNav === item.to ? "page" : undefined}
      onClick={() => handleNavClick(item.to)}
    >
      <svg className="navIcon" width="18" height="18" strokeWidth="1.75" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={item.icon} />
      </svg>
      <span className="navItemLabel">{t(item.label)}</span>
      {item.badge && (badges[item.to] ?? 0) > 0 && <span className="navCounterBadge">{badges[item.to]}</span>}
    </button>
  );

  const handleNavClick = (to: string) => {
    navigate(to);
    setMobileMenuOpen(false);
  };

  return (
    <div className="adminShell">
      {/* Mobile Drawer Backdrop */}
      {mobileMenuOpen && (
        <div
          className="mobileDrawerBackdrop"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Persistent Sidebar */}
      <aside className={`adminSidebar ${mobileMenuOpen ? "sidebarOpen" : ""}`}>
        {/* Sidebar Brand Header */}
        <div className="sidebarBrand">
          <div className="sidebarLogoContainer" onClick={() => handleNavClick("/overview")}>
            <img
              src="/brand/health-arabia-logo.png"
              alt="Health Arabia"
              className="sidebarLogoImg"
            />
          </div>
          <button
            type="button"
            className="mobileCloseSidebarBtn"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close sidebar navigation"
          >
            ×
          </button>
        </div>

        {/* Navigation Sections */}
        <nav className="sidebarNav" aria-label="Admin Navigation">
          {NAV_GROUPS.map((group) => {
            const badge = group.items.reduce((sum, item) => sum + (item.badge ? badges[item.to] ?? 0 : 0), 0);
            if (!group.title) {
              return group.items.map((item) => renderItem(item));
            }
            const isOpen = !!openGroups[group.title];
            const hasActive = group.items.some((item) => item.to === activeNav);
            return (
              <div className="navGroup" key={group.title}>
                <button
                  type="button"
                  className={`navGroupHeader ${hasActive ? "navGroupHeaderActive" : ""}`}
                  aria-expanded={isOpen}
                  aria-controls={`navgroup-${group.title}`}
                  onClick={() => toggleGroup(group.title!)}
                >
                  <span className="navGroupTitle">{t(group.title)}</span>
                  {!isOpen && badge > 0 && <span className="navCounterBadge">{badge}</span>}
                  <svg className={`navGroupChevron ${isOpen ? "navGroupChevronOpen" : ""}`} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>
                {isOpen && (
                  <div className="navGroupBody" id={`navgroup-${group.title}`}>
                    {group.items.map((item) => renderItem(item))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </aside>

      {/* Main Content Area with Top Bar */}
      <div className="adminMainArea">
        {/* Top Bar */}
        <header className="adminTopBar">
          <div className="topBarLeft">
            <button
              type="button"
              className="mobileMenuToggleBtn"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>

            <nav className="topBreadcrumbs" aria-label="Breadcrumbs">
              {activeGroup?.title && (
                <>
                  <span className="breadcrumbItem">{t(activeGroup.title ?? "")}</span>
                  <span className="breadcrumbSeparator" aria-hidden="true">/</span>
                </>
              )}
              {activeItem && (
                detailTitle ? (
                  <button type="button" className="breadcrumbItem breadcrumbLink" onClick={() => handleNavClick(activeItem.to)}>{t(activeItem.label)}</button>
                ) : (
                  <span className="breadcrumbItem breadcrumbActive" aria-current="page">{t(activeItem.label)}</span>
                )
              )}
              {detailTitle && (
                <>
                  {activeItem && <span className="breadcrumbSeparator" aria-hidden="true">/</span>}
                  <span className="breadcrumbItem breadcrumbActive" aria-current="page">{t(detailTitle)}</span>
                </>
              )}
            </nav>
          </div>

          <div className="topBarRight">
            <div className="topAdminUser">
              <span className="topAdminAvatar" aria-hidden="true">{(user.displayName || user.email || "A").trim().charAt(0).toUpperCase()}</span>
              <div className="topAdminIdentity">
                <span className="topAdminEmail" title={user.email || undefined}>{user.email}</span>
                <span className="topAdminRole">{t("Platform administrator")}</span>
              </div>
            </div>

            <button
              type="button"
              className="langToggle"
              onClick={() => setLang(getLang() === "ar" ? "en" : "ar")}
              aria-label={getLang() === "ar" ? "Switch to English" : "التبديل إلى العربية"}
              lang={getLang() === "ar" ? "en" : "ar"}
            >
              {getLang() === "ar" ? "EN" : "عربي"}
            </button>
            <button
              type="button"
              className="topSignOutBtn"
              onClick={onLogout}
              aria-label="Log out"
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              <span className="topSignOutText">{t("Logout")}</span>
            </button>
          </div>
        </header>

        {/* Page Container */}
        <main className="adminPageContent">{children}</main>

        <footer className="adminFooter">
          <span>{t("Health Arabia admin")}</span>
          <span className="adminFooterCopy">
            Copyright © 2026{" "}
            <a href="https://www.qeematech.net/" target="_blank" rel="noopener noreferrer">QEEMATECH</a>
            {" · "}{t("All rights reserved")}
          </span>
        </footer>
      </div>
    </div>
  );
}
