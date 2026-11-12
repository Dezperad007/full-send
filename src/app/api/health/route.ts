import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { features, privateConfig } from "@/config/private-config";
import { spenderAddress } from "@/lib/server/schedule-runner";
import { guard } from "@/lib/server/guard";

export const dynamic = "force-dynamic";

/** Liveness + DB reachability. Reports only booleans/latency — never connection details or errors. */
export async function GET(req: Request) {
  const blocked = await guard(req, "health", 30);
  if (blocked) return blocked;
  let db: "ok" | "unconfigured" | "error" = "unconfigured";
  let dbMs: number | null = null;
  if (features.schedules) {
    const t = Date.now();
    try {
      const { db: client } = await import("@/neynar-db-sdk/db");
      await client.execute(sql`select 1 from si_schedules limit 1`);
      db = "ok";
    } catch (err) {
      db = "error";
      // Server log only: error code + a short message with any URL/credentials scrubbed.
      const e = ((err as { cause?: unknown })?.cause ?? err) as { code?: string; message?: string };
      console.error("[health] db error", e?.code ?? "", String(e?.message ?? "").replace(/\S+:\/\/\S+/g, "[url]").slice(0, 120));
    }
    dbMs = Date.now() - t;
  }
  return NextResponse.json({ ok: true, app: "Full Send", db, dbMs, schedules: features.schedules, autopay: features.schedules && privateConfig.scheduleExecutorEnabled && !!spenderAddress() }, { headers: { "cache-control": "no-store" } });
}
