import { getImageProps } from "next/image";
import type { ImgHTMLAttributes } from "react";

// Public CMS uploads are served by the API at /api/files/<id>/download (absolute or relative URL).
const API_FILE = /^(?:https?:\/\/[^/]+)?\/api\/files\/([0-9a-f-]{36})\/download$/i;

/**
 * The local path the Next.js image optimizer may fetch for this src, or null when it should stay a plain <img>.
 * Bundled images (/images, /brand) and public CMS uploads qualify. CMS uploads are fetched by the optimizer through the
 * site's own /api rewrite with no cookies, so only files the API serves publicly can ever be optimized or cached;
 * a private file simply fails there and is never stored.
 */
export function optimizableSrc(src?: string | null): string | null {
  if (!src) return null;
  if (src.startsWith("/images/") || src.startsWith("/brand/")) return src;
  const m = src.match(API_FILE);
  return m ? `/api/files/${m[1]}/download` : null;
}

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "srcSet" | "sizes"> & {
  src?: string | null;
  alt: string;
  /** Rendered width, as for the HTML sizes attribute (e.g. "100vw" or "(max-width: 720px) 100vw, 400px"). */
  sizes: string;
  /** Above-the-fold images (the LCP image): load at once with high priority. Everything else loads lazily. */
  eager?: boolean;
};

/**
 * A plain <img> (same element, classes and layout as before) whose src/srcSet point at a resized WebP from the
 * Next.js image optimizer, so the browser downloads roughly the displayed size instead of the full original.
 */
export function OptimizedImg({ src, alt, sizes, eager, loading, fetchPriority, decoding, ...rest }: Props) {
  const local = optimizableSrc(src);
  const lazy = loading ?? (eager ? "eager" : "lazy");
  const priority = fetchPriority ?? (eager ? "high" : undefined);
  if (!local) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src ?? undefined} alt={alt} loading={lazy} decoding={decoding ?? "async"} fetchPriority={priority} {...rest} />;
  }
  const { props } = getImageProps({ src: local, alt, fill: true, sizes, loading: lazy });
  // fill adds inline absolute positioning; the existing CSS classes keep controlling layout instead.
  const { style: _style, ...img } = props;
  // eslint-disable-next-line @next/next/no-img-element
  return <img {...img} decoding={decoding ?? "async"} fetchPriority={priority} {...rest} />;
}
