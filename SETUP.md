# Full Send v2 — Setup

> One tap. Every chain. Full Send.

## Quick start

```bash
pnpm install
cp .env.example .env.local   # fill what you need — everything is optional
pnpm dev                      # http://localhost:3000   (demo: /?demo=1)
pnpm type-check && pnpm lint && pnpm build && pnpm start
```

Demo mode (`?demo=1` or “Try demo”) loads a read-only sample portfolio and **never signs**.
Live LI.FI quotes are still fetched read-only so the review screens are real.

## Environment variables

No secrets are hardcoded. `NEXT_PUBLIC_*` values are shipped to the browser — never put secrets there.

| Var | Side | Purpose | Without it |
|---|---|---|---|
| `XAI_API_KEY` | server | Grok command bar, portfolio insights, tx explanations | Local regex parser + basic insights; "Grok unavailable" badge |
| `XAI_MODEL` | server | Model id (default `grok-4.7`) | default |
| `XAI_BASE_URL` | server | default `https://api.x.ai/v1` | default |
| `NEYNAR_API_KEY` | server | Resolve `@fname` → verified address; find linked Farcaster wallets from a connected address (free tier, dev.neynar.com) | ENS / 0x only; linked wallets only via Farcaster context / `?fid=` |
| `COINGECKO_API_KEY` | server | Prices (key stays server-side via `/api/coingecko` proxy) | public rate-limited tier |
| `ALCHEMY_API_KEY` | server | Long-tail ERC-20 discovery on top of LI.FI (free, dashboard.alchemy.com) | Keyless: LI.FI wallet index + native RPC + Blockscout; multicall if LI.FI is down |
| `LIFI_API_KEY` | server | Higher LI.FI rate limits | public limits |
| `LIFI_INTEGRATOR` | server | LI.FI integrator string (default `sendit`) | default |
| `FEE_ENABLED` | server | Fee switch. Must be `1` for `LIFI_FEE` to apply (**off by default**) | no fee |
| `LIFI_FEE` | server | Integrator fee 0–0.01 (hard cap 1%, e.g. `0.0025` = 0.25%). Disclosed on review as "incl. X% app fee". The only fee ever charged | 0 |
| `BASE_BUILDER_ADDRESS` | server | Adds `baseBuilder` ownership to `/.well-known/farcaster.json` for Base App/Base Build | field omitted |
| `NEXT_PUBLIC_PRIVY_APP_ID` | browser | Enables Privy onboarding (email/Google/Apple/wallet, embedded + smart wallets) | Plain connect modal |
| `NEXT_PUBLIC_PRIVY_CLIENT_ID` | browser | Optional Privy app client id | — |
| `NEXT_PUBLIC_PRIVY_SPONSORED_CHAIN_IDS` | browser | Chains where your Privy paymaster sponsors gas (comma ids), shown as "gasless" on review | not shown as gasless |
| `PRIVY_APP_SECRET` | server | **Needed for silent sync (v3.38):** lets the server list the wallets linked to a verified Privy login. Without it Privy users fall back to one wallet signature | — |
| `PRIVY_AUTHORIZATION_KEY` | server | Privy P-256 authorization private key for Fast DCA and capped Auto-send (`/api/cron/dca`). Never `NEXT_PUBLIC_`. | Fast DCA and Auto-send show a status message; reminders and CoW TWAP still work |
| `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | browser | WalletConnect (plain modal + Privy list) | WC hidden |
| `NEXT_PUBLIC_PAYMASTER_URL` | browser | **Legacy/discouraged** — exposes the paymaster URL (often keyed) to the browser. Prefer `PAYMASTER_URL` + the `/api/paymaster` proxy | user pays gas |
| `PAYMASTER_URL` | server | ERC-7677 paymaster (Pimlico/Coinbase CDP/etc.) kept server-side; proxied by `/api/paymaster` with a method/chain allowlist | no gasless / no pay-gas-in-token |
| `PAYMASTER_PROVIDER` | server | `pimlico` (user pays gas in USDC; context pinned server-side) \| `cdp` (sponsorship per CDP policy) | proxy context empty |
| `PAYMASTER_CHAIN_IDS` | server | Allowed chain ids for the proxy (default `8453`) | 8453 |
| `NEXT_PUBLIC_PAYMASTER_MODE` | browser | `erc20` (review shows "gas paid in USDC") or anything else = sponsored; only used when a paymaster is configured | sponsored |
| `SESSION_SECRET` | server | HMAC key (≥32 chars) for SIWE-style bearer session tokens used by schedules | schedules API disabled |
| `LINK_SECRET` | server | HMAC key (≥32 chars) signing split/request links (`/r/...`) | link creation disabled; verification fails closed |
| `CRON_SECRET` | server | Bearer secret Vercel Cron sends to `/api/cron/schedules` | cron endpoint returns 401 |
| `QSTASH_CURRENT_SIGNING_KEY` / `QSTASH_NEXT_SIGNING_KEY` | server | Verify QStash POSTs to `/api/cron/schedules` (schedule `*/5 * * * *`) | QStash POSTs rejected; use CRON_SECRET triggers |
| `DATABASE_URL` | server | Postgres for schedules (apply `drizzle/0001`–`0003`) | schedules stored nowhere → API 503 |
| `SCHEDULE_EXECUTOR_ENABLED` | server | `true` to let the cron *execute* due schedules via ERC-7715/spend permissions; otherwise it only marks them due and the user confirms in-app | reminder-only (safe default) |
| `SCHEDULE_SPENDER_KEY` | server | Private key of the limited spender used **only** with on-chain spend permissions the user granted (capped amount/period/token). Never a treasury key. Use a fresh key, store in Vercel encrypted env | executor stays off |
| `SCHEDULE_EXECUTOR_CHAIN_IDS` | server | Chains the Auto-pay executor may use. Default `8453` (Base). `84532` (Base Sepolia) is for test deployments only — leave it out in production. | `8453` |
| `RPC_BASE_SEPOLIA` | server | Optional RPC for Base Sepolia (or an anvil fork) when `84532` is allowed. | public RPC |
| `MAX_SCHEDULES_PER_OWNER` | server | Cap per address (default 20) | 20 |
| `SOLANA_RPC_URL` | server | Solana RPC for balances/blockhash/relay (use Helius/Triton in prod; public endpoint is rate-limited) | `api.mainnet-beta.solana.com` |
| `NEXT_PUBLIC_SOLANA_ENABLED` | browser | `1` shows the Solana panel and Solana wallets in Privy (requires Privy) | Solana hidden |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` / `KV_REST_API_TOKEN`) | server | Distributed rate limiting for all API routes | in-memory per-instance limiter (fine for preview, weak in prod) |
| `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | server | Web Push for due-schedule reminders (`npx web-push generate-vapid-keys`; subject `mailto:you@…`) | push disabled; in-app reminders only |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | browser | Public half of the VAPID pair | "Enable reminders" hidden |
| `WEBHOOK_URL` | server | Farcaster notification webhook override | default |
| `NEXT_PUBLIC_PAYMASTER_CHAIN_IDS` | browser | Chains for that paymaster (default `8453`) | — |
| `NEXT_PUBLIC_BASE_URL` | browser | Canonical home for links, OG, sitemap (default `https://full-send.tech`). Set to `https://full-send.tech` on Vercel. | full-send.tech |
| `NEXT_PUBLIC_USER_FID` | browser | Owner FID (901823) — silences the template config warning | warning in build log |
| `NEXT_PUBLIC_RPC_<CHAIN>` / `RPC_<CHAIN>` | browser / server | RPC override per chain | public RPCs |

