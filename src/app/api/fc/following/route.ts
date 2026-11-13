import { NextResponse } from "next/server";
import { guard } from "@/lib/server/guard";
import { followingPage } from "@/lib/server/farcaster-following";

export const dynamic = "force-dynamic";

/** Public Farcaster follows (+ primary wallet each) for importing contacts. Keyless; nothing is stored server-side. */
export async function GET(req: Request) {
  const blocked = await guard(req, "fc-following", 12);
  if (blocked) return blocked;
  const sp = new URL(req.url).searchParams;
  const q = (sp.get("q") ?? "").slice(0, 40);
  if (!q.trim()) return NextResponse.json({ error: "Enter a Farcaster username or FID" }, { status: 400 });
  try {
    return NextResponse.json(await followingPage(q, sp.get("cursor")), { headers: { "cache-control": "private, max-age=120" } });
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    return NextResponse.json({ error: /No Farcaster|Enter a/.test(m) ? m : "Farcaster is slow right now — try again in a minute" }, { status: /No Farcaster|Enter a/.test(m) ? 404 : 502 });
  }
}
