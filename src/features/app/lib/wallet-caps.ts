/**
 * Pure helpers for reading EIP-5792 `wallet_getCapabilities` answers and recognising which wallet family we are talking to.
 * Wallets disagree on the shape (EIP-5792 final `atomic.status`, Coinbase legacy `atomicBatch.supported`, `atomic.supported`),
 * on whether the answer is filtered to the asked chain, and some (Farcaster / Base app host, Coinbase SDK before a fresh connect) answer with `{}`.
 * Reading any of those wrongly used to drop a Coinbase / Base app wallet to one prompt per recipient.
 */

export type WalletFamily = "farcaster" | "coinbase" | "other";

type ConnectorLike = { id?: string; name?: string; rdns?: string | readonly string[] | undefined } | null | undefined;
type ProviderFlags = { isCoinbaseWallet?: boolean; isCoinbaseBrowser?: boolean; isBaseApp?: boolean; isBaseAccount?: boolean } | null | undefined;

const COINBASE_RE = /coinbase|base[\s_-]?(account|app)|baseaccount/i;

/** Which wallet family a connector (and, for the generic "injected" connector, its provider flags) belongs to. */
export function walletFamily(c: ConnectorLike, provider?: ProviderFlags): WalletFamily {
  const id = c?.id ?? "";
  if (id === "farcaster" || id === "farcasterMiniApp") return "farcaster";
  const rdns = Array.isArray(c?.rdns) ? (c?.rdns as readonly string[]).join(" ") : String(c?.rdns ?? "");
  if (COINBASE_RE.test(`${id} ${c?.name ?? ""} ${rdns}`)) return "coinbase";
  if (provider && (provider.isCoinbaseWallet || provider.isCoinbaseBrowser || provider.isBaseApp || provider.isBaseAccount)) return "coinbase";
  return "other";
}

export type ParsedCaps = {
  /** the wallet returned a non-empty capability object for this chain */
  found: boolean;
  /** wallet promises all-or-nothing batching (or will offer to upgrade the account for it) */
  atomic: boolean;
  paymaster: boolean;
};

const yes = (v: unknown) => v === true || v === "supported" || v === "ready";
const isChainKey = (k: string) => /^(0x[0-9a-fA-F]+|\d+)$/.test(k);

/** `raw` may be one chain's capabilities (wagmi/viem flatten it) or the whole `{ "0x2105": {...} }` map some wallets return regardless of the filter. */
export function parseWalletCaps(raw: unknown, chainId: number): ParsedCaps {
  const none: ParsedCaps = { found: false, atomic: false, paymaster: false };
  if (!raw || typeof raw !== "object") return none;
  let flat = raw as Record<string, unknown>;
  const keys = Object.keys(flat);
  if (keys.length > 0 && keys.every(isChainKey)) {
    const k = keys.find((x) => Number(x) === chainId);
    const entry = k ? flat[k] : undefined;
    if (!entry || typeof entry !== "object") return none;
    flat = entry as Record<string, unknown>;
  }
  if (Object.keys(flat).length === 0) return none;
  const atomic = flat.atomic as { status?: unknown; supported?: unknown } | undefined;
  const legacy = flat.atomicBatch as { supported?: unknown } | undefined;
  const pm = flat.paymasterService as { supported?: unknown } | undefined;
  return {
    found: true,
    atomic: yes(atomic?.status) || yes(atomic?.supported) || yes(legacy?.supported),
    paymaster: pm?.supported === true,
  };
}

/**
 * Combine what the wallet said with what we know about its family.
 *  - answered: believe it (a Coinbase EOA that says "not atomic" stays non-atomic).
 *  - Coinbase / Base account that did not answer: Smart Wallets always execute wallet_sendCalls as one UserOperation, so ask for atomic;
 *    atomicRequired makes any wallet that can't comply refuse before anything is sent, and the executor then steps down safely.
 *  - Farcaster / Base app mini-app host: wallet_sendCalls is documented (one confirmation, calls in order), atomic is not promised.
 */
export function resolveCaps(p: ParsedCaps, family: WalletFamily): { atomic: boolean; batch: boolean; paymaster: boolean; hinted: boolean } {
  if (p.found) return { atomic: p.atomic, batch: true, paymaster: p.paymaster, hinted: false };
  if (family === "coinbase") return { atomic: true, batch: true, paymaster: false, hinted: true };
  if (family === "farcaster") return { atomic: false, batch: true, paymaster: false, hinted: true };
  return { atomic: false, batch: false, paymaster: false, hinted: false };
}