`<CHAIN>` ∈ `ETHEREUM BASE OPTIMISM ARBITRUM POLYGON BSC AVALANCHE ZORA LINEA SCROLL ZKSYNC BLAST GNOSIS MANTLE CELO UNICHAIN`.

## Environments (detected at runtime)

| Host | Detection | Wallet | Notes |
|---|---|---|---|
| Farcaster client | `sdk.isInMiniApp()` | Farcaster mini app connector (auto) | Casting/share enabled; 424px layout; Privy not loaded |
| Base App | mini app + `clientFid 309857` | same mini app connector | Same manifest; optional `baseBuilder` |
| Coinbase Wallet in-app browser | `window.ethereum.isCoinbaseBrowser` | injected (auto) | Privy not loaded |
| Desktop / mobile browser | otherwise | Privy (if app id) or connect modal: Injected, Coinbase SDK/Smart Wallet, WalletConnect | Multi-column ≥1024px; PWA installable |

Farcaster-only features (cast/share, fid context) hide themselves outside a mini app. Force the plain modal with `?privy=0`.

## Privy dashboard setup (onboarding)

1. Create an app at https://dashboard.privy.io → copy **App ID** → `NEXT_PUBLIC_PRIVY_APP_ID` (and App secret → `PRIVY_APP_SECRET`, server only).
2. **Login methods**: enable Email, Google, Apple, External wallets (optionally Farcaster).
   - Google/Apple work with Privy's default OAuth credentials; for production add your own (Google Cloud OAuth client / Apple Services ID) under *Login methods → Socials*.
