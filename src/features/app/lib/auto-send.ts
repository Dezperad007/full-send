/**
 * Privy Auto-send guards for scheduled sends. Pure — client, API, runner, and tests.
 * Every delegated schedule must have a per-run amount, a hard total cap, a finite
 * max run count, and an expiry within one year. Unlimited spend is rejected.
 */
import { MAX_SCHEDULE_SECONDS } from "@/features/app/lib/schedule";

export const MAX_AUTO_SEND_RUNS = 366;

export type AutoSendCreate = {
  amount: string;
  totalCap: string;
  maxRuns: number | null | undefined;
  expiresAt: number;
  recipient: string;
  token: string;
  chainId: number;
  delegated?: boolean;
};

export type AutoSendGuardInput = {
  nowSec: number;
  status: string;
  mode: string;
  delegated: boolean;
  owner: string;
  recipient: string;
  storedRecipient: string;
  token: string;
  storedToken: string;
  chainId: number;
  storedChainId: number;
  amount: bigint;
  storedAmount: bigint;
  spent: bigint;
  totalCap: bigint;
  runs: number;
  maxRuns: number | null;
  expiresAt: number;
};

const RAW = /^[1-9]\d{0,40}$/;

/** Owner/test wallets this app must never send from or to. */
export function isReservedWallet(address: string): boolean {
  const a = address.toLowerCase();
  return a.startsWith("0x6593") || a.startsWith("0x3da5") || a.startsWith("0xe5a1");
}

export function validateAutoSendCreate(s: AutoSendCreate, nowSec: number): string | null {
  if (!s.delegated) return "Auto-send needs your approval before it can start.";
  if (!RAW.test(s.amount)) return "Enter an amount for each send.";
  if (!RAW.test(s.totalCap)) return "Set a hard total spending cap. Unlimited spend is not allowed.";
  if (s.maxRuns == null || !Number.isInteger(s.maxRuns) || s.maxRuns < 1 || s.maxRuns > MAX_AUTO_SEND_RUNS) {
    return "Set a finite number of sends. Unlimited runs are not allowed.";
  }
  if (s.expiresAt <= nowSec || s.expiresAt > nowSec + MAX_SCHEDULE_SECONDS) return "Pick an end date within a year.";
  const amount = BigInt(s.amount);
  const cap = BigInt(s.totalCap);
  if (cap < amount) return "The total cap must cover at least one send.";
  if (cap > amount * BigInt(s.maxRuns)) return "The total cap cannot be higher than amount × max sends.";
  if (isReservedWallet(s.recipient)) return "That recipient can't be used for Auto-send.";
  return null;
}

/** Checked immediately before a delegated send is broadcast. */
export function guardAutoSendRun(i: AutoSendGuardInput): { ok: true } | { ok: false; reason: string; terminal?: boolean } {
  if (i.mode !== "delegated" || !i.delegated) return { ok: false, reason: "Auto-send is not approved for this schedule." };
  if (i.status !== "active") return { ok: false, reason: "This schedule is not active.", terminal: i.status === "revoked" || i.status === "done" };
  if (i.nowSec >= i.expiresAt) return { ok: false, reason: "This schedule has ended.", terminal: true };
  if (i.maxRuns == null || i.maxRuns < 1) return { ok: false, reason: "This schedule has no max send count.", terminal: true };
  if (i.runs >= i.maxRuns) return { ok: false, reason: "Max sends reached.", terminal: true };
  if (i.totalCap <= 0n) return { ok: false, reason: "This schedule has no spending cap.", terminal: true };
  if (i.amount <= 0n || i.amount !== i.storedAmount) return { ok: false, reason: "Send amount does not match the saved schedule." };
  if (i.recipient.toLowerCase() !== i.storedRecipient.toLowerCase()) return { ok: false, reason: "Recipient does not match the saved allowlist." };
  if (i.token.toLowerCase() !== i.storedToken.toLowerCase()) return { ok: false, reason: "Token does not match the saved schedule." };
  if (i.chainId !== i.storedChainId) return { ok: false, reason: "Chain does not match the saved schedule." };
  if (i.spent + i.amount > i.totalCap) return { ok: false, reason: "Total spending cap reached.", terminal: true };
  if (isReservedWallet(i.owner) || isReservedWallet(i.recipient)) return { ok: false, reason: "This wallet can't be used for Auto-send." };
  return { ok: true };
}

export function isNativeScheduleToken(token: string): boolean {
  const t = token.toLowerCase();
  return t === "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" || t === "0x0000000000000000000000000000000000000000";
}
