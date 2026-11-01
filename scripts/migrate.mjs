#!/usr/bin/env node
// Applies drizzle/*.sql in order, once each, tracked in si_migrations. Idempotent.
// Usage: DATABASE_URL=postgres://... node scripts/migrate.mjs   (Supabase: use the *session* pooler or direct URL, port 5432)
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) { console.error("DATABASE_URL is not set"); process.exit(1); }
const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const sql = postgres(url, { max: 1, ssl: /localhost|127\.0\.0\.1/.test(url) ? false : "require", prepare: false });
try {
  await sql`CREATE TABLE IF NOT EXISTS si_migrations (name text PRIMARY KEY, applied_at timestamp DEFAULT now() NOT NULL)`;
  const done = new Set((await sql`SELECT name FROM si_migrations`).map((r) => r.name));
  for (const f of readdirSync(dir).filter((x) => /^\d+_.*\.sql$/.test(x)).sort()) {
    if (done.has(f)) { console.log("skip", f); continue; }
    await sql.begin(async (tx) => { await tx.unsafe(readFileSync(join(dir, f), "utf8")); await tx`INSERT INTO si_migrations (name) VALUES (${f})`; });
    console.log("applied", f);
  }
} finally { await sql.end(); }
