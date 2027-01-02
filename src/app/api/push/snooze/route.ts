import { NextResponse } from "next/server";
import { z } from "@/lib/zod";
import { privateConfig } from "@/config/private-config";
import { guard } from "@/lib/server/guard";
import { getPushStore } from "@/lib/server/push";
import { checkSnoozeToken, getSnoozeStore, SNOOZE_MS } from "@/lib/server/push-snooze";

export const dynamic = "force-dynamic";

const body = z.object({ endpoint: z.string().url().max(1000), token: z.string().min(20).max(200) });

/** "Snooze 1h" from a notification. The service worker can't hold a wallet session, so it presents a signed, per-device, expiring token
 *  (issued with the push itself). It can only schedule one more reminder for that same device — it never reads data or moves funds. */
export async function POST(req: Request) {
  const blocked = await guard(req, "push-snooze", 20);
  if (blocked) return blocked;
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success || !checkSnoozeToken(privateConfig.sessionSecret, p.data.endpoint, p.data.token)) return NextResponse.json({ error: "Expired — open Full Send to review" }, { status: 401 });
  const [ps, sn] = await Promise.all([getPushStore(), getSnoozeStore()]);
  const owner = await ps?.ownerOf(p.data.endpoint);
  if (!sn || !owner) return NextResponse.json({ error: "Not subscribed" }, { status: 404 });
  const dueAt = Date.now() + SNOOZE_MS;
  await sn.set({ endpoint: p.data.endpoint, owner, dueAt, kind: "due" });
  return NextResponse.json({ ok: true, dueAt });
}