3. **Domains / allowed origins** (*Configuration → App settings → Domains*): add `http://localhost:3000`, your production domain, and preview domains. Mobile redirect/OAuth will fail on unlisted origins.
4. **Embedded wallets**: enable Ethereum; the app requests `createOnLogin: "all-users"` so people who sign in with Coinbase Wallet or another external wallet also get a Full Send wallet for Fast DCA. In the Privy dashboard, set **Automatically create embedded wallets on login** to **All users** (the dashboard can override the app config). Existing sessions create the wallet on the next visit via `createWallet`.
5. **Smart wallets**: *Wallet infrastructure → Smart wallets* → enable, pick a type (Kernel/ZeroDev, Coinbase Smart Wallet, Safe, Light Account, Biconomy, Thirdweb), and **add every chain you want** (at least Base) with bundler + optional paymaster URLs. Chains not configured fail clearly at signing ("Smart wallet not enabled on chain …").
6. **Gas sponsorship**: set a paymaster per chain there, then list those chain ids in `NEXT_PUBLIC_PRIVY_SPONSORED_CHAIN_IDS` so the review screen shows "gasless".
7. WalletConnect: set `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` (passed to Privy as `walletConnectCloudProjectId`).
8. **Fast DCA (optional):** Privy Dashboard → *Wallet infrastructure → Authorization keys* → **Create new key**. Copy the private key once (Privy cannot recover it) into Vercel env `PRIVY_AUTHORIZATION_KEY` (server-only, never `NEXT_PUBLIC_`). Keep `PRIVY_APP_SECRET` set. Enable delegated actions / signers for embedded wallets if the dashboard asks. Users opt in with `delegateWallet` and can Revoke in Auto DCA. Without this key, Fast DCA shows a status message and CoW TWAP still works.
9. Apply `drizzle/0020_si_dca.sql` and `drizzle/0021_si_auto_send.sql`, then schedule Supabase `pg_cron` to `GET /api/cron/dca` every minute (`* * * * *`) with `Authorization: Bearer $CRON_SECRET`. That same job runs Fast DCA and capped Auto-send. Do **not** add that path to `vercel.json` (Hobby is daily-only). The SQL comments in the migration have the exact `pg_cron` snippet. Auto-send always requires a per-send amount, a hard total cap, a finite max send count, and an end date within a year.

Onboarding flow (first visit in a browser): **Welcome → Sign in** (email / Google / Apple / existing wallet) **→ Wallet ready + Fund/Receive** (QR + copy address + tips). The header address button reopens Receive / Sign out at any time. Without a Privy app id the sign-in step routes to the plain connect modal.

Embedded smart-wallet funds live at the **smart account address** (shown in the app). Privy still shows its own confirm dialog for every UserOperation (`showWalletUIs: true`) on top of Full Send's review + confirm checkbox.

## Signatures per wallet type

The review screen shows “N signatures needed” per source chain **before** you confirm (from `wallet_getCapabilities`).

| Wallet | How a chain's batch is sent | Signatures per chain | Gasless |
|---|---|---|---|
| Privy embedded + smart wallet (ERC-4337) | one UserOperation with all calls | **1** | if Privy paymaster on that chain |
| Coinbase Smart Wallet / Base Account | `wallet_sendCalls` (atomicRequired) | **1** | with `NEXT_PUBLIC_PAYMASTER_URL` |
| Farcaster / Base App wallet | `wallet_sendCalls` when capability = supported | **1** (else N) | if host supports paymaster |
| MetaMask (EIP-7702 "ready") | `wallet_sendCalls`, wallet offers smart-account upgrade | **1** after upgrade | no |
| Plain EOA (Rabby, older MetaMask, WalletConnect wallets w/o 5792) | sequential txs with a stepper | **N** (approve + swap = 2) | no |

Cross-chain: one bundle per **source** chain; bridges settle on the destination automatically (status polled via LI.FI `/v1/status`, no extra signature). Example: tokens on Base + Arbitrum → USDC on Base = 2 signatures with smart wallets.

## Chains

