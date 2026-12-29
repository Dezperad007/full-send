import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { guard } from "@/lib/server/guard";
import { trackAutopay, trackSyncedTxs } from "@/lib/server/referral-attribution";
import { sessionAddress } from "@/lib/server/session";
import { getWalletDataStore } from "@/lib/server/wallet-data-store";
import { cleanRecord, MAX_PUSH_BYTES, pushSchema } from "@/features/app/lib/wallet-sync-schema";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" } as const;

/** Everything here is keyed by the wallet in the signed session. The owner is NEVER read from the request body or query. */
async function auth(req: Request) {
  const owner = await sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return { ok: false, error: NextResponse.json({ error: "Sign in with your wallet to sync" }, { status: 401, headers: NO_STORE }) } as const;
  const store = await getWalletDataStore();
  if (!store) return { ok: false, error: NextResponse.json({ error: "Sync isn't configured on this deployment" }, { status: 503, headers: NO_STORE }) } as const;
  return { ok: true, owner, store } as const;
}

/** GET /api/sync?since=<server ms> → this wallet's records changed after `since` (tombstones included). */
export async function GET(req: Request): Promise<NextResponse> {
  const blocked = await guard(req, "sync-get", 120);
  if (blocked) return blocked;
  const a = await auth(req);
  if (!a.ok) return a.error;
  const since = Math.max(0, Number(new URL(req.url).searchParams.get("since") ?? 0) || 0);
  const now = Date.now();
  const rows = await a.store.pull(a.owner, since);
  await trackAutopay(a.owner); // v3.46: referral ledger for executed Auto-pay runs (read-only, best-effort, invisible)
  return NextResponse.json({ now, full: since === 0, records: rows.map((r) => ({ kind: r.kind, id: r.id, u: r.u, data: r.data })), cursor: rows.reduce((m, r) => Math.max(m, r.syncedAt), since) }, { headers: NO_STORE });
}

/** POST /api/sync { records: [{kind,id,u,data|null}] } → last-write-wins upsert for this wallet only. */
export async function POST(req: Request): Promise<NextResponse> {
  const blocked = await guard(req, "sync-post", 60);
  if (blocked) return blocked;
  const a = await auth(req);
  if (!a.ok) return a.error;
  const text = await req.text();
  if (text.length > MAX_PUSH_BYTES) return NextResponse.json({ error: "Too much data in one request" }, { status: 413, headers: NO_STORE });
  let body: unknown;
  try { body = JSON.parse(text); } catch { return NextResponse.json({ error: "Invalid request" }, { status: 400, headers: NO_STORE }); }
  const p = pushSchema.safeParse(body);
  if (!p.success) return NextResponse.json({ error: "Invalid request" }, { status: 400, headers: NO_STORE });
  const now = Date.now();
  const clean = [], rejected: string[] = [];
  for (const r of p.data.records) {
    const c = cleanRecord(r, a.owner, now);
    if (typeof c === "string") rejected.push(c); else clean.push(c);
  }
  const res = clean.length ? await a.store.push(a.owner, clean, now) : { applied: 0, stale: 0, capped: 0 };
  if (res.applied) await trackSyncedTxs(a.owner, clean); // v3.46: referral tx ledger (verified onchain; best-effort, invisible)
  return NextResponse.json({ ...res, rejected: rejected.slice(0, 20), rejectedCount: rejected.length, now }, { headers: NO_STORE });
}
