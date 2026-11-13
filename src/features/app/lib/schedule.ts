import type { Address } from "@/features/app/lib/types";

/**
 * Scheduled / recurring sends.
 *
 * Two execution modes — and neither ever stores a user key:
 *  - "reminder"   (any wallet, default for EOAs): when due, the app surfaces a
 *                  one-tap PREFILLED batch that still goes through Review + wallet
 *                  confirmation. Never auto-executed.
 *  - "permission" (smart wallets only): the user signs a scoped Coinbase
 *                  SpendPermission (token + per-period cap + start/end). The server
 *                  spender can pull at most `allowance` per period, only until
 *                  `end`, and the executor only ever pays the schedule's
 *                  allowlisted recipient. Revocable onchain at any time.
 */

export const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;

export const FREQS = ["once", "daily", "weekly", "biweekly", "monthly", "custom"] as const;
export type Freq = (typeof FREQS)[number];

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Cadence v2. Backwards compatible with v1 rows ({freq, weekday, dayOfMonth, hourUtc, count}):
 * when `tz` is absent the schedule runs in UTC at `hourUtc`.
 */
import type { Cadence, ScheduleCreate } from "@/features/app/lib/schedule-schema";

export type { Cadence, ScheduleCreate };

export const MAX_SCHEDULE_SECONDS = 366 * 86400;

/* ── Time-zone math (no deps; Intl only) ─────────────────────────────── */

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function dtf(tz: string) {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" });
    dtfCache.set(tz, f);
  }
  return f;
}

/** Wall-clock parts of `ms` in `tz` (month 0-based). */
export function zonedParts(ms: number, tz: string): { y: number; m: number; d: number; h: number; mi: number } {
  const p: Record<string, number> = {};
  for (const x of dtf(tz).formatToParts(new Date(ms))) if (x.type !== "literal") p[x.type] = Number(x.value);
  return { y: p.year, m: p.month - 1, d: p.day, h: p.hour % 24, mi: p.minute };
}

function offsetMs(ms: number, tz: string): number {
  const p = zonedParts(ms, tz);
  return Date.UTC(p.y, p.m, p.d, p.h, p.mi) - Math.floor(ms / 60_000) * 60_000;
}

/** UTC ms for a local wall-clock time in `tz`. Non-existent (spring-forward) times shift forward by the gap. */
export function zonedToUtc(y: number, m: number, d: number, h: number, mi: number, tz: string): number {
  const guess = Date.UTC(y, m, d, h, mi);
  const o1 = offsetMs(guess - offsetMs(guess, tz), tz);
  const t = guess - o1;
  const o2 = offsetMs(t, tz);
  return o2 === o1 ? t : guess - Math.min(o1, o2);
}

const DAY = 86_400_000;
const dayNum = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m, d) / DAY);
const mod = (a: number, n: number) => ((a % n) + n) % n;
export const NEVER = Number.MAX_SAFE_INTEGER;

export function cadenceTz(c: Cadence): { tz: string; hour: number; minute: number } {
  return { tz: c.tz ?? "UTC", hour: c.hour ?? c.hourUtc, minute: c.minute ?? 0 };
}

/** Next run strictly after `from` (ms). Pure, so server and client agree. Returns NEVER when nothing is left. */
export function nextRun(c: Cadence, from: number): number {
  const { tz, hour, minute } = cadenceTz(c);
  if (c.freq === "once") return c.startAt != null && c.startAt > from ? c.startAt : NEVER;
  const eff = c.startAt != null ? Math.max(from, c.startAt - 1) : from;
  const l = zonedParts(eff, tz);
  const anchor = c.startAt != null ? zonedParts(c.startAt, tz) : null;
  const anchorDay = anchor ? dayNum(anchor.y, anchor.m, anchor.d) : 0; // no anchor: fixed epoch parity
  const maxDays = c.freq === "custom" ? (c.every ?? 1) * (c.unit === "week" ? 7 : 1) + 2 : 400;
  for (let i = 0; i <= Math.max(maxDays, 35); i++) {
    const day = new Date(Date.UTC(l.y, l.m, l.d + i));
    const y = day.getUTCFullYear(), m = day.getUTCMonth(), d = day.getUTCDate(), wd = day.getUTCDay();
    const n = dayNum(y, m, d);
    let ok = false;
    switch (c.freq) {
      case "daily": ok = true; break;
      case "weekly": ok = wd === (c.weekday ?? 5); break;
      case "biweekly": ok = wd === (c.weekday ?? 5) && mod(n - anchorDay, 14) < 7; break;
      case "monthly": ok = d === Math.min(c.dayOfMonth ?? 1, new Date(Date.UTC(y, m + 1, 0)).getUTCDate()); break;
      case "custom": {
        const step = (c.every ?? 1) * (c.unit === "week" ? 7 : 1);
        ok = n - anchorDay >= 0 && (n - anchorDay) % step === 0;
        break;
      }
    }
    if (!ok) continue;
    const t = zonedToUtc(y, m, d, hour, minute, tz);
    if (t > eff) return t;
  }
  return NEVER;
}

