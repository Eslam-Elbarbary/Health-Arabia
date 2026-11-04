import type { Metadata } from "next";
import { Alexandria, Carlito } from "next/font/google";
import { Suspense, type ReactNode } from "react";
import { RouteTransitions } from "@/components/site/RouteTransitions";
import { PRELOADER_GATE_SCRIPT, Preloader, RouteVeil } from "@/components/site/Preloader";
import { MotionLayer } from "@/components/motion/MotionLayer";
import { ScrollReveal } from "@/components/site/ScrollReveal";
import { buildMetadata, getSiteSettings } from "@/lib/seo";
import "./globals.css";
import "@/styles/motion.css";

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
    <html lang="en" className={`${carlito.variable} ${alexandria.variable}`} data-scroll-behavior="smooth" suppressHydrationWarning>
      <body>
        {/* Branded preloader: visible from the first paint, lifted by RouteTransitions after its minimum time, and
            lifted by CSS alone at a hard cap if scripts never run (see globals.css). The inline script lets later
            visits in the same session skip it before anything paints. */}
        <script dangerouslySetInnerHTML={{ __html: PRELOADER_GATE_SCRIPT }} />
        <Preloader />
        <RouteVeil />
        {children}
        <ScrollReveal />
        <MotionLayer />
        <Suspense fallback={null}>
          <RouteTransitions />
        </Suspense>
      </body>
    </html>
  );
}
