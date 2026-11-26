import type { ChainKey } from "@/features/app/lib/chains";

/**
 * Curated tokenized-stock registry.
 *
 * Rules (see SETUP.md → "Tokenized stocks"):
 *  - An entry is listed ONLY when (1) its contract/mint address was verified from the issuer's
 *    official source and (2) a live route was confirmed (LI.FI quote on EVM, Jupiter/LI.FI on Solana).
 *  - xStocks (Backed Finance): addresses from https://api.xstocks.fi/api/v2/public/assets/{SYMBOL}
 *    (official xStocks API, `deployments[]`). Same EVM address on every EVM chain.
 *  - Ondo Global Markets: AAPLon from https://docs.ondo.finance (asset address API example); every other
 *    Ondo token was checked on-chain to be a BeaconProxy of the same Ondo GM beacon
 *    (0x985462c9aa4d6c3ad59ae6e1e9c0c11347ed1598) as AAPLon.
 *  - Verified 2026-10-28. Arbitrum / Optimism xStocks exist but had NO working route → not listed.
 *  - v3.57 (2026-11-26): xStocks on Ethereum/BSC removed. Read-only LI.FI quotes found no route at $100 for 16 of 18
 *    and 25–90% loss at $5, so the swap refused them (>10% impact). xStocks stay on Solana (Jupiter, <0.5% impact);
 *    Ondo stays on Ethereum (<1% at $5–$100). NFLXx/TBLLx had no other deployment and were dropped.
 *    Ondo on BNB/Solana not listed (address source / liquidity not verified to our bar).
 *
 * To add one: verify the address from the issuer, run `pnpm tsx scripts/check-stock-routes.ts`
 * (or a manual LI.FI quote) and append an entry below.
 */

export type StockChain = Extract<ChainKey, "ethereum" | "bsc"> | "solana";
export type StockIssuerId = "xstocks" | "ondo";

export type StockDeployment = { chain: StockChain; address: string; decimals: number };
export type StockToken = {
  ticker: string;
  name: string;
  issuer: StockIssuerId;
  /** On-chain symbol, e.g. AAPLx / AAPLon */
  symbol: string;
  kind: "stock" | "etf";
  deployments: StockDeployment[];
};

export type StockIssuer = {
  id: StockIssuerId;
  name: string;
  legal: string;
  url: string;
  sourceUrl: string;
  /** ISO-3166 alpha-2 codes where the issuer says the product is NOT available. */
  restricted: string[];
  restrictionText: string;
  hours: string;
};

export const STOCK_ISSUERS: Record<StockIssuerId, StockIssuer> = {
  xstocks: {
    id: "xstocks",
    name: "xStocks",
    legal: "Backed Assets (JE) Ltd — tracker certificates fully backed by the underlying share",
    url: "https://xstocks.fi",
    sourceUrl: "https://docs.xstocks.fi/apis/openapi/assets",
    restricted: ["US", "CA", "GB", "AU"],
    restrictionText: "Not available to US persons or residents of the US, Canada, the UK or Australia (and sanctioned countries).",
    hours: "Primary issuance 24/5; DEX pools trade 24/7 but can drift from the stock price when US markets are closed.",
  },
  ondo: {
    id: "ondo",
    name: "Ondo Global Markets",
    legal: "Ondo Global Markets (BVI) — tokens give economic exposure, not shareholder rights",
    url: "https://ondo.finance/global-markets",
    sourceUrl: "https://docs.ondo.finance/ondo-stocks/eligibility",
    restricted: ["US", "CA", "CU", "IR", "KP", "RU", "BY", "SY", "AF", "MM", "LY", "SO", "SS", "SD"],
    restrictionText: "Not available to US persons or anyone placing orders from the US, Canada or sanctioned jurisdictions; qualified-investor-only in the UK, Switzerland and Singapore. Ondo tokens enforce compliance on transfer.",
    hours: "Mint/redeem 24/5 with lower off-hours limits; DEX liquidity is thinner outside US market hours.",
  },
};

