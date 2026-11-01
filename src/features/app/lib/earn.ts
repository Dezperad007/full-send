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
