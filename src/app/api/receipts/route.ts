import { NextResponse } from "next/server";
import { z } from "@/lib/zod";
import { privateConfig } from "@/config/private-config";
import { sessionAddress } from "@/lib/server/session";
import { guard } from "@/lib/server/guard";
import { signReceipt } from "@/lib/server/receipts";
import { getWalletDataStore } from "@/lib/server/wallet-data-store";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ id: z.string().min(1).max(80), names: z.boolean().optional() });

/** Mint a shareable receipt token for one of the owner's synced history rows. */
export async function POST(req: Request) {
  const blocked = await guard(req, "receipts", 20);
  if (blocked) return blocked;
  const owner = await sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  if (privateConfig.linkSecret.length < 32) return NextResponse.json({ error: "Receipts unavailable" }, { status: 503 });
  let raw: unknown;
  try { raw = await req.json(); } catch { return NextResponse.json({ error: "Bad JSON" }, { status: 400 }); }
  const p = bodySchema.safeParse(raw);
  if (!p.success) return NextResponse.json({ error: "Pass a history id" }, { status: 400 });
  const store = await getWalletDataStore();
  if (!store) return NextResponse.json({ error: "Sync unavailable" }, { status: 503 });
  const hit = await store.get(owner, "history", p.data.id);
  if (!hit?.data || (hit.data as { demo?: boolean }).demo) return NextResponse.json({ error: "That payment isn't in your synced history" }, { status: 404 });
  if ((hit.data as { account?: string }).account?.toLowerCase() !== owner) return NextResponse.json({ error: "That payment isn't yours" }, { status: 403 });
  const token = signReceipt(privateConfig.linkSecret, { v: 1, o: owner, id: p.data.id, names: !!p.data.names, exp: Math.floor(Date.now() / 1000) + 90 * 86_400 });
  return NextResponse.json({ token, path: `/receipt/${token}`, expiresInDays: 90 });
}
