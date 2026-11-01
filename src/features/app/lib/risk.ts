import type { RiskFlag } from "@/features/app/lib/simulate";
import type { TokenAsset } from "@/features/app/lib/types";

/** Canonical stablecoin contracts. A token CLAIMING one of these symbols at another address is an impostor. */
const CANONICAL: Record<string, Record<number, string>> = {
  USDC: { 1: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", 8453: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", 42161: "0xaf88d065e77c8cc2239327c5edb3a432268e5831", 10: "0x0b2c639c533813f4aa9d7837caf62653d097ff85", 137: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", 43114: "0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e", 59144: "0x176211869ca2b568f2a7d4ee941e073a821ee1ff" },
  USDT: { 1: "0xdac17f958d2ee523a2206206994597c13d831ec7", 42161: "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9", 10: "0x94b008aa00579c1307b0ef2c499ad98a8ce58e58", 137: "0xc2132d05d31c914a87c6611c10748aeb04b58e8f", 56: "0x55d398326f99059ff775485246999027b3197955" },
};
const LURE = /(https?:|www\.|\.com|\.io|\.xyz|\.net|claim|reward|airdrop|visit|t\.me|voucher|\$\s?\d)/i;
// Look-alike letters (Cyrillic "UЅDC", Greek "ΕΤΗ") imitating a well-known ticker are a classic trick.
// Emoji and other scripts are fine on their own (Zora coins use them all the time).
const CONFUSABLE: Record<string, string> = { "а": "A", "в": "B", "е": "E", "к": "K", "м": "M", "н": "H", "о": "O", "р": "P", "с": "C", "т": "T", "у": "Y", "х": "X", "ѕ": "S", "і": "I", "ј": "J", "ԁ": "D", "ԛ": "Q", "ԝ": "W", "α": "A", "β": "B", "ε": "E", "η": "H", "ι": "I", "κ": "K", "μ": "M", "ν": "N", "ο": "O", "ρ": "P", "τ": "T", "υ": "Y", "χ": "X", "ζ": "Z" };
export const MAJOR_SYMBOLS = new Set(["ETH", "WETH", "USDC", "USDT", "DAI", "WBTC", "CBBTC", "BTC", "OP", "ARB", "POL", "MATIC", "BNB", "AVAX", "DEGEN", "ZORA", "AERO", "USDS", "USDE", "PYUSD", "EURC", "LINK", "UNI"]);
export function lookalikeOf(symbol: string): string | null {
  let changed = false;
  const skel = [...symbol.normalize("NFKC")]
    .map((ch) => {
      const m = CONFUSABLE[ch.toLowerCase()];
      if (m) changed = true;
      return m ?? ch;
    })
    .join("")
    .replace(/\s|[\u200b-\u200f]|\u2060|\ufe0f/g, "")
    .toUpperCase();
  return changed && MAJOR_SYMBOLS.has(skel) ? skel : null;
}

export type TokenRisk = { level: "block" | "warn" | "info"; code: string; message: string };

export function tokenRisks(a: Pick<TokenAsset, "symbol" | "name" | "chainId" | "contractAddress" | "isNative" | "priceUsd" | "balanceNum">): TokenRisk[] {
  if (a.isNative) return [];
  const out: TokenRisk[] = [];
  const addr = a.contractAddress?.toLowerCase();
  const sym = a.symbol.trim().toUpperCase();
  const canon = CANONICAL[sym]?.[a.chainId];
  if (canon && addr && addr !== canon) out.push({ level: "block", code: "token-impostor", message: `${a.symbol} here is NOT the real ${sym} contract — likely a scam token.` });
  if (LURE.test(a.name) || LURE.test(a.symbol)) out.push({ level: "block", code: "token-lure", message: `"${a.name}" contains a link/claim lure — classic airdrop scam. Don't interact.` });
  const imitates = lookalikeOf(a.symbol);
  if (imitates) out.push({ level: "warn", code: "token-homoglyph", message: `${a.symbol} uses look-alike characters to imitate ${imitates}.` });
  if (a.priceUsd <= 0 && a.balanceNum > 0) out.push({ level: "info", code: "token-unpriced", message: `${a.symbol} has no market price — it may be illiquid or spam.` });
  return out;
}

export const isScam = (a: Parameters<typeof tokenRisks>[0]) => tokenRisks(a).some((r) => r.level === "block");

/** Quote sanity: value lost between what you put in and what comes out (USD, as priced by the aggregator). */
export function priceRisks(routes: { id: string; label: string; fromUsd: number; toUsd: number }[]): RiskFlag[] {
  const out: RiskFlag[] = [];
  for (const r of routes) {
    if (!(r.fromUsd > 0)) {
      out.push({ level: "info", code: "price-unknown", message: `${r.label}: no USD price for the input — can't check the rate.`, callId: r.id });
      continue;
    }
    const loss = 1 - r.toUsd / r.fromUsd;
    if (loss >= 0.15) out.push({ level: "block", code: "price-bad", message: `${r.label}: you'd lose ${(loss * 100).toFixed(1)}% of the value. Blocked — try a smaller amount or another token.`, callId: r.id });
    else if (loss >= 0.03) out.push({ level: "warn", code: "price-impact", message: `${r.label}: ${(loss * 100).toFixed(1)}% lost to price impact + fees.`, callId: r.id });
  }
  return out;
}

/** Can this coin be offered as a "pay me in" currency? Native coins, or priced tokens with no warnings. */
export function isRequestable(a: Parameters<typeof tokenRisks>[0]): boolean {
  return a.isNative || (a.priceUsd > 0 && tokenRisks(a).every((r) => r.level === "info"));
}
