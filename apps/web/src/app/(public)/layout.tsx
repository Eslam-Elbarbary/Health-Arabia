import type { ReactNode } from "react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { getSiteChrome } from "@/lib/site-chrome";

// Shared layout for the public website and its sign-in pages: one header that stays mounted while visitors move
// between public pages (the active link follows the URL). Signed-in portal pages and the hospital dashboard keep
// their own layouts outside this group.
export default async function PublicLayout({ children }: { children: ReactNode }) {
  const { header } = await getSiteChrome();
  return (
    <>
      {header ? <SiteHeader content={header} /> : null}
      {children}
    </>
  );
}
