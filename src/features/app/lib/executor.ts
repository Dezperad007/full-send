import { clientEnv } from "@/config/client-env";
import { smartSponsored, type SmartExec } from "@/features/app/lib/smart-exec";
import { encodeFunctionData, parseAbi, type Address } from "viem";
import {
  getAccount,
  getCapabilities,
  getPublicClient,
  sendCalls,
  readContract,
  sendTransaction,
  signTypedData,
  switchChain,
  waitForCallsStatus,
  waitForTransactionReceipt,
} from "wagmi/actions";
import type { AppWagmiConfig } from "@/features/app/lib/wagmi-config";
import type { ChainBatch, PreparedCall, SwapRequote } from "@/features/app/lib/calls";
import { checkQuote } from "@/features/app/lib/quote-guard";
import type { SwapQuote } from "@/app/api/swap/quote/route";
import { resolvePaymasterUrl, type GasMode } from "@/features/app/lib/gas";
import { errMsg } from "@/features/app/lib/format";
import { explainTxError } from "@/features/app/lib/tx-errors";
import { parseWalletCaps, resolveCaps, walletFamily, type WalletFamily } from "@/features/app/lib/wallet-caps";
import { chainById } from "@/features/app/lib/chains";
import type { Hex, LineStatus } from "@/features/app/lib/types";
import { attributeData, sendCallsCapabilities } from "@/lib/base-attribution";
import { PERMIT2_PROXY, checkPermit, encodePermit2Call, permit2ProxyAbi, permitTypedData, randomNonce, refreshPermitDeadline } from "@/features/app/lib/permit2";

/** Permit2 leg: exact-amount EIP-712 signature, then one tx to the LI.FI Permit2Proxy. */
async function permit2Data(config: AppWagmiConfig, c: PreparedCall): Promise<Hex> {
  const leg = refreshPermitDeadline(c.permit2!);
  const bad = checkPermit(leg, { token: leg.token, amount: leg.amount });
  if (bad) throw new Error(bad);
  const account = getAccount(config).address;
  if (!account) throw new Error("Wallet not connected");
  let nonce: bigint;
  try {
    nonce = (await readContract(config, { chainId: leg.chainId as ChainId, address: PERMIT2_PROXY[leg.chainId], abi: permit2ProxyAbi, functionName: "nextNonce", args: [account] })) as bigint;
  } catch {
    nonce = randomNonce();
  }
  let sig: Hex;
  try {
    sig = await signTypedData(config, { account, ...permitTypedData(leg, nonce) });
  } catch (e) {
    if (isUnsupportedError(e)) throw new Error("Your wallet can't sign Permit2 messages — turn Permit2 off and re-quote (nothing was sent)");
    throw e;
  }
  return encodePermit2Call(leg, nonce, sig);
}

type ChainId = AppWagmiConfig["chains"][number]["id"];

export type ExecUpdate = { callId: string; status: LineStatus; hash?: Hex; error?: string };

export type QuoteFetcher = (body: {
  fromChainId: number;
  toChainId: number;
  fromToken: Address;
  toToken: Address;
  fromAmount: string;
  fromAddress: Address;
  toAddress?: Address;
  slippage?: number;
}) => Promise<SwapQuote>;

