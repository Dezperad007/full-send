/** Privy Earn helpers shared by the server route and the Earn panel. Pure — no env access. */
export type EarnVault = {
  enabled: true;
  name: string;
  provider: string;
  address: `0x${string}`;
  chainId: number;
  asset: { address: `0x${string}`; symbol: string; decimals: number };
  apyPct: number | null;
  tvlUsd: number | null;
  liquidityUsd: number | null;
};
export type EarnStatus = EarnVault | { enabled: false; reason: "not-configured" | "unavailable" | "unsupported-chain" };

const ADDR = /^0x[0-9a-fA-F]{40}$/;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Map Privy's GET /v1/earn/ethereum/vaults/{id} response to the minimal public shape. Never forwards the vault id, admin wallet ids or fees. */
export function parseVault(raw: unknown): EarnStatus {
  const r = (raw ?? {}) as Record<string, unknown>;
  const asset = (r.asset ?? {}) as Record<string, unknown>;
  const m = /^eip155:(\d+)$/.exec(String(r.caip2 ?? ""));
  if (!m) return { enabled: false, reason: "unsupported-chain" };
  if (!ADDR.test(String(r.vault_address)) || !ADDR.test(String(asset.address)) || typeof asset.decimals !== "number") return { enabled: false, reason: "unavailable" };
  const bps = num(r.user_apy);
  return {
    enabled: true,
    name: String(r.name ?? "Vault").slice(0, 60),
    provider: String(r.provider ?? "").slice(0, 20),
    address: r.vault_address as `0x${string}`,
    chainId: Number(m[1]),
    asset: { address: asset.address as `0x${string}`, symbol: String(asset.symbol ?? "").toUpperCase().slice(0, 12), decimals: asset.decimals },
    apyPct: bps === null ? null : bps / 100,
    tvlUsd: num(r.tvl_usd),
    liquidityUsd: num(r.available_liquidity_usd),
  };
}

/** Earned = current redeemable value − (deposited − withdrawn), never below 0. All in base units. */
export function earned(assetsNow: bigint, deposited: bigint, withdrawn: bigint): bigint {
  const d = assetsNow - (deposited - withdrawn);
  return d > BigInt(0) ? d : BigInt(0);
}

/** Server-side pin: the Earn vault the app will ever build deposit/withdraw txs for. If Privy's API (or a
 *  compromised upstream) returns a different vault, chain or asset, Earn is hidden instead of sending funds there. */
export type VaultPin = { address: string; chainId: number; asset: string };
export const DEFAULT_VAULT_PIN: VaultPin = {
  address: "0xca81f84bcb764b41f97e336061c36fd7e1d91f70", // Steakhouse Prime USDC (Morpho) on Base
  chainId: 8453,
  asset: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", // USDC on Base
};
export function pinVault(s: EarnStatus, pin: VaultPin = DEFAULT_VAULT_PIN): EarnStatus {
  if (!s.enabled) return s;
  const ok = s.address.toLowerCase() === pin.address.toLowerCase() && s.chainId === pin.chainId && s.asset.address.toLowerCase() === pin.asset.toLowerCase();
  return ok ? s : { enabled: false, reason: "unavailable" };
}

/* ─── v3.26 "Earned" from onchain history (cost basis), works across devices ─── */

/** ERC-4626 event topics. Deposit(sender, receiver/owner) → share owner is topic2; Withdraw(sender, receiver, owner) → owner is topic3. */
export const DEPOSIT_TOPIC = "0xdcbc1c05240f31ff3ad067ef1ee35ce4997762752e3a095284754544f4c709d7";
export const WITHDRAW_TOPIC = "0xfbde797d201c681b91056529119e0b02407c7bb96a4a2c75c01fc9667232c8db";
/** First block of the pinned vault on Base (contract creation). Older pins scan from 0. */
export const PIN_START_BLOCK = 53331793;
export const BLOCKSCOUT_BASE = "https://base.blockscout.com";

export type Flow = { kind: "deposit" | "withdraw"; assets: bigint; shares: bigint; block: number; index: number };
export type Basis = { principal: bigint; shares: bigint };
export type EarnedView = { kind: "zero" } | { kind: "unknown" } | { kind: "ok"; earned: bigint };

const HEX = /^0x[0-9a-fA-F]*$/;
const topicFor = (addr: string) => "0x" + addr.toLowerCase().replace(/^0x/, "").padStart(64, "0");

