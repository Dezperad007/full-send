import "server-only";
/**
 * Zora creator + content coins held by a wallet (Base and Zora chain), from Zora's free public API.
 * The API pages 20 coins at a time, sorted by value. A wallet can hold hundreds, so the scan runs
 * in the background, caches for 5 minutes, and callers take whatever has loaded within their budget
 * (most valuable first). The next refresh picks up the rest.
 */
import { getAddress, isAddress } from "viem";

export type ZoraCoin = {
  chainId: number;
  address: `0x${string}`;
  raw: bigint;
  symbol: string;
  name: string;
  decimals: number;
  price: number;
  logo: string | null;
  kind: "creator" | "content";
  blocked: boolean;
};

type Node = {
  balance?: string;
  coin?: {
    address?: string; name?: string; symbol?: string; chainId?: number; coinType?: string; platformBlocked?: boolean;
    tokenPrice?: { priceInUsdc?: string | null } | null;
    mediaContent?: { previewImage?: { small?: string | null } | null } | null;
  } | null;
};

const API = "https://api-sdk.zora.engineering/profileBalances";
const TTL = 5 * 60_000;
const MAX_PAGES = 40; // 800 coins
type Scan = { coins: ZoraCoin[]; total: number | null; done: boolean; at: number; after: string | undefined; pages: number; fails: number; running: boolean; runAt?: number; seen: Set<string> };
const scans = new Map<string, Scan>();

export function parseZoraNode(n: Node): ZoraCoin | null {
  const c = n.coin;
  if (!c?.address || !isAddress(c.address) || !c.chainId) return null;
  let raw: bigint;
  try {
    raw = BigInt(n.balance ?? "0");
  } catch {
    return null;
  }
  if (raw <= 0n) return null;
  const logo = c.mediaContent?.previewImage?.small ?? null;
  return {
    chainId: c.chainId,
    address: getAddress(c.address),
    raw,
    symbol: (c.symbol || "???").slice(0, 16),
    name: (c.name || c.symbol || "").slice(0, 48),
    decimals: 18, // all Zora coins are 18-decimal ERC-20s
    price: Number(c.tokenPrice?.priceInUsdc ?? 0) || 0,
    logo: logo && logo.startsWith("https://") ? logo : null,
    kind: c.coinType === "CREATOR" ? "creator" : "content",
    blocked: Boolean(c.platformBlocked),
  };
}

/**
 * Resumable scan: on serverless the instance may freeze after a response, killing an
 * in-flight fetch. A failed page is NOT treated as "done"; the next request resumes
 * from the saved cursor. Only the last page (or 3 consecutive failures) ends the scan.
 */
async function run(wallet: string, s: Scan) {
  if (s.running && Date.now() - (s.runAt ?? 0) < 20_000) return;
  s.running = true;
  s.runAt = Date.now();
  try {
    while (s.pages < MAX_PAGES) {
      const u = `${API}?identifier=${wallet}&count=20${s.after ? `&after=${encodeURIComponent(s.after)}` : ""}`;
      let cb: { count?: number; edges?: { node: Node }[]; pageInfo?: { hasNextPage?: boolean; endCursor?: string } } | undefined;
      try {
        const r = await fetch(u, { signal: AbortSignal.timeout(8_000), cache: "no-store" });
        if (r.ok) cb = ((await r.json()) as { profile?: { coinBalances?: typeof cb } }).profile?.coinBalances;
      } catch {
        cb = undefined;
      }
      if (!cb) {
        s.fails++;
        if (s.fails >= 3) s.done = true;
        return;
      }
      s.fails = 0;
      s.pages++;
      s.runAt = Date.now();
      s.total = cb.count ?? s.total;
      for (const e of cb.edges ?? []) {
        const z = parseZoraNode(e.node);
        if (z && !s.seen.has(z.chainId + z.address)) {
          s.seen.add(z.chainId + z.address);
          s.coins.push(z);
        }
      }
      if (!cb.pageInfo?.hasNextPage || !cb.pageInfo.endCursor) break;
      s.after = cb.pageInfo.endCursor;
    }
    s.done = true;
  } finally {
    s.running = false;
  }
}

/** Zora coins loaded within `budgetMs` (scan keeps going in the background for the next call). */
export async function zoraCoins(wallet: `0x${string}`, budgetMs = 9_000): Promise<{ coins: ZoraCoin[]; total: number | null; complete: boolean }> {
  const key = wallet.toLowerCase();
  let s = scans.get(key);
  if (!s || (s.done && Date.now() - s.at > TTL)) {
    s = { coins: [], total: null, done: false, at: Date.now(), after: undefined, pages: 0, fails: 0, running: false, seen: new Set() };
    scans.set(key, s);
    if (scans.size > 300) scans.delete(scans.keys().next().value as string);
  }
  if (!s.done) void run(wallet, s);
  const start = Date.now();
  while (!s.done && Date.now() - start < budgetMs) await new Promise((r) => setTimeout(r, 250));
  return { coins: [...s.coins], total: s.total, complete: s.done };
}
