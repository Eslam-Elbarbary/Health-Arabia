import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  images: {
    // Serve resized WebP instead of multi-megabyte PNG originals.
    formats: ["image/webp"],
    // Only these local paths may be optimized: bundled images and public file downloads. CMS uploads are fetched
    // through the /api rewrite below without cookies, so a private file can never be optimized or cached.
    localPatterns: [
      { pathname: "/images/**", search: "" },
      { pathname: "/brand/**", search: "" },
      { pathname: "/api/files/*/download", search: "" },
    ],
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${process.env.API_ORIGIN ?? "http://localhost:4000"}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
