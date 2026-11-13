/**
 * Recipient safety: flags first-time recipients and address-poisoning
 * lookalikes (same leading/trailing hex as a known address, different middle).
 */
import { getAddress, isAddress } from "viem";
import type { AddressBookEntry, HistoryEntry } from "@/features/app/lib/types";
import type { ActivityItem } from "@/features/app/lib/activity";

export type RecipientFlag = "new" | "lookalike" | "self" | "known";

export type RecipientCheck = {
  address: `0x${string}`;
  checksum: string;
  flags: RecipientFlag[];
  /** Known address this one imitates (for lookalikes). */
  resembles?: string;
};

export function knownAddresses(history: HistoryEntry[], book: AddressBookEntry[]): Set<string> {
  const s = new Set<string>();
  for (const c of Array.isArray(book) ? book : []) s.add(c.address.toLowerCase());
  for (const h of Array.isArray(history) ? history : []) {
    if (h.demo) continue;
    for (const l of h.lines) if (l.to && l.status === "success") s.add(l.to.toLowerCase());
  }
  return s;
}

/** Same first 4 + last 4 hex chars but a different address = classic poisoning pattern. */
export function isLookalike(a: string, b: string): boolean {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x === y || x.length !== 42 || y.length !== 42) return false;
  return x.slice(2, 6) === y.slice(2, 6) && x.slice(-4) === y.slice(-4);
}

export function checkRecipient(address: string, known: Set<string>, self?: string): RecipientCheck {
  if (!isAddress(address)) throw new Error("Invalid address");
  const lower = address.toLowerCase();
  const flags: RecipientFlag[] = [];
  let resembles: string | undefined;
  if (self && lower === self.toLowerCase()) flags.push("self");
  if (known.has(lower)) flags.push("known");
  else {
    flags.push("new");
    for (const k of known) {
      if (isLookalike(lower, k)) {
        flags.push("lookalike");
        resembles = getAddress(k);
        break;
      }
    }
  }
  return { address: lower as `0x${string}`, checksum: getAddress(address), flags, resembles };
}

// ───────── v3.40: onchain-aware checks (warnings only — nothing here blocks a send)

const STABLE = new Set(["USDC", "USDT", "DAI", "EURC", "USDS", "USDBC", "PYUSD", "USDE"]);
/** A transfer nobody would send on purpose: zero, or under $1 of a stablecoin / a speck of anything else. */
export function isDustTransfer(x: Pick<ActivityItem, "amount" | "decimals" | "symbol">): boolean {
  let units: number;
  try { units = Number(BigInt(x.amount)) / 10 ** Math.min(Math.max(x.decimals, 0), 36); } catch { return false; }
  if (units === 0) return true;
  return STABLE.has(x.symbol.toUpperCase()) ? units < 1 : units < 0.0001;
}

export const DUST_WINDOW_MS = 45 * 86_400_000;

export type SafetyContext = {
  /** Every address the user has sent to or saved: contacts, synced history, and (when loaded) onchain outgoing transfers. */
  known: Set<string>;
  /** Where each known address came from, for the message ("your contact mom", "a past payment", "an earlier onchain transfer"). */
  origin: Map<string, { kind: "contact" | "history" | "onchain"; label?: string }>;
  /** Addresses that recently sent this wallet a dust / zero-value transfer (poisoning bait), with when. */
  dust: Map<string, number>;
  /** True once onchain data was folded in (so the UI can say "checked onchain history too"). */
  onchain: boolean;
};

