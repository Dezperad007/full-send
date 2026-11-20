/** Hand-written share copy per card kind. Pure, deterministic by variant seed. No hype, no shilling. */
import { CHAINS, type ChainKey } from "@/features/app/lib/chains";

export type ShareKind = "send" | "swap" | "trade" | "bridge" | "plan" | "milestone" | "earn";

type CopyInput = {
  k: ShareKind;
  count: number;
  chains: ChainKey[];
  target: string | null;
  usd: number | null;
  from?: string[];
  dest?: ChainKey | null;
  cad?: string | null;
  /** confirmations the wallet really asked for; "one signature" is only said when this is exactly 1 */
  sg?: number | null;
};

const name = (c: ChainKey) => CHAINS[c].name;
const list = (xs: string[]) => (xs.length <= 1 ? xs[0] ?? "" : `${xs.slice(0, -1).join(", ")} & ${xs[xs.length - 1]}`);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const fmtUsd = (u: number) => `$${u >= 1000 ? u.toLocaleString("en-US", { maximumFractionDigits: 0 }) : u.toFixed(2)}`;
const CAD: Record<string, string> = { daily: "every day", weekly: "every week", biweekly: "every two weeks", monthly: "every month", once: "on a set date" };

/** Template table. Each entry receives resolved fragments. */
export const TEMPLATES: Record<ShareKind, ((f: Frags) => string)[]> = {
  send: [
    (f) => f.n === 1 ? `Sent${f.amtSp} ${f.where}. Reviewed first, then landed. Full Send.` : `${plural(f.n, "transfer")}, ${f.whereShort}, one review${f.one ? ", one signature" : ""}${f.amtDash}. That's a Full Send.`,
    (f) => f.n === 1 ? `One payment out the door${f.amtDash} ${f.where}. No tab juggling.` : `Paid ${plural(f.n, "wallet")} off one review${f.amtDash}. No copy-paste marathon.`,
    (f) => `Batched ${plural(f.n, "payment")} ${f.where}${f.amtDash}. Every fee shown before I signed.`,
    (f) => `One review. ${plural(f.n, "transfer")}${f.amtDash}. Full Send handled the rest.`,
  ],
  swap: [
    (f) => `Swept ${f.fromList} into ${f.to}${f.amtDash}. One review${f.one ? ", one signature" : ""}.`,
    (f) => `Consolidated ${plural(f.n, "token")} into ${f.to} ${f.where}${f.amtDash}. Clean wallet, one review.`,
    (f) => `${f.fromArrow} → ${f.to}${f.amtDash}. Batched, routed, settled with Full Send.`,
  ],
  trade: [
    (f) => `Picked up ${f.to} ${f.where}${f.amtDash}. Found it, reviewed it, sent it.`,
    (f) => `New position: ${f.to}${f.amtDash}. Every fee on screen before signing — as it should be.`,
    (f) => `Bought ${f.to} ${f.where}${f.amtDash}. Browse, tap, done.`,
  ],
  bridge: [
    (f) => `Moved ${f.what} from ${f.a} to ${f.b}${f.amtDash}. One review, no bridge-hopping.`,
    (f) => `${f.a} → ${f.b}${f.amtDash}. Cross-chain, ${f.one ? "single signature" : "one review"}.`,
    (f) => `Crossed chains without the usual ceremony: ${f.a} → ${f.b}${f.amtDash}.`,
  ],
  plan: [
    (f) => `Payments on a schedule: ${plural(f.n, "recipient")}, ${f.cad}${f.whereComma}. Full Send keeps time.`,
    (f) => `Payday, but planned. ${plural(f.n, "recipient")} ${f.cad}${f.amtDash}.`,
    (f) => `Set up a recurring send — ${f.cad}, ${plural(f.n, "recipient")}${f.whereComma}. One less thing to remember.`,
  ],
  milestone: [
    (f) => `${f.n} sends and counting with Full Send. Every one reviewed first.`,
    (f) => `Milestone: ${plural(f.n, "transaction")} ${f.where}. Full Send.`,
  ],
  earn: [
    (f) => `Parked ${f.to} on Base with Full Send Earn. Yield isn't guaranteed — I reviewed it first.`,
    (f) => `Put ${f.to} to work on Base with Full Send Earn. Yield isn't guaranteed.`,
    (f) => `Deposited ${f.to} into Earn on Base. I reviewed it; yield can change or go to zero.`,
  ],
};

