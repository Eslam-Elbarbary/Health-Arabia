import crypto from "crypto";
import { Router, type Request, type Response } from "express";
import { prisma } from "../lib/prisma";
import { hashPassword } from "../lib/security";
import { createRateLimiter } from "../lib/rate-limit";
import { isMailConfigured, passwordResetEmail, sendMail } from "../lib/mailer";
import { passwordPolicyError } from "../lib/password-policy";
import { logger } from "../lib/logger";
import { env } from "../config/env";

export const passwordResetRouter = Router();

const TOKEN_TTL_MINUTES = 60;
const RESEND_COOLDOWN_MS = 60_000;

const requestLimiter = createRateLimiter({ windowMs: 60 * 60 * 1000, max: 5, message: "Too many reset requests. Please try again later." }).middleware;
const confirmLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10, message: "Too many attempts. Please try again later." }).middleware;

const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

function baseUrlFor(role: string): string | null {
  const configured = role === "PLATFORM_ADMIN" ? process.env.PUBLIC_DASHBOARD_URL : process.env.PUBLIC_SITE_URL;
  const fallback = env.isProduction ? "" : role === "PLATFORM_ADMIN" ? "http://localhost:5173" : "http://localhost:3000";
  const base = (configured?.trim() || fallback).replace(/\/+$/, "");
  return base || null;
}

const GENERIC = { status: "success", message: "If an account with that email exists, a reset link has been sent." };

// POST /api/auth/password-reset/request  { email }
// Always answers the same way (no account enumeration). Mail is sent after the response is decided.
passwordResetRouter.post("/request", requestLimiter, async (req: Request, res: Response) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !email.includes("@")) {
    res.status(400).json({ status: "error", message: "Please enter a valid email address.", code: "INVALID_INPUT" });
    return;
  }
  try {
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true, status: true } });
    const blocked = !user || user.status === "REJECTED" || user.status === "SUSPENDED" || user.status === "DEACTIVATED";
    if (!blocked && user) {
      const recent = await prisma.passwordResetToken.findFirst({
        where: { userId: user.id, createdAt: { gt: new Date(Date.now() - RESEND_COOLDOWN_MS) } },
        select: { id: true },
      });
      const base = baseUrlFor(user.role);
      if (!recent && base && isMailConfigured()) {
        const token = crypto.randomBytes(32).toString("base64url");
        const now = new Date();
        await prisma.$transaction([
          // Only the newest link works
          prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: now } }),
          prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(now.getTime() + TOKEN_TTL_MINUTES * 60_000) } }),
        ]);
        const url = `${base}/reset-password?token=${encodeURIComponent(token)}`;
        void sendMail({ to: email, ...passwordResetEmail(url, TOKEN_TTL_MINUTES) });
      } else if (!recent) {
        logger.warn("password_reset.not_sent", { reason: base ? "mail not configured" : "public URL not configured" });
      }
    }
  } catch (err) {
    logger.error("password_reset.request_failed", { err });
  }
  res.json(GENERIC);
});

// POST /api/auth/password-reset/confirm  { token, newPassword }
passwordResetRouter.post("/confirm", confirmLimiter, async (req: Request, res: Response) => {
  const token = typeof req.body?.token === "string" ? req.body.token : "";
  const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
  if (!token || token.length > 200) {
    res.status(400).json({ status: "error", message: "This reset link is invalid or has expired.", code: "INVALID_TOKEN" });
    return;
  }
  const weak = passwordPolicyError(newPassword);
  if (weak) {
    res.status(400).json({ status: "error", message: weak, code: "WEAK_PASSWORD" });
    return;
  }
  try {
    const hash = hashToken(token);
    const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hash }, include: { user: { select: { id: true, status: true } } } });
    const status = record?.user.status;
    if (!record || record.usedAt || record.expiresAt <= new Date() || status === "REJECTED" || status === "SUSPENDED" || status === "DEACTIVATED") {
      res.status(400).json({ status: "error", message: "This reset link is invalid or has expired.", code: "INVALID_TOKEN" });
      return;
    }
    const passwordHash = await hashPassword(newPassword);
    const now = new Date();
    const result = await prisma.$transaction(async (tx) => {
      // Single use: only one concurrent request can flip usedAt from null
      const claimed = await tx.passwordResetToken.updateMany({ where: { id: record.id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
      if (claimed.count !== 1) return false;
      await tx.user.update({ where: { id: record.userId }, data: { passwordHash, passwordChangedAt: now } });
      await tx.session.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: now } }); // sign out everywhere
      await tx.passwordResetToken.updateMany({ where: { userId: record.userId, usedAt: null }, data: { usedAt: now } });
      await tx.auditLog.create({ data: { actorId: record.userId, action: "PASSWORD_RESET_COMPLETED", entityType: "User", entityId: record.userId, metadata: {} } });
      return true;
    });
    if (!result) {
      res.status(400).json({ status: "error", message: "This reset link is invalid or has expired.", code: "INVALID_TOKEN" });
      return;
    }
    res.json({ status: "success", message: "Password updated. Please sign in with your new password." });
  } catch (err) {
    logger.error("password_reset.confirm_failed", { err });
    res.status(500).json({ status: "error", message: "Failed to reset password." });
  }
});