16 EVM chains in one registry (`src/features/app/lib/chains.ts`): Ethereum, Base, Optimism, Arbitrum, Polygon, BNB, Avalanche, Zora, Linea, Scroll, zkSync, Blast, Gnosis, Mantle, Celo, Unichain. None dropped; LI.FI route availability varies per chain/token and is reported per line.

## PWA

`/manifest.webmanifest`, icons (`public/icons/*`), `public/sw.js` (offline shell only — never caches API/RPC), `public/offline.html`. SW is skipped in dev and inside mini app frames.

## Domains and the Farcaster manifest

Hosts live in `src/config/domains.ts`:
- **`full-send.tech`** is the canonical home: share links, OG images, sitemap and robots. `NEXT_PUBLIC_BASE_URL` overrides it.
- **`www.full-send.tech`** 308-redirects to the apex (next.config `redirects()`).
- **`full-send.vercel.app`** keeps working for old links, the cron target and the mini app.

`/.well-known/farcaster.json` is **per host**. Each host serves its own `homeUrl`, images and the `accountAssociation` signed for that exact domain (`src/config/farcaster-associations.ts`). A host without a signature serves the manifest unsigned rather than borrowing another domain's signature. Farcaster embeds (`fc:miniapp` and cast embeds) launch on `NEXT_PUBLIC_MINIAPP_HOST`, which is computed at build time: full-send.tech once it's signed, otherwise full-send.vercel.app. `baseBuilder` is appended only when `BASE_BUILDER_ADDRESS` is set.

**full-send.tech is signed (v3.30).** To re-sign it, or to sign another domain (FID 901823):
1. Open https://farcaster.xyz/~/developers/mini-apps/manifest (Warpcast → Settings → Developer → Domains), enter `full-send.tech`, and sign with the FID 901823 account.
2. Paste the resulting `{"header","payload","signature"}` JSON into `src/config/account-association.full-send.tech.json`, or set Vercel env `FARCASTER_ASSOCIATION_FULL_SEND_TECH` to it.
3. Redeploy. Embeds switch to full-send.tech automatically. Check it with `bash scripts/verify-live.sh https://full-send.tech`, which should show `signed for full-send.tech OK`.

**Manifest copy and fields (v3.31).**
- Texts, tags, category and `requiredChains` live in `src/settings/app-settings.json`. Images are set in `src/settings/app-images.json`.
- Screenshots are `public/screenshots/fc-*.png`, set as `MINIAPP_SCREENSHOTS` in `src/lib/server/farcaster-manifest.ts`. Each must be a portrait 1284x2778 image.
- Run `pnpm vitest run tests/v331-manifest.test.ts` after any edit. It validates the manifest against the official schema.
- `webhookUrl` defaults to `/api/farcaster/webhook`; the `WEBHOOK_URL` env var overrides it. That route verifies each signed event and stores notification tokens in `si_fc_notify`. `castShareUrl` is `/share`, which opens a tip to the shared cast's author.

## Supabase / Postgres migrations

`DATABASE_URL` can be any Postgres (Supabase recommended: use the **pooled** connection string, port 6543, `?sslmode=require`). Apply in order:

1. `drizzle/0001_si_schedules.sql` — schedules
2. `drizzle/0002_si_push_referrals_rls.sql` — push subscriptions, referrals (code, owner unique, clicks), and RLS **enabled with no policies** on all `si_*` tables (only the server role touches them; anon/auth keys get nothing).

3. `drizzle/0003_si_schedules_v2.sql` — schedules v2 (tz/minute/start/interval, groups, run counts)
4. `drizzle/0004_extensions_and_index.sql` — pg_cron + pg_net, drops a redundant index
5. `drizzle/0005_app_role.sql` — least-privilege `fullsend_app` LOGIN role (CRUD on `si_*` only, RLS policies scoped to it; anon/authenticated revoked). Set its password with `alter role` — never commit it.
6. `drizzle/0006_pg_cron_job.sql` — 5-minute pg_cron → pg_net trigger (secrets read from Supabase Vault)
7. `drizzle/0007_si_fc_notify.sql` — Farcaster notification tokens (fid + app key), RLS on, `fullsend_app` only
8. `drizzle/0008_si_handoff.sql` — one-time wallet-bound device-data move vercel.app → full-send.tech (14-day expiry), RLS on
9. `drizzle/0009_si_wallet_data.sql` — v3.35 per-wallet sync table (history, scheduled sends, contacts, crews): RLS forced, policy scoped to `app.wallet` set per transaction, API roles revoked