/** Blockscout (Etherscan-compatible, free, no key) getLogs URL for one wallet's Deposit or Withdraw events on a vault. */
export function earnLogsUrl(vault: string, owner: string, kind: Flow["kind"], fromBlock = PIN_START_BLOCK, base = BLOCKSCOUT_BASE): string {
  if (!ADDR.test(vault) || !ADDR.test(owner)) throw new Error("bad address");
  const p = new URLSearchParams({ module: "logs", action: "getLogs", address: vault.toLowerCase(), fromBlock: String(fromBlock), toBlock: "latest" });
  if (kind === "deposit") { p.set("topic0", DEPOSIT_TOPIC); p.set("topic2", topicFor(owner)); p.set("topic0_2_opr", "and"); }
  else { p.set("topic0", WITHDRAW_TOPIC); p.set("topic3", topicFor(owner)); p.set("topic0_3_opr", "and"); }
  return `${base}/api?${p.toString()}`;
}

/** Parses a getLogs response into flows. Returns null when the response isn't a valid result (so callers show "—", never a wrong number). */
export function parseEarnLogs(json: unknown, kind: Flow["kind"], owner: string): Flow[] | null {
  const j = (json ?? {}) as { status?: string; message?: string; result?: unknown };
  if (j.status === "0" && /no (records|logs) found/i.test(String(j.message ?? ""))) return [];
  if (j.status !== "1" || !Array.isArray(j.result)) return null;
  const want = topicFor(owner), topic = kind === "deposit" ? DEPOSIT_TOPIC : WITHDRAW_TOPIC, slot = kind === "deposit" ? 2 : 3;
  const out: Flow[] = [];
  for (const l of j.result as Array<{ topics?: (string | null)[]; data?: string; blockNumber?: string; logIndex?: string }>) {
    const t = l.topics ?? [];
    if (String(t[0]).toLowerCase() !== topic || String(t[slot]).toLowerCase() !== want) continue;
    const d = String(l.data ?? "");
    if (!HEX.test(d) || d.length < 2 + 128) return null;
    const data = d.slice(2);
    out.push({ kind, assets: BigInt("0x" + data.slice(0, 64)), shares: BigInt("0x" + data.slice(64, 128)), block: Number(l.blockNumber), index: Number(l.logIndex ?? 0) });
  }
  return out;
}

/** Average-cost basis: deposits add their assets; a withdrawal removes the same fraction of principal as the fraction of shares it burns.
 *  So a full withdrawal always brings principal (and Earned) back to 0, and withdrawn yield can never turn into phantom "Earned". */
export function costBasis(flows: Flow[]): Basis {
  const z = BigInt(0);
  let principal = z, shares = z;
  for (const f of [...flows].sort((a, b) => a.block - b.block || a.index - b.index)) {
    if (f.kind === "deposit") { principal += f.assets; shares += f.shares; continue; }
    if (shares <= z) continue;
    const burn = f.shares > shares ? shares : f.shares;
    principal -= (principal * burn) / shares;
    shares -= burn;
    if (shares === z) principal = z;
  }
  return { principal: principal < z ? z : principal, shares };
}

/** What the Earned tile should show. Zero position → zero (no stale number). If the history doesn't explain the
 *  current share balance (missing events, shares transferred in/out, indexer lag), → unknown ("—"). */
export function earnedView(sharesNow: bigint, assetsNow: bigint, basis: Basis | null): EarnedView {
  const z = BigInt(0);
  if (sharesNow <= z) return { kind: "zero" };
  if (!basis || basis.shares !== sharesNow || basis.principal <= z) return { kind: "unknown" };
  const e = assetsNow - basis.principal;
  // sanity clamp: yield above 50% of principal on a USDC vault means bad data, not profit
  if (e * BigInt(2) > basis.principal) return { kind: "unknown" };
  return { kind: "ok", earned: e > z ? e : z };
}

/** Local per-device ledger (fallback when the explorer is unreachable): same cost-basis shape, built from the tx receipts' own events. */
export function applyFlow(b: Basis, f: Pick<Flow, "kind" | "assets" | "shares">): Basis {
  return costBasis([{ kind: "deposit", assets: b.principal, shares: b.shares, block: 0, index: 0 }, { ...f, block: 1, index: 0 }]);
}

/** v3.33: free, keyless Base RPCs that serve eth_getLogs over wide ranges (publicnode: 50k blocks).
 *  v3.63: drpc removed — its free tier only allows 100-block ranges, so it could never cover the scan.
 *  Blockscout's API now answers servers and browsers with a Cloudflare challenge, so it's only a last resort. */
