import { NextResponse } from "next/server";
import { guard } from "@/lib/server/guard";
import { getReferralStore, isCode } from "@/lib/server/referrals";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const blocked = await guard(req, "referral-click", 10);
  if (blocked) return blocked;
  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  if (!isCode(body?.code)) return NextResponse.json({ error: "Invalid code" }, { status: 400 });
  const store = await getReferralStore();
  const counted = store ? await store.click(body.code).catch(() => false) : false;
  return NextResponse.json({ ok: true, counted });
}