**Provisioned (preview):** Supabase project `full-send` (ref `hkqvclksqflhkbrbfqvd`, us-east-1, Free plan $0). All nine migrations are applied. `DATABASE_URL` (Preview only) = `postgresql://fullsend_app.hkqvclksqflhkbrbfqvd:<password>@aws-0-us-east-1.pooler.supabase.com:6543/postgres?sslmode=require` — transaction-mode pooler, so the client uses `prepare: false`. No Supabase API keys are used by the app.

**Health check:** `GET /api/health` → `{ ok, app, db: "ok" | "unconfigured" | "error", dbMs, schedules }`.

## Schedule triggers (pick one or more; the runner is idempotent)

- **Vercel Cron** (fallback, already in `vercel.json`): daily at 15:00 UTC, with GET and `Authorization: Bearer $CRON_SECRET`.
- **QStash** (recommended, every 5 min):
  ```bash
  curl -X POST https://qstash.upstash.io/v2/schedules/https://YOUR_DOMAIN/api/cron/schedules \
    -H "Authorization: Bearer $QSTASH_TOKEN" -H "Upstash-Cron: */5 * * * *"
  ```
  Then set `QSTASH_CURRENT_SIGNING_KEY` and `QSTASH_NEXT_SIGNING_KEY` in Vercel.
- **Supabase pg_cron + pg_net**:
  ```sql
  create extension if not exists pg_cron; create extension if not exists pg_net;
  select cron.schedule('fullsend-schedules', '*/5 * * * *', $$
    select net.http_get('https://YOUR_DOMAIN/api/cron/schedules',
      headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')));
  $$);
  ```
  Store CRON_SECRET with `select vault.create_secret('…', 'cron_secret');` rather than in plain SQL. The live job is `drizzle/0006_pg_cron_job.sql` (URL + bypass token in Vault too). `fullsend_cron_url` points at the stable alias `https://full-send.vercel.app/api/cron/schedules`. After a deploy, re-point the alias (`vercel alias set <deployment-url> full-send.vercel.app`); the cron URL itself doesn't change.

## Tokenized stocks

The registry is `src/features/app/lib/stocks.ts`. To add a token, put in the issuer-published address and run `pnpm tsx scripts/check-stock-routes.ts` (read-only), which confirms that a route exists. Geo/KYC limits are shown as warnings and never bypassed.

## Mobile / Capacitor notes

The app is a PWA (install prompt on Android/desktop, "Add to Home Screen" hint on iOS) with web push for due schedules. For store builds, wrap the deployed URL with Capacitor: `npx cap init "Full Send" app.sendit` → set `server.url` to the production domain in `capacitor.config.ts` (remote mode; no static export needed since API routes are server-side) → `npx cap add ios android`. Replace web push with `@capacitor/push-notifications` (APNs/FCM) and use deep links (`sendit://`, universal links) for WalletConnect returns. Wallet signing still happens in the user's wallet — the shell never holds keys.

## Testing

- `pnpm vitest run` — unit/API tests (fork tests are skipped without `FORK_RPC`).
- Fork signing tests: `anvil --fork-url https://mainnet.base.org --port 8545` then `FORK_RPC=http://127.0.0.1:8545 npx vitest run tests/fork-signing.test.ts tests/fork.test.ts` (Anvil dev accounts only — no real funds).
- Manual E2E: `docs/E2E-TEST-PLAN.md`.

## Screenshots

Current (v3, demo mode, `pnpm start`): `screens/v3/mobile-01-landing … mobile-07-swap.png` (390×844 @2x) and `screens/v3/desktop-01-landing … desktop-03-send.png` (1440×900). Manifest screenshots: `public/screenshots/mobile.png`, `public/screenshots/desktop.png`.

Older sets:

Taken with Playwright against `pnpm start` in demo mode (no transactions):

- `screens/desktop-01-onboarding-welcome.png`
- `screens/desktop-02-onboarding-signin.png`
- `screens/desktop-03-landing.png`
- `screens/desktop-04-home.png`
- `screens/desktop-05-send-draft.png`
- `screens/desktop-06-send-review.png`
- `screens/desktop-07-swap.png`
- `screens/desktop-08-swap-review.png`
- `screens/mobile-01-onboarding-welcome.png`
- `screens/mobile-02-onboarding-signin.png`
- `screens/mobile-03-landing.png`
- `screens/mobile-04-home.png`
- `screens/mobile-05-send-draft.png`
- `screens/mobile-06-send-review.png`
- `screens/mobile-07-swap.png`
- `screens/mobile-08-swap-review.png`