async function defaultQuoteFetcher(body: Parameters<QuoteFetcher>[0]): Promise<SwapQuote> {
  const r = await fetch("/api/swap/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as SwapQuote & { error?: string };
  if (!r.ok) throw new Error(j.error ?? "Couldn't refresh quote");
  return j;
}

/** Refresh a sequential swap/bridge leg right before signing so later legs never execute an expired quote. */
export async function refreshSequentialCall(c: PreparedCall, fetchQ: QuoteFetcher = defaultQuoteFetcher): Promise<PreparedCall> {
  const rq: SwapRequote | undefined = c.requote;
  if (!rq) return c;
  const q = await fetchQ({
    fromChainId: rq.fromChainId,
    toChainId: rq.toChainId,
    fromToken: rq.fromToken,
    toToken: rq.toToken,
    fromAmount: rq.fromAmount,
    fromAddress: rq.fromAddress,
    toAddress: rq.toAddress,
    slippage: rq.slippage,
  });
  const check = checkQuote({
    fromChainId: rq.fromChainId,
    fromToken: rq.fromToken,
    fromAmount: BigInt(rq.fromAmount),
    receiver: rq.toAddress ?? rq.fromAddress,
    tx: q.tx,
    approvalAddress: q.approvalAddress,
  });
  if (!check.ok) throw new Error(check.reason);
  if (!c.permit2 && rq.approvalAddress && q.approvalAddress?.toLowerCase() !== rq.approvalAddress.toLowerCase()) {
    throw new Error("Fresh quote changed router spender — stopped for safety. Re-quote to retry.");
  }
  const reviewedMin = BigInt(rq.minToAmount || "0");
  const freshMin = BigInt(q.toAmountMin || "0");
  if (reviewedMin > 0n && freshMin < reviewedMin) {
    throw new Error("Price moved beyond your slippage limit — stopped so you don't get less than reviewed. Re-quote to retry.");
  }
  const value = BigInt(q.tx.value || "0");
  if (c.permit2) {
    return {
      ...c,
      value,
      permit2: { ...c.permit2, diamondCalldata: q.tx.data as Hex },
      requote: { ...rq, expiresAt: q.expiresAt ?? Date.now() + 60_000 },
    };
  }
  return {
    ...c,
    to: q.tx.to as Address,
    data: q.tx.data as Hex,
    value,
    requote: { ...rq, expiresAt: q.expiresAt ?? Date.now() + 60_000 },
  };
}

export type ExecOptions = {
  onUpdate: (u: ExecUpdate) => void;
  onMode?: (chainId: number, mode: UiMode) => void;
  /** Stop after first failure on a chain (default true for swaps: approve→swap ordering). */
  haltOnError?: boolean;
  /** Injectable quote refresher for sequential multi-token swaps (defaults to POST /api/swap/quote). */
  fetchQuote?: QuoteFetcher;
};

export type ChainCaps = { atomic: boolean; paymaster: boolean; /** wallet_sendCalls is usable even if the wallet won't promise atomicity (e.g. Farcaster Wallet runs the calls one after another under ONE confirmation) */ batch: boolean; family?: WalletFamily };

/** How one chain's calls reach the chain. `smart`/`atomic` = one signature, all-or-nothing; `batch` = one confirmation, wallet sends them in order (not atomic);
 *  `multicall` = native-ETH payments in ONE tx through Multicall3; `sequential` = one wallet prompt per call. */
export type ExecMode = "smart" | "atomic" | "batch" | "multicall" | "sequential";
export type UiMode = "atomic" | "batch" | "sequential";
export const uiMode = (m: ExecMode): UiMode => (m === "smart" || m === "atomic" || m === "multicall" ? "atomic" : m === "batch" ? "batch" : "sequential");

/** Canonical Multicall3 (audited, verified, same address on every chain below; holds no funds, reverts if value != sum). zkSync's differs, so it is excluded. */
export const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as const;
const MULTICALL_MAX = 50;
export function multicallFor(chainId: number): Address | null {
  const a = chainById(chainId)?.viem.contracts?.multicall3?.address;
  return a && a.toLowerCase() === MULTICALL3.toLowerCase() ? MULTICALL3 : null;
}
const multicallAbi = parseAbi(["function aggregate3Value((address target, bool allowFailure, uint256 value, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)"]);
const isNativeTransfer = (c: PreparedCall) => c.kind === "transfer" && !c.permit2 && !c.data && (c.value ?? 0n) > 0n && !!c.to;

export type Route = { mode: ExecMode; signatures: number; /** calls that go through Multicall3 (mode "multicall"); the rest are sequential */ native: PreparedCall[] };

/**
 * Pure routing: which path gives the fewest wallet confirmations for this chain's calls, without ever weakening safety.
 *  - smart account / wallet-advertised atomic batching: ONE signature (all-or-nothing)
 *  - independent plain transfers + wallet supports wallet_sendCalls (non-atomic OK): ONE confirmation
 *  - independent native-ETH payments from a regular wallet: ONE tx via Multicall3 (recipients must be plain accounts; simulated first)
 *  - anything else (ERC-20 from a regular wallet, Permit2 legs): one prompt per call — said plainly on the review screen
 * Dependent steps (approve → swap/bridge) are only ever batched when the wallet promises atomicity.
 */
export function chooseRoute(i: { smart: boolean; caps: ChainCaps; calls: PreparedCall[]; multicall: boolean }): Route {
  const n = i.calls.length;
  const permit2 = i.calls.filter((c) => c.permit2).length;
  if (i.smart) return { mode: "smart", signatures: 1, native: [] };
  if (i.caps.atomic && !permit2 && (n > 1 || i.caps.paymaster)) return { mode: "atomic", signatures: 1, native: [] };
  const independent = n > 1 && i.calls.every((c) => c.kind === "transfer" && !c.permit2);
  if (independent && i.caps.batch) return { mode: "batch", signatures: 1, native: [] };
  if (independent && i.multicall) {
    const native = i.calls.filter(isNativeTransfer);
    if (native.length >= 2 && native.length <= MULTICALL_MAX) return { mode: "multicall", signatures: 1 + (n - native.length), native };
  }
  return { mode: "sequential", signatures: n + permit2, native: [] };
}

const paymasterUrl = () => resolvePaymasterUrl(clientEnv.paymasterMode, clientEnv.paymasterUrl, typeof window === "undefined" ? undefined : window.location.origin);
/** Set when the paymaster fails this session: later attempts pay gas normally (user re-confirms). */
let paymasterDown = false;
export function isPaymasterError(e: unknown): boolean {
  return /paymaster|pm_get|sponsor|AA3[0-4]|erc-?7677/i.test(`${(e as Error)?.message ?? ""} ${(e as { shortMessage?: string })?.shortMessage ?? ""}`);
}
export const _resetPaymaster = () => { paymasterDown = false; };
export const PAYMASTER_MODE: GasMode = clientEnv.paymasterMode === "erc20" ? "erc20" : "sponsored";
const PAYMASTER_CHAINS = clientEnv.paymasterChainIds
  .split(",")
  .map((s) => Number(s.trim()))
  .filter(Boolean);

/** EIP-5792 wallet_getCapabilities for one chain (atomic + paymaster + whether wallet_sendCalls is usable at all). Never throws. */
export async function getChainCaps(config: AppWagmiConfig, chainId: number): Promise<ChainCaps> {
  const { address, connector } = getAccount(config);
  if (!address) return { atomic: false, paymaster: false, batch: false };
  let flags: Parameters<typeof walletFamily>[1];
  try { flags = (await connector?.getProvider?.()) as typeof flags; } catch { flags = null; }
  const family = walletFamily(connector, flags);
  const ask = async (chain?: number) => {
    try { return await getCapabilities(config, chain ? { account: address, chainId: chain as ChainId } : { account: address }); } catch { return null; }
  };
  // Some wallets ignore the chain filter or answer {} to it: ask once more for every chain.
  let parsed = parseWalletCaps(await ask(chainId), chainId);
  if (!parsed.found) parsed = parseWalletCaps(await ask(), chainId);
  const r = resolveCaps(parsed, family);
  return {
    atomic: r.atomic,
    batch: r.batch,
    paymaster: !paymasterDown && Boolean(paymasterUrl()) && PAYMASTER_CHAINS.includes(chainId) && r.paymaster,
    family,
  };
}

export async function supportsAtomicBatch(config: AppWagmiConfig, chainId: number): Promise<boolean> {
  return (await getChainCaps(config, chainId)).atomic;
}

export type SignaturePlan = {
  total: number;
  perChain: { chainId: number; calls: number; signatures: number; atomic: boolean; mode: ExecMode; gasless: boolean; gasMode?: GasMode }[];
};

/** How many wallet prompts the user will see — shown on the review screen BEFORE confirm. */
export async function planSignatures(
  config: AppWagmiConfig,
  batches: ChainBatch[],
  smart?: SmartExec | null,
): Promise<SignaturePlan> {
  const perChain = await Promise.all(
    batches.map(async (b) => {
      if (smart) {
        // ERC-4337 smart account: whole chain batch = one UserOperation = one signature
        return { chainId: b.chainId, calls: b.calls.length, signatures: 1, atomic: true, mode: "smart" as ExecMode, gasless: smartSponsored(b.chainId), gasMode: (smartSponsored(b.chainId) ? "sponsored" : "native") as GasMode };
      }
      const caps = await getChainCaps(config, b.chainId);
      const r = chooseRoute({ smart: false, caps, calls: b.calls, multicall: !!multicallFor(b.chainId) });
      return {
        chainId: b.chainId,
        calls: b.calls.length,
        signatures: r.signatures,
        atomic: r.mode === "atomic" || r.mode === "multicall" || (caps.atomic && b.calls.length === 1),
        mode: r.mode,
        gasless: caps.paymaster,
        gasMode: (caps.paymaster ? PAYMASTER_MODE : "native") as GasMode,
      };
    }),
  );
  return { total: perChain.reduce((s, c) => s + c.signatures, 0), perChain };
}

/** True only when the wallet can't do EIP-5792 sendCalls at all (safe to fall back). */
export function isUnsupportedError(e: unknown): boolean {
  const err = e as { code?: number; cause?: { code?: number }; message?: string; shortMessage?: string; name?: string };
  const code = err?.code ?? err?.cause?.code;
  if (code === 4200 || code === -32601 || code === 5700 || code === 5710) return true;
  const m = `${err?.name ?? ""} ${err?.shortMessage ?? ""} ${err?.message ?? ""}`;
  return /not supported|unsupported|method not found|does not support|UnsupportedNonOptionalCapability|AtomicityNotSupported/i.test(m) && !/reject|denied/i.test(m);
}

async function ensureChain(config: AppWagmiConfig, chainId: number) {
  if (getAccount(config).chainId !== chainId) {
    await switchChain(config, { chainId: chainId as ChainId });
  }
}

type Ctr = { batched: boolean; confirmations: number; /** why a cheaper path was abandoned (diagnostics only) */ note?: string };
const family = (c: ChainCaps) => c.family ?? "other";
const isHash32 = (x: string) => /^0x[0-9a-fA-F]{64}$/.test(x);

/**
 * wallet_sendCalls for one chain. `atomic` = atomicRequired (all-or-nothing); otherwise the wallet may run the calls in order under one confirmation.
 * Returns "fallback" only when the wallet can't do it at all (nothing was submitted); every other outcome is final ("handled").
 */
async function viaSendCalls(config: AppWagmiConfig, b: ChainBatch, caps: ChainCaps, atomic: boolean, opts: ExecOptions, ctr: Ctr): Promise<"handled" | "fallback" | "failed"> {
  for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "signing" });
  let id = "";
  // Independent payments may step down from "all-or-nothing" to "in order under one confirmation" if the wallet refuses atomicRequired (nothing was sent).
  const independent = b.calls.length > 1 && b.calls.every((c) => c.kind === "transfer" && !c.permit2);
  const attempts = atomic ? (independent ? [true, false] : [true]) : [false];
  for (let i = 0; i < attempts.length; i++) {
    const wantAtomic = attempts[i];
    try {
      ({ id } = await sendCalls(config, {
        chainId: b.chainId as ChainId,
        calls: b.calls.map((c) => ({ to: c.to, data: c.data, value: c.value })),
        // atomicRequired for dependent steps (approve+swap can never half-execute); independent payments may run in order
        forceAtomic: wantAtomic,
        // Base Builder Code (ERC-8021): Base + contract calls only; wallets that do not know the capability skip it (optional).
        capabilities: sendCallsCapabilities(b.chainId, b.calls, caps.paymaster ? { paymasterService: { url: paymasterUrl() } } : undefined),
      }));
      if (atomic && !wantAtomic) opts.onMode?.(b.chainId, "batch");
      break;
    } catch (e) {
      if (explainTxError(e).kind === "rejected") {
        // User explicitly declined — never fall back or re-prompt.
        const m = errMsg(e);
        for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "error", error: m });
        return "failed";
      }
      if (caps.paymaster && isPaymasterError(e)) {
        paymasterDown = true;
        for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "error", error: "Gas payment service unavailable — nothing was sent. Retry to pay gas normally." });
        return "failed";
      }
      // Pre-submission failure (sendCalls threw before returning an id): safe to fall back for unsupported wallets
      // or Farcaster host multi-sends whose wallet_sendCalls failed with a non-standard error.
      const canFallback = isUnsupportedError(e) || (caps.family === "farcaster" && independent);
      if (!canFallback) {
        const m = errMsg(e);
        for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "error", error: m });
        return "failed";
      }
      if (i < attempts.length - 1) continue;
      // Wallet can't do it (or Farcaster wallet_sendCalls failed pre-submission): fall back (nothing was submitted). Keep why.
      ctr.note = `wallet_sendCalls refused (${family(caps)}): ${errMsg(e).slice(0, 160)}`;
      for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "queued" });
      return "fallback";
    }
  }
  ctr.batched = true;
  ctr.confirmations += 1;
  for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "pending" });
  try {
    let res: Awaited<ReturnType<typeof waitForCallsStatus>> | null = null;
    try {
      res = await waitForCallsStatus(config, { id, timeout: 180_000 });
    } catch (e) {
      // Some wallets can't report call status; their id is then the tx hash itself.
      if (!(isUnsupportedError(e) && isHash32(id))) throw e;
    }
    if (!res) {
      const receipt = await waitForTransactionReceipt(config, { chainId: b.chainId as ChainId, hash: id as Hex, timeout: 180_000 });
      const ok = receipt.status === "success";
      for (const c of b.calls) opts.onUpdate({ callId: c.id, status: ok ? "success" : "error", hash: id as Hex, error: ok ? undefined : "Reverted" });
      return ok ? "handled" : "failed";
    }
    const rc = res.receipts ?? [];
    const perCall = rc.length === b.calls.length && rc.length > 1; // non-atomic: one receipt per call
    let allOk = true;
    b.calls.forEach((c, i) => {
      const r = perCall ? rc[i] : rc[0];
      const hash = r?.transactionHash as Hex | undefined;
      const ok = perCall ? r?.status === "success" : res.status === "success";
      if (!ok) allOk = false;
      opts.onUpdate({ callId: c.id, status: ok ? "success" : "error", hash, error: ok ? undefined : atomic || !perCall ? "Bundle reverted — nothing in it executed" : "This payment didn't go through — check your wallet activity before retrying" });
    });
    return allOk ? "handled" : "failed";
  } catch {
    // Submitted but not confirmed in time. NEVER resend (double-spend risk).
    for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "error", error: "Submitted — not confirmed yet. Check your wallet activity before retrying." });
    return "failed";
  }
}

