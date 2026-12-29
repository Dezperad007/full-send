import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { sessionAddress } from "@/lib/server/session";
import { alertPrefsSchema, DEFAULT_ALERTS, getAlertStore } from "@/lib/server/alerts";
import { guard } from "@/lib/server/guard";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const blocked = await guard(req, "alerts-get", 30);
  if (blocked) return blocked;
  const owner = await sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const store = await getAlertStore();
  if (!store) return NextResponse.json({ error: "Alerts unavailable" }, { status: 503 });
  const p = (await store.get(owner)) ?? DEFAULT_ALERTS(owner);
  return NextResponse.json({ prefs: p });
}

export async function PUT(req: Request) {
  const blocked = await guard(req, "alerts-put", 20);
  if (blocked) return blocked;
  const owner = await sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const store = await getAlertStore();
  if (!store) return NextResponse.json({ error: "Alerts unavailable" }, { status: 503 });
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad JSON" }, { status: 400 }); }
  const p = alertPrefsSchema.safeParse(body);
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? "Invalid" }, { status: 400 });
  const cur = (await store.get(owner)) ?? DEFAULT_ALERTS(owner);
  const d = p.data;
  const next = {
    ...cur, ...d, owner, updatedAt: Date.now(), cursorMs: cur.cursorMs,
    bridgeLanded: d.bridgeLanded ?? cur.bridgeLanded, failedStuck: d.failedStuck ?? cur.failedStuck,
    bigIncoming: d.bigIncoming === undefined ? cur.bigIncoming : (d.bigIncoming || null),
    dca: d.dca ?? cur.dca, autoSend: d.autoSend ?? cur.autoSend,
    txConfirmed: d.txConfirmed ?? cur.txConfirmed, earnConfirmed: d.earnConfirmed ?? cur.earnConfirmed,
  };
  await store.upsert(next);
  return NextResponse.json({ prefs: next });
}