/** Next `n` run times after `from`, honouring end date and remaining run count. */
export function upcomingRuns(c: Cadence, from: number, n = 5, opts: { expiresAt?: number; runsDone?: number } = {}): number[] {
  const out: number[] = [];
  const left = c.count != null ? c.count - (opts.runsDone ?? 0) : Infinity;
  let t = from;
  while (out.length < Math.min(n, left)) {
    t = nextRun(c, t);
    if (t === NEVER || (opts.expiresAt != null && t > opts.expiresAt * 1000)) break;
    out.push(t);
  }
  return out;
}

/**
 * Spend-permission period. Each period must contain at most ONE run, so use the shortest possible gap
 * between runs (minus 1h for DST shifts): monthly → 28 days, not 30.
 */
export function periodSeconds(c: Cadence): number {
  const H = 3600, D = 86400;
  switch (c.freq) {
    case "once": return MAX_SCHEDULE_SECONDS;
    case "daily": return D - H;
    case "weekly": return 7 * D - H;
    case "biweekly": return 14 * D - H;
    case "monthly": return 28 * D - H;
    case "custom": return (c.every ?? 1) * (c.unit === "week" ? 7 : 1) * D - H;
  }
}

const cap = (x: string) => x.replace(/^./, (y) => y.toUpperCase());
const ord = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

export function tzShort(tz: string, at = Date.now()): string {
  if (tz === "UTC") return "UTC";
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date(at)).find((p) => p.type === "timeZoneName")?.value ?? tz;
  } catch {
    return tz;
  }
}

/** Zone name that holds across DST ("ET", "PT") — recurring runs straddle EDT/EST, so a fixed "EDT" would be wrong half the year. */
export function tzGeneric(tz: string): string {
  if (tz === "UTC") return "UTC";
  try {
    const v = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortGeneric" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value;
    return v && !/^GMT[+-]/.test(v) ? v : tzShort(tz);
  } catch {
    return tzShort(tz);
  }
}

