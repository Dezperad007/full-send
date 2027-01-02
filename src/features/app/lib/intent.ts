import { z } from "@/lib/zod";
import { chainFromWord, type ChainKey } from "@/features/app/lib/chains";
import { extractCadence, extractOneTime, isValidTimeZone, parseScheduleStart } from "@/features/app/lib/schedule";
import { cadenceSchema } from "@/features/app/lib/schedule-schema";

const chainField = z
  .string()
  .nullable()
  .optional()
  .transform((v): ChainKey | null => (v ? chainFromWord(v) : null));

/** Shared (client + server) schema for Grok-parsed commands. */
export const amountSchema = z
  .object({
    type: z.enum(["exact", "usd", "percent", "all"]),
    value: z.coerce.number().finite().nonnegative().max(1e15).optional(),
  })
  .refine((a) => a.type !== "percent" || (a.value !== undefined && a.value > 0 && a.value <= 100), { message: "percent must be 0–100" })
  .refine((a) => a.type === "all" || (a.value !== undefined && a.value > 0), { message: "amount required" });

export const intentTransferSchema = z.object({
  token: z.string().min(1).max(20),
  chain: chainField,
  amount: amountSchema,
  recipient: z.string().min(1).max(100),
  /** Cross-chain send: recipient receives on this chain (and optionally as toToken) */
  toChain: chainField,
  toToken: z.string().max(20).nullable().optional(),
});

export const intentSwapSchema = z.object({
  token: z.string().min(1).max(20),
  chain: chainField,
  amount: amountSchema,
  toToken: z.string().min(1).max(20),
  toChain: chainField,
});

export const intentSchema = z.object({
  action: z.enum(["send", "swap", "unknown"]),
  transfers: z.array(intentTransferSchema).max(25).default([]),
  swaps: z.array(intentSwapSchema).max(25).default([]),
  /** "dust" = every asset worth less than dustUsd */
  swapDust: z
    .object({ maxUsd: z.coerce.number().positive(), toToken: z.string(), chain: chainField })
    .nullable()
    .optional(),
  /** Recurring send — still only a DRAFT; the user reviews and signs/approves it. */
  schedule: z.preprocess(
    (v) => (v && typeof v === "object" && typeof (v as { startAt?: unknown }).startAt === "string" ? { ...v, startAt: Date.parse((v as { startAt: string }).startAt) || undefined } : v),
    cadenceSchema.nullable().optional(),
  ),
  summary: z.string().max(300).default(""),
  warnings: z.array(z.string().max(200)).max(5).default([]),
});

export type Intent = z.infer<typeof intentSchema>;
export type IntentTransfer = z.infer<typeof intentTransferSchema>;

export type PortfolioDigest = {
  symbol: string;
  chain: string;
  balance: number;
  valueUsd: number;
}[];

export const commandRequestSchema = z.object({
  command: z.string().min(2).max(500),
  portfolio: z
    .array(z.object({ symbol: z.string(), chain: z.string(), balance: z.number(), valueUsd: z.number() }))
    .max(200)
    .default([]),
  contacts: z.array(z.string().max(60)).max(100).default([]),
  /** The user's IANA zone (browser). Scheduled times are read in this zone, never the server's. */
  tz: z.string().max(64).refine(isValidTimeZone).optional(),
});

