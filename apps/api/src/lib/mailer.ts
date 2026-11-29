import nodemailer, { type Transporter } from "nodemailer";
import { logger } from "./logger";

// SMTP settings come only from the environment. Credentials and recipients are never logged.
// SMTP_HOST, SMTP_PORT (587 default), SMTP_SECURE (true = implicit TLS, usually port 465), SMTP_USER, SMTP_PASS, MAIL_FROM.
export function isMailConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST?.trim() && process.env.MAIL_FROM?.trim());
}

let transporter: Transporter | null = null;
function getTransporter(): Transporter {
  if (transporter) return transporter;
  const port = Number(process.env.SMTP_PORT ?? 587);
  const secure = process.env.SMTP_SECURE === "true";
  const user = process.env.SMTP_USER?.trim();
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure,
    requireTLS: !secure && process.env.SMTP_REQUIRE_TLS !== "false", // STARTTLS is mandatory unless explicitly disabled (local dev relay)
    auth: user ? { user, pass: process.env.SMTP_PASS ?? "" } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return transporter;
}

export interface MailMessage { to: string; subject: string; text: string; html?: string }

/** Sends one email. Returns false (never throws) so callers can keep their response generic. */
export async function sendMail(message: MailMessage): Promise<boolean> {
  if (!isMailConfigured()) {
    logger.warn("mail.skipped", { reason: "SMTP_HOST / MAIL_FROM not configured", subject: message.subject });
    return false;
  }
  try {
    await getTransporter().sendMail({ from: process.env.MAIL_FROM, ...message });
    logger.info("mail.sent", { subject: message.subject });
    return true;
  } catch (err) {
    logger.error("mail.failed", { subject: message.subject, err });
    return false;
  }
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function passwordResetEmail(resetUrl: string, minutes: number): Pick<MailMessage, "subject" | "text" | "html"> {
  return {
    subject: "Reset your Health Arabia password",
    text: `We received a request to reset your Health Arabia password.\n\nOpen this link within ${minutes} minutes:\n${resetUrl}\n\nIf you did not ask for this, ignore this email. Your password stays the same.`,
    html: `<p>We received a request to reset your Health Arabia password.</p><p><a href="${escapeHtml(resetUrl)}">Reset your password</a> (valid for ${minutes} minutes).</p><p>If you did not ask for this, ignore this email. Your password stays the same.</p>`,
  };
}