export function describeCadence(c: Cadence): string {
  const { tz, hour, minute } = cadenceTz(c);
  const h = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${tzGeneric(tz)}`;
  const wd = cap(WEEKDAYS[c.weekday ?? 5]);
  let base: string;
  switch (c.freq) {
    case "once":
      base = `Once on ${c.startAt ? new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "short" }).format(new Date(c.startAt)) : "—"}`;
      return base;
    case "daily": base = `Every day at ${h}`; break;
    case "weekly": base = `Every ${wd} at ${h}`; break;
    case "biweekly": base = `Every other ${wd} at ${h}`; break;
    case "monthly": base = `Monthly on the ${ord(c.dayOfMonth ?? 1)}${(c.dayOfMonth ?? 1) > 28 ? " (or last day)" : ""} at ${h}`; break;
    case "custom": base = `Every ${c.every ?? 1} ${c.unit === "week" ? "week" : "day"}${(c.every ?? 1) > 1 ? "s" : ""} at ${h}`; break;
  }
  return c.count ? `${base} · ${c.count}×` : base;
}

/**
 * Start time from an AI/parser string. Strings with an explicit zone ("Z" / "+02:00") are absolute;
 * a bare wall-clock time ("2026-11-10T17:00") is read in the USER's zone — never the server's (UTC on Vercel).
 */
export function parseScheduleStart(s: string, tz: string): number | null {
  const v = s.trim();
  if (/(?:z|[+-]\d{2}:?\d{2})$/i.test(v)) { const t = Date.parse(v); return Number.isFinite(t) ? t : null; }
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/);
  if (!m) return null;
  const zone = isValidTimeZone(tz) ? tz : "UTC";
  return zonedToUtc(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 9, m[5] ? +m[5] : 0, zone);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * One-time sends in plain words: "tomorrow at 5pm", "tonight", "today at 3:30pm", "on friday at 9am",
 * "on dec 1 at 5pm", "on 12/1". Returns a "once" cadence in the user's zone, or null.
 */
export function extractOneTime(text: string, now: number, tz: string): { cadence: Cadence | null; rest: string } {
  const zone = isValidTimeZone(tz) ? tz : "UTC";
  const lower = text.toLowerCase();
  const atM = lower.match(/\bat (\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/);
  const today = zonedParts(now, zone);
  let day: { y: number; m: number; d: number } | null = null;
  let defHour = 9;
  let phrase: RegExp | null = null;
  const wd = lower.match(/\b(?:on |next |this )?(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/);
  const md = lower.match(/\bon (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2})(?:st|nd|rd|th)?\b/);
  const num = lower.match(/\bon (\d{1,2})\/(\d{1,2})\b/);
  if (/\btomorrow\b/.test(lower)) { const t = new Date(Date.UTC(today.y, today.m, today.d + 1)); day = { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() }; phrase = /\btomorrow\b/gi; }
  else if (/\btonight\b/.test(lower)) { day = { y: today.y, m: today.m, d: today.d }; defHour = 20; phrase = /\btonight\b/gi; }
  else if (/\btoday\b/.test(lower)) { day = { y: today.y, m: today.m, d: today.d }; defHour = today.h + 1; phrase = /\btoday\b/gi; }
  else if (md || num) {
    const mo = md ? MONTHS.indexOf(md[1]) : Number(num![1]) - 1;
    const d = Number(md ? md[2] : num![2]);
    if (mo >= 0 && mo < 12 && d >= 1 && d <= 31) {
      const thisYear = Date.UTC(today.y, mo, d) >= Date.UTC(today.y, today.m, today.d);
      day = { y: thisYear ? today.y : today.y + 1, m: mo, d };
      phrase = md ? /\bon (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2}(?:st|nd|rd|th)?\b/gi : /\bon \d{1,2}\/\d{1,2}\b/gi;
    }
  } else if (wd && /\b(?:on|next|this) (?:sun|mon|tue|wed|thu|fri|sat)/.test(lower)) {
    const target = WEEKDAYS.findIndex((w) => w.startsWith(wd[1]));
    const cur = new Date(Date.UTC(today.y, today.m, today.d)).getUTCDay();
    let add = (target - cur + 7) % 7;
    if (add === 0) add = /\bnext\b/.test(lower) ? 7 : 0;
    const t = new Date(Date.UTC(today.y, today.m, today.d + add));
    day = { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() };
    phrase = /\b(?:on|next|this) (?:sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/gi;
  }
  if (!day) return { cadence: null, rest: text };
  let hour = Math.min(23, defHour), minute = 0;
  if (atM) {
    hour = Number(atM[1]) % 24; minute = Math.min(59, Number(atM[2] ?? 0));
    if (atM[3] === "pm" && hour < 12) hour += 12;
    if (atM[3] === "am" && hour === 12) hour = 0;
  }
  const startAt = zonedToUtc(day.y, day.m, day.d, hour, minute, zone);
  const rest = text.replace(phrase!, "").replace(/\bat \d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/gi, "").replace(/\s+/g, " ").trim();
  return { cadence: { freq: "once", hourUtc: hour, tz: zone, hour, minute, startAt, count: null }, rest };
}

/** Parse "every friday", "weekly", "every month on the 1st", "daily at 9am" etc. Returns cadence + the command with the phrase removed. */
export function extractCadence(text: string): { cadence: Cadence | null; rest: string } {
  const lower = text.toLowerCase();
  const hourM = lower.match(/\bat (\d{1,2})(?::00)?\s*(am|pm)?(?:\s*utc)?\b/);
  let hourUtc = 15;
  let local: { hour?: number; minute?: number; tz?: string } = {};
  if (hourM) {
    let h = Number(hourM[1]) % 24;
    if (hourM[2] === "pm" && h < 12) h += 12;
    if (hourM[2] === "am" && h === 12) h = 0;
    hourUtc = h;
    // "at 9am" = the user's local time (the client fills in its zone); "at 9 utc" pins UTC.
    local = /utc/.test(hourM[0]) ? { tz: "UTC", hour: h, minute: 0 } : { hour: h, minute: 0 };
  }
  const countM = lower.match(/(?<!every )\b(?:for )?(\d{1,3}) (?:times|weeks|months|days)\b/);
  const count = countM ? Math.min(366, Number(countM[1])) : null;
  let cadence: Cadence | null = null;
  const wd = lower.match(/\bevery (sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/);
  const other = lower.match(/\b(every other|biweekly|every 2 weeks|fortnightly)\b/);
  const nDays = lower.match(/\bevery (\d{1,3}) days\b/);
  if (other) {
    const w = lower.match(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/);
    cadence = { freq: "biweekly", weekday: w ? WEEKDAYS.findIndex((x) => x.startsWith(w[1])) : 5, hourUtc, ...local, count };
  } else if (nDays) cadence = { freq: "custom", every: Math.max(1, Math.min(365, Number(nDays[1]))), unit: "day", hourUtc, ...local, count };
  else if (wd) cadence = { freq: "weekly", weekday: WEEKDAYS.findIndex((w) => w.startsWith(wd[1])), hourUtc, ...local, count };
  else if (/\b(every week|weekly)\b/.test(lower)) cadence = { freq: "weekly", weekday: 5, hourUtc, ...local, count };
  else if (/\b(every day|daily)\b/.test(lower)) cadence = { freq: "daily", hourUtc, ...local, count };
  else if (/\b(every month|monthly)\b/.test(lower)) {
    const dm = lower.match(/\bon the (\d{1,2})(?:st|nd|rd|th)?\b/);
    cadence = { freq: "monthly", dayOfMonth: dm ? Math.min(31, Math.max(1, Number(dm[1]))) : 1, hourUtc, ...local, count };
  }
  if (!cadence) return { cadence: null, rest: text };
  const rest = text
    .replace(/\b(every other (?:sun|mon|tue|wed|thu|fri|sat)[a-z]*|every other week|biweekly|fortnightly|every 2 weeks|every \d{1,3} days)\b/gi, "")
    .replace(/\b(every (?:sun|mon|tue|wed|thu|fri|sat)[a-z]*|every (?:week|day|month)|weekly|daily|monthly)\b/gi, "")
    .replace(/\bon the \d{1,2}(?:st|nd|rd|th)?\b/gi, "")
    .replace(/\bat \d{1,2}(?::00)?\s*(?:am|pm)?(?:\s*utc)?\b/gi, "")
    .replace(/(?<!every )\b(?:for )?\d{1,3} (?:times|weeks|months|days)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return { cadence, rest };
}

/* ── Coinbase Spend Permissions (Base, smart wallets) ─────────────────── */

export const SPEND_PERMISSION_MANAGER = "0xf85210B21cC50302F477BA56686d2019dC9b67Ad" as Address;

export const spendPermissionTypes = {
  SpendPermission: [
    { name: "account", type: "address" },
    { name: "spender", type: "address" },
    { name: "token", type: "address" },
    { name: "allowance", type: "uint160" },
    { name: "period", type: "uint48" },
    { name: "start", type: "uint48" },
    { name: "end", type: "uint48" },
    { name: "salt", type: "uint256" },
    { name: "extraData", type: "bytes" },
  ],
} as const;

export function spendPermissionDomain(chainId: number) {
  return { name: "Spend Permission Manager", version: "1", chainId, verifyingContract: SPEND_PERMISSION_MANAGER } as const;
}

const SP_TUPLE = {
  name: "spendPermission",
  type: "tuple",
  components: [
    { name: "account", type: "address" },
    { name: "spender", type: "address" },
    { name: "token", type: "address" },
    { name: "allowance", type: "uint160" },
    { name: "period", type: "uint48" },
    { name: "start", type: "uint48" },
    { name: "end", type: "uint48" },
    { name: "salt", type: "uint256" },
    { name: "extraData", type: "bytes" },
  ],
} as const;

export const spendPermissionAbi = [
  {
    type: "function", name: "approveWithSignature", stateMutability: "nonpayable",
    inputs: [SP_TUPLE, { name: "signature", type: "bytes" }],
    outputs: [{ type: "bool" }],
  },
  {
    type: "function", name: "spend", stateMutability: "nonpayable",
    inputs: [SP_TUPLE, { name: "value", type: "uint160" }],
    outputs: [],
  },
  {
    type: "function", name: "revoke", stateMutability: "nonpayable",
    inputs: [SP_TUPLE],
    outputs: [],
  },
  { type: "function", name: "isApproved", stateMutability: "view", inputs: [SP_TUPLE], outputs: [{ type: "bool" }] },
  { type: "function", name: "isRevoked", stateMutability: "view", inputs: [SP_TUPLE], outputs: [{ type: "bool" }] },
  { type: "function", name: "isValid", stateMutability: "view", inputs: [SP_TUPLE], outputs: [{ type: "bool" }] },
  {
    type: "function", name: "getCurrentPeriod", stateMutability: "view", inputs: [SP_TUPLE],
    outputs: [{ name: "", type: "tuple", components: [{ name: "start", type: "uint48" }, { name: "end", type: "uint48" }, { name: "spend", type: "uint160" }] }],
  },
] as const;

/** Coinbase Smart Wallet: the manager can only pull funds if it is an owner of the account. */
export const smartWalletOwnerAbi = [
  { type: "function", name: "isOwnerAddress", stateMutability: "view", inputs: [{ name: "account", type: "address" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "addOwnerAddress", stateMutability: "nonpayable", inputs: [{ name: "owner", type: "address" }], outputs: [] },
] as const;

/** Builds the exact permission the user is asked to sign — capped to ONE run's amount per period. */
export function buildSpendPermission(p: { account: Address; spender: Address; token: Address; amount: bigint; cadence: Cadence; start: number; end: number; salt: bigint; recipient: Address }) {
  return {
    account: p.account,
    spender: p.spender,
    token: p.token,
    allowance: p.amount,
    period: periodSeconds(p.cadence),
    start: p.start,
    end: p.end,
    salt: p.salt,
    // The manager ignores extraData, but it is part of what the user signs: binding the ONE recipient here means
    // the server can never be tricked (DB edit, bug) into forwarding this permission's funds anywhere else.
    extraData: recipientExtraData(p.recipient),
  };
}

/** extraData that commits the signed permission to a single recipient (20 raw bytes, lowercase). */
export function recipientExtraData(recipient: string): `0x${string}` {
  return `0x${recipient.toLowerCase().replace(/^0x/, "")}` as `0x${string}`;
}

/** Server-side invariant checks before a signed permission is accepted / used. */
export function validatePermission(s: ScheduleCreate, owner: Address, spender: Address, nowSec: number): string | null {
  if (s.mode !== "permission") return null;
  const p = s.permission;
  if (!p) return "Missing spend permission";
  const d = p.data;
  if (d.account.toLowerCase() !== owner.toLowerCase()) return "Permission account mismatch";
  if (d.spender.toLowerCase() !== spender.toLowerCase()) return "Permission spender mismatch";
  if (d.token.toLowerCase() !== s.token.toLowerCase()) return "Permission token mismatch";
  if (BigInt(d.allowance) !== BigInt(s.amount)) return "Allowance must equal the per-run amount";
  if (d.period !== periodSeconds(s.cadence)) return "Period mismatch";
  if (d.end > nowSec + MAX_SCHEDULE_SECONDS || d.end !== s.expiresAt) return "Expiry invalid";
  if (String(d.extraData).toLowerCase() !== recipientExtraData(s.recipient)) return "Permission must be bound to this recipient";
  return null;
}

/** Executor guard: the ONLY transfer the spender may make for a schedule. */
export function executorAllowed(row: { status: string; recipient: string; amount: string; expiresAt: number; runs: number; maxRuns: number | null }, to: string, value: bigint, nowSec: number): string | null {
  if (row.status !== "active") return "not active";
  if (nowSec >= row.expiresAt) return "expired";
  if (row.maxRuns != null && row.runs >= row.maxRuns) return "run limit reached";
  if (to.toLowerCase() !== row.recipient.toLowerCase()) return "recipient not allowlisted";
  if (value !== BigInt(row.amount)) return "amount mismatch";
  return null;
}

/** Header count for the plans panel: "2", "2 paused", or "1 active · 2 paused". */
export function scheduledCount(groups: { status: string }[]): string {
  const a = groups.filter((g) => g.status === "active").length;
  const p = groups.filter((g) => g.status === "paused").length;
  if (!p) return String(a);
  return a ? `${a} active · ${p} paused` : `${p} paused`;
}
