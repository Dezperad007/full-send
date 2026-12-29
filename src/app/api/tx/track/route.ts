import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { guard } from "@/lib/server/guard";
import { sessionAddress } from "@/lib/server/session";
import { getTrackStore, newTrack, trackBodySchema } from "@/lib/server/tx-track";

export const dynamic = "force-dynamic";

/** Record a just-submitted send, swap, or bridge so we can nudge the owner if it lands, fails, or sits too long after they leave. */
export async function POST(req: Request) {
  const blocked = await guard(req, "tx-track", 20);
  if (blocked) return blocked;
  const owner = await sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return NextResponse.json({ error: "Sign in with your wallet first" }, { status: 401 });
  const store = await getTrackStore();
  if (!store) return NextResponse.json({ error: "Tracking isn't configured on this deployment" }, { status: 503 });
  const p = trackBodySchema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid track" }, { status: 400 });
  await store.upsert(newTrack(owner, p.data));
  return NextResponse.json({ ok: true });
}
