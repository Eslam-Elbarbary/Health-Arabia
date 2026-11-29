/**
 * QA route sweep (ISOLATED API + scratch DB only). Lists every route from src/app.ts + src/routes and calls it with no login,
 * as a doctor and as a hospital (and read-only GETs as admin). Reports: role-wall breaches (admin routes answering a
 * doctor/hospital, doctor/facility routes answering other roles, protected routes answering signed-out) and 5xx errors.
 * Mutating calls use an empty body and dummy ids, so they stop at validation. Run:
 *   DATABASE_URL=<scratch> API_BASE=http://localhost:4300/api npx tsx scripts/qa-route-sweep.ts
 */
import fs from "fs";
import path from "path";
import { prisma } from "../src/lib/prisma";
import { generateSessionToken, hashSessionToken } from "../src/lib/security";

const API = process.env.API_BASE ?? "http://localhost:4300/api";
const routesDir = path.join(__dirname, "../src/routes");
const app = fs.readFileSync(path.join(__dirname, "../src/app.ts"), "utf8");
const mounts: Array<{ router: string; prefix: string }> = [];
for (const m of app.matchAll(/api\.use\("([^"]+)",\s*(\w+)\)/g)) mounts.push({ prefix: m[1], router: m[2] });

const DUMMY = "00000000-0000-4000-8000-000000000000";
const routes: Array<{ method: string; path: string }> = [];
for (const file of fs.readdirSync(routesDir).filter((f) => f.endsWith(".ts"))) {
  const src = fs.readFileSync(path.join(routesDir, file), "utf8");
  for (const m of src.matchAll(/(\w+Router)\.(get|post|put|patch|delete)\(\s*["'`]([^"'`]*)["'`]/g)) {
    const mount = mounts.filter((x) => x.router === m[1]);
    for (const mt of mount) routes.push({ method: m[2].toUpperCase(), path: (mt.prefix + (m[3] === "/" ? "" : m[3])).replace(/:\w+(\?)?/g, DUMMY) });
  }
}
const unique = [...new Map(routes.map((r) => [r.method + " " + r.path, r])).values()];

async function session(role: "DOCTOR" | "FACILITY" | "PLATFORM_ADMIN") {
  const user = await prisma.user.findFirst({ where: { role, status: "APPROVED" }, orderBy: { createdAt: "asc" } });
  if (!user) return null;
  const token = generateSessionToken();
  await prisma.session.create({ data: { userId: user.id, tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + 3600_000) } });
  return token;
}
async function call(r: { method: string; path: string }, token?: string) {
  const res = await fetch(API + r.path, {
    method: r.method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: r.method === "GET" ? undefined : "{}",
  });
  return res.status;
}

async function main() {
  const tokens = { doctor: await session("DOCTOR"), facility: await session("FACILITY"), admin: await session("PLATFORM_ADMIN") };
  const bad: string[] = [];
  let calls = 0;
  const skip = (p: string) => p.includes("/auth/login") || p.includes("/auth/register") || p.endsWith("/logout") || p.includes("password-reset");
  for (const r of unique) {
    if (skip(r.path)) continue;
    const area = r.path.split("/")[1];
    const label = `${r.method} ${r.path.replace(new RegExp(DUMMY, "g"), ":id")}`;
    const results: Record<string, number> = { anon: await call(r) };
    if (tokens.doctor) results.doctor = await call(r, tokens.doctor);
    if (tokens.facility) results.facility = await call(r, tokens.facility);
    if (tokens.admin && r.method === "GET") results.admin = await call(r, tokens.admin);
    calls += Object.keys(results).length;
    for (const [who, status] of Object.entries(results)) if (status >= 500) bad.push(`5xx    ${label} as ${who} -> ${status}`);
    if (area === "admin") {
      for (const who of ["anon", "doctor", "facility"]) if (![401, 403].includes(results[who])) bad.push(`WALL   ${label} as ${who} -> ${results[who]} (expected 401/403)`);
    } else if (area === "doctor") {
      if (results.anon !== 401) bad.push(`WALL   ${label} anon -> ${results.anon}`);
      if (results.facility !== undefined && ![401, 403].includes(results.facility)) bad.push(`WALL   ${label} as facility -> ${results.facility}`);
    } else if (area === "facility") {
      if (results.anon !== 401) bad.push(`WALL   ${label} anon -> ${results.anon}`);
      if (results.doctor !== undefined && ![401, 403].includes(results.doctor)) bad.push(`WALL   ${label} as doctor -> ${results.doctor}`);
    } else if (["conversations", "account", "files"].includes(area) && !label.includes("/download")) {
      if (results.anon !== 401) bad.push(`WALL   ${label} anon -> ${results.anon}`);
    }
  }
  console.log(`routes ${unique.length}, calls ${calls}, tokens: ${Object.entries(tokens).map(([k, v]) => `${k}=${v ? "yes" : "none"}`).join(" ")}`);
  console.log(bad.length ? bad.join("\n") : "no wall breaches, no 5xx");
}
main().finally(() => prisma.$disconnect());