/** Contacts + synced history + (optionally) the public onchain activity feed → one context for `assessRecipient`. */
export function buildSafetyContext(o: { history: HistoryEntry[]; book: AddressBookEntry[]; activity?: ActivityItem[] | null; now?: number }): SafetyContext {
  const now = o.now ?? Date.now();
  const origin: SafetyContext["origin"] = new Map();
  const known = new Set<string>();
  const add = (a: string, kind: "contact" | "history" | "onchain", label?: string) => {
    const k = a.toLowerCase();
    known.add(k);
    const cur = origin.get(k);
    if (!cur || (kind === "contact" && cur.kind !== "contact")) origin.set(k, { kind, label });
  };
  for (const c of Array.isArray(o.book) ? o.book : []) add(c.address, "contact", c.label);
  for (const a of knownAddresses(o.history, [])) if (!known.has(a)) add(a, "history");
  const dust = new Map<string, number>();
  for (const x of Array.isArray(o.activity) ? o.activity : []) {
    const cp = x.counterparty.toLowerCase();
    if (x.dir === "out") { if (!isDustTransfer(x) && !known.has(cp)) add(cp, "onchain"); continue; }
    const when = x.ts ?? 0;
    if (isDustTransfer(x) && (!when || now - when <= DUST_WINDOW_MS)) dust.set(cp, Math.max(dust.get(cp) ?? 0, when));
  }
  return { known, origin, dust, onchain: Array.isArray(o.activity) };
}

export type RecipientAssessment = RecipientCheck & {
  /** Label of the known address this one imitates, if it came from a contact. */
  resemblesLabel?: string;
  resemblesKind?: "contact" | "history" | "onchain";
  /** This exact address recently sent you a tiny/zero transfer you didn't ask for. */
  sentYouDust?: boolean;
  /** It's a look-alike AND it sent you dust: the textbook address-poisoning attack. */
  poisoning: boolean;
};

export function assessRecipient(address: string, ctx: SafetyContext, self?: string): RecipientAssessment {
  const base = checkRecipient(address, ctx.known, self);
  const lower = base.address;
  const out: RecipientAssessment = { ...base, poisoning: false };
  if (base.resembles) {
    const o = ctx.origin.get(base.resembles.toLowerCase());
    out.resemblesLabel = o?.label;
    out.resemblesKind = o?.kind;
  }
  if (ctx.dust.has(lower) && !ctx.known.has(lower)) out.sentYouDust = true;
  out.poisoning = base.flags.includes("lookalike") && !!out.sentYouDust;
  return out;
}

/** Plain-English, non-blocking warnings for one recipient (empty = nothing to say). Keys are stable so a warning can be dismissed per send. */
export function recipientWarnings(a: RecipientAssessment, name: string): { key: string; level: "alert" | "warn" | "info"; text: string }[] {
  const w: { key: string; level: "alert" | "warn" | "info"; text: string }[] = [];
  const short = (x: string) => `${x.slice(0, 6)}…${x.slice(-4)}`;
  if (a.flags.includes("self")) return w;
  if (a.poisoning) {
    w.push({ key: `${a.address}:poison`, level: "alert", text: `Possible address-poisoning: this address looks almost the same as ${a.resemblesLabel ? `your contact ${a.resemblesLabel}` : `one you've used before (${short(a.resembles ?? "")})`} and it recently sent you a tiny or zero-value transfer. Scammers do this hoping you copy it from your history. Check every character against a trusted source.` });
  } else if (a.flags.includes("lookalike")) {
    w.push({ key: `${a.address}:lookalike`, level: "alert", text: `${name} starts and ends like ${a.resemblesLabel ? `your contact ${a.resemblesLabel}` : `an address you've used before (${short(a.resembles ?? "")})`} but is a different address. If you meant that one, this is the wrong address.` });
  } else if (a.sentYouDust) {
    w.push({ key: `${a.address}:dust`, level: "warn", text: `${name} recently sent you a tiny or zero-value transfer you didn't ask for. That's a common trick to get you to copy the address later. Only continue if you know who this is.` });
  }
  if (a.flags.includes("new")) w.push({ key: `${a.address}:new`, level: "info", text: `First time sending to ${name}: you haven't paid this address before. Make sure it's the right one.` });
  return w;
}
