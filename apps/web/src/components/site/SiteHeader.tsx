"use client";

import { HideInFacilityShell } from "@/components/facility/shell-flag";
import { useState, useEffect, useId, useRef } from "react";
import {
  ArrowDown2,
  Buildings2,
  Element3,
  HambergerMenu,
  Health,
  Logout,
  Profile,
  SearchNormal1,
  Setting2,
  Trash,
} from "iconsax-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { HeaderContent, LinkItem } from "@/lib/home-content";
import styles from "./site.module.css";
import { clearSessionCache, getSession } from "@/lib/session-client";

interface AuthUser {
  id: string;
  email: string | null;
  mobileE164: string | null;
  displayName: string | null;
  role: "DOCTOR" | "FACILITY" | "PLATFORM_ADMIN";
  status: "PENDING_REVIEW" | "APPROVED" | "REJECTED" | "SUSPENDED" | "DRAFT" | "DEACTIVATED";
  isPendingReview: boolean;
  avatarUrl?: string | null;
}

const DASHBOARD_URL = process.env.NEXT_PUBLIC_DASHBOARD_URL ?? "http://localhost:5173";

// Countries shown in the header menu come from the public Countries directory API, so a country an Admin
// removed from the Countries page never appears here. Job-search country options are a separate list.
type DirectoryCountry = { slug: string; name: string };
const COUNTRIES_CACHE_MS = 60_000;
let countriesCache: { at: number; items: DirectoryCountry[] } | null = null;
// The desktop and mobile menus both use this hook and mount together: they share one request instead of two.
let countriesInflight: Promise<DirectoryCountry[] | null> | null = null;
function loadDirectoryCountries(): Promise<DirectoryCountry[] | null> {
  if (countriesInflight) return countriesInflight;
  countriesInflight = fetch("/api/public/countries?locale=en")
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!Array.isArray(data?.countries)) return null;
      const list: DirectoryCountry[] = data.countries.map((c: DirectoryCountry) => ({ slug: c.slug, name: c.name }));
      countriesCache = { at: Date.now(), items: list };
      return list;
    })
    .catch(() => null)
    .finally(() => {
      countriesInflight = null;
    });
  return countriesInflight;
}

function useDirectoryCountries(): DirectoryCountry[] {
  const [items, setItems] = useState<DirectoryCountry[]>(() => countriesCache?.items ?? []);
  useEffect(() => {
    if (countriesCache && Date.now() - countriesCache.at < COUNTRIES_CACHE_MS) {
      setItems(countriesCache.items);
      return;
    }
    let mounted = true;
    // On failure the Countries link still works without the menu
    void loadDirectoryCountries().then((list) => {
      if (mounted && list) setItems(list);
    });
    return () => {
      mounted = false;
    };
  }, []);
  return items;
}