/**
 * Native-ETH payments through Multicall3.aggregate3Value in ONE transaction. Safety: only when every recipient is a plain account (a contract could
 * credit msg.sender = Multicall3), the exact call is simulated first, allowFailure=false (all-or-nothing), value must equal the sum (Multicall3 reverts otherwise).
 * "fallback" = nothing was sent and the caller should pay one by one.
 */
async function viaMulticall(config: AppWagmiConfig, b: ChainBatch, native: PreparedCall[], opts: ExecOptions, ctr: Ctr): Promise<"handled" | "fallback" | "failed"> {
  const mc = multicallFor(b.chainId);
  const client = getPublicClient(config, { chainId: b.chainId as ChainId });
  const account = getAccount(config).address;
  if (!mc || !client || !account || native.length < 2 || native.length > MULTICALL_MAX) return "fallback";
  const total = native.reduce((s, c) => s + (c.value ?? 0n), 0n);
  const data = attributeData(b.chainId, encodeFunctionData({ abi: multicallAbi, functionName: "aggregate3Value", args: [native.map((c) => ({ target: c.to, allowFailure: false, value: c.value ?? 0n, callData: "0x" as Hex }))] }));
  try {
    const [mcCode, ...codes] = await Promise.all([client.getCode({ address: mc }), ...native.map((c) => client.getCode({ address: c.to }))]);
    if (!mcCode || mcCode === "0x") return "fallback";
    if (codes.some((x) => x && x !== "0x")) return "fallback"; // a recipient contract might treat the sender specially
    await client.call({ account, to: mc, data, value: total }); // reverts → throws → one-by-one instead
  } catch { return "fallback"; }
  for (const c of native) opts.onUpdate({ callId: c.id, status: "signing" });
  try {
    ctr.confirmations += 1;
    const hash = await sendTransaction(config, { chainId: b.chainId as ChainId, to: mc, data, value: total });
    ctr.batched = true;
    for (const c of native) opts.onUpdate({ callId: c.id, status: "pending", hash });
    const receipt = await waitForTransactionReceipt(config, { chainId: b.chainId as ChainId, hash, timeout: 180_000 });
    const ok = receipt.status === "success";
    for (const c of native) opts.onUpdate({ callId: c.id, status: ok ? "success" : "error", hash, error: ok ? undefined : "Reverted — nothing in it was paid" });
    return ok ? "handled" : "failed";
  } catch (e) {
    for (const c of native) opts.onUpdate({ callId: c.id, status: "error", error: errMsg(e) });
    return "failed";
  }
}

