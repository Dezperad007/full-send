import { clientEnv } from "@/config/client-env";
import { smartSponsored, type SmartExec } from "@/features/app/lib/smart-exec";
import {
  getAccount,
  getCapabilities,
  sendCalls,
  readContract,
  sendTransaction,
  signTypedData,
  switchChain,
  waitForCallsStatus,
  waitForTransactionReceipt,
} from "wagmi/actions";
import type { AppWagmiConfig } from "@/features/app/lib/wagmi-config";
import type { ChainBatch , PreparedCall } from "@/features/app/lib/calls";
import { resolvePaymasterUrl, type GasMode } from "@/features/app/lib/gas";
import { errMsg } from "@/features/app/lib/format";
import type { Hex, LineStatus } from "@/features/app/lib/types";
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

export type ExecOptions = {
  onUpdate: (u: ExecUpdate) => void;
  onMode?: (chainId: number, mode: "atomic" | "sequential") => void;
  /** Stop after first failure on a chain (default true for swaps: approve→swap ordering). */
  haltOnError?: boolean;
};

export type ChainCaps = { atomic: boolean; paymaster: boolean };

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

/** EIP-5792 wallet_getCapabilities for one chain (atomic + paymaster). */
export async function getChainCaps(config: AppWagmiConfig, chainId: number): Promise<ChainCaps> {
  try {
    const { address } = getAccount(config);
    if (!address) return { atomic: false, paymaster: false };
    const caps = (await getCapabilities(config, {
      account: address,
      chainId: chainId as ChainId,
    })) as Record<string, unknown>;
    const atomic = caps.atomic as { status?: string } | undefined;
    const legacy = caps.atomicBatch as { supported?: boolean } | undefined;
    // "ready" = EIP-7702 upgradeable EOA (e.g. MetaMask) — wallet will prompt to upgrade
    const isAtomic = atomic?.status === "supported" || atomic?.status === "ready" || legacy?.supported === true;
    const pm = caps.paymasterService as { supported?: boolean } | undefined;
    return {
      atomic: isAtomic,
      paymaster: !paymasterDown && Boolean(paymasterUrl()) && PAYMASTER_CHAINS.includes(chainId) && pm?.supported === true,
    };
  } catch {
    return { atomic: false, paymaster: false };
  }
}

export async function supportsAtomicBatch(config: AppWagmiConfig, chainId: number): Promise<boolean> {
  return (await getChainCaps(config, chainId)).atomic;
}

