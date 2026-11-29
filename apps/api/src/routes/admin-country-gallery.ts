import { Router, type Request, type Response } from "express";
import { prisma } from "../lib/prisma";
import { recordAdminContentChange } from "../lib/admin-audit";
import { requirePlatformAdmin } from "./admin-accounts";
import { uploadRateLimiter } from "../lib/rate-limit";
import { savePrivateFile } from "../lib/storage";
import { CONTENT_IMAGE_MAX_BYTES, imageDimensions, publicImageUrl, validateRasterImage } from "../lib/public-images";

// Admin management of the country photo gallery. Photos are uploaded through the same safe storage as other content
// images (JPEG, PNG or WebP only, 5MB, bytes checked). Removing a photo takes it out of the gallery; the file is kept.
export const adminCountryGalleryRouter = Router();
adminCountryGalleryRouter.use(requirePlatformAdmin);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PHOTOS = 40;
const actor = (req: Request) => ((req as any).adminUser as { id: string }).id;
const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ status: "error", code, message });

class TextError extends Error {}
const text = (value: unknown, max: number): string | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") throw new TextError("invalid");
  const t = value.trim();
  if (t.length > max) throw new TextError("too long");
  return t || null;
};

type PhotoRow = {
  id: string;
  captionEn: string | null;
  captionAr: string | null;
  credit: string | null;
  licence: string | null;
  sourceUrl: string | null;
  width: number | null;
  height: number | null;
  sortOrder: number;
  isPublished: boolean;
  image: { id: string; storageKey: string; originalName: string };
};
const json = (g: PhotoRow) => ({
  id: g.id,
  url: publicImageUrl(g.image),
  fileName: g.image.originalName,
  captionEn: g.captionEn,
  captionAr: g.captionAr,
  credit: g.credit,
  licence: g.licence,
  sourceUrl: g.sourceUrl,
  width: g.width,
  height: g.height,
  sortOrder: g.sortOrder,
  isPublished: g.isPublished,
});
const include = { image: { select: { id: true, storageKey: true, originalName: true } } } as const;
const TEXT_FIELDS = [
  ["captionEn", 200],
  ["captionAr", 200],
  ["credit", 200],
  ["licence", 80],
  ["sourceUrl", 500],
] as const;

async function findCountry(req: Request) {
  const id = String(req.params.id);
  return UUID.test(id) ? prisma.country.findUnique({ where: { id }, select: { id: true, slug: true } }) : null;
}

adminCountryGalleryRouter.get("/:id/gallery", async (req, res) => {
  const country = await findCountry(req);
  if (!country) return fail(res, 404, "NOT_FOUND", "Country not found.");
  const rows = await prisma.countryGalleryImage.findMany({ where: { countryId: country.id }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include });
  res.json({ status: "success", max: MAX_PHOTOS, data: rows.map(json) });
});

