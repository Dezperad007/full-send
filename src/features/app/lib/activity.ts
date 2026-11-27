/**
 * v3.35 onchain wallet activity (public data, no keys): what the chain itself says this wallet sent and received,
 * so history is never only "what this device remembers". Sources, in order of coverage:
 *  - Base: eth_getLogs for ERC-20 Transfer events of the common tokens, 50k-block chunks on publicnode (free RPCs refuse
 *    address-less log queries, and Base's explorer APIs sit behind a Cloudflare challenge). Native-ETH moves aren't visible here;
 *    transactions made in Full Send are still in the synced history.
 *  - Other chains: Routescan's keyless address API (covers whatever chains it indexes).
 * Pure parsing + a small fetch-injectable scanner so it's unit-testable.
 */
export type ActivityItem = {
  chainId: number; hash: string; block: number; ts: number | null; dir: "in" | "out";
  token: string; symbol: string; decimals: number; amount: string; counterparty: string; source: "rpc" | "routescan";
};

export const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
/** Common Base tokens (address → symbol, decimals). */
export const BASE_TOKENS: Record<string, readonly [string, number]> = {
  "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913": ["USDC", 6],
  "0x4200000000000000000000000000000000000006": ["WETH", 18],
  "0xd9aa594899ea6ee5e72e3d1c1cf2d4d1b4b2b0e3": ["USDbC", 6],
  "0x50c5725949a6f0c72e6c4a641f24049a917db0cb": ["DAI", 18],
  "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf": ["cbBTC", 8],
  "0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec22": ["cbETH", 18],
  "0x940181a94a35a4569e4529a3cdfb74e38fd98631": ["AERO", 18],
  "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2": ["USDT", 6],
  "0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42": ["EURC", 6],
};
const ADDR = /^0x[0-9a-fA-F]{40}$/;
const topicFor = (a: string) => "0x" + a.toLowerCase().slice(2).padStart(64, "0");

type RpcLog = { address?: string; topics?: string[]; data?: string; blockNumber?: string; transactionHash?: string; logIndex?: string };

/** One Transfer log → item, only if it really involves `owner`. Unknown tokens are skipped. */
export function parseTransferLog(l: RpcLog, owner: string, chainId = 8453, tokens = BASE_TOKENS): ActivityItem | null {
  const t = (l.topics ?? []).map((x) => String(x).toLowerCase());
  if (t[0] !== TRANSFER_TOPIC || t.length !== 3) return null; // ERC-721 transfers have 4 topics
  const meta = tokens[String(l.address ?? "").toLowerCase()];
  if (!meta || !/^0x[0-9a-fA-F]{1,64}$/.test(String(l.data ?? "")) || !l.transactionHash) return null;
  const me = topicFor(owner);
  const out = t[1] === me, inn = t[2] === me;
  if (!out && !inn) return null;
  return {
    chainId, hash: l.transactionHash, block: Number(l.blockNumber), ts: null, dir: out ? "out" : "in",
    token: String(l.address).toLowerCase(), symbol: meta[0], decimals: meta[1], amount: BigInt(l.data!).toString(),
    counterparty: "0x" + t[out ? 2 : 1].slice(26), source: "rpc",
  };
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

/** ERC-20 transfers to/from `owner` on Base in the last `days` days (null if the RPC can't answer). */
export async function scanBaseTransfers(o: { owner: string; days?: number; fetch?: FetchLike; url?: string; span?: number; parallel?: number; retryMs?: number }): Promise<ActivityItem[] | null> {
  if (!ADDR.test(o.owner)) return null;
  const f: FetchLike = o.fetch ?? ((u, i) => fetch(u, i));
  const url = o.url ?? "https://base-rpc.publicnode.com";
  const call = async (method: string, params: unknown[]) => {
    for (let k = 0; ; k++) {
      try {
        const r = await f(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(9000) });
        if (!r.ok) throw new Error("http");
        const j = (await r.json()) as { result?: unknown; error?: unknown };
        if (j.error || j.result === undefined) throw new Error("rpc");
        return j.result;
      } catch (e) { if (k >= 2) throw e; await new Promise((r) => setTimeout(r, (o.retryMs ?? 400) * (k + 1))); }
    }
  };
  try {
    const head = Number(BigInt(String(await call("eth_blockNumber", []))));
    const from = Math.max(0, head - Math.min(o.days ?? 60, 120) * 43_200);
    const span = o.span ?? 50_000, P = o.parallel ?? 6, hex = (n: number) => "0x" + n.toString(16);
    const ranges: Array<[number, number]> = [];
    for (let b = from; b <= head; b += span) ranges.push([b, Math.min(head, b + span - 1)]);
    const addrs = Object.keys(BASE_TOKENS), me = topicFor(o.owner), logs: RpcLog[] = [];
    for (let i = 0; i < ranges.length; i += P) {
      const parts = await Promise.all(ranges.slice(i, i + P).flatMap(([a, b]) => [
        call("eth_getLogs", [{ address: addrs, fromBlock: hex(a), toBlock: hex(b), topics: [TRANSFER_TOPIC, me] }]),
        call("eth_getLogs", [{ address: addrs, fromBlock: hex(a), toBlock: hex(b), topics: [TRANSFER_TOPIC, null, me] }]),
      ]));
      for (const p of parts) { if (!Array.isArray(p)) throw new Error("bad"); logs.push(...(p as RpcLog[])); }
    }
    const items = logs.map((l) => parseTransferLog(l, o.owner)).filter((x): x is ActivityItem => !!x);
    const blocks = [...new Set(items.map((x) => x.block))].slice(-80);
    const times = new Map<number, number>();
    await Promise.all(blocks.map(async (b) => { try { const x = (await call("eth_getBlockByNumber", [hex(b), false])) as { timestamp?: string }; if (x?.timestamp) times.set(b, Number(BigInt(x.timestamp)) * 1000); } catch { /* time stays null */ } }));
    return items.map((x) => ({ ...x, ts: times.get(x.block) ?? null })).sort((a, b) => b.block - a.block);
  } catch { return null; }
}

