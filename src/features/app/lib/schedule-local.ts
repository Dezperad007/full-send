import { NEVER, nextRun, upcomingRuns, type Cadence } from "@/features/app/lib/schedule";
import { fromBaseUnits, toBaseUnits, uid } from "@/features/app/lib/format";
import type { ChainKey } from "@/features/app/lib/chains";
import type { ResolvedRecipient, TokenAsset, TransferLine } from "@/features/app/lib/types";

/** A device-local recurring reminder (works with any wallet, no server needed). Never auto-executes. */
export type LocalSchedule = {
  id: string;
  mode: "reminder" | "permission" | "delegated";
  /** Privy Auto-send hard total cap, base units. */
  totalCap?: string;
  maxRuns?: number;
  /** server id when synced */
  remoteId?: string;
  chain: ChainKey;
  chainId: number;
  /** null = native */
  token: `0x${string}` | null;
  symbol: string;
  decimals: number;
  /** base units per run */
  amount: string;
  recipient: ResolvedRecipient;
  cadence: Cadence;
  createdAt: number;
  expiresAt: number; // ms
  nextRunAt: number;
  runs: number;
  status: "active" | "paused" | "done" | "revoked";
  lastTx?: string;
  /** Multi-recipient schedule: legs sharing a groupId run together and surface as ONE batch. */
  groupId?: string;
  groupLabel?: string;
  updatedAt?: number;
  /** v3.35: the wallet this reminder belongs to (set when synced to the account). */
  owner?: `0x${string}`;
};

export type ScheduleGroup = { key: string; label: string; legs: LocalSchedule[]; cadence: Cadence; nextRunAt: number; status: LocalSchedule["status"]; mode: LocalSchedule["mode"] };

/** Group legs for display: one card per groupId (single legacy rows are their own group). */
export function groupSchedules(list: LocalSchedule[]): ScheduleGroup[] {
  const m = new Map<string, LocalSchedule[]>();
  for (const s of list) { const k = s.groupId ?? s.id; m.set(k, [...(m.get(k) ?? []), s]); }
  return [...m.entries()].map(([key, legs]) => {
    const live = legs.filter((l) => l.status === "active");
    const status = live.length ? "active" : legs.some((l) => l.status === "paused") ? "paused" : legs[0].status;
    return { key, legs, label: legs[0].groupLabel || (legs.length > 1 ? `${legs.length} recipients` : legs[0].recipient.label), cadence: legs[0].cadence, mode: legs[0].mode, status, nextRunAt: Math.min(...(live.length ? live : legs).map((l) => l.nextRunAt)) };
  }).sort((a, b) => a.nextRunAt - b.nextRunAt);
}

export type ScheduleEnds = { kind: "count"; count: number } | { kind: "date"; at: number };

export function schedulesFromLines(lines: TransferLine[], cadence: Cadence, ends: ScheduleEnds, now: number, mode: LocalSchedule["mode"] = "reminder", groupLabel = ""): { schedules: LocalSchedule[]; errors: string[] } {
  const errors: string[] = [];
  const schedules: LocalSchedule[] = [];
  const once = cadence.freq === "once";
  const c: Cadence = { ...cadence, count: once ? null : ends.kind === "count" ? ends.count : null };
  const hardEnd = now + 366 * 86400_000;
  const expiresAt = once ? Math.min(hardEnd, (cadence.startAt ?? now) + 7 * 86400_000) : Math.min(hardEnd, ends.kind === "date" ? ends.at : hardEnd);
  if (expiresAt <= now) errors.push("End date must be in the future");
  const first = nextRun(c, now);
  if (first === NEVER) errors.push(once ? "Pick a date and time in the future" : "No upcoming run with these settings");
  else if (first > expiresAt) errors.push("The first run falls after the end date");
  const groupId = lines.length > 1 ? `g${uid().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 20)}` : undefined;
  for (const l of lines) {
    if (l.toChain || l.toToken) { errors.push(`${l.asset.symbol} → ${l.recipient.label}: cross-chain sends can't be scheduled yet`); continue; }
    const raw = toBaseUnits(l.amount, l.asset.decimals);
    if (!raw || raw <= 0n) { errors.push(`${l.asset.symbol} → ${l.recipient.label}: enter an amount`); continue; }
    const maxRuns = mode === "delegated" ? (once ? 1 : ends.kind === "count" ? ends.count : upcomingRuns(c, now, 366, { expiresAt: Math.floor(expiresAt / 1000) }).length) : undefined;
    if (mode === "delegated" && (!maxRuns || maxRuns < 1)) { errors.push("Auto-send needs a finite number of sends before the end date"); continue; }
    schedules.push({
      id: uid(), mode, chain: l.asset.chain, chainId: l.asset.chainId, token: l.asset.contractAddress, symbol: l.asset.symbol,
      decimals: l.asset.decimals, amount: raw.toString(), recipient: l.recipient, cadence: c, createdAt: now, expiresAt,
      nextRunAt: first, runs: 0, status: "active", groupId, groupLabel: groupLabel.trim().slice(0, 60) || undefined, updatedAt: now,
      ...(mode === "delegated" && maxRuns ? { maxRuns, totalCap: (raw * BigInt(maxRuns)).toString() } : {}),
    });
  }
  return { schedules: errors.length ? [] : schedules, errors };
}

