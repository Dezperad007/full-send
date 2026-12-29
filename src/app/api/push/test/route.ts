import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { guard } from "@/lib/server/guard";
import { sessionAddress } from "@/lib/server/session";
import { getPushStore, notifyMessages, pushConfigured, webPushSender } from "@/lib/server/push";
import { PUSH_COPY } from "@/features/app/lib/push-messages";

export const dynamic = "force-dynamic";

/** Sent right after the owner turns alerts on, so they see the real thing once. Only goes to the signed-in wallet's own devices. */
export async function POST(req: Request) {
  const blocked = await guard(req, "push-test", 3);
  if (blocked) return blocked;
  const owner = await sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return NextResponse.json({ error: "Sign in with your wallet first" }, { status: 401 });
  const [ps, send] = await Promise.all([getPushStore(), webPushSender()]);
  if (!pushConfigured() || !ps || !send) return NextResponse.json({ error: "Push isn't configured on this deployment" }, { status: 503 });
  const r = await notifyMessages(ps, send, new Map([[owner, PUSH_COPY.test()]]));
  if (!r.sent && !r.pruned) return NextResponse.json({ ok: false, error: r.failed ? "The sample couldn't be delivered. Try turning alerts off and on again." : "No device is subscribed for alerts yet.", ...r }, { status: 502 });
  return NextResponse.json({ ok: true, ...r });
}
