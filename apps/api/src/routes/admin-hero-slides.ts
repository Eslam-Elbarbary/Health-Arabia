import { Router, type Request, type Response } from "express";
import { prisma } from "../lib/prisma";
import { recordAdminContentChange } from "../lib/admin-audit";
import { requirePlatformAdmin } from "./admin-accounts";
import { uploadRateLimiter } from "../lib/rate-limit";
import { savePrivateFile } from "../lib/storage";
import { CONTENT_IMAGE_MAX_BYTES, publicImageUrl, validateRasterImage } from "../lib/public-images";

// Admin management of the home page hero slides. Images use the same safe storage as other content images
// (JPEG, PNG or WebP only, 5MB, bytes checked). Deleting a slide or removing an image keeps the files.
// A slide can only be published with a desktop image. Every change writes one AuditLog entry.
export const adminHeroSlidesRouter = Router();
adminHeroSlidesRouter.use(requirePlatformAdmin);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const actor = (req: Request) => ((req as any).adminUser as { id: string }).id;
const fail = (res: Response, status: number, code: string, message: string, field?: string) =>
  res.status(status).json({ status: "error", code, message, ...(field ? { field } : {}) });

class Invalid extends Error {
  constructor(public code: string, message: string, public field?: string, public status = 400) {
    super(message);
  }
}

const TEXT_FIELDS = {
  title: { max: 120, label: "Title" },
  body: { max: 400, label: "Description" },
  trustLine: { max: 120, label: "Trust line" },
  primaryLabel: { max: 40, label: "Main button text" },
  primaryHref: { max: 500, label: "Main button link" },
  secondaryLabel: { max: 40, label: "Second button text" },
  secondaryHref: { max: 500, label: "Second button link" },
} as const;
type TextField = keyof typeof TEXT_FIELDS;
const LINK_FIELDS: TextField[] = ["primaryHref", "secondaryHref"];

// Links must stay on the site ("/jobs", not "//host") or use https.
export function isAllowedHref(href: string): boolean {
  if (/\s/.test(href)) return false;
  if (href.startsWith("/")) return !href.startsWith("//") && !href.startsWith("/\\");
  return /^https:\/\/[^/\s]+/i.test(href);
}

function readText(name: TextField, value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  const { max, label } = TEXT_FIELDS[name];
  if (value === null) {
    if (name === "title") throw new Invalid("INVALID_TEXT", "Title is required.", name);
    return null;
  }
  if (typeof value !== "string") throw new Invalid("INVALID_TEXT", `${label} must be text.`, name);
  const t = value.trim();
  if (name === "title" && !t) throw new Invalid("INVALID_TEXT", "Title is required.", name);
  if (t.length > max) throw new Invalid("INVALID_TEXT", `${label} is too long (max ${max} characters).`, name);
  if (t && LINK_FIELDS.includes(name) && !isAllowedHref(t)) {
    throw new Invalid("INVALID_LINK", `${label} must start with / (a page on this site) or https://.`, name);
  }
  return t || null;
}

type SlideRow = NonNullable<Awaited<ReturnType<typeof loadSlide>>>;
const fileSelect = { select: { id: true, storageKey: true, originalName: true } } as const;
const include = { desktopImage: fileSelect, mobileImage: fileSelect } as const;
const loadSlide = (id: string) => prisma.homeHeroSlide.findUnique({ where: { id }, include });

const image = (f: { id: string; storageKey: string; originalName: string } | null) =>
  f ? { id: f.id, url: publicImageUrl(f), fileName: f.originalName } : null;
const json = (s: SlideRow) => ({
  id: s.id,
  title: s.title,
  body: s.body,
  trustLine: s.trustLine,
  primaryLabel: s.primaryLabel,
  primaryHref: s.primaryHref,
  secondaryLabel: s.secondaryLabel,
  secondaryHref: s.secondaryHref,
  desktopImage: image(s.desktopImage),
  mobileImage: image(s.mobileImage),
  sortOrder: s.sortOrder,
  isPublished: s.isPublished,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
});

// A button needs both its text and its link, or neither.
function checkPairs(v: Record<string, unknown>) {
  for (const [label, href, name] of [["primaryLabel", "primaryHref", "Main"], ["secondaryLabel", "secondaryHref", "Second"]] as const) {
    if (!!v[label] !== !!v[href]) {
      throw new Invalid("INVALID_LINK", `${name} button needs both its text and its link (or leave both empty).`, v[label] ? href : label);
    }
  }
}

function handle(res: Response, e: unknown, what: string) {
  if (e instanceof Invalid) return void fail(res, e.status, e.code, e.message, e.field);
  console.error(`Hero slides: failed to ${what}:`, e);
  fail(res, 500, "SERVER_ERROR", `Failed to ${what}.`);
}

