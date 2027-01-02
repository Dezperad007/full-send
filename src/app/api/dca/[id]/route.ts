import { NextResponse } from "next/server";
import { z } from "@/lib/zod";
import { privateConfig } from "@/config/private-config";
import { dcaPatchSchema } from "@/features/app/lib/dca-schema";
import { guard } from "@/lib/server/guard";
import { getDcaStore } from "@/lib/server/dca-store";
import { sessionAddress } from "@/lib/server/session";
import { notifyOwner } from "@/lib/server/notify";
import { PUSH_COPY } from "@/features/app/lib/push-messages";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const blocked = await guard(req, "dca-update", 30);
  if (blocked) return blocked;
  const owner = await sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return NextResponse.json({ error: "Sign in with your wallet" }, { status: 401 });
  const store = await getDcaStore();
  if (!store) return NextResponse.json({ error: "DCA not configured" }, { status: 503 });
  const { id } = await ctx.params;
  const row = z.string().uuid().safeParse(id).success ? await store.get(id) : null;
  if (!row || row.owner !== owner) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const p = dcaPatchSchema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const action = p.data.action;
  if (action === "pause") {
    if (row.engine !== "privy") return NextResponse.json({ error: "CoW TWAP plans can be cancelled, not paused" }, { status: 400 });
    if (row.status !== "active") return NextResponse.json({ error: "Only active plans can be paused" }, { status: 400 });
    await store.update(id, { status: "paused" });
    void notifyOwner(owner, PUSH_COPY.dcaPaused(), "dca");
  } else if (action === "resume") {
    if (row.status !== "paused") return NextResponse.json({ error: "Only paused plans can be resumed" }, { status: 400 });
    await store.update(id, { status: "active", nextRunAt: Date.now() });
  } else if (action === "cancel") {
    await store.update(id, { status: "cancelled", delegated: false });
    void notifyOwner(owner, row.engine === "cow" ? PUSH_COPY.cowCancelled() : PUSH_COPY.dcaPaused(), "dca");
  } else if (action === "revoke") {
    await store.update(id, { status: "revoked", delegated: false });
    void notifyOwner(owner, PUSH_COPY.dcaRevoked(), "dca");
  }
  const next = await store.get(id);
  return NextResponse.json({ plan: next }, { headers: { "cache-control": "no-store" } });
}
