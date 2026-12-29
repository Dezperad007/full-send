import "server-only";
import { PUSH_COPY, type PushMessage } from "@/features/app/lib/push-messages";
import type { DcaRunReport } from "@/lib/server/dca-runner";
import type { AutoSendReport } from "@/lib/server/auto-send-runner";
import { notifyOwner } from "@/lib/server/notify";
import { getMarkStore, takeMark } from "@/lib/server/alert-marks";
import type { DcaStore } from "@/lib/server/dca-store";

const HOUR = 60 * 60_000;

export function dcaMessageFor(r: DcaRunReport): PushMessage | null {
  if (r.outcome === "failed") {
    if (/delegat|signer|revok/i.test(r.error ?? "")) return PUSH_COPY.dcaRevoked();
    return PUSH_COPY.dcaFailed();
  }
  if (r.outcome === "done") {
    if (/cap/i.test(r.error ?? "")) return PUSH_COPY.dcaCap();
    if (/expir/i.test(r.error ?? "")) return PUSH_COPY.dcaExpired();
    return PUSH_COPY.dcaFinished();
  }
  if (r.outcome === "executed") return PUSH_COPY.dcaDigest();
  return null;
}

export function autoSendMessageFor(r: AutoSendReport): PushMessage | null {
  if (r.outcome === "executed") return PUSH_COPY.autoSendExecuted();
  if (r.outcome === "failed") return PUSH_COPY.autoSendFailed();
  if (r.outcome === "done") {
    if (/cap/i.test(r.error ?? "")) return PUSH_COPY.autoSendCap();
    if (/max send/i.test(r.error ?? "")) return PUSH_COPY.autoSendMax();
    if (/end date|ended|expir/i.test(r.error ?? "")) return PUSH_COPY.autoSendExpired();
    if (/revok|not approved|not active/i.test(r.error ?? "")) return PUSH_COPY.autoSendStopped();
    return PUSH_COPY.autoSendMax();
  }
  return null;
}

export async function notifyDcaReports(report: DcaRunReport[], now = Date.now()): Promise<number> {
  const marks = await getMarkStore();
  let n = 0;
  for (const r of report) {
    if (!r.owner) continue;
    const msg = dcaMessageFor(r);
    if (!msg) continue;
    if (r.outcome === "executed") {
      if (!marks || !(await takeMark(marks, r.owner, "dca-digest", r.id, now, HOUR))) continue;
    }
    const out = await notifyOwner(r.owner, msg, "dca", { now });
    if (out.sent || out.fc) n++;
  }
  return n;
}

export async function notifyAutoSendReports(report: AutoSendReport[], now = Date.now()): Promise<number> {
  let n = 0;
  for (const r of report) {
    if (!r.owner) continue;
    const msg = autoSendMessageFor(r);
    if (!msg) continue;
    const out = await notifyOwner(r.owner, msg, "autoSend", { now });
    if (out.sent || out.fc) n++;
  }
  return n;
}

export type CowOrderSnap = { id?: string; hash?: string; status?: string; executedParts?: number; totalParts?: number };

export async function fetchCowOrders(owner: string, chainId: number): Promise<CowOrderSnap[]> {
  const queries = [
    `query($owner: String!, $chain: Int!) { twapOrders(where: { resolvedOwner: $owner, chainId: $chain }, limit: 25) { id hash status executedParts totalParts } }`,
    `query($owner: String!, $chain: Int!) { twapOrders(where: { resolvedOwner: $owner, chainId: $chain }, limit: 25) { id status executedParts totalParts } }`,
  ];
  for (const query of queries) {
    try {
      const r = await fetch("https://programmatic-orders.cow.fi/graphql", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ query, variables: { owner: owner.toLowerCase(), chain: chainId } }),
        signal: AbortSignal.timeout(8_000),
        cache: "no-store",
      });
      const j = (await r.json().catch(() => ({}))) as { data?: { twapOrders?: CowOrderSnap[] }; errors?: unknown };
      if (r.ok && !j.errors && Array.isArray(j.data?.twapOrders)) return j.data!.twapOrders!;
    } catch { /* try next query */ }
  }
  return [];
}

export function matchCowOrder(plan: { cowOrderHash: string | null; owner: string }, orders: CowOrderSnap[]): CowOrderSnap | null {
  const hash = plan.cowOrderHash?.toLowerCase();
  if (hash) {
    const hit = orders.find((o) => (o.hash ?? o.id ?? "").toLowerCase() === hash || (o.id ?? "").toLowerCase().includes(hash.slice(2, 18)));
    if (hit) return hit;
  }
  return orders.length === 1 ? orders[0]! : null;
}

export async function tickCowPlans(store: DcaStore, now = Date.now(), fetchOrders: typeof fetchCowOrders = fetchCowOrders): Promise<{ checked: number; notified: number }> {
  const marks = await getMarkStore();
  const plans = await store.listActiveCow(40);
  let notified = 0;
  const byKey = new Map<string, CowOrderSnap[]>();
  for (const p of plans) {
    if (now >= p.expiresAt) {
      await store.update(p.id, { status: "done" });
      const out = await notifyOwner(p.owner, PUSH_COPY.cowExpired(), "dca", { now });
      if (out.sent || out.fc) notified++;
      continue;
    }
    const key = `${p.owner}:${p.chainId}`;
    if (!byKey.has(key)) byKey.set(key, await fetchOrders(p.owner, p.chainId));
    const order = matchCowOrder(p, byKey.get(key) ?? []);
    if (!order) continue;
    const status = String(order.status ?? "").toLowerCase();
    const filled = Number(order.executedParts ?? 0);
    if (status === "cancelled" || status === "canceled") {
      await store.update(p.id, { status: "cancelled", cowSeenParts: filled });
      const out = await notifyOwner(p.owner, PUSH_COPY.cowCancelled(), "dca", { now });
      if (out.sent || out.fc) notified++;
      continue;
    }
    if (status === "completed" || (order.totalParts != null && filled >= order.totalParts && filled > 0)) {
      await store.update(p.id, { status: "done", runs: filled, cowSeenParts: filled });
      const out = await notifyOwner(p.owner, PUSH_COPY.cowCompleted(), "dca", { now });
      if (out.sent || out.fc) notified++;
      continue;
    }
    if (filled > (p.cowSeenParts ?? 0)) {
      await store.update(p.id, { runs: filled, cowSeenParts: filled });
      if (marks && await takeMark(marks, p.owner, "cow-digest", p.id, now, HOUR)) {
        const out = await notifyOwner(p.owner, PUSH_COPY.cowFilled(), "dca", { now });
        if (out.sent || out.fc) notified++;
      }
    }
  }
  return { checked: plans.length, notified };
}