async function findSlide(req: Request) {
  const id = String(req.params.id);
  return UUID.test(id) ? loadSlide(id) : null;
}

const listAll = () => prisma.homeHeroSlide.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include });

adminHeroSlidesRouter.get("/", async (_req, res) => {
  try {
    const rows = await listAll();
    res.json({ status: "success", data: rows.map(json) });
  } catch (e) {
    handle(res, e, "load the slides");
  }
});

adminHeroSlidesRouter.post("/", async (req, res) => {
  try {
    const b = req.body ?? {};
    const values: Record<string, string | null> = {};
    for (const key of Object.keys(TEXT_FIELDS) as TextField[]) values[key] = readText(key, b[key]) ?? null;
    if (!values.title) throw new Invalid("INVALID_TEXT", "Title is required.", "title");
    checkPairs(values);
    if (b.isPublished !== undefined && typeof b.isPublished !== "boolean") throw new Invalid("INVALID_INPUT", "Published must be true or false.", "isPublished");
    if (b.isPublished === true) throw new Invalid("IMAGE_REQUIRED", "Add a desktop image before publishing this slide.", "desktopImage", 409);

    const created = await prisma.$transaction(async (tx) => {
      const last = await tx.homeHeroSlide.findFirst({ orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
      const row = await tx.homeHeroSlide.create({
        data: { ...(values as Record<TextField, string | null>), title: values.title!, sortOrder: (last?.sortOrder ?? 0) + 1, isPublished: false },
        include,
      });
      await recordAdminContentChange(tx, { actorId: actor(req), action: "HOME_HERO_SLIDE_CREATED", entityType: "HomeHeroSlide", entityId: row.id, changedFields: Object.keys(values).filter((k) => values[k] !== null) });
      return row;
    });
    res.status(201).json({ status: "success", slide: json(created), message: "Slide added. It stays hidden until you publish it." });
  } catch (e) {
    handle(res, e, "add the slide");
  }
});

adminHeroSlidesRouter.post("/reorder", async (req, res) => {
  try {
    const order: unknown = req.body?.ids;
    if (!Array.isArray(order) || order.some((v) => typeof v !== "string" || !UUID.test(v))) throw new Invalid("INVALID_ORDER", "Send the slide ids in the new order.");
    const rows = await prisma.homeHeroSlide.findMany({ select: { id: true } });
    const known = new Set(rows.map((r) => r.id));
    const ids = Array.from(new Set(order as string[]));
    if (ids.length !== order.length || ids.length !== rows.length || ids.some((i) => !known.has(i))) {
      throw new Invalid("INVALID_ORDER", "The list must contain every slide exactly once.");
    }
    await prisma.$transaction(async (tx) => {
      for (const [index, id] of ids.entries()) await tx.homeHeroSlide.update({ where: { id }, data: { sortOrder: index + 1 } });
      await recordAdminContentChange(tx, { actorId: actor(req), action: "HOME_HERO_SLIDES_REORDERED", entityType: "HomeHeroSlide", entityId: "batch", changedFields: ["sortOrder"], extra: { ids } });
    });
    const after = await listAll();
    res.json({ status: "success", data: after.map(json), message: "Order saved." });
  } catch (e) {
    handle(res, e, "save the order");
  }
});

adminHeroSlidesRouter.patch("/:id", async (req, res) => {
  try {
    const slide = await findSlide(req);
    if (!slide) return fail(res, 404, "NOT_FOUND", "Slide not found.");
    const b = req.body ?? {};
    const data: Record<string, unknown> = {};
    const changed: string[] = [];
    for (const key of Object.keys(TEXT_FIELDS) as TextField[]) {
      const v = readText(key, b[key]);
      if (v !== undefined && v !== slide[key]) {
        data[key] = v;
        changed.push(key);
      }
    }
    checkPairs({ ...slide, ...data });
    if (b.isPublished !== undefined) {
      if (typeof b.isPublished !== "boolean") throw new Invalid("INVALID_INPUT", "Published must be true or false.", "isPublished");
      if (b.isPublished !== slide.isPublished) {
        if (b.isPublished && !slide.desktopImageId) throw new Invalid("IMAGE_REQUIRED", "Add a desktop image before publishing this slide.", "desktopImage", 409);
        data.isPublished = b.isPublished;
        changed.push("isPublished");
      }
    }
    if (!changed.length) return res.json({ status: "success", changed: false, slide: json(slide) });
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.homeHeroSlide.update({ where: { id: slide.id }, data, include });
      await recordAdminContentChange(tx, {
        actorId: actor(req),
        action: "HOME_HERO_SLIDE_UPDATED",
        entityType: "HomeHeroSlide",
        entityId: slide.id,
        changedFields: changed,
        extra: changed.includes("isPublished") ? { isPublished: data.isPublished } : undefined,
      });
      return row;
    });
    res.json({ status: "success", changed: true, slide: json(updated), message: "Slide saved." });
  } catch (e) {
    handle(res, e, "save the slide");
  }
});

