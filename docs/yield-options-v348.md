# Earn options (v3.48)

Addresses were verified on 2026-11-19. Nothing here was invented.

| Option | Protocol | Asset | Address | Verified how | Start block |
|---|---|---|---|---|---|
| Steakhouse Prime USDC (existing Privy Earn vault) | Privy Earn / Morpho | USDC | `0xca81f84bcb764b41f97e336061c36fd7e1d91f70` | Existing `DEFAULT_VAULT_PIN`; on-chain `asset()` = USDC | 53331793 (existing pin) |
| Gauntlet USDC Prime | Morpho | USDC | `0xeE8F4eC5672F09119b96Ab6fB59C27E1b7e44b61` | Morpho GraphQL `listed=true`, on-chain `name()` / `asset()` | 15327791 (Morpho `creationBlockNumber`) |
| Steakhouse USDC | Morpho | USDC | `0xbeeF010f9cb27031ad51e3333f9aF9C6B1228183` | same | 15183452 |
| Moonwell Flagship USDC | Morpho | USDC | `0xc1256Ae5FF1cf2719D4937adb3bbCCab2E00A2Ca` | same | 15620450 |
| Moonwell Flagship ETH | Morpho | WETH | `0xa0E430870c4604CcfC7B38Ca7845B1FF653D0ff1` | same (`asset()` = WETH) | 15620508 |
| Aave v3 USDC | Aave | USDC | aToken `0x4e65fE4DbA92790696d040ac24Aa414708F5c0AB`, Pool `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` | [aave-address-book `AaveV3Base`](https://github.com/bgd-labs/aave-address-book), on-chain aToken `UNDERLYING` / `POOL()`, Pool `getReserveData` word 8 = aToken | 2375000 (conservative floor; earned is not scanned) |

USDC on Base: `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`. WETH: `0x4200000000000000000000000000000000000006`.

APY/TVL:

- Morpho: `POST https://blue-api.morpho.org/graphql` (fallback `https://api.morpho.org/graphql`), `state.netApy` (fraction) and `state.totalAssetsUsd`.
- Aave: Protocol Data Provider `0x0F43731EB8d45A581f4a36DD74F5f358bc90C73A` `getReserveData(USDC)` — `liquidityRate` (ray) compounded over 365 days, `totalAToken` as USD at $1.

`/api/earn/history?vault=` only accepts the ERC-4626 addresses above. The Aave aToken is not a vault.