adminCountryGalleryRouter.post("/:id/gallery", uploadRateLimiter, async (req, res) => {
  try {
    const country = await findCountry(req);
    if (!country) return fail(res, 404, "NOT_FOUND", "Country not found.");
    const b = req.body ?? {};
    if (typeof b.filename !== "string" || !b.filename.trim() || typeof b.mimeType !== "string" || typeof b.base64Data !== "string") {
      return fail(res, 400, "INVALID_IMAGE", "Choose an image file to upload.");
    }
    const buffer = Buffer.from(b.base64Data.replace(/^data:[^;]+;base64,/, ""), "base64");
    if (buffer.length === 0) return fail(res, 400, "INVALID_IMAGE", "The image file is empty.");
    if (buffer.length > CONTENT_IMAGE_MAX_BYTES) return fail(res, 400, "INVALID_IMAGE", "The image is larger than 5MB. Choose a smaller file.");
    const check = validateRasterImage(buffer, CONTENT_IMAGE_MAX_BYTES);
    if (!check.ok) return fail(res, 400, check.code, check.message);
    const mime = check.mime;
    const values: Record<string, string | null | undefined> = {};
    try {
      for (const [key, max] of TEXT_FIELDS) values[key] = text(b[key], max);
    } catch {
      return fail(res, 400, "INVALID_TEXT", "A caption, credit or licence is too long.");
    }
    if (values.sourceUrl && !/^https?:\/\//i.test(values.sourceUrl)) return fail(res, 400, "INVALID_TEXT", "The source link must start with http:// or https://.");
    if ((await prisma.countryGalleryImage.count({ where: { countryId: country.id } })) >= MAX_PHOTOS) {
      return fail(res, 409, "LIMIT_REACHED", `A gallery can hold up to ${MAX_PHOTOS} photos. Remove one first.`);
    }

    const file = await savePrivateFile({ buffer, originalName: b.filename.trim().slice(0, 200), mimeType: mime, kind: "CONTENT_IMAGE", ownerId: actor(req) });
    const size = imageDimensions(buffer, mime);
    const created = await prisma.$transaction(async (tx) => {
      const last = await tx.countryGalleryImage.findFirst({ where: { countryId: country.id }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
      const row = await tx.countryGalleryImage.create({
        data: {
          countryId: country.id,
          imageId: file.id,
          captionEn: values.captionEn ?? null,
          captionAr: values.captionAr ?? null,
          credit: values.credit ?? null,
          licence: values.licence ?? null,
          sourceUrl: values.sourceUrl ?? null,
          width: size?.width ?? null,
          height: size?.height ?? null,
          sortOrder: (last?.sortOrder ?? 0) + 1,
          isPublished: true,
        },
        include,
      });
      await recordAdminContentChange(tx, { actorId: actor(req), action: "COUNTRY_GALLERY_IMAGE_ADDED", entityType: "Country", entityId: country.id, changedFields: ["gallery"], extra: { slug: country.slug, galleryImageId: row.id, imageId: file.id } });
      return row;
    });
    res.status(201).json({ status: "success", image: json(created) });
  } catch (error) {
    console.error("Gallery upload failed:", error);
    fail(res, 500, "SERVER_ERROR", "Failed to add the photo.");
  }
});

adminCountryGalleryRouter.post("/:id/gallery/reorder", async (req, res) => {
  try {
    const country = await findCountry(req);
    if (!country) return fail(res, 404, "NOT_FOUND", "Country not found.");
    const order: unknown = req.body?.order;
    if (!Array.isArray(order) || order.some((v) => typeof v !== "string" || !UUID.test(v))) return fail(res, 400, "INVALID_ORDER", "Send the photo ids in the new order.");
    const rows = await prisma.countryGalleryImage.findMany({ where: { countryId: country.id }, select: { id: true } });
    const known = new Set(rows.map((r) => r.id));
    const ids = Array.from(new Set(order as string[]));
    if (ids.length !== rows.length || ids.some((i) => !known.has(i))) return fail(res, 400, "INVALID_ORDER", "The list must contain every photo of this country exactly once.");
    await prisma.$transaction(async (tx) => {
      for (const [index, id] of ids.entries()) await tx.countryGalleryImage.update({ where: { id }, data: { sortOrder: index + 1 } });
      await recordAdminContentChange(tx, { actorId: actor(req), action: "COUNTRY_GALLERY_REORDERED", entityType: "Country", entityId: country.id, changedFields: ["gallery"], extra: { slug: country.slug, count: ids.length } });
    });
    res.json({ status: "success" });
  } catch (error) {
    console.error("Gallery reorder failed:", error);
    fail(res, 500, "SERVER_ERROR", "Failed to save the order.");
  }
});

async function ownPhoto(req: Request) {
  const country = await findCountry(req);
  const photoId = String(req.params.photoId);
  if (!country || !UUID.test(photoId)) return null;
  const photo = await prisma.countryGalleryImage.findFirst({ where: { id: photoId, countryId: country.id }, include });
  return photo ? { country, photo } : null;
}

adminCountryGalleryRouter.patch("/:id/gallery/:photoId", async (req, res) => {
  try {
    const found = await ownPhoto(req);
    if (!found) return fail(res, 404, "NOT_FOUND", "Photo not found.");
    const b = req.body ?? {};
    const data: Record<string, unknown> = {};
    const changed: string[] = [];
    try {
      for (const [key, max] of TEXT_FIELDS) {
        const v = text(b[key], max);
        if (v !== undefined && v !== found.photo[key]) {
          data[key] = v;
          changed.push(key);
        }
      }
    } catch {
      return fail(res, 400, "INVALID_TEXT", "A caption, credit or licence is too long.");
    }
    if (typeof data.sourceUrl === "string" && !/^https?:\/\//i.test(data.sourceUrl)) return fail(res, 400, "INVALID_TEXT", "The source link must start with http:// or https://.");
    if (b.isPublished !== undefined) {
      if (typeof b.isPublished !== "boolean") return fail(res, 400, "INVALID_INPUT", "Published must be true or false.");
      if (b.isPublished !== found.photo.isPublished) {
        data.isPublished = b.isPublished;
        changed.push("isPublished");
      }
    }
    if (!changed.length) return res.json({ status: "success", changed: false, image: json(found.photo) });
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.countryGalleryImage.update({ where: { id: found.photo.id }, data, include });
      await recordAdminContentChange(tx, {
        actorId: actor(req),
        action: "COUNTRY_GALLERY_IMAGE_UPDATED",
        entityType: "Country",
        entityId: found.country.id,
        changedFields: changed,
        extra: { slug: found.country.slug, galleryImageId: found.photo.id, ...(changed.includes("isPublished") ? { isPublished: data.isPublished } : {}) },
      });
      return row;
    });
    res.json({ status: "success", changed: true, image: json(updated) });
  } catch (error) {
    console.error("Gallery update failed:", error);
    fail(res, 500, "SERVER_ERROR", "Failed to save the photo.");
  }
});

adminCountryGalleryRouter.delete("/:id/gallery/:photoId", async (req, res) => {
  try {
    const found = await ownPhoto(req);
    if (!found) return fail(res, 404, "NOT_FOUND", "Photo not found.");
    await prisma.$transaction(async (tx) => {
      await tx.countryGalleryImage.delete({ where: { id: found.photo.id } }); // the file itself is kept
      await recordAdminContentChange(tx, { actorId: actor(req), action: "COUNTRY_GALLERY_IMAGE_REMOVED", entityType: "Country", entityId: found.country.id, changedFields: ["gallery"], extra: { slug: found.country.slug, galleryImageId: found.photo.id, imageId: found.photo.image.id } });
    });
    res.json({ status: "success" });
  } catch (error) {
    console.error("Gallery remove failed:", error);
    fail(res, 500, "SERVER_ERROR", "Failed to remove the photo.");
  }
});
