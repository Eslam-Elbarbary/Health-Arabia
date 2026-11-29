import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { getSiteChrome } from "@/lib/site-chrome";
import styles from "./not-found.module.css";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: false },
};

const QUICK_LINKS = [
  { href: "/jobs", title: "Available jobs", text: "Browse open medical roles across the GCC." },
  { href: "/countries", title: "Countries", text: "Explore destination guides for healthcare professionals." },
  { href: "/hospitals", title: "Hospitals", text: "See the healthcare employers we work with." },
  { href: "/contact", title: "Contact us", text: "Talk to the Health Arabia team." },
];

// Shown for every unknown address. Uses the same header and footer as the public site (from the CMS settings).
export default async function NotFound() {
  const { header, footer } = await getSiteChrome();
  return (
    <>
      {header ? <SiteHeader content={header} /> : null}
      <main className={styles.page}>
        <section className={styles.card} aria-labelledby="nf-title">
          <p className={styles.code} aria-hidden="true">404</p>
          <h1 id="nf-title" className={styles.title}>Page not found</h1>
          <p className={styles.text}>
            The page you are looking for may have been moved, renamed or no longer exists. Check the address, or continue
            from one of the pages below.
          </p>
          <div className={styles.actions}>
            <Link href="/" className={styles.primary}>Back to home</Link>
            <Link href="/jobs" className={styles.secondary}>Browse jobs</Link>
          </div>
        </section>
        <nav className={styles.links} aria-label="Helpful pages">
          {QUICK_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={styles.link}>
              <span className={styles.linkTitle}>{l.title}</span>
              <span className={styles.linkText}>{l.text}</span>
            </Link>
          ))}
        </nav>
      </main>
      {footer ? <SiteFooter content={footer} /> : null}
    </>
  );
}
