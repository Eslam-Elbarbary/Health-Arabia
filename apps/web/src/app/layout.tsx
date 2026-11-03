import type { Metadata } from "next";
import { Alexandria, Carlito } from "next/font/google";
import { Suspense, type ReactNode } from "react";
import { RouteTransitions } from "@/components/site/RouteTransitions";
import { ScrollReveal } from "@/components/site/ScrollReveal";
import { buildMetadata, getSiteSettings } from "@/lib/seo";
import "./globals.css";

// Figma text styles: Carlito Regular/Bold for all UI text, Alexandria Regular for the copyright line.
// Self-hosted by next/font so every device renders the brand fonts instead of a system fallback.
const carlito = Carlito({
  subsets: ["latin"],
  weight: ["400", "700"],
  style: ["normal", "italic"],
  display: "swap",
  variable: "--font-carlito",
});

const alexandria = Alexandria({
  subsets: ["latin"],
  weight: ["400"],
  display: "swap",
  variable: "--font-alexandria",
});

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings();
  const base = buildMetadata(settings, null, {
    title: settings?.general.brandName ?? "Health Arabia",
    description: "Medical recruitment across the GCC",
  });
  const favicon = settings?.general.faviconUrl;
  return { ...base, ...(favicon ? { icons: { icon: favicon } } : {}) };
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // data-scroll-behavior: Next.js 16 switches the CSS smooth scrolling off during route changes,
    // so a new page jumps to its start instead of gliding there.
    <html lang="en" className={`${carlito.variable} ${alexandria.variable}`} data-scroll-behavior="smooth">
      <body>
        {/* Branded preloader: visible from the first paint, hidden by RouteTransitions, and faded out
            by CSS alone after a few seconds if scripts never run (see globals.css). */}
        <div className="site-preloader" aria-hidden="true">
          <div className="site-preloader-inner">
            <img src="/brand/health-arabia-logo.png" alt="" width={272} height={48} className="site-preloader-logo" />
            <span className="site-preloader-bar" />
          </div>
        </div>
        {children}
        <ScrollReveal />
        <Suspense fallback={null}>
          <RouteTransitions />
        </Suspense>
      </body>
    </html>
  );
}
