/**
 * Shareable "launch card" params. Strictly shaped (no free text) so a shared card can't carry phishing copy.
 * Amounts are OMITTED unless the user explicitly opts in. Recipient addresses are never encoded.
 */
import { CHAINS, type ChainKey } from "@/features/app/lib/chains";
import { pickCopy, type ShareKind } from "@/features/app/lib/share-copy";

export type { ShareKind } from "@/features/app/lib/share-copy";
export type Cadence = "daily" | "weekly" | "biweekly" | "monthly" | "once";

export type LaunchCard = {
  k: ShareKind;
  count: number;
  chains: ChainKey[];
  target: string | null;
  usd: number | null;
  /** Source token symbols (swap/trade), max 4. */
  from?: string[];
  /** Destination chain (bridge / cross-chain swap). */
  dest?: ChainKey | null;
  /** Plan cadence. */
  cad?: Cadence | null;
  /** Copy variant seed (rotates templates). */
  v?: number;
  /** Target token contract for its logo (chain + address, public data only). */
  ta?: { c: ChainKey; a: string } | null;
  /** Plan: next run date "YYYY-MM-DD" (shown on the card only when details are opted in). */
  nx?: string | null;
  /** Wallet confirmations this run really used (1..99). Cards only say "one signature" when this is 1; absent = no claim. */
  sg?: number | null;
};

export const SHARE_KINDS: ShareKind[] = ["send", "swap", "trade", "bridge", "plan", "milestone", "earn"];
const CHAIN_KEYS = Object.keys(CHAINS) as ChainKey[];
const CADS: Cadence[] = ["daily", "weekly", "biweekly", "monthly", "once"];
const SYM = /^[A-Z0-9]{1,10}$/;
const isChain = (x: unknown): x is ChainKey => CHAIN_KEYS.includes(x as ChainKey);
/** Strict calendar date, "YYYY-MM-DD" (no free text). */
export function validDay(x: unknown): x is string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof x === "string" ? x : "");
  if (!m) return false;
  const t = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return t.getUTCFullYear() === Number(m[1]) && t.getUTCMonth() === Number(m[2]) - 1 && t.getUTCDate() === Number(m[3]);
}

/** Next-run calendar day (YYYY-MM-DD) in the plan's own timezone, or null when there is no upcoming run. Shown on a card only if the user opts in. */
export function nextDay(ms: number, tz: string): string | null {
  if (!Number.isFinite(ms) || ms >= Number.MAX_SAFE_INTEGER) return null;
  const fmt = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  try { return fmt(tz); } catch { return fmt("UTC"); }
}

/** `showDate` is its own opt-in (plan next-run date), separate from the dollar amount. */
export function launchQuery(c: LaunchCard, showAmount: boolean, showDate = false): string {
  const q = new URLSearchParams({ k: c.k, c: String(Math.min(Math.max(1, Math.floor(c.count)), 999)) });
  const ch = [...new Set(c.chains)].filter(isChain).slice(0, 6);
  if (ch.length) q.set("ch", ch.join(","));
  if (c.target && SYM.test(c.target.toUpperCase())) q.set("t", c.target.toUpperCase());
  const from = [...new Set((c.from ?? []).map((s) => s.toUpperCase()))].filter((s) => SYM.test(s)).slice(0, 4);
  if (from.length) q.set("f", from.join(","));
  if (c.dest && isChain(c.dest)) q.set("d", c.dest);
  if (c.cad && CADS.includes(c.cad)) q.set("cad", c.cad);
  if (c.ta && isChain(c.ta.c) && /^0x[0-9a-fA-F]{40}$/.test(c.ta.a)) q.set("ta", `${c.ta.c}:${c.ta.a.toLowerCase()}`);
  if (typeof c.v === "number" && Number.isFinite(c.v)) q.set("v", String(Math.abs(Math.floor(c.v)) % 100));
  if (showAmount && c.usd !== null && Number.isFinite(c.usd) && c.usd > 0) q.set("usd", c.usd.toFixed(2));
  if (c.k !== "plan" && c.k !== "milestone" && typeof c.sg === "number" && Number.isInteger(c.sg) && c.sg >= 1 && c.sg <= 99) q.set("sg", String(c.sg));
  if (showDate && c.k === "plan" && validDay(c.nx)) q.set("nx", c.nx);
  return q.toString();
}

export function parseLaunch(sp: URLSearchParams): Required<LaunchCard> {
  const kRaw = sp.get("k") as ShareKind;
  const k = SHARE_KINDS.includes(kRaw) ? kRaw : "send";
  const n = parseInt(sp.get("c") ?? "1", 10);
  const chains = (sp.get("ch") ?? "").split(",").filter(isChain).slice(0, 6);
  const t = (sp.get("t") ?? "").toUpperCase();
  const u = sp.has("usd") ? parseFloat(sp.get("usd")!) : NaN;
  const from = (sp.get("f") ?? "").toUpperCase().split(",").filter((s) => SYM.test(s)).slice(0, 4);
  const d = sp.get("d");
  const cad = sp.get("cad") as Cadence;
  const [tc, tAddr] = (sp.get("ta") ?? "").split(":");
  const v = parseInt(sp.get("v") ?? "0", 10);
  const sg = parseInt(sp.get("sg") ?? "", 10);
  return {
    k,
    count: Number.isFinite(n) ? Math.min(Math.max(1, n), 999) : 1,
    chains,
    target: SYM.test(t) ? t : null,
    usd: Number.isFinite(u) && u > 0 ? Math.min(u, 1e9) : null,
    from,
    dest: isChain(d) ? d : null,
    cad: CADS.includes(cad) ? cad : null,
    v: Number.isFinite(v) ? Math.abs(v) % 100 : 0,
    ta: isChain(tc) && /^0x[0-9a-fA-F]{40}$/.test(tAddr ?? "") ? { c: tc, a: tAddr.toLowerCase() } : null,
    sg: k !== "plan" && k !== "milestone" && Number.isInteger(sg) && sg >= 1 && sg <= 99 ? sg : null,
    nx: k === "plan" && validDay(sp.get("nx")) ? sp.get("nx")! : null,
  };
}

/** Post copy for a card. Rotates across hand-written templates by `v`. */
export function launchText(c: LaunchCard, showAmount: boolean): string {
  return pickCopy(c, showAmount, c.v ?? 0);
}

/** Embed button title per kind (≤32 chars, Farcaster limit). */
export function embedButton(k: ShareKind): string {
  return { send: "Send with Full Send", swap: "Swap on Full Send", trade: "Trade on Full Send", bridge: "Bridge on Full Send", plan: "Plan on Full Send", milestone: "Open Full Send", earn: "Earn with Full Send" }[k];
}

export const xIntent = (text: string, url: string) => `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
export const castIntent = (text: string, url: string) => `https://farcaster.xyz/~/compose?text=${encodeURIComponent(text)}&embeds[]=${encodeURIComponent(url)}`;
