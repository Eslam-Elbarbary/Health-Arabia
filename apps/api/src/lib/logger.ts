import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";

// Structured JSON logging (one line per event) for log shippers. No dependency.
// Never log request bodies, cookies, tokens, passwords, emails or other personal data: log ids, paths and status only.
type Level = "debug" | "info" | "warn" | "error";
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const configured = (process.env.LOG_LEVEL ?? "info").toLowerCase() as Level;
const threshold = ORDER[configured] ?? ORDER.info;
const pretty = process.env.NODE_ENV !== "production" && process.env.LOG_FORMAT !== "json";

function serializeError(err: unknown) {
  if (err instanceof Error) return { name: err.name, message: err.message, stack: err.stack };
  return { message: String(err) };
}

function write(level: Level, msg: string, fields?: Record<string, unknown>) {
  if (ORDER[level] < threshold) return;
  const { err, ...rest } = fields ?? {};
  const entry = { time: new Date().toISOString(), level, msg, ...rest, ...(err !== undefined ? { err: serializeError(err) } : {}) };
  const line = pretty ? `[${level}] ${msg}${Object.keys(rest).length ? " " + JSON.stringify(rest) : ""}${err !== undefined ? "\n" + (serializeError(err).stack ?? "") : ""}` : JSON.stringify(entry);
  (level === "error" ? process.stderr : process.stdout).write(line + "\n");
}

export const logger = {
  debug: (msg: string, fields?: Record<string, unknown>) => write("debug", msg, fields),
  info: (msg: string, fields?: Record<string, unknown>) => write("info", msg, fields),
  warn: (msg: string, fields?: Record<string, unknown>) => write("warn", msg, fields),
  error: (msg: string, fields?: Record<string, unknown>) => write("error", msg, fields),
};

// Request id + one access-log line per finished request (health checks are skipped).
export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const id = crypto.randomUUID();
  const started = process.hrtime.bigint();
  res.setHeader("X-Request-Id", id);
  (res.locals as { requestId?: string }).requestId = id;
  res.on("finish", () => {
    if ((req.originalUrl ?? req.url).startsWith("/api/health")) return;
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    const level: Level = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";
    // path without query strings can carry tokens or search terms
    write(level, "request", { requestId: id, method: req.method, path: (req.originalUrl ?? req.url).split("?")[0], status: res.statusCode, ms: Math.round(ms) });
  });
  next();
}
