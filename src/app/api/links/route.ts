import { NextResponse } from "next/server";
import { z } from "@/lib/zod";
import { privateConfig } from "@/config/private-config";
import { publicConfig } from "@/config/public-config";
import { chainById } from "@/features/app/lib/chains";
import { linkMessage, MAX_LINK_TTL, sanitizeMemo } from "@/features/app/lib/links";
import { linkPayloadSchema } from "@/features/app/lib/links-schema";
import { serverClient } from "@/lib/server/chain-client";
import { guard } from "@/lib/server/guard";
import { signLink } from "@/lib/server/links";

export const dynamic = "force-dynamic";

const body = z.object({ payload: linkPayloadSchema, signature: z.string().regex(/^0x[0-9a-fA-F]+$/).max(20_000) });

/** Mint a signed request/split link. Requires the payee's wallet signature over the exact payload. */
export async function POST(req: Request) {
  const blocked = await guard(req, "links", 20);
  if (blocked) return blocked;
  if (privateConfig.linkSecret.length < 32) return NextResponse.json({ error: "Payment links aren't configured on this deployment" }, { status: 503 });
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { payload, signature } = p.data;
  const now = Math.floor(Date.now() / 1000);
  if (payload.memo !== sanitizeMemo(payload.memo)) return NextResponse.json({ error: "Memo can't contain links or hidden characters" }, { status: 400 });
  if (Math.abs(payload.iat - now) > 600 || payload.exp <= now || payload.exp - payload.iat > MAX_LINK_TTL) return NextResponse.json({ error: "Invalid expiry" }, { status: 400 });
  if ((payload.k === "split") !== (payload.n !== null)) return NextResponse.json({ error: "Split needs a head count" }, { status: 400 });
  if (!chainById(payload.chainId)) return NextResponse.json({ error: "Unsupported chain" }, { status: 400 });
  const client = serverClient(payload.chainId);
  const ok = await client?.verifyMessage({ address: payload.to as `0x${string}`, message: linkMessage(payload), signature: signature as `0x${string}` }).catch(() => false);
  if (!ok) return NextResponse.json({ error: "Signature must come from the receiving wallet" }, { status: 401 });
  const token = signLink(privateConfig.linkSecret, payload);
  return NextResponse.json({ token, url: `${publicConfig.homeUrl}/r/${token}` });
}