type RsTransfer = { chainId?: string; blockNumber?: number; txHash?: string; from?: string; to?: string; timestamp?: string; amount?: string; tokenAddress?: string; tokenSymbol?: string; tokenDecimals?: number };
/** Routescan erc20-transfers → items (spam airdrops stay in; the UI marks unknown tokens by symbol only). */
export function parseRoutescan(json: unknown, owner: string, skipChainIds: number[] = []): ActivityItem[] {
  const arr = (json as { items?: RsTransfer[] } | null)?.items;
  if (!Array.isArray(arr)) return [];
  const me = owner.toLowerCase(), out: ActivityItem[] = [];
  for (const t of arr) {
    const chainId = Number(t.chainId);
    if (!Number.isInteger(chainId) || skipChainIds.includes(chainId) || !t.txHash || !/^\d+$/.test(String(t.amount ?? ""))) continue;
    const from = String(t.from ?? "").toLowerCase(), to = String(t.to ?? "").toLowerCase();
    if (from !== me && to !== me) continue;
    out.push({
      chainId, hash: t.txHash, block: Number(t.blockNumber ?? 0), ts: t.timestamp ? Date.parse(t.timestamp) || null : null, dir: from === me ? "out" : "in",
      token: String(t.tokenAddress ?? "").toLowerCase(), symbol: String(t.tokenSymbol ?? "?").slice(0, 20), decimals: Number(t.tokenDecimals ?? 18),
      amount: String(t.amount), counterparty: from === me ? to : from, source: "routescan",
    });
  }
  return out;
}

/** Routescan cursor for the next page (`link.nextToken`), or null when this was the last page. */
export function routescanCursor(json: unknown): string | null {
  const tok = (json as { link?: { nextToken?: unknown } } | null | undefined)?.link?.nextToken;
  return typeof tok === "string" && tok.length > 0 && tok.length < 2048 ? tok : null;
}

export const ACTIVITY_PAGE_SIZE = 20;

/** Grow the onchain list by one page, never past what's already loaded. */
export function nextActivityVisible(shown: number, loaded: number, page = ACTIVITY_PAGE_SIZE): number {
  return Math.min(Math.max(0, loaded), Math.max(0, shown) + page);
}

/** The History tab caches the whole `/api/activity` response under ["activity", address]; the send review reads the same key and only wants the list. Accepts either shape so a shared cache can never crash a screen. */
export function selectActivityItems(d: unknown): ActivityItem[] | null {
  if (Array.isArray(d)) return d as ActivityItem[];
  const items = (d as { items?: unknown } | null | undefined)?.items;
  return Array.isArray(items) ? (items as ActivityItem[]) : null;
}
