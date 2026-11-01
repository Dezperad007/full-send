import "server-only";
import { createWalletClient, encodeFunctionData, erc20Abi, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { privateConfig } from "@/config/private-config";
import { chainById, rpcEnvKey } from "@/features/app/lib/chains";
import { executorAllowed, nextRun, SPEND_PERMISSION_MANAGER, spendPermissionAbi, type Cadence } from "@/features/app/lib/schedule";
import type { ScheduleRow, ScheduleStore } from "@/lib/server/schedule-store";

export function spenderAddress(): `0x${string}` | null {
  const k = privateConfig.scheduleSpenderKey;
  return k ? privateKeyToAccount(k as `0x${string}`).address : null;
}

const NATIVE_SP = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";

/** Pulls one run under the user's spend permission and forwards it to the allowlisted recipient. */
export type PermissionExecutor = (row: ScheduleRow) => Promise<Hex>;

export type RunReport = { id: string; outcome: "reminded" | "executed" | "skipped" | "expired" | "failed" | "dry-run"; detail?: string };

export async function runDue(store: ScheduleStore, now: number, exec: PermissionExecutor | null, limit = 50): Promise<RunReport[]> {
  const out: RunReport[] = [];
  const nowSec = Math.floor(now / 1000);
  for (const row of await store.due(now, limit)) {
    const cadence = row.cadence as Cadence;
    const next = nextRun(cadence, now);
    if (nowSec >= row.expiresAt || (row.maxRuns != null && row.runs >= row.maxRuns)) {
      await store.update(row.id, { status: "done", dueSince: null });
      out.push({ id: row.id, outcome: "expired" });
      continue;
    }
    if (row.mode === "reminder") {
      // Never executes. The app shows a one-tap prefilled batch the user reviews and signs.
      if (!(await store.claim(row.id, row.nextRunAt, { dueSince: row.dueSince ?? now, nextRunAt: next }))) continue;
      out.push({ id: row.id, outcome: "reminded" });
      continue;
    }
    const why = executorAllowed(
      { status: row.status, recipient: row.recipient, amount: row.amount, expiresAt: row.expiresAt, runs: row.runs, maxRuns: row.maxRuns },
      row.recipient, BigInt(row.amount), nowSec,
    );
    if (why) { out.push({ id: row.id, outcome: "skipped", detail: why }); continue; }
    if (!exec) {
      // Executor disabled: fall back to a reminder so the user can still pay manually.
      if (!(await store.claim(row.id, row.nextRunAt, { dueSince: row.dueSince ?? now, nextRunAt: next }))) continue;
      out.push({ id: row.id, outcome: "dry-run" });
      continue;
    }
    // Advance first so a crash/retry can never double-pay this period.
    // Claim + advance first so a crash/retry or an overlapping trigger can never double-pay this period.
    if (!(await store.claim(row.id, row.nextRunAt, { nextRunAt: next }))) continue;
    try {
      const tx = await exec(row);
      const runs = row.runs + 1;
      await store.update(row.id, { runs, lastTx: tx, lastError: null, status: row.maxRuns != null && runs >= row.maxRuns ? "done" : "active" });
      out.push({ id: row.id, outcome: "executed", detail: tx });
    } catch (e) {
      const msg = e instanceof Error ? e.message.slice(0, 200) : "failed";
      await store.update(row.id, { lastError: msg, dueSince: row.dueSince ?? now });
      out.push({ id: row.id, outcome: "failed", detail: msg });
    }
  }
  return out;
}

/** Real executor — only constructed when SCHEDULE_EXECUTOR_ENABLED=true AND SCHEDULE_SPENDER_KEY is set. */
export function liveExecutor(): PermissionExecutor | null {
  if (!privateConfig.scheduleExecutorEnabled || !privateConfig.scheduleSpenderKey) return null;
  const account = privateKeyToAccount(privateConfig.scheduleSpenderKey as Hex);
  return async (row) => {
    const info = chainById(row.chainId);
    if (!info) throw new Error("unsupported chain");
    // eslint-disable-next-line @neynar/no-process-env
    const wallet = createWalletClient({ account, chain: info.viem, transport: http(process.env[rpcEnvKey(info.key)] || undefined) });
    const perm = row.permission as { signature: Hex; data: Record<string, string | number> };
    const d = perm.data;
    const sp = { account: d.account as Hex, spender: d.spender as Hex, token: d.token as Hex, allowance: BigInt(d.allowance), period: Number(d.period), start: Number(d.start), end: Number(d.end), salt: BigInt(d.salt), extraData: d.extraData as Hex };
    if (sp.spender.toLowerCase() !== account.address.toLowerCase()) throw new Error("spender mismatch");
    const value = BigInt(row.amount);
    if (row.runs === 0) {
      await wallet.sendTransaction({ to: SPEND_PERMISSION_MANAGER, data: encodeFunctionData({ abi: spendPermissionAbi, functionName: "approveWithSignature", args: [sp, perm.signature] }) });
    }
    await wallet.sendTransaction({ to: SPEND_PERMISSION_MANAGER, data: encodeFunctionData({ abi: spendPermissionAbi, functionName: "spend", args: [sp, value] }) });
    // Forward ONLY to the allowlisted recipient stored with the schedule.
    return row.token.toLowerCase() === NATIVE_SP
      ? wallet.sendTransaction({ to: row.recipient as Hex, value })
      : wallet.sendTransaction({ to: row.token as Hex, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [row.recipient as Hex, value] }) });
  };
}