adminHeroSlidesRouter.delete("/:id", async (req, res) => {
  try {
    const slide = await findSlide(req);
    if (!slide) return fail(res, 404, "NOT_FOUND", "Slide not found.");
    await prisma.$transaction(async (tx) => {
      await tx.homeHeroSlide.delete({ where: { id: slide.id } }); // image files are kept
      await recordAdminContentChange(tx, {
        actorId: actor(req),
        action: "HOME_HERO_SLIDE_DELETED",
        entityType: "HomeHeroSlide",
        entityId: slide.id,
        changedFields: ["slide"],
        extra: { wasPublished: slide.isPublished, desktopImageId: slide.desktopImageId, mobileImageId: slide.mobileImageId },
      });
    });
    res.json({ status: "success", message: "Slide deleted." });
  } catch (e) {
    handle(res, e, "delete the slide");
  }
});

const readKind = (v: unknown) => {
  if (v !== "desktop" && v !== "mobile") throw new Invalid("INVALID_INPUT", 'Image kind must be "desktop" or "mobile".', "kind");
  return v;
};

adminHeroSlidesRouter.post("/:id/image", uploadRateLimiter, async (req, res) => {
  try {
    const slide = await findSlide(req);
    if (!slide) return fail(res, 404, "NOT_FOUND", "Slide not found.");
    const b = req.body ?? {};
    const kind = readKind(b.kind);
    if (typeof b.filename !== "string" || !b.filename.trim() || typeof b.mimeType !== "string" || typeof b.base64Data !== "string") {
      throw new Invalid("INVALID_IMAGE", "Choose an image file to upload.", "image");
    }
    const buffer = Buffer.from(b.base64Data.replace(/^data:[^;]+;base64,/, ""), "base64");
    if (buffer.length === 0) throw new Invalid("INVALID_IMAGE", "The image file is empty.", "image");
    if (buffer.length > CONTENT_IMAGE_MAX_BYTES) throw new Invalid("INVALID_IMAGE", "The image is larger than 5MB. Choose a smaller file.", "image");
    const check = validateRasterImage(buffer, CONTENT_IMAGE_MAX_BYTES);
    if (!check.ok) throw new Invalid(check.code, check.message, "image");
    const mime = check.mime;

    const file = await savePrivateFile({ buffer, originalName: b.filename.trim().slice(0, 200), mimeType: mime, kind: "CONTENT_IMAGE", ownerId: actor(req) });
    const field = kind === "desktop" ? "desktopImageId" : "mobileImageId";
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.homeHeroSlide.update({ where: { id: slide.id }, data: { [field]: file.id }, include });
      await recordAdminContentChange(tx, { actorId: actor(req), action: "HOME_HERO_SLIDE_IMAGE_UPDATED", entityType: "HomeHeroSlide", entityId: slide.id, changedFields: [field], extra: { kind, previousImageId: slide[field], imageId: file.id } });
      return row;
    });
    res.status(201).json({ status: "success", slide: json(updated), message: kind === "desktop" ? "Desktop image updated." : "Mobile image updated." });
  } catch (e) {
    handle(res, e, "upload the image");
  }
});

adminHeroSlidesRouter.post("/:id/image/remove", async (req, res) => {
  try {
    const slide = await findSlide(req);
    if (!slide) return fail(res, 404, "NOT_FOUND", "Slide not found.");
    const kind = readKind(req.body?.kind);
    const field = kind === "desktop" ? "desktopImageId" : "mobileImageId";
    if (!slide[field]) return res.json({ status: "success", changed: false, slide: json(slide), message: "This slide has no such image." });
    if (kind === "desktop" && slide.isPublished) {
      throw new Invalid("IMAGE_REQUIRED", "A published slide needs a desktop image. Hide the slide first, or upload a new image instead.", "desktopImage", 409);
    }
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.homeHeroSlide.update({ where: { id: slide.id }, data: { [field]: null }, include });
      await recordAdminContentChange(tx, { actorId: actor(req), action: "HOME_HERO_SLIDE_IMAGE_REMOVED", entityType: "HomeHeroSlide", entityId: slide.id, changedFields: [field], extra: { kind, previousImageId: slide[field] } });
      return row;
    });
    res.json({ status: "success", changed: true, slide: json(updated), message: kind === "desktop" ? "Desktop image removed." : "Mobile image removed. Phones will use the desktop image." });
  } catch (e) {
    handle(res, e, "remove the image");
  }
});