/** Words that mean "later", not "now". */
const LATER_RE = /\b(tomorrow|tonight|today at|later|next (?:week|month|sun|mon|tue|wed|thu|fri|sat)[a-z]*|on (?:sun|mon|tue|wed|thu|fri|sat)[a-z]*|on (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d|on \d{1,2}\/\d{1,2}|at \d{1,2}(?::\d{2})?\s*(?:am|pm)|in \d+ (?:min|minute|hour|day|week)s?|schedule[d]?|every|weekly|daily|monthly)\b/i;
export const looksScheduled = (command: string) => LATER_RE.test(command);
export const UNSCHEDULED_WARNING = "This sounds like a send for later, but no date/time was understood — this draft would send NOW. Tick “Schedule this send” and set the time.";

/**
 * Grok returns startAt as text. Bare wall-clock times are the USER's local time: convert with their zone
 * (the server runs in UTC, so Date.parse would shift them by the UTC offset — e.g. 5 hours early in New York).
 */
export function normalizeScheduleJson(raw: unknown, tz: string | undefined): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const r = raw as { schedule?: Record<string, unknown> | null };
  const sc = r.schedule;
  if (!sc || typeof sc !== "object") return raw;
  const zone = tz && isValidTimeZone(tz) ? tz : "UTC";
  const out: Record<string, unknown> = { ...sc };
  if (typeof out.startAt === "string") out.startAt = parseScheduleStart(out.startAt, zone) ?? undefined;
  else if (out.startAt == null) delete out.startAt;
  if (out.tz == null) out.tz = zone;
  if (out.hour == null && typeof out.startAt === "number") {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date(out.startAt));
    out.hour = Number(p.find((x) => x.type === "hour")?.value ?? 9) % 24;
    out.minute = Number(p.find((x) => x.type === "minute")?.value ?? 0);
  }
  if (out.hourUtc == null && typeof out.hour === "number") out.hourUtc = out.hour;
  for (const k of ["weekday", "dayOfMonth", "every", "unit"]) if (out[k] === null) delete out[k];
  return { ...r, schedule: out };
}

export type CommandResponse = {
  intent: Intent;
  source: "grok" | "local";
};

const CHAIN_RE = "(ethereum|mainnet|base|arbitrum|arb|optimism|op|polygon|matic|bsc|bnb|avalanche|avax|zksync|linea|scroll|unichain|blast|zora|gnosis|xdai|mantle|celo)";

export function parseAmount(raw: string): z.infer<typeof amountSchema> | null {
  const r = raw.trim().toLowerCase();
  if (r === "all" || r === "everything" || r === "max") return { type: "all" };
  let m = r.match(/^\$\s*([\d.,]+)$/) ?? r.match(/^([\d.,]+)\s*(usd|dollars?|bucks)$/);
  if (m) return { type: "usd", value: Number(m[1].replace(/,/g, "")) };
  m = r.match(/^([\d.]+)\s*%$/);
  if (m) return { type: "percent", value: Number(m[1]) };
  m = r.match(/^half$/);
  if (m) return { type: "percent", value: 50 };
  m = r.match(/^([\d.,]+)$/);
  if (m) return { type: "exact", value: Number(m[1].replace(/,/g, "")) };
  return null;
}

/**
 * Deterministic fallback parser used when XAI_API_KEY is absent or Grok fails.
 * Handles the common shapes:
 *   send 10 usdc to vitalik.eth on base
 *   send $25 of eth to @dwr and @v
 *   split 100 usdc between alice.eth, bob.eth
 *   send all degen to 0xabc…
 *   swap all dust under $5 to usdc on base
 *   swap 50% of op to eth
 */
export function localParse(command: string, ctx: { tz?: string; now?: number } = {}): Intent {
  const text = command.trim().replace(/\s+/g, " ");
  let { cadence, rest } = extractCadence(text);
  if (!cadence) ({ cadence, rest } = extractOneTime(text, ctx.now ?? Date.now(), ctx.tz ?? "UTC"));
  const out = localParseOnce(rest);
  if (cadence?.freq === "once" && out.action === "send") {
    return { ...out, schedule: cadence, summary: `${out.summary} (scheduled)` };
  }
  if (cadence && out.action === "send") {
    return { ...out, schedule: cadence, summary: `${out.summary} (recurring)` };
  }
  if (cadence && out.action !== "unknown") out.warnings = [...out.warnings, "Only sends can be scheduled."];
  return out;
}

/** v3.63 offline fallback: rewrite common phrasings into the shapes below before matching.
 *  "10usdc" → "10 usdc"; "pay @bob 5 usdc" → "pay 5 usdc to @bob"; "exchange/trade/convert 10 usdc to eth" → swap. Pure — unit tested. */