export function isDue(s: LocalSchedule, now: number) {
  return s.status === "active" && s.nextRunAt <= now && now < s.expiresAt;
}

/** After the user personally reviewed + signed the due send. */
export function markRun(s: LocalSchedule, now: number, tx?: string): LocalSchedule {
  const runs = s.runs + 1;
  const done = s.cadence.freq === "once" || (s.cadence.count != null && runs >= s.cadence.count) || now >= s.expiresAt;
  return { ...s, runs, lastTx: tx ?? s.lastTx, nextRunAt: nextRun(s.cadence, now), status: done ? "done" : s.status };
}

/** Skip this occurrence without sending. */
export function skipRun(s: LocalSchedule, now: number): LocalSchedule {
  return { ...s, nextRunAt: nextRun(s.cadence, now) };
}

/** One-tap prefilled draft for a due schedule. Requires the user to still hold the asset. */
export function prefillFor(s: LocalSchedule, assets: TokenAsset[]): TransferLine | null {
  const a = assets.find((x) => x.chainId === s.chainId && (s.token ? x.contractAddress?.toLowerCase() === s.token.toLowerCase() : x.isNative));
  if (!a) return null;
  return { id: `sched:${s.id}:${uid()}`, asset: a, recipient: s.recipient, amount: fromBaseUnits(BigInt(s.amount), s.decimals) };
}

/** Edit a leg in place (cadence, amount, end, label). Run history is kept; the next run is recomputed. */
export function editSchedule(s: LocalSchedule, e: { cadence?: Cadence; amount?: string; expiresAt?: number; groupLabel?: string }, now: number): LocalSchedule | string {
  const cadence = e.cadence ?? s.cadence;
  const expiresAt = e.expiresAt ?? s.expiresAt;
  if (expiresAt <= now || expiresAt > now + 366 * 86400_000) return "End date must be within a year";
  if (e.amount != null && !/^[1-9]\d*$/.test(e.amount)) return "Enter an amount";
  const nextRunAt = nextRun(cadence, now);
  if (nextRunAt === NEVER || nextRunAt > expiresAt) return "No run left before the end date";
  return { ...s, cadence, expiresAt, amount: e.amount ?? s.amount, groupLabel: e.groupLabel ?? s.groupLabel, nextRunAt, updatedAt: now };
}

/** Upcoming run times for a group, honouring run counts and end date. */
export function groupUpcoming(g: ScheduleGroup, now: number, n = 5): number[] {
  const leg = g.legs.find((l) => l.status === "active") ?? g.legs[0];
  return upcomingRuns(leg.cadence, Math.max(now, leg.nextRunAt - 1), n, { expiresAt: Math.floor(leg.expiresAt / 1000), runsDone: leg.runs });
}

/** The server (si_schedules) copy of a local reminder: what push and the cron job need to nudge on time. */
export function remoteBody(s: LocalSchedule, extra: object = {}) {
  return {
    mode: s.mode, label: "", groupId: s.groupId ?? null, groupLabel: s.groupLabel ?? null, chainId: s.chainId, token: s.token ?? "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE",
    tokenSymbol: s.symbol, decimals: s.decimals, amount: s.amount, recipient: s.recipient.address, recipientLabel: s.recipient.label.slice(0, 80),
    cadence: s.cadence, expiresAt: Math.floor(s.expiresAt / 1000),
    ...(s.mode === "delegated" ? { maxRuns: s.maxRuns, totalCap: s.totalCap, delegated: true } : {}),
    ...extra,
  };
}

/** Live reminders of this wallet that never reached the server (made before sign-in), so no push could ever fire for them. */
export function needsRemote(list: LocalSchedule[], owner: string, now: number): LocalSchedule[] {
  return list.filter((s) => s.mode === "reminder" && !s.remoteId && s.status === "active" && s.nextRunAt !== NEVER && s.expiresAt > now && (!s.owner || s.owner.toLowerCase() === owner.toLowerCase()));
}

/**
 * Which due legs the user actually paid. A fully successful run pays every leg; a partly failed batch only counts the legs whose
 * transfer landed (matched by recipient), so a leg that failed stays due and a leg that landed isn't asked for twice.
 */
export function paidLegIds(legs: LocalSchedule[], ids: Set<string>, run: { ok: boolean; lines: { to?: string; status: string; hash?: string }[] }): Set<string> {
  const due = legs.filter((l) => ids.has(l.id));
  if (run.ok) return new Set(due.map((l) => l.id));
  const landed = new Set(run.lines.filter((l) => l.status === "success" && l.to).map((l) => String(l.to).toLowerCase()));
  return new Set(due.filter((l) => landed.has(l.recipient.address.toLowerCase())).map((l) => l.id));
}
