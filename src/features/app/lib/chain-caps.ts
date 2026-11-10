import { ALL_CHAINS, CHAINS, type ChainKey } from "@/features/app/lib/chains";

/**
 * Single source of truth for what each chain can do in Full Send.
 * Measured with `npx tsx scripts/chain-check/capabilities.mts` (2026-11-09, read-only: balance reads,
 * gas estimates and LI.FI quotes through the app's API). Re-run it before flipping a flag.
 * - balances: wallet scan loads reliably (RPC and/or indexer)
 * - send: native + ERC20 transfers build and gas-estimate on the chain's RPCs
 * - swap: same-chain swap quotes (LI.FI)
 * - bridgeIn / bridgeOut: cross-chain quotes into / out of the chain (LI.FI)
 * A chain that fails swap/bridge is hidden from every Swap picker; one that fails send is hidden from Send pickers.
 * Coins on hidden chains still show in "Your coins" (labelled) when their balance loads.
 */
export type ChainCaps = { balances: boolean; send: boolean; swap: boolean; bridgeIn: boolean; bridgeOut: boolean };

const FULL: ChainCaps = { balances: true, send: true, swap: true, bridgeIn: true, bridgeOut: true };
/** LI.FI's chain list doesn't include these, so there is no swap or bridge route in or out. */
const SEND_ONLY: ChainCaps = { balances: true, send: true, swap: false, bridgeIn: false, bridgeOut: false };

export const CHAIN_CAPS: Record<ChainKey, ChainCaps> = {
  ethereum: FULL, base: FULL, arbitrum: FULL, optimism: FULL, polygon: FULL, bsc: FULL, avalanche: FULL,
  zksync: FULL, linea: FULL, scroll: FULL, unichain: FULL, gnosis: FULL, mantle: FULL, celo: FULL,
  blast: SEND_ONLY,
  zora: SEND_ONLY,
};

export const caps = (k: ChainKey): ChainCaps => CHAIN_CAPS[k];
/** Can coins on this chain be swapped (same-chain or bridged out)? */
export const canSwapFrom = (k: ChainKey) => CHAIN_CAPS[k].swap || CHAIN_CAPS[k].bridgeOut;
/** Can a swap or cross-chain send deliver onto this chain? */
export const canReceiveVia = (k: ChainKey) => CHAIN_CAPS[k].swap || CHAIN_CAPS[k].bridgeIn;
export const canSend = (k: ChainKey) => CHAIN_CAPS[k].send;
/** Fully tradeable chains: shown in Swap pickers, trade chips and the Grok swap chain list. */
export const SWAP_CHAINS = ALL_CHAINS.filter((c) => CHAIN_CAPS[c.key].swap && CHAIN_CAPS[c.key].bridgeIn && CHAIN_CAPS[c.key].bridgeOut);
export const SEND_CHAINS = ALL_CHAINS.filter((c) => CHAIN_CAPS[c.key].send);
/** Chains a cross-chain send/swap can land on (bridge in). */
export const BRIDGE_DEST_CHAINS = ALL_CHAINS.filter((c) => CHAIN_CAPS[c.key].bridgeIn);
export const BALANCE_CHAINS = ALL_CHAINS.filter((c) => CHAIN_CAPS[c.key].balances);

/** Short label for a coin row on a chain with limited support, or null when everything works. */
export function chainLimitLabel(k: ChainKey): string | null {
  const c = CHAIN_CAPS[k];
  if (!c.send && !canSwapFrom(k)) return "View only";
  if (!canSwapFrom(k)) return "Send only";
  return null;
}

export const noSwapMessage = (k: ChainKey) => `Swaps and bridges aren't available on ${CHAINS[k].name} yet — coins there can only be sent on ${CHAINS[k].name}.`;

type IntentLike = {
  transfers: { chain: ChainKey | null; toChain: ChainKey | null; token: string }[];
  swaps: { chain: ChainKey | null; toChain: ChainKey | null; token: string }[];
  swapDust?: { chain: ChainKey | null } | null;
  warnings: string[];
};

/** Drop parts of a parsed command that need a capability the chain lacks, with a plain warning for each. */
export function enforceChainCaps<T extends IntentLike>(intent: T): T {
  const warnings = [...intent.warnings];
  const transfers = intent.transfers.filter((t) => {
    if (t.chain && !canSend(t.chain)) { warnings.push(`Sending on ${CHAINS[t.chain].name} isn't supported — dropped ${t.token}.`); return false; }
    if (t.toChain && t.toChain !== t.chain && !CHAIN_CAPS[t.toChain].bridgeIn) { warnings.push(`Can't deliver to ${CHAINS[t.toChain].name} — cross-chain sends there aren't supported. Dropped ${t.token}.`); return false; }
    if (t.toChain && t.chain && t.toChain !== t.chain && !CHAIN_CAPS[t.chain].bridgeOut) { warnings.push(`${noSwapMessage(t.chain)} Dropped ${t.token}.`); return false; }
    return true;
  });
  const swaps = intent.swaps.filter((s) => {
    const bad = [s.chain, s.toChain].find((k): k is ChainKey => !!k && !(CHAIN_CAPS[k].swap && CHAIN_CAPS[k].bridgeIn && CHAIN_CAPS[k].bridgeOut));
    if (bad) { warnings.push(`${noSwapMessage(bad)} Dropped the ${s.token} swap.`); return false; }
    return true;
  });
  let swapDust = intent.swapDust;
  if (swapDust?.chain && !canSwapFrom(swapDust.chain)) { warnings.push(noSwapMessage(swapDust.chain)); swapDust = null; }
  return { ...intent, transfers, swaps, swapDust, warnings: warnings.slice(0, 5) };
}
