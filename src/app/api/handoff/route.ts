import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { HANDOFF_MAX_BYTES, HANDOFF_TTL_MS, handoffSchema } from "@/features/app/lib/handoff";
import { guard } from "@/lib/server/guard";
import { getHandoffStore } from "@/lib/server/handoff-store";
import { sessionAddress } from "@/lib/server/session";

export const dynamic = "force-dynamic";
const ADDR = /^0x[0-9a-fA-F]{40}$/;
const noStore = { "cache-control": "no-store" };

/** One-time move of this wallet's device data between our domains. Upload, download and delete all need the wallet's session. */
export async function GET(req: Request) {
  const blocked = await guard(req, "handoff", 30);
  if (blocked) return blocked;
  const store = await getHandoffStore();
  const sp = new URL(req.url).searchParams;
  // Public yes/no only (no contents), so the new site knows to offer the import.
  if (sp.has("pending")) {
    const a = sp.get("address") ?? "";
    if (!ADDR.test(a)) return NextResponse.json({ error: "bad address" }, { status: 400 });
    return NextResponse.json({ pending: !!(await store.get(a.toLowerCase())) }, { headers: noStore });
  }
  const owner = sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return NextResponse.json({ error: "Sign in with your wallet first" }, { status: 401 });
  const h = await store.get(owner);
  return h ? NextResponse.json({ handoff: h }, { headers: noStore }) : NextResponse.json({ error: "Nothing to import" }, { status: 404, headers: noStore });
}

export async function POST(req: Request) {
  const blocked = await guard(req, "handoff-put", 6);
  if (blocked) return blocked;
  const owner = sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return NextResponse.json({ error: "Sign in with your wallet first" }, { status: 401 });
  const raw = await req.text();
  if (raw.length > HANDOFF_MAX_BYTES) return NextResponse.json({ error: "Too much data to move at once" }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const p = handoffSchema.safeParse(body);
  if (!p.success) return NextResponse.json({ error: "Invalid data" }, { status: 400 });
  await (await getHandoffStore()).put(owner, p.data, Date.now() + HANDOFF_TTL_MS);
  return NextResponse.json({ ok: true }, { headers: noStore });
}

export async function DELETE(req: Request) {
  const blocked = await guard(req, "handoff", 30);
  if (blocked) return blocked;
  const owner = sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return NextResponse.json({ error: "Sign in with your wallet first" }, { status: 401 });
  await (await getHandoffStore()).del(owner);
  return NextResponse.json({ ok: true }, { headers: noStore });
}
