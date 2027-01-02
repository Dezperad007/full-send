import "server-only";
import { encodeFunctionData, erc20Abi } from "viem";
import { attributeData } from "@/lib/base-attribution";
import { guardDcaRun, intervalMs, isDcaFreq, minOutFromSlippage, nextDcaRunAt, type DcaFreq } from "@/features/app/lib/dca";
import { isNativeToken } from "@/features/app/lib/dca";
import { serverClient } from "@/lib/server/chain-client";
import type { DcaPlanRow, DcaStore } from "@/lib/server/dca-store";
import { quoteDcaSwap, type DcaQuote } from "@/lib/server/dca-quote";
import { livePrivyWallet, resolveFastDcaSpend, type PrivyWalletClient } from "@/lib/server/privy-wallet";

export type DcaRunReport = { id: string; owner?: string; outcome: "executed" | "failed" | "skipped" | "done"; tx?: string; error?: string };

export type QuoteFn = typeof quoteDcaSwap;
export type AllowanceFn = (chainId: number, token: string, owner: string, spender: string) => Promise<bigint>;
export type WaitReceiptFn = (chainId: number, hash: `0x${string}`) => Promise<{ status: string }>;

const APPROVE_WAIT_MS = 30_000;

async function liveWaitReceipt(chainId: number, hash: `0x${string}`): Promise<{ status: string }> {
  const client = serverClient(chainId);
  if (!client) throw new Error("Can't confirm the token approval on this chain");
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: APPROVE_WAIT_MS });
  return { status: receipt.status };
}

async function liveAllowance(chainId: number, token: string, owner: string, spender: string): Promise<bigint> {
  if (isNativeToken(token)) return 2n ** 256n - 1n;
  const client = serverClient(chainId);
  if (!client) return 0n;
  return client.readContract({
    address: token as `0x${string}`,
    abi: erc20Abi,
    functionName: "allowance",
    args: [owner as `0x${string}`, spender as `0x${string}`],
  });
}

function freqOf(row: DcaPlanRow): DcaFreq {
  return isDcaFreq(row.freq) ? row.freq : "1h";
}

/**
 * Execute due Privy Fast DCA plans. Each row is claimed atomically and nextRunAt
 * is advanced BEFORE the swap, so overlapping cron ticks cannot double-fill.
 */
export async function runDueDca(
  store: DcaStore,
  now: number,
  opts: {
    privy?: PrivyWalletClient;
    quote?: QuoteFn;
    allowance?: AllowanceFn;
    waitReceipt?: WaitReceiptFn;
    limit?: number;
  } = {},
): Promise<DcaRunReport[]> {
  const privy = opts.privy ?? livePrivyWallet();
  if (!privy.configured) return [];
  const quote = opts.quote ?? quoteDcaSwap;
  const allowance = opts.allowance ?? liveAllowance;
  const waitReceipt = opts.waitReceipt ?? liveWaitReceipt;
  const due = await store.due(now, opts.limit ?? 20);
  const report: DcaRunReport[] = [];

  for (const row of due) {
    const freq = freqOf(row);
    const next = nextDcaRunAt(freq, now);
    const claimed = await store.claim(row.id, row.nextRunAt, { nextRunAt: next, lastError: null });
    if (!claimed) {
      report.push({ id: row.id, owner: row.owner, outcome: "skipped", error: "already claimed" });
      continue;
    }

    const slice = BigInt(row.amount);
    const spent = BigInt(row.spent || "0");
    const cap = BigInt(row.capAmount || "0");
    const fail = async (reason: string, terminal = false) => {
      await store.finish(row.id, { lastError: reason.slice(0, 300), status: terminal ? "done" : "active" });
      await store.addRun({ id: crypto.randomUUID(), planId: row.id, owner: row.owner, status: terminal ? "skipped" : "failed", sellAmount: row.amount, buyAmount: null, tx: null, error: reason.slice(0, 300), at: now });
      report.push({ id: row.id, owner: row.owner, outcome: terminal ? "done" : "failed", error: reason });
    };

    const stillRunnable = async () => {
      const live = await store.get(row.id);
      return !!live && live.status === "active" && live.delegated;
    };

    if (!row.delegated) {
      await fail("Delegated signer is not granted");
      continue;
    }

    let q: DcaQuote;
    const spend = await resolveFastDcaSpend(privy, row.owner);
    if (!spend) {
      await fail("Embedded wallet is not available for server signing");
      continue;
    }

    try {
      q = await quote({
        chainId: row.chainId,
        sellToken: row.sellToken,
        buyToken: row.buyToken,
        amount: row.amount,
        owner: spend.address,
        slippageBps: row.slippageBps,
      });
    } catch (e) {
      await fail(e instanceof Error ? e.message : "Quote failed");
      continue;
    }

    const storedMin = BigInt(row.minBuyAmount || "0");
    const runMin = minOutFromSlippage(q.toAmount, row.slippageBps);
    const guard = guardDcaRun({
      now,
      status: "active",
      nextRunAt: row.nextRunAt,
      expiresAt: row.expiresAt,
      runs: row.runs,
      maxRuns: row.maxRuns,
      spent,
      cap,
      slice,
      slippageBps: row.slippageBps,
      quotedOut: q.toAmountMin,
      minOut: storedMin > 0n ? storedMin : runMin,
    });
    if (!guard.ok) {
      await fail(guard.reason, !!guard.terminal);
      continue;
    }

    try {
      const walletId = spend.walletId;

      if (!isNativeToken(row.sellToken) && q.approvalAddress) {
        const have = await allowance(row.chainId, row.sellToken, spend.address, q.approvalAddress);
        if (have < slice) {
          const approveData = attributeData(row.chainId, encodeFunctionData({
            abi: erc20Abi,
            functionName: "approve",
            args: [q.approvalAddress, slice],
          }));
          const approveRes = await privy.sendTransaction({ walletId, chainId: row.chainId, to: row.sellToken as `0x${string}`, data: approveData, value: 0n });
          let receipt: { status: string };
          try {
            receipt = await waitReceipt(row.chainId, approveRes.hash);
          } catch {
            throw new Error("Token approval was not confirmed in time");
          }
          if (receipt.status !== "success") throw new Error("Token approval failed");
        }
      }

      if (!(await stillRunnable())) {
        report.push({ id: row.id, owner: row.owner, outcome: "skipped", error: "Plan is no longer active" });
        continue;
      }

      const sent = await privy.sendTransaction({
        walletId,
        chainId: row.chainId,
        to: q.to,
        data: q.data,
        value: q.value,
      });

      const runs = row.runs + 1;
      const newSpent = (spent + slice).toString();
      const done = runs >= row.maxRuns || now + intervalMs(freq) >= row.expiresAt || (cap > 0n && spent + slice >= cap);
      await store.finish(row.id, {
        runs,
        spent: newSpent,
        lastTx: sent.hash,
        lastError: null,
        status: done ? "done" : "active",
      });
      await store.addRun({
        id: crypto.randomUUID(),
        planId: row.id,
        owner: row.owner,
        status: "executed",
        sellAmount: row.amount,
        buyAmount: q.toAmount.toString(),
        tx: sent.hash,
        error: null,
        at: now,
      });
      report.push({ id: row.id, owner: row.owner, outcome: done ? "done" : "executed", tx: sent.hash });
    } catch (e) {
      await fail(e instanceof Error ? e.message : "Swap failed");
    }
  }
  return report;
}
