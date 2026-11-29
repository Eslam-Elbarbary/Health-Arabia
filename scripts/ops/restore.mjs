#!/usr/bin/env node
// Restore a backup made by backup.mjs into a TARGET database. Never touches DATABASE_URL.
// Usage: RESTORE_DATABASE_URL=postgresql://.../scratch_db node scripts/ops/restore.mjs <backup-dir> [--clean] [--storage-to <dir>] [--yes]
// Safety: target must be given explicitly (RESTORE_DATABASE_URL), must differ from DATABASE_URL unless --yes, and the
// dump checksum must match the manifest. Without --clean the target must be an empty database.
// Rehearse into a scratch database first; restoring over production needs explicit approval and a fresh backup.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--storage-to");
const bin = (n) => (process.env.PG_BIN ? path.join(process.env.PG_BIN, n) : n);
const target = process.env.RESTORE_DATABASE_URL;
if (!dir || !target) { console.error("usage: RESTORE_DATABASE_URL=... restore.mjs <backup-dir> [--clean] [--storage-to <dir>] [--yes]"); process.exit(2); }
const strip = (u) => (u ?? "").replace(/[?&]schema=[^&]*/, "");
if (strip(target) === strip(process.env.DATABASE_URL) && !args.includes("--yes")) {
  console.error("RESTORE_DATABASE_URL equals DATABASE_URL (the live database). Pass --yes only with explicit approval and a fresh backup.");
  process.exit(2);
}
const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
const dump = path.join(dir, manifest.dump);
const sha = crypto.createHash("sha256").update(fs.readFileSync(dump)).digest("hex");
if (sha !== manifest.sha256) { console.error("checksum mismatch: backup is corrupt"); process.exit(1); }

const flags = ["--no-owner", "--exit-on-error", ...(args.includes("--clean") ? ["--clean", "--if-exists"] : [])];
let r = spawnSync(bin("pg_restore"), [...flags, "--dbname", strip(target), dump], { stdio: ["ignore", "inherit", "inherit"] });
if (r.status !== 0) { console.error("pg_restore failed"); process.exit(1); }

const si = args.indexOf("--storage-to");
if (manifest.storage && si >= 0) {
  fs.cpSync(path.join(dir, manifest.storage), path.resolve(args[si + 1]), { recursive: true });
  console.log("private storage restored to", path.resolve(args[si + 1]));
}
r = spawnSync(bin("psql"), [strip(target), "-tAc", 'SELECT count(*) FROM "User"'], { encoding: "utf8" });
console.log(r.status === 0 ? `restore ok, User rows: ${r.stdout.trim()}` : "restore ok (psql check skipped)");
