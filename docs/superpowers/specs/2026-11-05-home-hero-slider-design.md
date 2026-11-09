# Home hero slider with Admin-managed banners

Date: 2026-11-05. Status: approved in chat.

## Goal

A striking home hero like the client mockup: bold copy, trust line, "Explore Jobs" + "Apply For Free", a fixed job search under it, CSS "3D" depth (layered parallax that follows the pointer, depth transition between slides), and a slider whose slides the Admin manages from the dashboard. The band under the hero (stats + destinations) is restyled like the mockup.

## Decisions (client)

- 3D = layered depth and motion in CSS/JS, no WebGL/three.js. Lighter on phones; none for reduced motion.
- Each slide: desktop photo, mobile photo, title, description, trust line, primary button (label + link), secondary button (label + link). Search stays fixed under the slider.
- Under the hero: stats band (3 items with icons, still Admin-edited in Site content) and destinations with a centred "Destinations we recruit for" heading.

## Data (additive migration `20261110100000_home_hero_slides`)

```prisma
model HomeHeroSlide {
  id             String     @id @default(uuid(7)) @db.Uuid
  title          String
  body           String?
  trustLine      String?
  primaryLabel   String?
  primaryHref    String?
  secondaryLabel String?
  secondaryHref  String?
  desktopImageId String?    @db.Uuid   // FileAsset CONTENT_IMAGE
  mobileImageId  String?    @db.Uuid   // FileAsset CONTENT_IMAGE
  sortOrder      Int        @default(0)
  isPublished    Boolean    @default(false)
  createdAt      DateTime   @default(now())
  updatedAt      DateTime   @updatedAt
  desktopImage   FileAsset? @relation("HeroSlideDesktop", ...onDelete: SetNull)
  mobileImage    FileAsset? @relation("HeroSlideMobile", ...onDelete: SetNull)
  @@index([isPublished, sortOrder])
}
```

Links must be site-relative (`/...`) or `https://`; anything else is rejected (400). Text lengths: title ≤ 120, body ≤ 400, trust line ≤ 120, labels ≤ 40.

## API

- Public: `GET /public/home` adds `heroSlides: { id, title, body, trustLine, primary: {label, href} | null, secondary: {label, href} | null, desktopImageUrl, mobileImageUrl }[]` (published, ordered). Empty list → the website renders the existing single hero from Site content.
- Admin (`requirePlatformAdmin`, mounted `/admin/content/hero-slides`, before `/admin/content`): `GET /`, `POST /`, `PATCH /:id`, `DELETE /:id` (row only; files kept), `POST /reorder { ids }`, `POST /:id/image { kind: "desktop"|"mobile", filename, mimeType, base64Data }`, `POST /:id/image/remove { kind }`. Same image checks and rate limiter as the country image upload. Every change writes AuditLog.
- Publishing a slide without a desktop image → 409 `IMAGE_REQUIRED`.

## Dashboard

New page "Home banners" (`/home-banners`) in the Content group: slide cards (thumbnail, title, Published/Hidden pill, move up/down, edit, delete with confirm), "Add slide", edit form with plain fields and two image pickers with previews and clear help text. No JSON.

## Website

- `HeroSlider` client component: slides from the API, autoplay 6.5 s, pause on hover/focus/hidden tab, arrows, dots, swipe, keyboard (←/→ when focused), `aria-roledescription="carousel"`, each slide `role="group"` with "n of m". Only the active slide is interactive.
- Depth layers per slide: photo (moves least), glass medical cross, glowing ECG line, faint Gulf skyline, light streak (move most); pointer-driven `--px/--py` CSS variables, disabled for coarse pointers and reduced motion. Slide change: outgoing recedes (translateZ/scale + fade), incoming comes forward.
- `<picture>` per slide (mobile source ≤ 640px). Copy is real HTML; first slide image `fetchPriority="high"`, others lazy.
- Search bar fixed under the slider: search icon in the button, labels "Destination" / "Position Type" (labels come from Site content; defaults updated in code only).
- No slides → existing static hero (current photos).

## Seed / data

No seed run. A one-off script creates one **hidden draft** slide from the current hero text and the bundled team photos (uploaded as CONTENT_IMAGE) only if the table is empty. Admin publishes it.

## Tests

API script `apps/api/test-hero-slides.ts`: admin CRUD, link validation, publish without image → 409, image upload type check, non-admin → 403, public returns only published in order. Browser `scripts/e2e/hero-slider.cjs`: slider at 1440/1024/768/430/375, autoplay advances, pause on hover, arrows/dots, reduced motion static, no overflow, fallback when no slides. Typecheck api/dashboard/web.