export type SignaturePlan = {
  total: number;
  perChain: { chainId: number; calls: number; signatures: number; atomic: boolean; gasless: boolean; gasMode?: GasMode }[];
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
        return { chainId: b.chainId, calls: b.calls.length, signatures: 1, atomic: true, gasless: smartSponsored(b.chainId), gasMode: (smartSponsored(b.chainId) ? "sponsored" : "native") as GasMode };
      }
      const caps = await getChainCaps(config, b.chainId);
      const atomic = caps.atomic && b.calls.length > 1;
      return {
        chainId: b.chainId,
        calls: b.calls.length,
        signatures: atomic ? 1 : b.calls.length + b.calls.filter((c) => c.permit2).length,
        atomic: atomic || (caps.atomic && b.calls.length === 1),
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

/**
 * Executes prepared batches. Only ever called from an explicit user "Confirm"
 * tap — every call is still individually approved in the user's wallet.
 */
export async function executeBatches(
  config: AppWagmiConfig,
  batches: ChainBatch[],
  opts: ExecOptions,
  smart?: SmartExec | null,
): Promise<{ batched: boolean; ok: boolean }> {
  let anyBatched = false;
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
        anyBatched = true;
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
    return { batched: anyBatched, ok: allOk };
  }

  for (const b of batches) {
    try {
      await ensureChain(config, b.chainId);
    } catch (e) {
      allOk = false;
      for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "error", error: errMsg(e) === "Rejected in wallet" ? "Network switch rejected" : `Couldn't switch network: ${errMsg(e)}` });
      continue;
    }

    const caps = await getChainCaps(config, b.chainId);
    // Use sendCalls even for a single call when a paymaster is available (gasless)
    // Permit2 legs are EOA-only (signature first, then one tx) → always sequential.
    const atomic = caps.atomic && !b.calls.some((c) => c.permit2) && (b.calls.length > 1 || caps.paymaster);
    opts.onMode?.(b.chainId, atomic ? "atomic" : "sequential");

    if (atomic) {
      for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "signing" });
      let id: string;
      try {
        ({ id } = await sendCalls(config, {
          chainId: b.chainId as ChainId,
          calls: b.calls.map((c) => ({ to: c.to, data: c.data, value: c.value })),
          // atomicRequired: all-or-nothing, so approve+swap can never half-execute
          forceAtomic: true,
          capabilities: caps.paymaster ? { paymasterService: { url: paymasterUrl() } } : undefined,
        }));
      } catch (e) {
        if (!isUnsupportedError(e)) {
          // Rejection, insufficient gas, etc. — never silently re-prompt the same calls.
          allOk = false;
          if (caps.paymaster && isPaymasterError(e)) {
            paymasterDown = true;
            for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "error", error: "Gas payment service unavailable — nothing was sent. Retry to pay gas normally." });
            continue;
          }
          const m = errMsg(e);
          for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "error", error: m });
          continue;
        }
        // Wallet advertised 5792 but can't do it: fall back to one-by-one (nothing was submitted).
        for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "queued" });
        opts.onMode?.(b.chainId, "sequential");
        id = "";
      }
      if (id) {
        anyBatched = true;
        for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "pending" });
        try {
          const res = await waitForCallsStatus(config, { id, timeout: 180_000 });
          const hash = res.receipts?.[0]?.transactionHash as Hex | undefined;
          const ok = res.status === "success";
          if (!ok) allOk = false;
          for (const c of b.calls) {
            opts.onUpdate({ callId: c.id, status: ok ? "success" : "error", hash, error: ok ? undefined : "Bundle reverted — nothing in it executed" });
          }
        } catch {
          // Submitted but not confirmed in time. NEVER resend (double-spend risk).
          allOk = false;
          for (const c of b.calls) opts.onUpdate({ callId: c.id, status: "error", error: "Submitted — not confirmed yet. Check your wallet activity before retrying." });
        }
        continue;
      }
    }

    let halted = false;
    for (const c of b.calls) {
      if (halted) {
        opts.onUpdate({ callId: c.id, status: "error", error: "Skipped after earlier failure" });
        continue;
      }
      opts.onUpdate({ callId: c.id, status: "signing" });
      try {
        const data = c.permit2 ? await permit2Data(config, c) : c.data;
        const hash = await sendTransaction(config, {
          chainId: b.chainId as ChainId,
          to: c.to,
          data,
          value: c.value,
        });
        opts.onUpdate({ callId: c.id, status: "pending", hash });
        const receipt = await waitForTransactionReceipt(config, {
          chainId: b.chainId as ChainId,
          hash,
          timeout: 180_000,
        });
        const ok = receipt.status === "success";
        if (!ok) allOk = false;
        opts.onUpdate({ callId: c.id, status: ok ? "success" : "error", hash, error: ok ? undefined : "Reverted" });
        if (!ok && (opts.haltOnError || c.kind === "approve")) halted = true;
      } catch (e) {
        allOk = false;
        const m = errMsg(e);
        opts.onUpdate({ callId: c.id, status: "error", error: m });
        // A rejected prompt means "stop"; a failed approve makes the next swap pointless.
        if (opts.haltOnError || c.kind === "approve" || m === "Rejected in wallet") halted = true;
      }
    }
  }
  return { batched: anyBatched, ok: allOk };
}