type Frags = {
  n: number; to: string; fromList: string; fromArrow: string; what: string; a: string; b: string; cad: string;
  where: string; whereShort: string; whereComma: string; amtDash: string; amtSp: string;
  /** exactly one wallet signature was used */
  one: boolean;
};

export function frags(c: CopyInput, showAmount: boolean): Frags {
  const chains = c.chains.map(name);
  const amt = showAmount && c.usd ? fmtUsd(c.usd) : "";
  const where = chains.length > 1 ? `across ${chains.length} chains` : chains[0] ? `on ${chains[0]}` : "onchain";
  const from = c.from ?? [];
  const to = c.target ?? "one token";
  const a = chains[0] ?? "one chain";
  const b = c.dest ? name(c.dest) : chains[1] ?? "another";
  return {
    n: c.count, to, a, b,
    fromList: from.length ? list(from.slice(0, 3)) + (from.length > 3 ? " & more" : "") : plural(c.count, "token"),
    fromArrow: from.length ? from.slice(0, 3).join(" + ") : plural(c.count, "token"),
    what: from.length ? list(from.slice(0, 2)) : c.target ?? "funds",
    cad: CAD[c.cad ?? ""] ?? "on repeat",
    where, whereShort: chains.length > 1 ? `${chains.length} chains` : chains[0] ?? "one chain",
    whereComma: chains.length ? `, ${where}` : "",
    amtDash: amt ? ` — ${amt}` : "",
    amtSp: amt ? ` ${amt}` : "",
    one: c.sg === 1,
  };
}

export function pickCopy(c: CopyInput, showAmount: boolean, v: number): string {
  const t = TEMPLATES[c.k];
  return t[Math.abs(v) % t.length](frags(c, showAmount)).replace(/\s+/g, " ").trim();
}

export const copyCount = (k: ShareKind) => TEMPLATES[k].length;


/** Invite / referral post text. Honest about signatures: never claims "one signature" as a guarantee. */
export const INVITE_LINES = [
  "Paying a few people, sweeping dust, or crossing chains? Full Send does it in one review, with as few signatures as your wallet allows. Here's my invite:",
  "Batch sends, swaps and scheduled payments — you review first, then sign. Here's my invite to Full Send:",
  "Send to a few people, swap, or schedule a payment. One review, as few signatures as your wallet allows. Here's my invite:",
];


/** X counts each URL as this many characters (t.co), regardless of its real length. */
export const X_URL_WEIGHT = 23;

/** Length of a post as X will count it: caption + a space + one URL. */
export function xPostLength(text: string, url?: string | null): number {
  return url ? text.length + 1 + X_URL_WEIGHT : text.length;
}

/**
 * On-demand app pitch (header share). Pithy, honest: no guaranteed single signature,
 * no promised yield, no Farcaster or Solana. Kept short enough for an X post + link.
 */
export const PITCH_LINES = [
  "Full Send: batch-pay many wallets in one review, with as few signatures as yours allows. Swap or bridge, schedule payments, earn on Base (Morpho, Aave — yield isn't guaranteed). Contacts and sleek receipts.",
  "Pay a group, swap or bridge, schedule sends, earn on Base via Morpho or Aave (yield isn't guaranteed), keep contacts, share a clean receipt. You review first. Full Send.",
  "One review to send to many wallets, swap, or bridge. Schedule payments, earn on Base — yield isn't guaranteed — and share a receipt. As few signatures as your wallet allows. Full Send.",
];
