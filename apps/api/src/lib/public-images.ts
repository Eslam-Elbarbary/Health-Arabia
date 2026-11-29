// Public URLs for images shown on the website. Storage keys are never sent to clients.
// - Seeded reference images are static files shipped with the website; their key is the site path
//   (for example "/images/countries/qatar.png").
// - Uploaded images are served by the API through the file route, which only serves CONTENT_IMAGE
//   and other public kinds without authentication.
export function publicImageUrl(file: { id: string; storageKey: string } | null | undefined): string | null {
  if (!file) return null;
  if (file.storageKey.startsWith("/images/")) return file.storageKey;
  return `/api/files/${file.id}/download`;
}

// Raster image signatures accepted for public content images (never SVG or HTML).
const SIGNATURES: Array<{ mime: string; test: (b: Buffer) => boolean }> = [
  { mime: "image/jpeg", test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/png", test: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/webp", test: (b) => b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP" },
];

export const CONTENT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

// Returns the verified MIME type when the bytes match the declared type, otherwise null.
export function verifiedImageType(buffer: Buffer, declaredMime: string): string | null {
  const mime = declaredMime.toLowerCase();
  const sig = SIGNATURES.find((s) => s.mime === mime);
  return sig && sig.test(buffer) ? mime : null;
}

// Pixel size read from the image header (JPEG, PNG or WebP), so galleries can reserve space and avoid layout shift.
export function imageDimensions(buffer: Buffer, mime: string): { width: number; height: number } | null {
  try {
    if (mime === "image/png" && buffer.length >= 24) return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    if (mime === "image/jpeg") {
      let i = 2;
      while (i + 9 < buffer.length) {
        if (buffer[i] !== 0xff) {
          i += 1;
          continue;
        }
        const marker = buffer[i + 1];
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: buffer.readUInt16BE(i + 5), width: buffer.readUInt16BE(i + 7) };
        }
        i += 2 + buffer.readUInt16BE(i + 2);
      }
      return null;
    }
    if (mime === "image/webp" && buffer.length >= 30) {
      const chunk = buffer.toString("ascii", 12, 16);
      if (chunk === "VP8 ") return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
      if (chunk === "VP8L") {
        const b = buffer.readUInt32LE(21);
        return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
      }
      if (chunk === "VP8X") return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
    }
  } catch {
    // unreadable header: the gallery still works without sizes
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Raster image validation for every image upload (public CMS images, hospital logos, profile photos, image
// certificates). The real format is read from the bytes: the file name and the declared MIME type are ignored,
// so SVG, HTML or any other content disguised as an image is rejected. The header must be well formed and its
// pixel size within limits, which keeps decompression bombs (tiny files that decode to huge bitmaps) out of the
// image optimizer and browsers. Nothing is decoded here. Documents (PDF, Word) never go through this.
// ---------------------------------------------------------------------------------------------------------------
export const IMAGE_MAX_SIDE = 10_000; // px
export const IMAGE_MAX_PIXELS = 50_000_000; // 50 MP (about 200 MB once decoded to RGBA)

export type RasterImageCheck =
  | { ok: true; mime: "image/jpeg" | "image/png" | "image/webp"; width: number; height: number }
  | { ok: false; code: "INVALID_IMAGE" | "IMAGE_TOO_LARGE"; message: string };

function detectRasterType(b: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  for (const s of SIGNATURES) if (s.test(b)) return s.mime as "image/jpeg" | "image/png" | "image/webp";
  return null;
}

function wellFormed(b: Buffer, mime: string): boolean {
  if (mime === "image/png") return b.length >= 33 && b.toString("ascii", 12, 16) === "IHDR" && b.readUInt32BE(8) === 13;
  if (mime === "image/webp") return b.length >= 30 && ["VP8 ", "VP8L", "VP8X"].includes(b.toString("ascii", 12, 16)) && b.readUInt32LE(4) + 8 <= b.length + 1;
  return true; // JPEG: structure is confirmed by finding a frame header in imageDimensions()
}

export function validateRasterImage(buffer: Buffer, maxBytes: number): RasterImageCheck {
  if (buffer.length === 0) return { ok: false, code: "INVALID_IMAGE", message: "The image file is empty." };
  if (buffer.length > maxBytes) {
    return { ok: false, code: "IMAGE_TOO_LARGE", message: `The image is larger than ${Math.round(maxBytes / (1024 * 1024))}MB. Choose a smaller file.` };
  }
  const mime = detectRasterType(buffer);
  if (!mime || !wellFormed(buffer, mime)) return { ok: false, code: "INVALID_IMAGE", message: "Use a JPEG, PNG or WebP image." };
  const size = imageDimensions(buffer, mime);
  if (!size || size.width < 1 || size.height < 1) return { ok: false, code: "INVALID_IMAGE", message: "The image could not be read. Use a JPEG, PNG or WebP image." };
  if (size.width > IMAGE_MAX_SIDE || size.height > IMAGE_MAX_SIDE || size.width * size.height > IMAGE_MAX_PIXELS) {
    return { ok: false, code: "IMAGE_TOO_LARGE", message: `The image is too large (${size.width}×${size.height} px). Use at most ${IMAGE_MAX_SIDE} px per side.` };
  }
  return { ok: true, mime, width: size.width, height: size.height };
}
