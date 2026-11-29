import { Router, type Request, type Response } from "express";
import { facilityFileAccess } from "../lib/recruitment-privacy";
import { savePrivateFile, getPrivateFile } from "../lib/storage";
import { validateRasterImage } from "../lib/public-images";
import type { FileKind } from "../generated/prisma/client";
import { getAuthenticatedUser } from "./auth";
import { prisma } from "../lib/prisma";
import { uploadRateLimiter } from "../lib/rate-limit";

export const filesRouter = Router();

const ALLOWED_KINDS: FileKind[] = [
  "CV",
  "PROFILE_PHOTO",
  "FACILITY_LOGO",
  "CERTIFICATE",
  "SUPPORTING_DOCUMENT",
];

// Uploads are served inline from the API origin, so only inert document and raster-image types are accepted
// (never HTML or SVG). Images are checked from their bytes (real format, structure, pixel size: see
// validateRasterImage); the declared MIME type only chooses which check applies. Documents are stored as sent.
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const DOCUMENT_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];
const ALLOWED_MIME_BY_KIND: Partial<Record<FileKind, string[]>> = {
  CV: DOCUMENT_TYPES,
  PROFILE_PHOTO: IMAGE_TYPES,
  FACILITY_LOGO: IMAGE_TYPES,
  CERTIFICATE: [...DOCUMENT_TYPES, ...IMAGE_TYPES],
  SUPPORTING_DOCUMENT: [...DOCUMENT_TYPES, ...IMAGE_TYPES],
};
const SERVABLE_MIME = new Set([...DOCUMENT_TYPES, ...IMAGE_TYPES, "image/gif"]);

filesRouter.post("/upload-private", uploadRateLimiter, async (req: Request, res: Response) => {
  try {
    const { filename, mimeType, base64Data, kind } = req.body ?? {};

    if (!filename || !mimeType || !base64Data || !kind) {
      res.status(400).json({
        status: "error",
        message: "Missing required upload fields (filename, mimeType, base64Data, kind).",
        code: "INVALID_UPLOAD_PAYLOAD",
      });
      return;
    }

    if (!ALLOWED_KINDS.includes(kind as FileKind)) {
      res.status(400).json({
        status: "error",
        message: `Invalid file kind. Allowed kinds: ${ALLOWED_KINDS.join(", ")}`,
        code: "INVALID_FILE_KIND",
      });
      return;
    }

    if (!ALLOWED_MIME_BY_KIND[kind as FileKind]?.includes(String(mimeType).toLowerCase())) {
      res.status(400).json({
        status: "error",
        message: "This file type is not allowed for this upload.",
        code: "INVALID_FILE_TYPE",
      });
      return;
    }

    // Strip data URL prefix if present (e.g. "data:image/png;base64,")
    const cleanBase64 = base64Data.replace(/^data:[^;]+;base64,/, "");
    const buffer = Buffer.from(cleanBase64, "base64");

    // Size limit check: Photo/Logo max 5MB, CV max 10MB
    const maxBytes = kind === "CV" ? 10 * 1024 * 1024 : 5 * 1024 * 1024;
    if (buffer.length > maxBytes) {
      res.status(400).json({
        status: "error",
        message: `File exceeds maximum allowed size of ${maxBytes / (1024 * 1024)}MB.`,
        code: "FILE_TOO_LARGE",
      });
      return;
    }

    // Image uploads (hospital logos, profile photos, image certificates): verify the actual content and store the
    // detected type, so a disguised file (for example SVG or HTML labelled as PNG) can never be stored as an image.
    let storedMime = String(mimeType).toLowerCase();
    if (IMAGE_TYPES.includes(storedMime)) {
      const check = validateRasterImage(buffer, maxBytes);
      if (!check.ok) {
        res.status(400).json({ status: "error", message: check.message, code: check.code });
        return;
      }
      storedMime = check.mime;
    }

    const authUser = await getAuthenticatedUser(req);

    const fileAsset = await savePrivateFile({
      buffer,
      originalName: String(filename),
      mimeType: storedMime,
      kind: kind as FileKind,
      ownerId: authUser ? authUser.id : null,
    });

    res.status(201).json({
      status: "success",
      file: {
        id: fileAsset.id,
        originalName: fileAsset.originalName,
        mimeType: fileAsset.mimeType,
        sizeBytes: fileAsset.sizeBytes,
        kind: fileAsset.kind,
        url: `/api/files/${fileAsset.id}/download`,
      },
    });
  } catch (error) {
    console.error("Private file upload error:", error);
    res.status(500).json({
      status: "error",
      message: "Failed to securely store private file.",
    });
  }
});