export const EARN_LOG_RPCS: ReadonlyArray<{ url: string; span: number }> = [
  { url: "https://base-rpc.publicnode.com", span: 50_000 },
];

type RpcLog = { topics?: string[]; data?: string; blockNumber?: string; logIndex?: string };
type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

/** Turns raw eth_getLogs entries into flows for this owner (same checks as parseEarnLogs). Pure — unit tested. */
export function flowsFromRpcLogs(logs: RpcLog[], owner: string): Flow[] | null {
  const want = topicFor(owner), out: Flow[] = [];
  for (const l of logs) {
    const t = (l.topics ?? []).map((x) => String(x).toLowerCase());
    const kind = t[0] === DEPOSIT_TOPIC ? "deposit" : t[0] === WITHDRAW_TOPIC ? "withdraw" : null;
    if (!kind || t[kind === "deposit" ? 2 : 3] !== want) continue;
    const d = String(l.data ?? "");
    if (!HEX.test(d) || d.length < 2 + 128) return null;
    out.push({ kind, assets: BigInt("0x" + d.slice(2, 66)), shares: BigInt("0x" + d.slice(66, 130)), block: Number(l.blockNumber), index: Number(l.logIndex ?? 0) });
  }
  return out;
}

/** Every Deposit/Withdraw for `owner` on `vault` between fromBlock and the chain head, via chunked eth_getLogs
 *  (owner-filtered topics, so results stay tiny). Tries each RPC in turn; returns null if none can cover the range.
 *  Works in the browser and on the server. */
export async function scanEarnFlows(o: { vault: string; owner: string; fromBlock: number; fetch?: FetchLike; rpcs?: ReadonlyArray<{ url: string; span: number }>; parallel?: number; timeoutMs?: number; retryMs?: number; budgetMs?: number }): Promise<{ flows: Flow[]; head: number } | null> {
  if (!ADDR.test(o.vault) || !ADDR.test(o.owner)) return null;
  // v3.62: overall time budget so a slow RPC can't run into the 30s function limit (16 timeouts in 30 days). On expiry we return null and the route falls back / answers 503 instead of hanging.
  const deadline = Date.now() + (o.budgetMs ?? 17_000);
  const f: FetchLike = o.fetch ?? ((u, i) => fetch(u, i));
  const T = topicFor(o.owner);
  for (const rpc of o.rpcs ?? EARN_LOG_RPCS) {
    try {
      const once = async (method: string, params: unknown[]) => {
        const left = deadline - Date.now();
        if (left <= 250) throw new Error("budget");
        const r = await f(rpc.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(Math.min(o.timeoutMs ?? 8000, left)) });
        if (!r.ok) throw new Error("http");
        const j = (await r.json()) as { result?: unknown; error?: unknown };
        if (j.error || j.result === undefined) throw new Error("rpc");
        return j.result;
      };
      // public RPCs drop the odd request under load: retry each call (3 tries, short backoff) before giving up on this RPC
      const call = async (method: string, params: unknown[]) => {
        for (let k = 0; ; k++) {
          try { return await once(method, params); }
          catch (e) { if (k >= 2 || Date.now() >= deadline) throw e; await new Promise((r) => setTimeout(r, (o.retryMs ?? 400) * (k + 1))); }
        }
      };
      const head = Number(BigInt(String(await call("eth_blockNumber", []))));
      if (!Number.isFinite(head) || head < o.fromBlock) return { flows: [], head };
      const ranges: Array<[number, number]> = [];
      for (let b = o.fromBlock; b <= head; b += rpc.span) ranges.push([b, Math.min(head, b + rpc.span - 1)]);
      if (ranges.length > 400) continue; // too many calls for this RPC's span
      const logs: RpcLog[] = [];
      const hex = (n: number) => "0x" + n.toString(16);
      const P = o.parallel ?? 8;
      for (let i = 0; i < ranges.length; i += P) {
        const part = await Promise.all(ranges.slice(i, i + P).flatMap(([a, b]) => [
          call("eth_getLogs", [{ address: o.vault, fromBlock: hex(a), toBlock: hex(b), topics: [DEPOSIT_TOPIC, null, T] }]),
          call("eth_getLogs", [{ address: o.vault, fromBlock: hex(a), toBlock: hex(b), topics: [WITHDRAW_TOPIC, null, null, T] }]),
        ]));
        for (const p of part) { if (!Array.isArray(p)) throw new Error("bad"); logs.push(...(p as RpcLog[])); }
      }
      const flows = flowsFromRpcLogs(logs, o.owner);
      if (flows) return { flows, head };
    } catch { /* next RPC */ }
    if (Date.now() >= deadline) break;
  }
  return null;
}

