import { NextResponse } from "next/server";
import { rateLimited, clientIp } from "@/lib/server/guard";
import { applyEvent, getFcNotifyStore, isActiveAppKey, verifyJfs } from "@/lib/server/fc-webhook";

export const dynamic = "force-dynamic";

/** Farcaster mini app webhook (manifest webhookUrl). Server-to-server: signed events, no browser origin. */
export async function POST(req: Request) {
  if (await rateLimited(`fc-webhook:${clientIp(req)}`, 120)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const raw = await req.text();
  if (raw.length > 8_192) return NextResponse.json({ error: "Too large" }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const v = verifyJfs(body);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  const active = await isActiveAppKey(v.fid, v.appKey).catch(() => null);
  if (active === null) return NextResponse.json({ error: "Couldn't check the key right now" }, { status: 503 });
  if (!active) return NextResponse.json({ error: "Key isn't an active app key for this FID" }, { status: 401 });
  const store = await getFcNotifyStore();
  if (!store) return NextResponse.json({ ok: true, stored: false });
  const result = await applyEvent(store, v);
  return NextResponse.json({ ok: true, result });
}

export function GET() {
  return NextResponse.json({ ok: true, info: "Farcaster mini app webhook. POST signed events here." });
}
