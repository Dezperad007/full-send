import "server-only";
import { encodeFunctionData, erc20Abi } from "viem";
import { attributeData } from "@/lib/base-attribution";
import { guardAutoSendRun, isNativeScheduleToken } from "@/features/app/lib/auto-send";
import { nextRun, type Cadence } from "@/features/app/lib/schedule";
import type { ScheduleRow, ScheduleStore } from "@/lib/server/schedule-store";
import { livePrivyWallet, type PrivyWalletClient } from "@/lib/server/privy-wallet";

export type AutoSendReport = { id: string; outcome: "executed" | "failed" | "skipped" | "done"; tx?: string; error?: string; owner?: string };

/**
 * Execute due Privy Auto-send schedules. Each row is claimed and nextRunAt is
 * advanced BEFORE the transfer, so overlapping cron ticks cannot double-send.
 * Transfers are exact amounts only — never an ERC-20 approval.
 */
export async function runDueAutoSend(
  store: ScheduleStore,
  now: number,
  opts: { privy?: PrivyWalletClient; limit?: number } = {},
): Promise<AutoSendReport[]> {
  const privy = opts.privy ?? livePrivyWallet();
  if (!privy.configured) return [];
  const due = await store.dueDelegated(now, opts.limit ?? 20);
  const report: AutoSendReport[] = [];
  const nowSec = Math.floor(now / 1000);

  for (const row of due) {
    const next = nextRun(row.cadence as Cadence, now);
    if (!(await store.claim(row.id, row.nextRunAt, { nextRunAt: next, lastError: null }))) {
      report.push({ id: row.id, outcome: "skipped", error: "already claimed" });
      continue;
    }

    const fail = async (reason: string, terminal = false) => {
      await store.finish(row.id, { lastError: reason.slice(0, 300), status: terminal ? "done" : "active" });
      report.push({ id: row.id, outcome: terminal ? "done" : "failed", error: reason, owner: row.owner });
    };

    const guard = guardAutoSendRun({
      nowSec,
      status: "active",
      mode: row.mode,
      delegated: row.delegated,
      owner: row.owner,
      recipient: row.recipient,
      storedRecipient: row.recipient,
      token: row.token,
      storedToken: row.token,
      chainId: row.chainId,
      storedChainId: row.chainId,
      amount: BigInt(row.amount),
      storedAmount: BigInt(row.amount),
      spent: BigInt(row.spent || "0"),
      totalCap: BigInt(row.totalCap || "0"),
      runs: row.runs,
      maxRuns: row.maxRuns,
      expiresAt: row.expiresAt,
    });
    if (!guard.ok) {
      await fail(guard.reason, !!guard.terminal);
      continue;
    }

    try {
      const live = await store.get(row.id);
      if (!live || live.status !== "active" || !live.delegated) {
        report.push({ id: row.id, outcome: "skipped", error: "Schedule is no longer active", owner: row.owner });
        continue;
      }
      const walletId = await privy.lookupWalletId(row.owner);
      if (!walletId) throw new Error("This Full Send wallet is not available for automatic sends");
      const sent = await sendExact(privy, walletId, row);
      const runs = row.runs + 1;
      const spent = (BigInt(row.spent || "0") + BigInt(row.amount)).toString();
      const done = (row.maxRuns != null && runs >= row.maxRuns) || BigInt(spent) >= BigInt(row.totalCap || "0") || Math.floor(next / 1000) >= row.expiresAt;
      await store.finish(row.id, { runs, spent, lastTx: sent, lastError: null, status: done ? "done" : "active" });
      report.push({ id: row.id, outcome: done ? "done" : "executed", tx: sent, owner: row.owner });
    } catch (e) {
      await fail(e instanceof Error ? e.message : "Send failed");
    }
  }
  return report;
}

async function sendExact(privy: PrivyWalletClient, walletId: string, row: ScheduleRow): Promise<`0x${string}`> {
  const amount = BigInt(row.amount);
  if (isNativeScheduleToken(row.token)) {
    const sent = await privy.sendTransaction({
      walletId,
      chainId: row.chainId,
      to: row.recipient as `0x${string}`,
      data: "0x",
      value: amount,
    });
    return sent.hash;
  }
  const data = attributeData(row.chainId, encodeFunctionData({
    abi: erc20Abi,
    functionName: "transfer",
    args: [row.recipient as `0x${string}`, amount],
  }));
  const sent = await privy.sendTransaction({
    walletId,
    chainId: row.chainId,
    to: row.token as `0x${string}`,
    data,
    value: 0n,
  });
  return sent.hash;
}
