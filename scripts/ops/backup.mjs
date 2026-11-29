#!/usr/bin/env node
// Backup: PostgreSQL custom-format dump + private-storage copy, with a manifest and restore check.
// Usage: DATABASE_URL=... PRIVATE_STORAGE_PATH=... node scripts/ops/backup.mjs [--out <dir>] [--keep <n>] [--no-storage]
// Read-only against the database. Writes only under <out> (default ./backups, or D:/eslam/backups on this machine).
// Needs pg_dump / pg_restore on PATH (or PG_BIN=<dir>). Never prints the connection string.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const out = path.resolve(opt("--out", process.env.BACKUP_DIR || "backups"));
const keep = Number(opt("--keep", process.env.BACKUP_KEEP || 14));
const bin = (n) => (process.env.PG_BIN ? path.join(process.env.PG_BIN, n) : n);
const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) { console.error("DATABASE_URL is required"); process.exit(2); }
const cleanUrl = dbUrl.replace(/[?&]schema=[^&]*/, "");

const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "Z");
const dir = path.join(out, `backup-${stamp}`);
fs.mkdirSync(dir, { recursive: true });

const dump = path.join(dir, "db.dump");
let r = spawnSync(bin("pg_dump"), ["--format=custom", "--no-owner", "--file", dump, cleanUrl], { stdio: ["ignore", "inherit", "inherit"] });
if (r.status !== 0) { console.error("pg_dump failed"); process.exit(1); }

// Verify the archive is readable and lists tables
r = spawnSync(bin("pg_restore"), ["--list", dump], { encoding: "utf8" });
if (r.status !== 0 || !/TABLE DATA/.test(r.stdout)) { console.error("dump verification failed"); process.exit(1); }

const sha = crypto.createHash("sha256").update(fs.readFileSync(dump)).digest("hex");
const manifest = { createdAt: new Date().toISOString(), dump: "db.dump", dumpBytes: fs.statSync(dump).size, sha256: sha, storage: null };

if (!args.includes("--no-storage")) {
  const storage = process.env.PRIVATE_STORAGE_PATH;
  if (storage && fs.existsSync(storage)) {
    fs.cpSync(storage, path.join(dir, "private-storage"), { recursive: true });
    manifest.storage = "private-storage";
  } else {
    console.warn("PRIVATE_STORAGE_PATH not set or missing: files NOT backed up (use --no-storage to silence)");
  }
}
fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));

// Retention: keep newest <keep> backup folders
const all = fs.readdirSync(out).filter((n) => /^backup-\d{8}T\d{6}Z$/.test(n)).sort();
for (const old of all.slice(0, Math.max(0, all.length - keep))) fs.rmSync(path.join(out, old), { recursive: true, force: true });

console.log(`backup ok: ${dir} (${manifest.dumpBytes} bytes, sha256 ${sha.slice(0, 12)}...)`);
console.log("Backups contain private data. Store them encrypted and off the application host.");