/* ─── v3.63 durable Earn history: scan a whole vault (every owner) once, then only new blocks ─── */

export type VaultEvent = Flow & { owner: string };
const topicAddr = (t: string | undefined) => (t && /^0x[0-9a-f]{64}$/.test(t) ? "0x" + t.slice(26) : null);

/** Every Deposit/Withdraw in raw eth_getLogs entries, tagged with the share owner. Null on malformed data. Pure — unit tested. */
export function vaultEventsFromRpcLogs(logs: RpcLog[]): VaultEvent[] | null {
  const out: VaultEvent[] = [];
  for (const l of logs) {
    const t = (l.topics ?? []).map((x) => String(x).toLowerCase());
    const kind = t[0] === DEPOSIT_TOPIC ? "deposit" : t[0] === WITHDRAW_TOPIC ? "withdraw" : null;
    if (!kind) continue;
    const owner = topicAddr(t[kind === "deposit" ? 2 : 3]);
    const d = String(l.data ?? "");
    if (!owner || !HEX.test(d) || d.length < 2 + 128) return null;
    out.push({ kind, owner, assets: BigInt("0x" + d.slice(2, 66)), shares: BigInt("0x" + d.slice(66, 130)), block: Number(l.blockNumber), index: Number(l.logIndex ?? 0) });
  }
  return out;
}

/** Scans `vault` for all Deposit/Withdraw events from `fromBlock`, in block order, until the head or the time budget.
 *  Returns how far it got (`scannedTo` is the last block fully covered; fromBlock-1 when nothing finished) so callers can
 *  save progress and resume. Null only when no RPC answered at all. */
export async function scanVaultEvents(o: { vault: string; fromBlock: number; fetch?: FetchLike; rpcs?: ReadonlyArray<{ url: string; span: number }>; parallel?: number; timeoutMs?: number; budgetMs?: number }): Promise<{ events: VaultEvent[]; scannedTo: number; head: number } | null> {
  if (!ADDR.test(o.vault)) return null;
  const deadline = Date.now() + (o.budgetMs ?? 10_000);
  const f: FetchLike = o.fetch ?? ((u, i) => fetch(u, i));
  for (const rpc of o.rpcs ?? EARN_LOG_RPCS) {
    const once = async (method: string, params: unknown[]) => {
      const left = deadline - Date.now();
      if (left <= 250) throw new Error("budget");
      const r = await f(rpc.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(Math.min(o.timeoutMs ?? 6000, left)) });
      if (!r.ok) throw new Error("http");
      const j = (await r.json()) as { result?: unknown; error?: unknown };
      if (j.error || j.result === undefined) throw new Error("rpc");
      return j.result;
    };
    const call = async (method: string, params: unknown[]) => {
      for (let k = 0; ; k++) {
        try { return await once(method, params); }
        catch (e) { if (k >= 2 || Date.now() >= deadline) throw e; await new Promise((r) => setTimeout(r, 300 * (k + 1))); }
      }
    };
    let head: number;
    try { head = Number(BigInt(String(await call("eth_blockNumber", [])))); } catch { if (Date.now() >= deadline) break; continue; }
    if (!Number.isFinite(head)) continue;
    const events: VaultEvent[] = [];
    let scannedTo = o.fromBlock - 1;
    const hex = (n: number) => "0x" + n.toString(16);
    const P = o.parallel ?? 12;
    while (scannedTo < head && Date.now() < deadline) {
      const ranges: Array<[number, number]> = [];
      for (let b = scannedTo + 1; b <= head && ranges.length < P; b += rpc.span) ranges.push([b, Math.min(head, b + rpc.span - 1)]);
      let part: unknown[];
      try {
        part = await Promise.all(ranges.map(([a, b]) => call("eth_getLogs", [{ address: o.vault, fromBlock: hex(a), toBlock: hex(b), topics: [[DEPOSIT_TOPIC, WITHDRAW_TOPIC]] }])));
      } catch { break; } // keep what's done; the next request resumes here
      const batch: VaultEvent[] = [];
      let bad = false;
      for (const p of part) { const ev = Array.isArray(p) ? vaultEventsFromRpcLogs(p as RpcLog[]) : null; if (!ev) { bad = true; break; } batch.push(...ev); }
      if (bad) break;
      events.push(...batch);
      scannedTo = ranges[ranges.length - 1][1];
    }
    return { events, scannedTo, head };
  }
  return null;
}
