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