/**
 * Executes prepared batches. Only ever called from an explicit user "Confirm"
 * tap — every call is still individually approved in the user's wallet.
 * `confirmations` = how many wallet prompts this run actually asked for (drives honest "signed once" copy).
 */
export async function executeBatches(
  config: AppWagmiConfig,
  batches: ChainBatch[],
  opts: ExecOptions,
  smart?: SmartExec | null,
): Promise<{ batched: boolean; ok: boolean; confirmations: number; note?: string }> {
  const ctr: Ctr = { batched: false, confirmations: 0 };
  let allOk = true;

  if (smart) {
    for (const b of batches) {
      if (b.calls.some((c) => c.permit2)) {
        allOk = false;
        for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "error", error: "Permit2 is for regular wallets — re-quote (nothing was sent)" });
        continue;
      }
      opts.onMode?.(b.chainId, "atomic");
      for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "signing" });
      try {
        const hash = await smart.sendCalls(
          b.chainId,
          b.calls.map((c) => ({ to: c.to, data: c.data, value: c.value })),
        );
        ctr.batched = true;
        ctr.confirmations += 1;
        for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "pending", hash });
        const receipt = await waitForTransactionReceipt(config, { chainId: b.chainId as ChainId, hash, timeout: 180_000 });
        const ok = receipt.status === "success";
        if (!ok) allOk = false;
        for (const c of b.calls) opts.onUpdate({ callId: c.id, status: ok ? "success" : "error", hash, error: ok ? undefined : "Reverted" });
      } catch (e) {
        allOk = false;
        for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "error", error: errMsg(e) });
      }
    }
    return { batched: ctr.batched, ok: allOk, confirmations: ctr.confirmations, note: ctr.note };
  }

  for (const b of batches) {
    try {
      await ensureChain(config, b.chainId);
    } catch (e) {
      allOk = false;
      for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "error", error: explainTxError(e).kind === "rejected" ? "Network switch rejected" : `Couldn't switch network: ${errMsg(e)}` });
      continue;
    }

    const caps = await getChainCaps(config, b.chainId);
    const hasMulticall = !!multicallFor(b.chainId);
    let route = chooseRoute({ smart: false, caps, calls: b.calls, multicall: hasMulticall });
    opts.onMode?.(b.chainId, uiMode(route.mode));

    if (route.mode === "atomic" || route.mode === "batch") {
      const r = await viaSendCalls(config, b, caps, route.mode === "atomic", opts, ctr);
      if (r !== "fallback") { if (r === "failed") allOk = false; continue; }
      // the wallet can't actually batch: next best path for these calls, then one by one
      route = chooseRoute({ smart: false, caps: { ...caps, atomic: false, batch: false }, calls: b.calls, multicall: hasMulticall });
      opts.onMode?.(b.chainId, uiMode(route.mode));
    }

    let rest = b.calls;
    let halted = false;
    if (route.mode === "multicall") {
      const r = await viaMulticall(config, b, route.native, opts, ctr);
      if (r === "handled") rest = b.calls.filter((c) => !route.native.includes(c));
      else if (r === "failed") {
        allOk = false; halted = true; // a declined/failed prompt means stop; the rest are skipped, never re-prompted
        rest = b.calls.filter((c) => !route.native.includes(c));
      } else { for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "queued" }); opts.onMode?.(b.chainId, "sequential"); }
    }

    const failedGroups = new Set<string>();
    let executedPrior = false;
    for (const c of rest) {
      if (halted || (c.legGroup && failedGroups.has(c.legGroup))) {
        opts.onUpdate({ callId: c.id, status: "error", error: "Skipped after earlier failure" });
        continue;
      }
      let active = c;
      if (c.requote && (executedPrior || Date.now() >= c.requote.expiresAt - 10_000)) {
        try {
          active = await refreshSequentialCall(c, opts.fetchQuote);
        } catch (e) {
          allOk = false;
          opts.onUpdate({ callId: c.id, status: "error", error: errMsg(e) });
          if (c.legGroup) failedGroups.add(c.legGroup);
          else if (opts.haltOnError) halted = true;
          continue;
        }
      }
      opts.onUpdate({ callId: c.id, status: "signing" });
      try {
        ctr.confirmations += active.permit2 ? 2 : 1; // Permit2 = a typed-data signature + the transaction
        const data = attributeData(b.chainId, active.permit2 ? await permit2Data(config, active) : active.data); // Base Builder Code (Base + contract calls only)
        const hash = await sendTransaction(config, {
          chainId: b.chainId as ChainId,
          to: active.to,
          data,
          value: active.value,
        });
        executedPrior = true;
        opts.onUpdate({ callId: c.id, status: "pending", hash });
        const receipt = await waitForTransactionReceipt(config, {
          chainId: b.chainId as ChainId,
          hash,
          timeout: 180_000,
        });
        const ok = receipt.status === "success";
        if (!ok) allOk = false;
        opts.onUpdate({ callId: c.id, status: ok ? "success" : "error", hash, error: ok ? undefined : "Reverted" });
        if (!ok) {
          if (c.legGroup) failedGroups.add(c.legGroup);
          else if (opts.haltOnError || c.kind === "approve") halted = true;
        }
      } catch (e) {
        allOk = false;
        const m = errMsg(e);
        opts.onUpdate({ callId: c.id, status: "error", error: m });
        // A rejected prompt always stops the run; a failed leg only skips its own dependent steps when legGroup is set.
        if (explainTxError(e).kind === "rejected") halted = true;
        else if (c.legGroup) failedGroups.add(c.legGroup);
        else if (opts.haltOnError || c.kind === "approve") halted = true;
      }
    }
  }
  return { batched: ctr.batched, ok: allOk, confirmations: ctr.confirmations, note: ctr.note };
}