export function normalizeCommand(raw: string): string {
  let t = raw.trim().replace(/\s+/g, " ").replace(/[.!]+$/, "");
  t = t.replace(/\b(\d[\d.,]*)(?!x[0-9a-f])([a-z]{2,})\b/gi, (m, n: string, w: string) => (/^(k|m|usd|bucks|dollars?)$/i.test(w) ? m : `${n} ${w}`));
  t = t.replace(/^(?:please |can you |could you |i want to |i'd like to )+/i, "");
  t = t.replace(/^(exchange|trade|convert) (?=\S+ (?:of )?\w+ (?:to|into|for) \w+)/i, "swap ");
  const who = "(@[\\w.-]+|0x[0-9a-fA-F]{40}|[\\w-]+\\.(?:eth|base\\.eth|sol|xyz|cb\\.id))";
  const m = t.match(new RegExp(`^(send|pay|tip|give|transfer) ${who} (\\$?[\\d.,]+%?|all|max|half) ?(\\w+)?(.*)$`, "i"));
  if (m) t = `${m[1]} ${m[3]}${m[4] ? " " + m[4] : ""} to ${m[2]}${m[5] ?? ""}`;
  return t.trim();
}

function localParseOnce(command: string): Intent {
  const text = normalizeCommand(command);
  const lower = text.toLowerCase();
  let chain: ChainKey | null = null;
  let toChain: ChainKey | null = null;
  const toM = lower.match(new RegExp(`\\b(?:to|on|into) ${CHAIN_RE}\\s*$`));
  const fromM = lower.match(new RegExp(`\\b(?:on|from) ${CHAIN_RE}\\b`));
  if (fromM) chain = chainFromWord(fromM[1]);
  let clean = text;
  if (toM && (!fromM || toM.index !== fromM.index)) {
    toChain = chainFromWord(toM[1]);
    clean = clean.slice(0, toM.index).trim();
  }
  clean = clean.replace(new RegExp(`\\b(?:on|from) ${CHAIN_RE}\\b`, "i"), "").replace(/\s+/g, " ").trim();
  if (!fromM && toM && !/\b(swap|bridge)\b/i.test(lower)) {
    // "send 10 usdc to x on base" → chain is source
    chain = toChain;
    toChain = null;
  }

  const dust = clean.toLowerCase().match(/swap (?:all )?(?:my )?dust(?: under \$?([\d.]+))? (?:to|into|for) (\w+)/);
  if (dust) {
    return {
      action: "swap",
      transfers: [],
      swaps: [],
      swapDust: { maxUsd: Number(dust[1] ?? 5), toToken: dust[2].toUpperCase(), chain: toChain ?? chain },
      summary: `Swap every asset under $${dust[1] ?? 5} into ${dust[2].toUpperCase()}`,
      warnings: [],
    };
  }

  const consolidate = clean.toLowerCase().match(/^(?:consolidate|sweep|convert) (?:all|everything|my portfolio|all my tokens) (?:in)?to (\w+)$/);
  if (consolidate) {
    const sym = consolidate[1].toUpperCase();
    return {
      action: "swap",
      transfers: [],
      swaps: [],
      swapDust: { maxUsd: 1e12, toToken: sym, chain: toChain ?? chain },
      summary: `Consolidate every asset into ${sym}`,
      warnings: ["Includes every token you hold. Untick anything you want to keep on review."],
    };
  }

  const swap = clean.match(/^swap (.+?) (?:of )?(\w+) (?:to|into|for) (\w+)$/i)
    ?? clean.match(/^swap (all|max|half) (?:my )?(\w+) (?:to|into|for) (\w+)$/i);
  if (swap) {
    const amount = parseAmount(swap[1].replace(/ of$/i, ""));
    if (amount) {
      return {
        action: "swap",
        transfers: [],
        swaps: [{ token: swap[2].toUpperCase(), chain, amount, toToken: swap[3].toUpperCase(), toChain }],
        summary: `Swap ${swap[1]} ${swap[2].toUpperCase()} to ${swap[3].toUpperCase()}`,
        warnings: [],
      };
    }
  }

  const split = clean.match(/^split (.+?) (?:of )?(\w+) (?:between|among|to) (.+)$/i);
  if (split) {
    const amount = parseAmount(split[1]);
    const recips = split[3].split(/,|\band\b|&/).map((s) => s.trim()).filter(Boolean);
    if (amount && amount.value && recips.length) {
      const each = amount.value / recips.length;
      return {
        action: "send",
        transfers: recips.map((r) => ({ token: split[2].toUpperCase(), chain, amount: { type: amount.type, value: each }, recipient: r, toChain, toToken: null })),
        swaps: [],
        summary: `Split ${split[1]} ${split[2].toUpperCase()} across ${recips.length} recipients`,
        warnings: [],
      };
    }
  }

  const send = clean.match(/^(?:send|pay|tip|give|transfer) (.+?) (?:of )?(?:my )?(\w+) to (.+)$/i);
  if (send) {
    const amount = parseAmount(send[1]);
    const recips = send[3].split(/,|\band\b|&/).map((s) => s.trim()).filter(Boolean);
    const each = /\beach\b/i.test(send[3]);
    if (amount && recips.length) {
      return {
        action: "send",
        transfers: recips.map((r) => ({
          token: send[2].toUpperCase(),
          chain,
          amount,
          recipient: r.replace(/\beach\b/i, "").trim(),
          toChain,
          toToken: null,
        })),
        swaps: [],
        summary: `Send ${send[1]} ${send[2].toUpperCase()}${recips.length > 1 ? (each ? " to each of " : " to ") + recips.length + " recipients" : " to " + recips[0]}`,
        warnings: [],
      };
    }
  }

  // v3.63: "bridge 10 usdc from base to arbitrum" → same token, new chain
  const bridge = clean.match(/^bridge (.+?) (?:of )?(?:my )?(\w+)$/i);
  if (bridge && toChain) {
    const amount = parseAmount(bridge[1]);
    if (amount) {
      const tok = bridge[2].toUpperCase();
      return { action: "swap", transfers: [], swaps: [{ token: tok, chain, amount, toToken: tok, toChain }], summary: `Bridge ${bridge[1]} ${tok} to ${toChain}`, warnings: [] };
    }
  }

  // v3.63: "send $10 to alice" (dollars, no token) → USDC, flagged so the review screen makes it obvious
  const usdSend = clean.match(/^(?:send|pay|tip|give|transfer) (\$\s*[\d.,]+|[\d.,]+ ?(?:usd|dollars?|bucks)) to (.+)$/i);
  if (usdSend) {
    const amount = parseAmount(usdSend[1]);
    const recips = usdSend[2].split(/,|\band\b|&/).map((s) => s.trim()).filter(Boolean);
    if (amount && recips.length) {
      return {
        action: "send",
        transfers: recips.map((r) => ({ token: "USDC", chain, amount, recipient: r.replace(/\beach\b/i, "").trim(), toChain, toToken: null })),
        swaps: [],
        summary: `Send ${usdSend[1]} in USDC to ${recips.length > 1 ? recips.length + " recipients" : recips[0]}`,
        warnings: ["No token named, so this uses USDC. Change it on review if you meant another token."],
      };
    }
  }

  return {
    action: "unknown",
    transfers: [],
    swaps: [],
    swapDust: null,
    summary: "",
    warnings: ["Couldn't understand that. Try: “send 10 USDC to vitalik.eth on base”."],
  };
}


/**
 * Prompt-injection guard: the model may only REFERENCE recipients the user
 * actually typed (or saved contacts). Anything else — e.g. a 0x address the
 * model invented — is dropped with a warning. Output is still only a draft
 * the user reviews; nothing is signed from here.
 */
export function groundIntent(intent: Intent, command: string, contacts: string[]): Intent {
  const cmd = command.toLowerCase();
  const known = new Set(contacts.map((c) => c.toLowerCase()));
  const warnings = [...intent.warnings];
  const transfers = intent.transfers.filter((t) => {
    const r = t.recipient.trim().toLowerCase();
    const bare = r.replace(/^@/, "");
    const ok = known.has(r) || cmd.includes(r) || cmd.includes(bare);
    if (!ok) warnings.push(`Dropped recipient "${t.recipient.slice(0, 48)}" — not in your command.`);
    return ok;
  });
  return { ...intent, transfers, warnings: warnings.slice(0, 5) };
}
