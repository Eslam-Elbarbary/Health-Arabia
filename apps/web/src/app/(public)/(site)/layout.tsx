import type { ReactNode } from "react";
import { SiteFooter } from "@/components/site/SiteFooter";
import { getSiteChrome } from "@/lib/site-chrome";

// Public content pages also share one footer (the sign-in pages in the parent group have none, as before).
export default async function SiteLayout({ children }: { children: ReactNode }) {
  const { footer } = await getSiteChrome();
  return (
    <>
      {children}
      {footer ? <SiteFooter content={footer} /> : null}
    </>
  );
}
