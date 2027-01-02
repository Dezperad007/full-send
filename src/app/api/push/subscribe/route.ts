import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { guard } from "@/lib/server/guard";
import { sessionAddress } from "@/lib/server/session";
import { getPushStore, pushConfigured, subscriptionSchema } from "@/lib/server/push";

export const dynamic = "force-dynamic";

async function auth(req: Request) {
  const blocked = await guard(req, "push", 10);
  if (blocked) return { error: blocked } as const;
  if (!pushConfigured()) return { error: NextResponse.json({ error: "Push isn't configured on this deployment" }, { status: 503 }) } as const;
  const owner = await sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return { error: NextResponse.json({ error: "Sign in with your wallet first" }, { status: 401 }) } as const;
  const store = await getPushStore();
  if (!store) return { error: NextResponse.json({ error: "Push needs a database" }, { status: 503 }) } as const;
  return { owner, store } as const;
}

export async function POST(req: Request) {
  const a = await auth(req);
  if ("error" in a) return a.error;
  const p = subscriptionSchema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid subscription" }, { status: 400 });
  const saved = await a.store.save({ endpoint: p.data.endpoint, owner: a.owner, p256dh: p.data.keys.p256dh, auth: p.data.keys.auth });
  if (!saved) return NextResponse.json({ error: "This device is already linked to another account" }, { status: 409 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const a = await auth(req);
  if ("error" in a) return a.error;
  const p = subscriptionSchema.pick({ endpoint: true }).safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid" }, { status: 400 });
  await a.store.remove(p.data.endpoint, a.owner);
  return NextResponse.json({ ok: true });
}
