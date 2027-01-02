import { z } from "@/lib/zod";

/**
 * v3.33 device-data handoff: legacy vercel.app host → canonical host (see config/domains.ts).
 * Browsers keep localStorage per origin, so history, reminders, contacts and the Earn receipt ledger saved on the old
 * address don't exist on the new one. The old site uploads an allowlisted copy to /api/handoff under the user's wallet
 * session (one signature, no gas); the new site downloads it under the same wallet's session, merges, then deletes it.
 * Wallet-bound on both ends, so nobody can plant data in someone else's app or read theirs. No secrets are moved
 * (session tokens live in sessionStorage and are never included).
 */
export const HANDOFF_VERSION = 1;
export const HANDOFF_MAX_BYTES = 400_000;
export const HANDOFF_TTL_MS = 14 * 86400_000;
export const HANDOFF_SENT_KEY = "sendit:handoff:sent";
export const HANDOFF_DONE_KEY = "sendit:handoff:done";

/** Keys we move, and how they merge. */
export const LIST_KEYS = {
  "sendit:history:v2": "id",
  "sendit:schedules": "id",
  "sendit_address_book": "address",
  "sendit:crews": "id",
} as const;
const FLAG_KEYS = ["sendit:onboarded", "sendit:guideSeen"] as const;
const LEDGER_KEY = /^si-earn2:0x[0-9a-f]{40}:0x[0-9a-f]{40}$/;

export const isHandoffKey = (k: string) => k in LIST_KEYS || (FLAG_KEYS as readonly string[]).includes(k) || LEDGER_KEY.test(k);

export const handoffSchema = z.object({
  v: z.literal(HANDOFF_VERSION),
  at: z.number().int().positive(),
  items: z.record(z.string().max(120), z.string().max(HANDOFF_MAX_BYTES)).refine((o) => Object.keys(o).length <= 64 && Object.keys(o).every(isHandoffKey), "unexpected key"),
});
export type Handoff = z.infer<typeof handoffSchema>;

type Store = Pick<Storage, "getItem" | "setItem" | "key" | "length">;

/** Allowlisted local data worth moving; null when there's nothing. */
export function collectHandoff(s: Store, now = Date.now()): Handoff | null {
  const items: Record<string, string> = {};
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (!k || !isHandoffKey(k)) continue;
    const v = s.getItem(k);
    if (v == null || v === "" || v === "[]" || v === "false") continue;
    items[k] = v;
  }
  const meaningful = Object.keys(items).some((k) => !(FLAG_KEYS as readonly string[]).includes(k));
  return meaningful ? { v: HANDOFF_VERSION, at: now, items } : null;
}

const parseList = (v: string | null): Record<string, unknown>[] => {
  try { const j = JSON.parse(v ?? "[]") as unknown; return Array.isArray(j) ? j.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []; } catch { return []; }
};

/** Merge into this device's storage. Lists: union, existing entries win. Flags and ledgers: only filled in when missing.
 *  Returns how many list entries were added per key. */
export function mergeHandoff(s: Pick<Storage, "getItem" | "setItem">, h: Handoff): Record<string, number> {
  const added: Record<string, number> = {};
  for (const [k, v] of Object.entries(h.items)) {
    if (k in LIST_KEYS) {
      const by = LIST_KEYS[k as keyof typeof LIST_KEYS];
      const id = (x: Record<string, unknown>) => String(x[by] ?? "").toLowerCase();
      const mine = parseList(s.getItem(k));
      const seen = new Set(mine.map(id));
      const extra = parseList(v).filter((x) => id(x) && !seen.has(id(x)) && (seen.add(id(x)), true));
      if (!extra.length) continue;
      let merged = [...mine, ...extra];
      if (k === "sendit:history:v2") merged = merged.sort((a, b) => Number(b.timestamp ?? 0) - Number(a.timestamp ?? 0));
      s.setItem(k, JSON.stringify(merged));
      added[k] = extra.length;
    } else if (s.getItem(k) == null) {
      s.setItem(k, v);
    }
  }
  return added;
}

export function handoffSummary(added: Record<string, number>): string {
  const n = (k: keyof typeof LIST_KEYS) => added[k] ?? 0;
  const parts = [
    n("sendit:history:v2") && `${n("sendit:history:v2")} history item${n("sendit:history:v2") === 1 ? "" : "s"}`,
    n("sendit:schedules") && `${n("sendit:schedules")} scheduled send${n("sendit:schedules") === 1 ? "" : "s"}`,
    n("sendit_address_book") && `${n("sendit_address_book")} contact${n("sendit_address_book") === 1 ? "" : "s"}`,
    n("sendit:crews") && `${n("sendit:crews")} crew${n("sendit:crews") === 1 ? "" : "s"}`,
  ].filter(Boolean);
  return parts.length ? `Brought over ${parts.join(", ")}.` : "Everything was already here.";
}
