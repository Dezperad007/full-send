import { NextResponse } from "next/server";
import { z } from "@/lib/zod";
import { privateConfig } from "@/config/private-config";
import { serverClient } from "@/lib/server/chain-client";
import { guard } from "@/lib/server/guard";
import { trackSignIn } from "@/lib/server/referral-attribution";
import { getAuthStore, nonceId } from "@/lib/server/auth-store";
import { checkNonce, mintSession, SESSION_TTL, sessionMessage } from "@/lib/server/session";

export const dynamic = "force-dynamic";

const body = z.object({
  address: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  chainId: z.number().int().positive(),
  nonce: z.string().max(200),
  signature: z.string().regex(/^0x[0-9a-fA-F]+$/).max(20_000),
  /** Captured ?ref= (attribution only; ignored unless this wallet is brand new). Never affects sign-in. */
  ref: z.string().max(40).optional(),
});

export async function POST(req: Request) {
  const blocked = await guard(req, "auth-session", 10);
  if (blocked) return blocked;
  const secret = privateConfig.sessionSecret;
  if (secret.length < 32) return NextResponse.json({ error: "Sessions not configured" }, { status: 503 });
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { address, chainId, nonce, signature } = p.data;
  if (!checkNonce(secret, nonce)) return NextResponse.json({ error: "Sign-in expired — try again" }, { status: 401 });
  const client = serverClient(chainId);
  if (!client) return NextResponse.json({ error: "Unsupported chain" }, { status: 400 });
  const domain = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "";
  const message = sessionMessage({ domain, address, chainId, nonce });
  // verifyMessage handles EOAs, deployed smart wallets (1271) and counterfactual ones (6492).
  const ok = await client.verifyMessage({ address: address as `0x${string}`, message, signature: signature as `0x${string}` }).catch(() => false);
  if (!ok) return NextResponse.json({ error: "Signature didn't match this wallet" }, { status: 401 });
  const consumed = await (await getAuthStore()).consumeSiwe(nonceId(nonce), Date.now());
  if (!consumed) return NextResponse.json({ error: "Sign-in expired — try again" }, { status: 401 });
  await trackSignIn(address, p.data.ref);
  // Bearer token (not a cookie): mini apps run in third-party iframes where
  // cookies are partitioned/blocked, and a header token is CSRF-immune.
  return NextResponse.json(
    { ok: true, address: address.toLowerCase(), token: await mintSession(secret, address), expiresIn: SESSION_TTL },
    { headers: { "cache-control": "no-store" } },
  );
}