export const STOCKS: StockToken[] = [
  { ticker: "AAPL", name: "Apple", issuer: "xstocks", symbol: "AAPLx", kind: "stock", deployments: [{ chain: "solana", address: "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp", decimals: 8 }] },
  { ticker: "AAPL", name: "Apple", issuer: "ondo", symbol: "AAPLon", kind: "stock", deployments: [{ chain: "ethereum", address: "0x14c3abF95Cb9C93a8b82C1CdCB76D72Cb87b2d4c", decimals: 18 }] },
  { ticker: "TSLA", name: "Tesla", issuer: "xstocks", symbol: "TSLAx", kind: "stock", deployments: [{ chain: "solana", address: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB", decimals: 8 }] },
  { ticker: "TSLA", name: "Tesla", issuer: "ondo", symbol: "TSLAon", kind: "stock", deployments: [{ chain: "ethereum", address: "0xf6b1117ec07684D3958caD8BEb1b302bfD21103f", decimals: 18 }] },
  { ticker: "NVDA", name: "NVIDIA", issuer: "xstocks", symbol: "NVDAx", kind: "stock", deployments: [{ chain: "solana", address: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", decimals: 8 }] },
  { ticker: "NVDA", name: "NVIDIA", issuer: "ondo", symbol: "NVDAon", kind: "stock", deployments: [{ chain: "ethereum", address: "0x2D1F7226Bd1F780AF6B9A49DCC0aE00E8Df4bDEE", decimals: 18 }] },
  { ticker: "MSFT", name: "Microsoft", issuer: "xstocks", symbol: "MSFTx", kind: "stock", deployments: [{ chain: "solana", address: "XspzcW1PRtgf6Wj92HCiZdjzKCyFekVD8P5Ueh3dRMX", decimals: 8 }] },
  { ticker: "MSFT", name: "Microsoft", issuer: "ondo", symbol: "MSFTon", kind: "stock", deployments: [{ chain: "ethereum", address: "0xB812837b81a3a6b81d7CD74CfB19A7f2784555E5", decimals: 18 }] },
  { ticker: "AMZN", name: "Amazon", issuer: "xstocks", symbol: "AMZNx", kind: "stock", deployments: [{ chain: "solana", address: "Xs3eBt7uRfJX8QUs4suhyU8p2M6DoUDrJyWBa8LLZsg", decimals: 8 }] },
  { ticker: "AMZN", name: "Amazon", issuer: "ondo", symbol: "AMZNon", kind: "stock", deployments: [{ chain: "ethereum", address: "0xbb8774FB97436d23d74C1b882E8E9A69322cFD31", decimals: 18 }] },
  { ticker: "GOOGL", name: "Alphabet (Class A)", issuer: "xstocks", symbol: "GOOGLx", kind: "stock", deployments: [{ chain: "solana", address: "XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN", decimals: 8 }] },
  { ticker: "GOOGL", name: "Alphabet (Class A)", issuer: "ondo", symbol: "GOOGLon", kind: "stock", deployments: [{ chain: "ethereum", address: "0xbA47214eDd2bb43099611b208f75E4b42FDcfEDc", decimals: 18 }] },
  { ticker: "META", name: "Meta Platforms", issuer: "xstocks", symbol: "METAx", kind: "stock", deployments: [{ chain: "solana", address: "Xsa62P5mvPszXL1krVUnU5ar38bBSVcWAB6fmPCo5Zu", decimals: 8 }] },
  { ticker: "META", name: "Meta Platforms", issuer: "ondo", symbol: "METAon", kind: "stock", deployments: [{ chain: "ethereum", address: "0x59644165402b611b350645555B50Afb581C71EB2", decimals: 18 }] },
  { ticker: "SPY", name: "S&P 500 ETF (SPDR)", issuer: "xstocks", symbol: "SPYx", kind: "etf", deployments: [{ chain: "solana", address: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", decimals: 8 }] },
  { ticker: "SPY", name: "S&P 500 ETF (SPDR)", issuer: "ondo", symbol: "SPYon", kind: "etf", deployments: [{ chain: "ethereum", address: "0xFeDC5f4a6c38211c1338aa411018DFAf26612c08", decimals: 18 }] },
  { ticker: "QQQ", name: "Nasdaq-100 ETF (Invesco QQQ)", issuer: "xstocks", symbol: "QQQx", kind: "etf", deployments: [{ chain: "solana", address: "Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ", decimals: 8 }] },
  { ticker: "QQQ", name: "Nasdaq-100 ETF (Invesco QQQ)", issuer: "ondo", symbol: "QQQon", kind: "etf", deployments: [{ chain: "ethereum", address: "0x0e397938C1Aa0680954093495B70A9F5e2249aBa", decimals: 18 }] },
  { ticker: "COIN", name: "Coinbase", issuer: "xstocks", symbol: "COINx", kind: "stock", deployments: [{ chain: "solana", address: "Xs7ZdzSHLU9ftNJsii5fCeJhoRWSC32SQGzGQtePxNu", decimals: 8 }] },
  { ticker: "COIN", name: "Coinbase", issuer: "ondo", symbol: "COINon", kind: "stock", deployments: [{ chain: "ethereum", address: "0xF042cfa86cf1D598a75Bdb55c3507a1F39f9493b", decimals: 18 }] },
  { ticker: "MSTR", name: "Strategy (MicroStrategy)", issuer: "xstocks", symbol: "MSTRx", kind: "stock", deployments: [{ chain: "solana", address: "XsP7xzNPvEHS1m6qfanPUGjNmdnmsLKEoNAnHjdxxyZ", decimals: 8 }] },
  { ticker: "MSTR", name: "Strategy (MicroStrategy)", issuer: "ondo", symbol: "MSTRon", kind: "stock", deployments: [{ chain: "ethereum", address: "0xCabD955322dfbf94C084929ac5E9Eca3fEB5556F", decimals: 18 }] },
  { ticker: "HOOD", name: "Robinhood Markets", issuer: "xstocks", symbol: "HOODx", kind: "stock", deployments: [{ chain: "solana", address: "XsvNBAYkrDRNhA7wPHQfX3ZUXZyZLdnCQDfHZ56bzpg", decimals: 8 }] },
  { ticker: "HOOD", name: "Robinhood Markets", issuer: "ondo", symbol: "HOODon", kind: "stock", deployments: [{ chain: "ethereum", address: "0x998f02A9E343EF6E3E6f28700d5A20F839fD74E6", decimals: 18 }] },
  { ticker: "CRCL", name: "Circle Internet Group", issuer: "xstocks", symbol: "CRCLx", kind: "stock", deployments: [{ chain: "solana", address: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1", decimals: 8 }] },
  { ticker: "CRCL", name: "Circle Internet Group", issuer: "ondo", symbol: "CRCLon", kind: "stock", deployments: [{ chain: "ethereum", address: "0x3632DEa96A953C11dac2f00b4A05a32CD1063fAE", decimals: 18 }] },
  { ticker: "AMD", name: "AMD", issuer: "xstocks", symbol: "AMDx", kind: "stock", deployments: [{ chain: "solana", address: "XsXcJ6GZ9kVnjqGsjBnktRcuwMBmvKWh8S93RefZ1rF", decimals: 8 }] },
  { ticker: "AMD", name: "AMD", issuer: "ondo", symbol: "AMDon", kind: "stock", deployments: [{ chain: "ethereum", address: "0x0C1f3412A44Ff99E40bF14e06e5Ea321aE7B3938", decimals: 18 }] },
  { ticker: "NFLX", name: "Netflix", issuer: "ondo", symbol: "NFLXon", kind: "stock", deployments: [{ chain: "ethereum", address: "0x032deC3372F25C41EA8054B4987a7c4832CDB338", decimals: 18 }] },
  { ticker: "PLTR", name: "Palantir", issuer: "xstocks", symbol: "PLTRx", kind: "stock", deployments: [{ chain: "solana", address: "XsoBhf2ufR8fTyNSjqfU71DYGaE6Z3SUGAidpzriAA4", decimals: 8 }] },
  { ticker: "PLTR", name: "Palantir", issuer: "ondo", symbol: "PLTRon", kind: "stock", deployments: [{ chain: "ethereum", address: "0x0c666485b02F7A87d21AdD7AEb9F5e64975AA490", decimals: 18 }] },
  { ticker: "GLD", name: "SPDR Gold Shares", issuer: "xstocks", symbol: "GLDx", kind: "etf", deployments: [{ chain: "solana", address: "Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re", decimals: 8 }] },
  { ticker: "GLD", name: "SPDR Gold Shares", issuer: "ondo", symbol: "GLDon", kind: "etf", deployments: [{ chain: "ethereum", address: "0x423D42E505e64F99b6E277eb7ED324CC5606F139", decimals: 18 }] },
  { ticker: "IVV", name: "iShares Core S&P 500 ETF", issuer: "ondo", symbol: "IVVon", kind: "etf", deployments: [{ chain: "ethereum", address: "0x62cA254a363dc3c748e7E955c20447aB5bF06fF7", decimals: 18 }] },
];

export function stocksOn(chain: StockChain): (StockToken & { dep: StockDeployment })[] {
  return STOCKS.flatMap((s) => s.deployments.filter((d) => d.chain === chain).map((dep) => ({ ...s, dep })));
}

export function findStock(chain: StockChain, symbolOrAddress: string): (StockToken & { dep: StockDeployment }) | null {
  const q = symbolOrAddress.toLowerCase();
  return stocksOn(chain).find((s) => s.symbol.toLowerCase() === q || s.dep.address.toLowerCase() === q) ?? null;
}

export function stockChains(s: StockToken): StockChain[] {
  return s.deployments.map((d) => d.chain);
}

/** Symbols we deliberately stopped listing; never let a token-list look-alike stand in for them. */
export const DELISTED_STOCK_SYMBOLS = ["NFLXx", "TBLLx"];

/** True when every issuer we list excludes this country (today: US and Canada). */
export function allStocksRestricted(country: string | null | undefined): boolean {
  return !!country && (Object.keys(STOCK_ISSUERS) as StockIssuerId[]).every((i) => geoRestricted(i, country));
}

/** Same geo header that disables stock buys; Coinbase's stock desk is US-only, so this is narrower than allStocksRestricted. */
export function isUsViewer(country: string | null | undefined): boolean {
  return country?.toUpperCase() === "US";
}

/** Public Coinbase stock-trading page. Link-out only; we have no trading API and are not affiliated. */
export const COINBASE_STOCKS_URL = "https://www.coinbase.com/stocks";

/** Is the viewer's country restricted for this issuer? `country` from the edge geo header (may be null). */
export function geoRestricted(issuer: StockIssuerId, country: string | null | undefined): boolean {
  return !!country && STOCK_ISSUERS[issuer].restricted.includes(country.toUpperCase());
}

export type MarketSession = "regular" | "pre" | "after" | "overnight" | "weekend" | "holiday";

/** NYSE full-day closures (nyse.com/markets/hours-calendars). Early closes are not modelled. */
export const NYSE_HOLIDAYS = [
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
  "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
];

/** US equity session in New York time (no exchange-holiday calendar — shown as a hint, not a guarantee). */
export function usMarketSession(now: number): MarketSession {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date(now));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wd = get("weekday");
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(now));
  if (NYSE_HOLIDAYS.includes(ymd) && wd !== "Sat" && wd !== "Sun") return "holiday";
  const mins = Number(get("hour")) * 60 + Number(get("minute"));
  // Weekend: Fri 20:00 → Sun 20:00 ET
  if (wd === "Sat" || (wd === "Sun" && mins < 20 * 60) || (wd === "Fri" && mins >= 20 * 60)) return "weekend";
  if (mins >= 9 * 60 + 30 && mins < 16 * 60) return "regular";
  if (mins >= 4 * 60 && mins < 9 * 60 + 30) return "pre";
  if (mins >= 16 * 60 && mins < 20 * 60) return "after";
  return "overnight";
}

export const SESSION_LABEL: Record<MarketSession, string> = {
  regular: "US market open",
  pre: "Pre-market",
  after: "After-hours",
  overnight: "Overnight session",
  weekend: "US market closed (weekend)",
  holiday: "US market closed (holiday)",
};

/** Price impact (0..1) of a route, from its USD in/out. */
export function priceImpact(fromUsd: number, toUsd: number): number {
  if (!(fromUsd > 0) || !(toUsd >= 0)) return 0;
  return Math.max(0, (fromUsd - toUsd) / fromUsd);
}

/** Above this we require an explicit acknowledgement; above HARD we refuse to build the swap. */
export const STOCK_IMPACT_WARN = 0.02;
export const STOCK_IMPACT_HARD = 0.1;
/** v3.34: ordinary crypto swaps also ask for an explicit OK when price impact + fees exceed 5% of what goes in. */
export const CRYPTO_IMPACT_WARN = 0.05;

/** Wrap a symbol resolver so stock symbols resolve to the verified registry address (never a look-alike from a token list). */
export function withStocks(base: (chainId: number, symbol: string) => Promise<TargetLike | null>) {
  return async (chainId: number, symbol: string): Promise<TargetLike | null> => {
    const chain = chainId === 1 ? "ethereum" : chainId === 56 ? "bsc" : null;
    const s = chain ? findStock(chain, symbol) : null;
    if (s) return { address: s.dep.address as `0x${string}`, symbol: s.symbol, decimals: s.dep.decimals };
    // A stock-looking symbol that is NOT in the registry for this chain must not fall through to a token-list match.
    if (STOCKS.some((x) => x.symbol.toLowerCase() === symbol.toLowerCase()) || DELISTED_STOCK_SYMBOLS.some((x) => x.toLowerCase() === symbol.toLowerCase())) return null;
    return base(chainId, symbol);
  };
}
type TargetLike = { address: `0x${string}`; symbol: string; decimals: number; logoURI?: string | null; priceUSD?: number };

/** v3.58 nightly route check: a listing is hidden after this many failed nights in a row, and shown again on the next pass. */
export const STOCK_HIDE_AFTER = 2;
/** Minimum share of a $25 quote that must survive fees + price impact. */
export const STOCK_MIN_RETAINED = 0.9;

export const stockKey = (d: Pick<StockDeployment, "chain" | "address">) => (d.chain === "solana" ? `solana:${d.address}` : `${d.chain}:${d.address.toLowerCase()}`);

/** Next health state after one nightly check. Pure — unit tested. */
export function nextStockHealth(prev: { fails: number; hidden: boolean } | null, ok: boolean): { fails: number; hidden: boolean } {
  if (ok) return { fails: 0, hidden: false };
  const fails = (prev?.fails ?? 0) + 1;
  return { fails, hidden: fails >= STOCK_HIDE_AFTER };
}

/** Registry minus deployments the nightly check has hidden; tokens with no visible deployment drop out. */
export function visibleStocks(hidden: readonly string[] | undefined): StockToken[] {
  if (!hidden?.length) return STOCKS;
  const h = new Set(hidden);
  return STOCKS.map((s) => ({ ...s, deployments: s.deployments.filter((d) => !h.has(stockKey(d))) })).filter((s) => s.deployments.length > 0);
}
