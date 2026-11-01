import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { privateConfig } from "@/config/private-config";
import { publicConfig } from "@/config/public-config";
import { guard } from "@/lib/server/guard";
import { getReferralStore, referralCode } from "@/lib/server/referrals";
import { sessionAddress } from "@/lib/server/session";

export const dynamic = "force-dynamic";
const secret = () => privateConfig.linkSecret || privateConfig.sessionSecret;

/** Mint (or re-derive) your referral link. Attribution only — referrals never move funds. */
export async function POST(req: Request) {
  const blocked = await guard(req, "referral", 20);
  if (blocked) return blocked;
  if (!secret()) return NextResponse.json({ error: "Referrals aren't enabled on this deployment" }, { status: 503 });
  const body = (await req.json().catch(() => null)) as { address?: string } | null;
  if (!body?.address || !isAddress(body.address)) return NextResponse.json({ error: "Invalid address" }, { status: 400 });
  const owner = body.address.toLowerCase();
  const code = referralCode(secret(), owner);
  const store = await getReferralStore();
  await store?.upsert(code, owner).catch(() => undefined);
  return NextResponse.json({ code, url: `${publicConfig.homeUrl}/?ref=${code}`, tracked: !!store });
}

/** Your click count (wallet session required). */
export async function GET(req: Request) {
  const blocked = await guard(req, "referral", 30);
  if (blocked) return blocked;
  const owner = sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return NextResponse.json({ error: "Sign in with your wallet first" }, { status: 401 });
  const store = await getReferralStore();
  return NextResponse.json({ stats: store ? await store.stats(owner) : null });
}
