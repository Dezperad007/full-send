import "server-only";
import { encodeFunctionData, erc20Abi, type Account, type Hex, type PublicClient, type WalletClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { privateConfig } from "@/config/private-config";
import { executorAllowed, nextRun, recipientExtraData, SPEND_PERMISSION_MANAGER, smartWalletOwnerAbi, spendPermissionAbi, type Cadence } from "@/features/app/lib/schedule";
import { attributeData } from "@/lib/base-attribution";
import { autopayPublicClient, autopayWalletClient, executorChainAllowed } from "@/lib/server/autopay-chain";
import type { ScheduleRow, ScheduleStore } from "@/lib/server/schedule-store";

export function spenderAddress(): `0x${string}` | null {
  const k = privateConfig.scheduleSpenderKey;
  return k ? privateKeyToAccount(k as `0x${string}`).address : null;
}

/** Result of one executor run: the forward tx (what the recipient got) and the spend tx (pulled from the user's wallet). */
export type ExecResult = Hex | { tx: Hex; spendTx?: Hex };
export type ExecHooks = { /** Persist/clear "funds pulled, forward not yet confirmed" so a failed forward is retried WITHOUT a second spend. */ setPending: (p: PendingForward | null) => Promise<void> };
export type PendingForward = { spendTx: Hex; value: string; at: number };

/** Pulls one run under the user's spend permission and forwards it to the allowlisted recipient. */
export type PermissionExecutor = (row: ScheduleRow, hooks?: ExecHooks) => Promise<ExecResult>;

export type AutopayCode = "REVOKED" | "CAP" | "NOT_OWNER" | "GUARD" | "UNFUNDED" | "FORWARD_PENDING" | "CHAIN" | "REVERTED";
export class AutopayError extends Error {
  constructor(public code: AutopayCode, message: string) { super(message); this.name = "AutopayError"; }
}

/** One executor attempt, as stored in history and sent to notifications. */
export type RunEvent = { owner: string; scheduleId: string; label: string; chainId: number; symbol: string; decimals: number; amount: string; recipient: string; status: "executed" | "failed" | "revoked"; tx?: string; spendTx?: string; error?: string; at: number };
export type RunSink = (e: RunEvent) => Promise<void>;

export type RunReport = { id: string; outcome: "reminded" | "executed" | "skipped" | "expired" | "failed" | "dry-run"; detail?: string; code?: AutopayCode; owner?: string; event?: RunEvent };

export async function runDue(store: ScheduleStore, now: number, exec: PermissionExecutor | null, limit = 50, sink?: RunSink): Promise<RunReport[]> {
  const out: RunReport[] = [];
  const nowSec = Math.floor(now / 1000);
  const emit = async (row: ScheduleRow, e: Pick<RunEvent, "status"> & Partial<RunEvent>): Promise<RunEvent> => {
    const ev: RunEvent = { owner: row.owner, scheduleId: row.id, label: row.label || row.recipientLabel || "", chainId: row.chainId, symbol: row.tokenSymbol, decimals: row.decimals, amount: row.amount, recipient: row.recipient, at: now, ...e };
    try { await sink?.(ev); } catch { /* history is best-effort; never block a payment run */ }
    return ev;
  };
  for (const row of await store.due(now, limit)) {
    const cadence = row.cadence as Cadence;
    const next = nextRun(cadence, now);
    if (nowSec >= row.expiresAt || (row.maxRuns != null && row.runs >= row.maxRuns)) {
      await store.update(row.id, { status: "done", dueSince: null });
      out.push({ id: row.id, outcome: "expired" });
      continue;
    }
    if (row.mode === "delegated") continue; // Privy Auto-send is executed by runDueAutoSend, never by Coinbase Auto-pay.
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
    // Claim + advance first so a crash/retry or an overlapping trigger can never double-pay this period.
    if (!(await store.claim(row.id, row.nextRunAt, { nextRunAt: next }))) continue;
    const perm0 = (row.permission ?? {}) as Record<string, unknown>;
    const hooks: ExecHooks = {
      setPending: async (p) => {
        const cur = ((await store.get(row.id))?.permission ?? perm0) as Record<string, unknown>;
        const { pendingForward: _drop, ...rest } = cur; void _drop;
        await store.update(row.id, { permission: (p ? { ...rest, pendingForward: p } : rest) as ScheduleRow["permission"] });
      },
    };
    try {
      const res = await exec(row, hooks);
      const tx = typeof res === "string" ? res : res.tx;
      const spendTx = typeof res === "string" ? undefined : res.spendTx;
      const runs = row.runs + 1;
      await store.update(row.id, { runs, lastTx: tx, lastError: null, dueSince: null, status: row.maxRuns != null && runs >= row.maxRuns ? "done" : "active" });
      const event = await emit(row, { status: "executed", tx, spendTx });
      out.push({ id: row.id, outcome: "executed", detail: tx, owner: row.owner, event });
    } catch (e) {
      const msg = e instanceof Error ? e.message.slice(0, 200) : "failed";
      const code = e instanceof AutopayError ? e.code : undefined;
      if (code === "REVOKED") {
        // The user revoked in their wallet: stop for good. Nothing further is attempted.
        await store.update(row.id, { status: "revoked", lastError: msg, dueSince: null });
        const event = await emit(row, { status: "revoked", error: msg });
        out.push({ id: row.id, outcome: "failed", detail: msg, code, owner: row.owner, event });
        continue;
      }
      await store.update(row.id, { lastError: msg, dueSince: row.dueSince ?? now });
      const event = await emit(row, { status: "failed", error: msg });
      out.push({ id: row.id, outcome: "failed", detail: msg, code, owner: row.owner, event });
    }
  }
  return out;
}

export type SpendDeps = { account: Account; pub: PublicClient; wallet: WalletClient };

const NATIVE_SP = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
/** Gas reserve the spender must hold before an attempt (very rough: ~3 txs on an L2). */
const MIN_GAS_WEI = 20_000_000_000_000n; // 0.00002 ETH

/**
 * One Auto-pay run. Order matters:
 *  1. every safety invariant is checked against what the USER SIGNED (spender, token, exact amount, one bound recipient),
 *  2. the manager's own onchain state is checked (revoked? cap left this period?) before any gas is spent,
 *  3. spend() (≤ allowance per period, enforced by the contract), then a forward to the one bound recipient.
 * spend() pays the spender, so spend and forward are two transactions. If the forward fails the pull is recorded
 * as pending and only the FORWARD is retried next time — never a second spend.
 */
export async function executeSpend(deps: SpendDeps, row: ScheduleRow, hooks?: ExecHooks, nowSec = Math.floor(Date.now() / 1000)): Promise<{ tx: Hex; spendTx?: Hex }> {
  const { account, pub, wallet } = deps;
  const perm = row.permission as { signature: Hex; data: Record<string, string | number>; pendingForward?: PendingForward } | null;
  if (!perm?.data) throw new AutopayError("GUARD", "no spend permission");
  const d = perm.data;
  const sp = { account: d.account as Hex, spender: d.spender as Hex, token: d.token as Hex, allowance: BigInt(d.allowance), period: Number(d.period), start: Number(d.start), end: Number(d.end), salt: BigInt(d.salt), extraData: d.extraData as Hex };
  if (sp.spender.toLowerCase() !== account.address.toLowerCase()) throw new AutopayError("GUARD", "spender mismatch");
  if (sp.account.toLowerCase() !== row.owner.toLowerCase()) throw new AutopayError("GUARD", "permission account mismatch");
  if (sp.token.toLowerCase() !== row.token.toLowerCase()) throw new AutopayError("GUARD", "permission token mismatch");
  const value = BigInt(row.amount);
  // The user may lower an amount after approving; it may never exceed what they signed.
  if (value > sp.allowance) throw new AutopayError("GUARD", "scheduled amount is above the signed allowance");
  // The recipient the user signed (extraData) must be the stored recipient; THAT address is the only forward target.
  if (String(sp.extraData).toLowerCase() !== recipientExtraData(row.recipient)) throw new AutopayError("GUARD", "recipient is not bound to the signed permission");
  const to = row.recipient as Hex;
  const why = executorAllowed({ status: row.status, recipient: row.recipient, amount: row.amount, expiresAt: row.expiresAt, runs: row.runs, maxRuns: row.maxRuns }, to, value, nowSec);
  if (why) throw new AutopayError("GUARD", why);

  const bal = await pub.getBalance({ address: account.address });
  if (bal < MIN_GAS_WEI) throw new AutopayError("UNFUNDED", "Auto-pay spender has no gas — operator needs to top it up");

  const send = async (data0: Hex, simulate = true): Promise<Hex> => {
    const data = attributeData(row.chainId, data0); // Base Builder Code (ERC-8021): Base contract calls only
    if (simulate) await pub.call({ account: account.address, to: SPEND_PERMISSION_MANAGER, data }); // reverts here = no gas burned
    const hash = await wallet.sendTransaction({ account, chain: wallet.chain, to: SPEND_PERMISSION_MANAGER, data });
    const rc = await pub.waitForTransactionReceipt({ hash });
    if (rc.status !== "success") throw new AutopayError("REVERTED", "transaction reverted");
    return hash;
  };
  const forward = async (amount: bigint): Promise<Hex> => {
    // Re-check at the moment of sending: only the bound recipient, only the scheduled amount.
    if (amount > sp.allowance) throw new AutopayError("GUARD", "amount is above the signed allowance");
    const g = executorAllowed({ status: row.status, recipient: row.recipient, amount: amount.toString(), expiresAt: row.expiresAt, runs: row.runs, maxRuns: row.maxRuns }, to, amount, nowSec);
    if (g) throw new AutopayError("GUARD", g);
    const hash = row.token.toLowerCase() === NATIVE_SP
      ? await wallet.sendTransaction({ account, chain: wallet.chain, to, value: amount })
      : await wallet.sendTransaction({ account, chain: wallet.chain, to: row.token as Hex, data: attributeData(row.chainId, encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, amount] })) }); // native forward above has no data and stays plain
    const rc = await pub.waitForTransactionReceipt({ hash });
    if (rc.status !== "success") throw new AutopayError("REVERTED", "forward reverted");
    return hash;
  };

  // A previous run pulled the funds but its forward didn't confirm: finish THAT, don't spend again.
  if (perm.pendingForward) {
    const pf = perm.pendingForward;
    const tx = await forward(BigInt(pf.value));
    await hooks?.setPending(null);
    return { tx, spendTx: pf.spendTx };
  }

  if (await pub.readContract({ address: SPEND_PERMISSION_MANAGER, abi: spendPermissionAbi, functionName: "isRevoked", args: [sp] })) {
    throw new AutopayError("REVOKED", "Auto-pay was revoked in your wallet");
  }
  // The manager can only pull if the wallet lists it as an owner (a wallet that never enabled it can't be charged).
  const isOwner = await pub.readContract({ address: sp.account, abi: smartWalletOwnerAbi, functionName: "isOwnerAddress", args: [SPEND_PERMISSION_MANAGER] }).catch(() => null);
  if (isOwner === false) throw new AutopayError("NOT_OWNER", "This wallet hasn't enabled the spend-permission manager");

  if (!(await pub.readContract({ address: SPEND_PERMISSION_MANAGER, abi: spendPermissionAbi, functionName: "isApproved", args: [sp] }))) {
    await send(encodeFunctionData({ abi: spendPermissionAbi, functionName: "approveWithSignature", args: [sp, perm.signature] }));
  }
  // Cap per period, checked here AND enforced by the contract at spend().
  const cur = await pub.readContract({ address: SPEND_PERMISSION_MANAGER, abi: spendPermissionAbi, functionName: "getCurrentPeriod", args: [sp] });
  if (cur.spend + value > sp.allowance) throw new AutopayError("CAP", "Spend cap for this period is used up");

  const spendTx = await send(encodeFunctionData({ abi: spendPermissionAbi, functionName: "spend", args: [sp, value] }));
  await hooks?.setPending({ spendTx, value: value.toString(), at: Date.now() });
  try {
    const tx = await forward(value);
    await hooks?.setPending(null);
    return { tx, spendTx };
  } catch (e) {
    throw new AutopayError("FORWARD_PENDING", `Funds were pulled but the forward failed (${e instanceof Error ? e.message.slice(0, 120) : "error"}); the forward alone will be retried`);
  }
}

/** Builds an executor around any clients (production: real RPCs; tests/e2e: an anvil fork). */
export function buildExecutor(account: Account, clientsFor: (chainId: number) => { pub: PublicClient; wallet: WalletClient } | null, chainAllowed: (chainId: number) => boolean): PermissionExecutor {
  return async (row, hooks) => {
    if (!chainAllowed(row.chainId)) throw new AutopayError("CHAIN", "Auto-pay isn't enabled on this chain");
    const c = clientsFor(row.chainId);
    if (!c) throw new AutopayError("CHAIN", "unsupported chain");
    return executeSpend({ account, ...c }, row, hooks);
  };
}

/** Real executor — only constructed when SCHEDULE_EXECUTOR_ENABLED=true AND SCHEDULE_SPENDER_KEY is set. */
export function liveExecutor(): PermissionExecutor | null {
  if (!privateConfig.scheduleExecutorEnabled || !privateConfig.scheduleSpenderKey) return null;
  const account = privateKeyToAccount(privateConfig.scheduleSpenderKey as Hex);
  return buildExecutor(account, (id) => { const pub = autopayPublicClient(id); const wallet = autopayWalletClient(id, account); return pub && wallet ? { pub, wallet } : null; }, executorChainAllowed);
}
