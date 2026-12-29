import { fromBaseUnits, fmtAmount, shortAddr } from "@/features/app/lib/format";
import { CHAINS } from "@/features/app/lib/chains";
import { describeCadence, periodSeconds } from "@/features/app/lib/schedule";
import type { LocalSchedule } from "@/features/app/lib/schedule-local";

/** "week", "2 weeks", "day", "month"… for a cadence's permission period. */
export function periodLabel(c: LocalSchedule["cadence"]): string {
  const s = periodSeconds(c);
  const d = Math.round(s / 86400);
  if (d <= 1) return "day";
  if (d === 7) return "week";
  if (d === 14) return "2 weeks";
  if (d >= 28 && d <= 31) return "month";
  return `${d} days`;
}

export type ApprovalLine = { label: string; address: string; amount: string; symbol: string };
export type ApprovalSummary = {
  chain: string;
  /** Token(s) the permission is for, e.g. "USDC" or "USDC + ETH" */
  tokens: string;
  /** What the user is capping, e.g. "10 USDC per week" — one entry per distinct token */
  caps: string[];
  lines: ApprovalLine[];
  cadence: string;
  endsOn: string;
  /** one wallet signature per recipient (each permission is bound to ONE recipient) */
  signatures: number;
  revokeNote: string;
};

/** Everything the one-time Auto-pay approval screen shows, derived from the exact schedules that will be signed. */
export function approvalSummary(list: LocalSchedule[], tz?: string): ApprovalSummary {
  const per = new Map<string, number>();
  const lines: ApprovalLine[] = list.map((s) => {
    const amt = fmtAmount(Number(fromBaseUnits(BigInt(s.amount), s.decimals)));
    per.set(s.symbol, (per.get(s.symbol) ?? 0) + Number(fromBaseUnits(BigInt(s.amount), s.decimals)));
    return { label: s.recipient.label, address: s.recipient.address, amount: amt, symbol: s.symbol };
  });
  const first = list[0];
  const end = new Date(Math.max(...list.map((s) => s.expiresAt)));
  return {
    chain: CHAINS[first.chain]?.name ?? first.chain,
    tokens: [...per.keys()].join(" + "),
    caps: [...per].map(([sym, v]) => `${fmtAmount(v)} ${sym} per ${periodLabel(first.cadence)}`),
    lines,
    cadence: describeCadence(first.cadence),
    endsOn: new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: tz }).format(end),
    signatures: list.length,
    revokeNote: "Full Send never sees your private key. Spending is capped and never unlimited. Only the people and token you set can be paid. You can Revoke Auto-pay in one tap from Plans.",
  };
}

export type AutopayRunView = { id: string; scheduleId: string; label: string; chainId: number; symbol: string; decimals: number; amount: string; recipient: string; status: "executed" | "failed" | "revoked"; tx: string | null; error: string | null; at: number };

export function runSummary(r: AutopayRunView): string {
  const amt = `${fmtAmount(Number(fromBaseUnits(BigInt(r.amount), r.decimals)))} ${r.symbol}`;
  if (r.status === "executed") return `Sent ${amt} → ${shortAddr(r.recipient)}`;
  if (r.status === "revoked") return `Stopped — permission revoked (${amt} → ${shortAddr(r.recipient)})`;
  return `Couldn't send ${amt} → ${shortAddr(r.recipient)}`;
}

/** Plain-English reason for a failed run (server errors are already user-safe, just trimmed). */
export function failReason(e: string | null): string {
  if (!e) return "Unknown error";
  if (/cap for this period/i.test(e)) return "Already paid this period (cap reached)";
  if (/no gas/i.test(e)) return "Auto-pay is temporarily out of gas on our side — we're on it";
  if (/revoked/i.test(e)) return "You revoked this permission";
  if (/hasn't enabled/i.test(e)) return "Your wallet hasn't enabled spend permissions";
  return e;
}