// Figma 441:3788: "All Countries" first, then one row per listed country. Desktop opens on mouse hover or
// the chevron button (keyboard and touch); the mobile drawer shows the same list as an inline disclosure.
function CountriesNav({
  item,
  pathname,
  activeHref,
  variant,
}: {
  item: LinkItem;
  pathname: string;
  activeHref: string;
  variant: "desktop" | "mobile";
}) {
  const countries = useDirectoryCountries();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const href = item.href ?? "/countries";
  const onSection = pathname === href || pathname.startsWith(`${href}/`) || href === activeHref;

  const linkClass = `${styles.navLink} ${onSection ? styles.navLinkActive : ""}`;
  if (countries.length === 0) {
    return (
      <Link href={href} className={linkClass} aria-current={pathname === href ? "page" : undefined}>
        {item.label}
      </Link>
    );
  }

  const links = () => Array.from(wrapRef.current?.querySelectorAll<HTMLAnchorElement>(`[data-country-link]`) ?? []);

  const onKeyDown = (event: React.KeyboardEvent) => {
    const all = links();
    const index = all.indexOf(document.activeElement as HTMLAnchorElement);
    if (event.key === "Escape" && open) {
      event.stopPropagation();
      setOpen(false);
      toggleRef.current?.focus();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      if (open) {
        all[Math.min(index + 1, all.length - 1)]?.focus();
      } else {
        // The list is still visibility:hidden until the open state renders, so focus on the next frame
        setOpen(true);
        requestAnimationFrame(() => links()[0]?.focus());
      }
    } else if (event.key === "ArrowUp" && index >= 0) {
      event.preventDefault();
      if (index === 0) toggleRef.current?.focus();
      else all[index - 1]?.focus();
    } else if (event.key === "Home" && index >= 0) {
      event.preventDefault();
      all[0]?.focus();
    } else if (event.key === "End" && index >= 0) {
      event.preventDefault();
      all[all.length - 1]?.focus();
    }
  };

  const rows = (
    <ul
      id={menuId}
      className={variant === "desktop" ? styles.navMenuList : styles.navMenuInline}
      data-open={open}
      aria-label="Countries"
    >
      <li>
        <Link
          href={href}
          data-country-link
          className={`${styles.navMenuItem} ${pathname === href ? styles.navMenuItemActive : ""}`}
          aria-current={pathname === href ? "page" : undefined}
          onClick={() => setOpen(false)}
        >
          All Countries
        </Link>
      </li>
      {countries.map((country) => {
        const countryHref = `${href}/${country.slug}`;
        const current = pathname === countryHref;
        return (
          <li key={country.slug}>
            <Link
              href={countryHref}
              data-country-link
              className={`${styles.navMenuItem} ${current ? styles.navMenuItemActive : ""}`}
              aria-current={current ? "page" : undefined}
              onClick={() => setOpen(false)}
            >
              {country.name}
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div
      ref={wrapRef}
      className={variant === "desktop" ? styles.navMenu : styles.navMenuMobile}
      onKeyDown={onKeyDown}
      // Mouse hover only: a touch tap also fires pointerenter and would otherwise reopen what the tap closes
      onPointerEnter={variant === "desktop" ? (e) => e.pointerType === "mouse" && setOpen(true) : undefined}
      onPointerLeave={variant === "desktop" ? (e) => e.pointerType === "mouse" && setOpen(false) : undefined}
      onBlur={(e) => {
        if (variant === "desktop" && !wrapRef.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <Link
        href={href}
        className={`${linkClass} ${variant === "desktop" ? styles.navMenuLink : styles.navMenuLinkMobile}`}
        aria-current={pathname === href ? "page" : undefined}
      >
        {item.label}
      </Link>
      <button
        ref={toggleRef}
        type="button"
        className={styles.navMenuToggle}
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={open ? "Hide countries" : "Show countries"}
        onClick={() => setOpen((value) => !value)}
      >
        <ArrowDown2 size={16} color="currentColor" variant="Outline" />
      </button>
      {rows}
    </div>
  );
}

/** Section a path belongs to: "/jobs/123" -> "/jobs"; sign-in pages keep their full path ("/login/doctor"). */
function sectionOf(pathname: string): string {
  if (pathname === "/") return "/";
  if (pathname.startsWith("/login/") || pathname.startsWith("/register/")) return pathname;
  return `/${pathname.split("/")[1]}`;
}

function SiteHeaderInner({
  content,
  activeHref: activeHrefProp,
}: {
  content: HeaderContent;
  /** Optional: the shared public layout derives it from the URL, so it stays correct while the header stays mounted. */
  activeHref?: string;
}) {
  const pathname = usePathname();
  const activeHref = activeHrefProp ?? sectionOf(pathname ?? "/");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const mobileMenuRef = useRef<HTMLDetailsElement>(null);

  // Sticky header gains a stronger shadow once the page scrolls
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Mobile menu: close on Escape or a click outside it. Links close it themselves (closeMobileMenu),
  // because client-side navigation keeps the header mounted and the <details> would stay open.
  useEffect(() => {
    const menu = mobileMenuRef.current;
    if (!menu) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && menu.open) {
        menu.open = false;
        menu.querySelector("summary")?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (menu.open && !menu.contains(event.target as Node)) menu.open = false;
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  const closeMobileMenu = (event: React.MouseEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest("a") && mobileMenuRef.current) {
      mobileMenuRef.current.open = false;
    }
  };

  // Check active session from /api/auth/me
  useEffect(() => {
    let mounted = true;
    getSession()
      .then((session) => {
        const data = session.ok ? session : null;
        // Admins work in the dashboard; the public site shows them as a visitor (no admin badge or console link)
        if (mounted && data?.user && data.user.role !== "PLATFORM_ADMIN") {
          setUser(data.user);
        } else if (mounted) {
          setUser(null);
        }
      })
      .catch(() => {
        if (mounted) setUser(null);
      })
      .finally(() => {
        if (mounted) setLoadingSession(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    if (dropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [dropdownOpen]);

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
    } catch {
      // non-blocking
    }
    clearSessionCache();
    setUser(null);
    setDropdownOpen(false);
    window.location.href = "/";
  };

  const renderNavLinks = (variant: "desktop" | "mobile") => (
    <>
      {content.nav.map((item) =>
        item.hasMenu && item.href === "/countries" ? (
          <CountriesNav key={item.label} item={item} pathname={pathname} activeHref={activeHref} variant={variant} />
        ) : (
          <Link
            key={item.label}
            href={item.href ?? "#"}
            className={`${styles.navLink} ${item.href === activeHref ? styles.navLinkActive : ""}`}
            aria-current={item.href === activeHref ? "page" : undefined}
          >
            {item.label}
          </Link>
        ),
      )}
      <Link href={content.jobsLink.href ?? "#"} className={styles.navLink}>
        <SearchNormal1 size={16} color="currentColor" variant="Outline" />
        {content.jobsLink.label}
      </Link>
    </>
  );

  // Figma 428:2715 marks the current page inside the account dropdown
  const menuItemClass = (href: string) =>
    `${styles.accountMenuItem} ${pathname === href ? styles.accountMenuItemActive : ""}`;

  // Derive initials for avatar
  const getInitials = (name?: string | null) => {
    if (!name) return "HA";
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  };

  return (
    <header className={`${styles.header} ${scrolled ? styles.headerScrolled : ""}`}>
      <div className={`container ${styles.headerInner}`}>
        <Link href="/" className={styles.logo} aria-label={`${content.brand?.name ?? "Health Arabia"} home`}>
          <Image
            src={content.brand?.logoUrl ?? "/brand/health-arabia-logo.png"}
            alt={content.brand?.name ?? "Health Arabia"}
            width={272}
            height={48}
            priority
            unoptimized={!!content.brand?.logoUrl && !content.brand.logoUrl.startsWith("/")}
          />
        </Link>

        <nav className={styles.nav} aria-label="Main">
          {renderNavLinks("desktop")}
        </nav>

        <div className={styles.headerActions}>
          {/* Dynamic Authentication Header Section */}
          {loadingSession ? (
            // Reserved space during session verification to prevent layout flash
            <div className={styles.authPlaceholder} />
          ) : user ? (
            // Authenticated Account Dropdown matching Figma variants (428:2648 / 430:3873)
            <div className={styles.accountMenuWrapper} ref={dropdownRef}>
              <button
                type="button"
                className={styles.accountTrigger}
                onClick={() => setDropdownOpen(!dropdownOpen)}
                aria-expanded={dropdownOpen}
                aria-haspopup="true"
                aria-label={`Open account menu for ${user.displayName || "User"}`}
              >
                {user.role === "FACILITY" ? (
                  <div className={styles.facilityAvatarBox}>
                    {user.avatarUrl && !avatarFailed ? (
                      <img
                        src={user.avatarUrl}
                        alt=""
                        className={styles.doctorAvatarImg}
                        onError={() => setAvatarFailed(true)}
                      />
                    ) : (
                      <span>{getInitials(user.displayName)}</span>
                    )}
                  </div>
                ) : user.role === "PLATFORM_ADMIN" ? (
                  <div className={styles.adminAvatarBox}>
                    <span>PA</span>
                  </div>
                ) : (
                  <div className={styles.doctorAvatarBox}>
                    {user.avatarUrl && !avatarFailed ? (
                      <img
                        src={user.avatarUrl}
                        alt=""
                        className={styles.doctorAvatarImg}
                        onError={() => setAvatarFailed(true)}
                      />
                    ) : (
                      <span className={styles.doctorAvatarInitials}>{getInitials(user.displayName)}</span>
                    )}
                  </div>
                )}

                <span className={styles.accountUserName}>
                  {user.displayName || (user.role === "DOCTOR" ? "Dr. Candidate" : "Facility")}
                </span>

                <ArrowDown2
                  size={16}
                  color="currentColor"
                  variant="Outline"
                  className={`${styles.accountChevron} ${dropdownOpen ? styles.accountChevronOpen : ""}`}
                />
              </button>

              {/* Authenticated Dropdown Menu matching Figma (428:2715 doctor / 430:4233 hospital) */}
              {dropdownOpen && (
                <div className={styles.accountDropdown}>
                  {/* Not in Figma: kept only while the account is not approved, so the user can see why access is limited */}
                  {user.status !== "APPROVED" ? (
                    <div className={styles.accountDropdownHeader}>
                      <div className={styles.dropdownName}>{user.displayName || user.email}</div>
                      <div className={styles.dropdownBadgeRow}>
                        <span className={styles.dropdownRoleBadge}>{user.role}</span>
                        <span className={`${styles.dropdownStatusBadge} ${styles.statusPending}`}>Pending Review</span>
                      </div>
                    </div>
                  ) : null}

                  <div className={styles.accountDropdownList}>
                    {user.role === "DOCTOR" && (
                      <>
                        <Link
                          href="/dashboard/doctor"
                          className={menuItemClass("/dashboard/doctor")}
                          aria-current={pathname === "/dashboard/doctor" ? "page" : undefined}
                          onClick={() => setDropdownOpen(false)}
                        >
                          <Element3 size={20} color="currentColor" variant="Outline" />
                          <span>Dashboard</span>
                        </Link>

                        <Link
                          href="/profile/doctor"
                          className={menuItemClass("/profile/doctor")}
                          aria-current={pathname === "/profile/doctor" ? "page" : undefined}
                          onClick={() => setDropdownOpen(false)}
                        >
                          <Profile size={20} color="currentColor" variant="Outline" />
                          <span>Profile</span>
                        </Link>

                        <Link
                          href="/settings"
                          className={menuItemClass("/settings")}
                          aria-current={pathname === "/settings" ? "page" : undefined}
                          onClick={() => setDropdownOpen(false)}
                        >
                          <Setting2 size={20} color="currentColor" variant="Outline" />
                          <span>Settings</span>
                        </Link>

                        <button
                          type="button"
                          className={`${styles.accountMenuItem} ${styles.accountLogoutItem}`}
                          onClick={handleLogout}
                        >
                          <Logout size={20} color="currentColor" variant="Outline" />
                          <span>Log out</span>
                        </button>

                        <Link
                          href="/settings"
                          className={`${styles.accountMenuItem} ${styles.accountDangerItem}`}
                          onClick={() => setDropdownOpen(false)}
                        >
                          <Trash size={20} color="currentColor" variant="Outline" />
                          <span>Delete Account</span>
                        </Link>
                      </>
                    )}

                    {user.role === "FACILITY" && (
                      <>
                        <Link
                          href="/dashboard/facility"
                          className={menuItemClass("/dashboard/facility")}
                          aria-current={pathname === "/dashboard/facility" ? "page" : undefined}
                          onClick={() => setDropdownOpen(false)}
                        >
                          <Element3 size={20} color="currentColor" variant="Outline" />
                          <span>Dashboard</span>
                        </Link>

                        <Link
                          href="/dashboard/facility/profile"
                          className={menuItemClass("/dashboard/facility/profile")}
                          aria-current={pathname === "/dashboard/facility/profile" ? "page" : undefined}
                          onClick={() => setDropdownOpen(false)}
                        >
                          <Profile size={20} color="currentColor" variant="Outline" />
                          <span>Profile</span>
                        </Link>

                        <Link
                          href="/settings"
                          className={menuItemClass("/settings")}
                          aria-current={pathname === "/settings" ? "page" : undefined}
                          onClick={() => setDropdownOpen(false)}
                        >
                          <Setting2 size={20} color="currentColor" variant="Outline" />
                          <span>Settings</span>
                        </Link>

                        <button
                          type="button"
                          className={`${styles.accountMenuItem} ${styles.accountLogoutItem}`}
                          onClick={handleLogout}
                        >
                          <Logout size={20} color="currentColor" variant="Outline" />
                          <span>Log out</span>
                        </button>
                      </>
                    )}

                    {user.role === "PLATFORM_ADMIN" && (
                      <>
                        <a
                          href={`${DASHBOARD_URL}/accounts`}
                          className={styles.accountMenuItem}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Element3 size={20} color="currentColor" variant="Outline" />
                          <span>Review Console ↗</span>
                        </a>

                        <button
                          type="button"
                          className={`${styles.accountMenuItem} ${styles.accountLogoutItem}`}
                          onClick={handleLogout}
                        >
                          <Logout size={20} color="currentColor" variant="Outline" />
                          <span>Log out</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            // Signed-out Visitor: Public Join Us Action with Dropdown
            <div className={styles.joinMenu}>
              {/* Radiating halo: a sibling of the button, so the button's own clipping never cuts the rings */}
              <span className={styles.joinHalo} aria-hidden="true" />
              <Link href="/join" className={styles.joinButton}>
                <span className={styles.joinLabel}>Apply For Free</span>
                <ArrowDown2 size={20} color="currentColor" variant="Outline" className={styles.joinButtonChevron} />
              </Link>
              <ul className={styles.joinList}>
                {content.joinMenu.items.map((item, index) => {
                  const isDoctor = item.icon === "doctor";
                  const targetHref = isDoctor ? "/login/doctor" : "/login/facility";
                  return (
                    <li key={item.label} className={styles.joinRow}>
                      <Link
                        href={targetHref}
                        className={`${styles.joinItem} ${index === 0 ? styles.joinItemActive : ""}`}
                      >
                        {isDoctor ? (
                          <Health size={20} color="currentColor" variant="Outline" />
                        ) : (
                          <Buildings2 size={20} color="currentColor" variant="Outline" />
                        )}
                        <span>{item.label.replace(/^Join as\s+/i, "")}</span>
                        {isDoctor ? <em className={styles.joinFree}>Free</em> : null}
                        <ArrowDown2
                          size={16}
                          color="currentColor"
                          variant="Outline"
                          className={styles.joinChevron}
                        />
                      </Link>
                      {/* Hospitals subscribe to a plan: the plans page explains the options */}
                      {!isDoctor ? (
                        <Link href="/plans" className={styles.joinPlans}>
                          View plans
                        </Link>
                      ) : null}
                    </li>
                  );
                })}
                <li className={styles.joinNote}>Free for healthcare professionals. Hospitals and clinics subscribe to a plan.</li>
              </ul>
            </div>
          )}

          {/* Responsive Mobile Drawer Menu */}
          <details className={styles.mobileMenu} ref={mobileMenuRef}>
            <summary className={styles.mobileMenuButton} aria-label="Menu">
              <HambergerMenu size={24} color="currentColor" variant="Outline" />
            </summary>
            <nav className={styles.mobileNav} aria-label="Main mobile" onClick={closeMobileMenu}>
              {renderNavLinks("mobile")}

              {user ? (
                <div className={styles.mobileUserSection}>
                  <div className={styles.mobileUserHeader}>
                    <strong>{user.displayName}</strong>
                    <span className={styles.mobileUserRole}>{user.role}</span>
                  </div>
                  {user.role === "DOCTOR" ? (
                    <>
                      <Link href="/dashboard/doctor" className={styles.navLink}>
                        Doctor Dashboard
                      </Link>
                      <Link href="/profile/doctor" className={styles.navLink}>
                        Clinical Profile
                      </Link>
                      <Link href="/settings" className={styles.navLink}>
                        Settings
                      </Link>
                    </>
                  ) : user.role === "FACILITY" ? (
                    <>
                      <Link href="/dashboard/facility" className={styles.navLink}>
                        Hospital Dashboard
                      </Link>
                      <Link href="/dashboard/facility/profile" className={styles.navLink}>
                        Facility Profile
                      </Link>
                      <Link href="/settings" className={styles.navLink}>
                        Settings
                      </Link>
                    </>
                  ) : (
                    <a href={`${DASHBOARD_URL}/accounts`} className={styles.navLink}>
                      Admin Review Console
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={handleLogout}
                    className={styles.mobileLogoutBtn}
                  >
                    Log Out
                  </button>
                </div>
              ) : (
                <Link href="/join" className={`${styles.navLink} ${styles.mobileApply}`}>
                  Apply For Free
                </Link>
              )}
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}

// Hidden inside the hospital dashboard shell (it has its own sidebar and top bar).
export function SiteHeader(props: Parameters<typeof SiteHeaderInner>[0]) {
  return (
    <HideInFacilityShell>
      <SiteHeaderInner {...props} />
    </HideInFacilityShell>
  );
}
