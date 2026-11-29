import { cache } from "react";
import type { FooterContent, HeaderContent } from "./home-content";
import { getAboutContent } from "./public-content";

/**
 * Header and footer content for the shared public layouts (app/(public)). Every public endpoint returns the same
 * CMS "header" and "footer" settings; the about endpoint is the smallest one, and the login, register and join pages
 * already request it, so React dedupes it with their own call. cache() shares one result between the (public) and
 * (site) layouts of the same request. A failure renders the page without the header/footer, as pages did before
 * when their content had no header.
 */
export const getSiteChrome = cache(async (): Promise<{ header: HeaderContent | null; footer: FooterContent | null }> => {
  try {
    const c = await getAboutContent();
    return { header: c.header, footer: c.footer };
  } catch {
    return { header: null, footer: null };
  }
});