async function serveFileAsset(req: Request, res: Response) {
  try {
    const rawId = req.params.id;
    const id = Array.isArray(rawId) ? rawId[0] : rawId;
    if (!id) {
      res.status(400).json({ status: "error", message: "Missing file id.", code: "INVALID_FILE_ID" });
      return;
    }

    const fileData = await getPrivateFile(id);

    if (!fileData) {
      res.status(404).json({
        status: "error",
        message: "File not found or access restricted.",
        code: "NOT_FOUND",
      });
      return;
    }

    const isPublicKind =
      fileData.asset.kind === "FACILITY_LOGO" ||
      fileData.asset.kind === "CONTENT_IMAGE" ||
      fileData.asset.visibility === "PUBLIC";

    if (!isPublicKind) {
      let user = await getAuthenticatedUser(req);
      // Dashboard file links open without a bearer header; when this browser also holds a
      // website session that does not own the file, fall back to its platform admin session.
      if (!user || (user.role !== "PLATFORM_ADMIN" && fileData.asset.ownerId !== user.id)) {
        const adminUser = await getAuthenticatedUser(req, "admin");
        if (adminUser?.role === "PLATFORM_ADMIN") {
          user = adminUser;
        }
      }
      if (!user) {
        res.status(401).json({
          status: "error",
          message: "Unauthorized. Authentication is required to access private documents.",
          code: "UNAUTHORIZED",
        });
        return;
      }

      if (fileData.asset.ownerId && fileData.asset.ownerId !== user.id && user.role !== "PLATFORM_ADMIN") {
        if (user.role === "FACILITY") {
          // Recruitment V2: the doctor's identity permission for one of this hospital's OPEN cases shares the
          // profile CV and professional documents. Re-checked on every request (revocation is immediate).
          const access = await facilityFileAccess(user.id, fileData.asset.id);
          if (!access) {
            res.status(403).json({
              status: "error",
              message: "This document is available only after Health Arabia shares the candidate's profile with you.",
              code: "FORBIDDEN",
            });
            return;
          }
          await prisma.auditLog.create({
            data: {
              actorId: user.id,
              action: "DOWNLOAD_REVEALED_DOCUMENT",
              entityType: "FileAsset",
              entityId: fileData.asset.id,
              metadata: { facilityId: access.facilityId, identityReleaseId: access.releaseId },
            },
          });
        } else {
          res.status(403).json({
            status: "error",
            message: "Forbidden. You do not have permission to access this document.",
            code: "FORBIDDEN",
          });
          return;
        }
      }

      if (!fileData.asset.ownerId && user.role !== "PLATFORM_ADMIN") {
        res.status(403).json({
          status: "error",
          message: "Forbidden. Unclaimed private document.",
          code: "FORBIDDEN",
        });
        return;
      }

      // Every platform-admin read of someone else's private document is audited (record references only)
      if (user.role === "PLATFORM_ADMIN" && fileData.asset.ownerId !== user.id) {
        await prisma.auditLog
          .create({
            data: {
              actorId: user.id,
              action: "ADMIN_VIEWED_PRIVATE_DOCUMENT",
              entityType: "FileAsset",
              entityId: fileData.asset.id,
              metadata: { kind: fileData.asset.kind, ownerId: fileData.asset.ownerId },
            },
          })
          .catch((error) => console.error("Failed to record admin document access:", error));
      }
    }

    // Never let an unexpected stored type (e.g. text/html) execute from the API origin
    res.setHeader("Content-Type", SERVABLE_MIME.has(fileData.asset.mimeType) ? fileData.asset.mimeType : "application/octet-stream");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Length", fileData.buffer.length);
    res.setHeader(
      "Cache-Control",
      isPublicKind ? "public, max-age=3600" : "private, no-cache, no-store, must-revalidate"
    );
    const disposition = req.query.download === "1" ? "attachment" : "inline";
    res.setHeader("Content-Disposition", `${disposition}; filename*=UTF-8''${encodeURIComponent(fileData.asset.originalName)}`);
    res.send(fileData.buffer);
  } catch (error) {
    console.error("File download error:", error);
    res.status(500).json({
      status: "error",
      message: "Error retrieving file.",
    });
  }
}

filesRouter.get("/:id/download", serveFileAsset);
filesRouter.get("/private/:id", serveFileAsset);
filesRouter.get("/:id", serveFileAsset);
