import { NextResponse } from "next/server";
import { z } from "@/lib/zod";
import { privateConfig } from "@/config/private-config";
import {nextRun, type Cadence} from "@/features/app/lib/schedule";
import { cadenceSchema } from "@/features/app/lib/schedule-schema";
import { editPatch } from "@/lib/server/schedule-edit";
import { guard } from "@/lib/server/guard";
import { getStore } from "@/lib/server/schedule-store";
import { sessionAddress } from "@/lib/server/session";
import { notifyOwner } from "@/lib/server/notify";
import { PUSH_COPY } from "@/features/app/lib/push-messages";

export const dynamic = "force-dynamic";

const patch = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["pause", "resume", "revoke", "skip"]) }),
  /** For "done" on a reminder: the tx the user signed themselves */
  z.object({ action: z.literal("done"), tx: z.string().regex(/^0x[0-9a-fA-F]{64}$/).optional() }),
  z.object({
    action: z.literal("edit"),
    cadence: cadenceSchema.optional(),
    amount: z.string().regex(/^[1-9]\d{0,40}$/).optional(),
    label: z.string().max(60).optional(),
    groupLabel: z.string().max(60).nullable().optional(),
    expiresAt: z.coerce.number().int().positive().optional(),
  }),
]);

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const blocked = await guard(req, "schedules-update", 30);
  if (blocked) return blocked;
  const owner = await sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return NextResponse.json({ error: "Sign in with your wallet" }, { status: 401 });
  const store = await getStore();
  if (!store) return NextResponse.json({ error: "Schedules not configured" }, { status: 503 });
  const { id } = await ctx.params;
  const row = z.string().uuid().safeParse(id).success ? await store.get(id) : null;
  // Same 404 for "not yours" and "doesn't exist" (no enumeration).
  if (!row || row.owner !== owner) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const p = patch.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const now = Date.now();
  switch (p.data.action) {
    case "pause": if (row.status !== "active") return NextResponse.json({ error: "Only active schedules can pause" }, { status: 409 });
      await store.update(id, { status: "paused", dueSince: null }); break;
    // A due reminder already has its next run queued → skipping just clears it; otherwise skip the upcoming run.
    case "skip":
      if (row.mode !== "reminder") return NextResponse.json({ error: "Only reminder schedules can skip a run" }, { status: 409 });
      await store.update(id, row.dueSince ? { dueSince: null } : { nextRunAt: nextRun(row.cadence as Cadence, Math.max(now, row.nextRunAt)) });
      break;
    case "edit": {
      if (row.status === "revoked" || row.status === "done") return NextResponse.json({ error: "This schedule has ended" }, { status: 409 });
      const r = editPatch(row, p.data, now);
      if (r.error) return NextResponse.json({ error: r.error }, { status: 400 });
      await store.update(id, r.patch!);
      break;
    }
    case "resume": if (row.status !== "paused") return NextResponse.json({ error: "Only paused schedules can resume" }, { status: 409 });
      await store.update(id, { status: "active", nextRunAt: nextRun(row.cadence as Cadence, now), dueSince: null }); break;
    case "revoke":
      await store.update(id, { status: "revoked", dueSince: null, permission: null, delegated: false });
      if (row.mode === "delegated") void notifyOwner(owner, PUSH_COPY.autoSendStopped(), "autoSend");
      break;
    case "done": {
      if (row.mode !== "reminder") return NextResponse.json({ error: "Only reminder schedules can be marked done" }, { status: 409 });
      const runs = row.runs + 1;
      const finished = row.maxRuns != null && runs >= row.maxRuns;
      await store.update(id, { runs, dueSince: null, lastTx: p.data.tx ?? null, status: finished ? "done" : row.status, nextRunAt: nextRun(row.cadence as Cadence, now) });
      break;
    }
  }
  return NextResponse.json({ ok: true });
}
