# Security remediation: Next.js upgrade and image upload validation (2026-11-28)

## 1. Next.js
- Upgraded `next` 16.4.3 → **16.4.5** (approved), pinned exactly in `apps/web/package.json` (`"next": "16.4.5"`).
- Command: `pnpm --filter @health-arabia/web add next@16.4.5 --save-exact`. pnpm wrote `^16.4.5`, so the manifest and lockfile specifier were pinned by hand. `pnpm install --frozen-lockfile` then passed (manifest and lockfile consistent).
- Compatibility: peer `react`/`react-dom` `^18.2 || ^19` (installed 19.3.1); Node ≥ 20.9 (installed 22.23.4). No other package upgraded.
- Lockfile note: pnpm also added the lock entry for `@fontsource/ibm-plex-sans-arabic@5.3.0`. It is already declared in `apps/dashboard/package.json` and installed, but was missing from the committed lockfile. This is a sync, not a new dependency.
- Advisory status: npm advisory DB reports **0 advisories for next@16.4.5**. The 7 advisories against 16.4.3 (including GHSA-7qx7-33qx-rqx2) are resolved. The production build no longer prints a security notice.
- Rollback: copies of `apps/web/package.json`, `pnpm-lock.yaml` and `apps/web/package-lock.json` are in `D:\eslam\backups\next-upgrade-2026-11-28`. Restore them and run `pnpm install`.
- Not touched: the stray `apps/web/package-lock.json` (npm) still lists 16.4.3. pnpm ignores it; delete it in a separate cleanup if it is not used by any deploy script.
- The running dev server (:3000) was started on 16.4.3. Restart it to run 16.4.5.

## 2. Image upload validation (API)
New `validateRasterImage()` in `apps/api/src/lib/public-images.ts`:
- Detects the real format from the bytes (PNG, JPEG, WebP). File name and declared MIME type are ignored.
- Checks structure: PNG needs a valid IHDR chunk, WebP a VP8/VP8L/VP8X chunk with a consistent RIFF size, JPEG a frame header.
- Reads pixel size from the header without decoding. Limits: 10,000 px per side and 50 MP in total, which stops decompression bombs. The existing byte limits stay (5 MB for images).
- Controlled errors: `INVALID_IMAGE` or `IMAGE_TOO_LARGE` with a plain message.

Applied to every image upload:
- `POST /api/files/upload-private`: hospital logos, profile photos, and certificates or supporting documents declared as images. Previously only the declared MIME type was checked. The detected type is now what is stored.
- `POST /api/admin/content/media`, `POST /api/admin/content/countries/:id/image`, country gallery uploads, hero slide images. These already checked signatures; they now also check structure and pixel size.
- Documents (PDF, Word) are not raster-validated and are accepted as before. File access rules, the image optimizer allow-list and private-file protection are unchanged.

Existing files (read-only scan of the main DB and storage; nothing changed): 30 uploaded CMS images and 1 image certificate all pass. The other 34 CMS entries are bundled `/images` files. No uploaded hospital logos or profile photos exist yet. **No unsafe existing public image assets found.**

## 3. Verification (isolated API :4100 and isolated production copy :3100, synthetic sessions)
- Uploads, 19/20 checks:
  - Accepted: PNG, JPEG and WebP logos; admin PNG; a JPEG labelled PNG (stored as JPEG); a PDF certificate (documents untouched).
  - Rejected (400): SVG labelled PNG, HTML labelled JPEG, SVG declared as SVG, truncated PNG, a 20000×20000 PNG bomb, SVG labelled as a profile photo, HTML labelled as a certificate image, and the same SVG and bomb cases on the admin media library.
  - The uploaded logo downloads publicly and loads through the website image optimizer.
  - Private certificate and CV return 401, directly and through the optimizer.
  - The one miss was the test's own expectation: the optimizer returned the tiny 64×48 logo as PNG instead of WebP, because it keeps the original when it can't make it smaller. The image itself works.
- Production copy built on Next.js 16.4.5: all 33 routes unchanged.
- Compatibility, 66/68: routes; header and footer persistence; preloader; logout and account switch; optimizer allow-list (10 bypass attempts refused); mobile; no console errors. The 2 remaining are the known test false positives re-checked in Phase 2 (sign-in pages' slim footer; inactive hero slides).
- Performance, no regression against the Phase 2 baseline (median of 3):
  - LCP cold 76–172 ms;
  - first-visit preloader 148–277 ms;
  - navigation 87–132 ms with the header kept;
  - CLS ≤ 0.006, 0 duplicate API calls;
  - transfer 342–481 KB.

## 4. Modified files
- `apps/web/package.json`, `pnpm-lock.yaml`
- `apps/api/src/lib/public-images.ts`
- `apps/api/src/routes/files.ts`, `admin-content.ts`, `admin-hero-slides.ts`, `admin-country-gallery.ts`
