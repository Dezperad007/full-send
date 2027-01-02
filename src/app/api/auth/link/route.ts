import { NextResponse } from "next/server";
import { z } from "@/lib/zod";
import { privateConfig } from "@/config/private-config";
import { guard } from "@/lib/server/guard";
import { authorizeLink } from "@/lib/server/link-auth";
import { trackSignIn } from "@/lib/server/referral-attribution";
import { mintSession, SESSION_TTL } from "@/lib/server/session";

export const dynamic = "force-dynamic";

const body = z.object({
  kind: z.enum(["privy", "farcaster"]),
  token: z.string().min(20).max(8_000),
  address: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  /** Captured ?ref= (attribution only; ignored unless this wallet is brand new). Never affects sign-in. */
  ref: z.string().max(40).optional(),
});

/**
 * Silent sign-in (v3.38): trade a verified Privy access token / Farcaster Quick Auth token for the same wallet session
 * the signature flow gives — no wallet prompt. The wallet must be one the verified identity actually owns.
 */
export async function POST(req: Request) {
  const blocked = await guard(req, "auth-link", 20);
  if (blocked) return blocked;
  const secret = privateConfig.sessionSecret;
  if (secret.length < 32) return NextResponse.json({ error: "Sessions not configured" }, { status: 503 });
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const domain = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "";
  const r = await authorizeLink({ kind: p.data.kind, token: p.data.token, address: p.data.address, domain });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status, headers: { "cache-control": "no-store" } });
  await trackSignIn(r.address, p.data.ref);
  return NextResponse.json(
    { ok: true, address: r.address, token: await mintSession(secret, r.address), expiresIn: SESSION_TTL, via: p.data.kind },
    { headers: { "cache-control": "no-store" } },
  );
}
