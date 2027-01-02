# v3.71 — Pause race, audit fixes, and small UI (preview)

**Asked:** fix the v3.70 pause/cancel race, the approved security items, and the small UI issues. Preview first; do not merge until the owner approves go-live.

- **Pause / cancel / revoke during a run:** Fast DCA and Auto-send finish with a conditional status write, so a stop made mid-run stays stopped. Cancel on Fast DCA also clears `delegated`. The runner re-reads the row before the swap or send.
- **Fast DCA approval:** the EIP-712 plan now includes slippage (bps) and frequency. The server quotes at create and stores a real minimum output. Each run still enforces the 5% slippage cap. A stored `minBuyAmount` of `0` falls back to the quote-and-slippage floor.
- **Auto-send multi-leg reuse:** later legs append the used key in one guarded statement, so two concurrent requests cannot create the same leg twice.
- **Push subscribe:** an endpoint updates only when the owner matches, or when the new session presents the same subscription auth secret (same device, new wallet). Otherwise the request is rejected.
- **Expired nonces:** the daily alerts cron deletes expired `si_auth_nonces` rows. No new Vercel cron.
- **CSP:** scripts use a per-request nonce and `strict-dynamic`. `'unsafe-inline'` is gone for scripts. Styles stay `'unsafe-inline'` because CSS is inlined. Privy stays eagerly loaded.
- **Schedules:** `done` and `skip` apply only to reminder schedules.
- **Rate limits:** the Upstash-capable `guard()` stays. Shared Redis still needs owner-provided `UPSTASH_*` env vars. Vercel WAF rate limiting is a priced Hobby feature after the included allotment and is not configured in `vercel.json`.
- **Dependencies:** pnpm overrides `ws` 8.x ≥ 8.23.4 and 7.x ≥ 7.5.16.
- **UI:** 40px tap targets on the listed mobile controls; demo Get alerts asks to connect or sign in; Send at 320px keeps the step bar on one line and shortens the destination select; Active plans show a plain last error and the next run time. The Send REVIEW button sits fully inside the bottom action bar at 390px and 320px.
- **CSP / Zod:** `z.config({ jitless: true })` runs before any schema on the client and server, so Zod does not probe `eval`. `'unsafe-eval'` stays out of the production CSP. The sign-in smoke fails on CSP violations from the app origin, and ignores Privy `frame-ancestors` messages on preview hosts.
- **Smoke:** `scripts/smoke-signin.mjs` loads `puppeteer-core` with `createRequire`, including `/tmp/pp/node_modules`.
- **Safety unchanged:** caps, max buys, expiry, revoke, EIP-712 approval, notifications without amounts or addresses, Base Builder Code `bc_bllid3hk`, no sub-daily cron in `vercel.json`.
- **Migration:** none. Live v3.70 can run this code as-is.
- Tests: `tests/v371-audit-fixes.test.ts`.
- **Rollback:** v3.70.

# v3.70 — Fast DCA for external-wallet users (preview)

**Asked:** let people who sign in with Coinbase Wallet or another external wallet run 1-minute DCA. Preview first; do not merge until the owner approves go-live.

- **Full Send wallet for every signed-in user:** Privy `createOnLogin` is `all-users` for Ethereum. Users who already signed in with an external wallet get the wallet on demand via `createWallet`. The external wallet stays the active Home wallet so existing balances do not jump. Fast DCA still finds `walletClientType === "privy"`. The runner spends from that Full Send wallet even when the plan owner is the external address.
- **Add USDC for Fast DCA:** one exact ERC-20 transfer from the connected wallet into the Full Send wallet on the plan chain (Base by default). The user signs in their own wallet. No approvals, no auto-signing. Amount prefills to plan total (amount per buy × buys) and stays editable. Both USDC balances are shown. **Move back to my wallet** returns USDC, the DCA buy token, or any coin in the Full Send wallet; the embedded wallet signs with Privy's confirm UI.
- **Copy:** when 1-minute is picked and Fast DCA cannot start, the screen shows one short line (“1-minute buys use your Full Send wallet.”) with details and the CoW 5-minute note behind **Why?**. Add USDC and the Full Send balance appear only in that Fast DCA case, as a compact inline row. **Move back** is a small secondary link. Hourly CoW plans keep the previous layout.
- **Expiry:** `expiresAt` follows cadence × max buys (plus slack) and stays inside the existing 1-year cap. Sub-daily plans no longer assume one day per run.
- **Unchanged safety:** EIP-712 plan approval, caps, max buys, expiry, revocable delegation, notifications without amounts or addresses, Base Builder Code `bc_bllid3hk`, no sub-daily cron in `vercel.json`.
- **Dashboard:** set Privy **Automatically create embedded wallets on login** to **All users**. The dashboard can override the in-app `createOnLogin` value.
- Tests: `tests/v370-fast-dca-wallet.test.ts`.
- **Rollback:** v3.69.

# v3.69 — Audit fixes and push notifications (combined preview)

This preview combines PR #5 (audit fixes) and PR #4 (push notifications).

### Push notifications (PR #4)

**Asked:** fix alerts that never appear, add the approved notification types, keep lock-screen text free of amounts and addresses, and refresh the notification badge/icons.

- Service worker never silently drops a push. A visible Full Send tab gets an in-app banner; the sample/test alert always shows. Category icons and a planet-and-ring status badge are precached. Category icons and hero images use a Saturn-style ring: the back arc sits behind the planet and the front arc passes in front.
- Settings → Alerts reads the test result, adds **Send a test alert**, and explains blocked browser permission in plain English. **Get alerts** is on Auto DCA, Scheduled Sends, and Auto-send.
- Web push logs status codes only, prunes 403/404/410, and records last success/error per subscription. Mini-app sends use absolute `https://full-send.tech/...` URLs, count per-token successes, and delete invalid tokens. The mini-app FID is saved automatically from the SDK context.
- Received-funds text no longer includes amounts. New types: Fast DCA, CoW TWAP (polls CoW on the existing crons), Auto-send, 24h waiting reminder, optional send/swap/bridge/Earn confirmations (default off). Fill digests are rate-limited to once per hour per plan. Quiet hours apply.
- **Migration (additive, safe for live v3.68):** `drizzle/0022_si_notify.sql` adds nullable/defaulted columns and `si_alert_marks` with FORCE RLS. Apply it before or with this deploy. Old code ignores the new columns.
- Tests: `tests/v369-notify.test.ts`.
- **Rollback:** v3.68. The extra columns and table are harmless.

### Audit fixes (PR #5)

**Asked:** fix every code-side finding from the v3.68 read-only audit. Preview first; do not merge until the user reviews.

- **Delegated plan authorization:** creating an Auto-send schedule or Fast DCA plan now needs a fresh EIP-712 wallet signature over the exact terms (recipients, token or pair, chain, amount per run, total cap, max runs, expiry) plus a single-use server nonce. The server verifies the signature for EOAs and smart wallets (ERC-1271 / ERC-6492) and no longer trusts a client `delegated: true` flag. SIWE nonces are single-use. Sessions last 7 days, include a per-wallet version, and **Sign out on all devices** bumps that version. Sign-in copy is plain English and says automatic sends still need a separate approval.
- **Fast DCA approve race:** the runner waits for the ERC-20 approve receipt (30s timeout) before sending the swap, and does not swap if approval fails or times out.
- **Auto-send edits:** delegated schedules keep `maxRuns` and `nextRunAt`. Only the label / group name and a sooner end date can change.
- **CoW index:** `/api/dca/cow` queries `programmaticOrders` on `programmatic-orders.cow.fi` (the live schema). Upstream errors are logged server-side without leaking internals.
- **Schedules PATCH:** `resume` only from `paused`; `revoke` also clears `delegated`.
- **Referrals:** `POST /api/referrals` requires a wallet session and mints the code for that owner.
- **CSP:** `https://vercel.live` is preview/dev only.
- **Rate limits:** `guard()` already uses Upstash when `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` are set, with the in-memory fallback kept. Env vars documented.
- **Dependencies:** pnpm override `es-toolkit >= 1.53.1`. App zod is already 4.6.7. Transitive zod 3.x inside Privy / Farcaster / Reown cannot be forced to zod 4 without breaking sign-in.
- **UI:** sound popover stays on screen at 320–390px; radar legend keeps full chain names and compact dollar amounts; Auto DCA defaults to USDC when held, uses token-sensible amounts, hides the spend coin from Buy chips, and warns on insufficient balance; command badge jargon removed; AI-off copy no longer says Grok; TRADE subtitle shortened; key mobile tap targets are at least 40px.
- **Smoke script:** `verify-live.sh` resolves `puppeteer-core` from `NODE_PATH` or `/tmp/pp/node_modules`.
- **DB:** additive migration `drizzle/0022_si_auth.sql` (`si_auth_nonces`, `si_session_state`, FORCE RLS). Safe for live v3.68, which does not read these tables.
- Tests: `tests/v369-audit-fixes.test.ts`.
- **Rollback:** v3.68.

# v3.68 — Unified Auto-DCA (preview)

**Asked:** one Auto-DCA UI with CoW Protocol TWAP as the default engine and Privy Fast DCA for 1-minute / small-cap / long-tail plans.

- **CoW TWAP (default):** any connected EVM wallet on CoW TWAP chains. Encoded with viem (ComposableCoW + ComposableCowPoller + CoW Shed `executeOwnHooks`). Native ETH is wrapped to WETH first. Exact Poller approval, active/past tracking, on-chain cancel.
- **Privy Fast DCA:** embedded-wallet users can opt in to a revocable delegated signer (`useHeadlessDelegatedActions` / `delegateWallet`) with per-plan caps, max buys, expiry, and one-tap Revoke. Server cron `/api/cron/dca` claims each due row atomically, advances `nextRunAt`, quotes LI.FI, enforces slippage/cap/expiry, and stamps Base Builder Code `bc_bllid3hk` via `attributeData`.
- **Routing:** CoW when the chain, interval (≥5m), slice minimum, and token pair allow it. Otherwise Fast DCA, with the engine named on the review screen.
- **Mobile polish:** frequency buttons wrap in a 3-column grid down to 320px, the Auto DCA header and status banner no longer clip, the Home card subtitle is “Recurring buys on a schedule”, Fast DCA status copy is plain language with no repeated CoW line, and eligibility reasons render as separate bullets.
- **Plain-English safety copy:** Auto DCA and Auto-pay screens say Full Send never sees your private key, spending is capped and never unlimited, coins and recipients stay locked to what you set, and you can pause, cancel, or revoke in one tap. Auto-pay itself stays off unless already enabled on the deployment.
- **Ops:** Drizzle + `drizzle/0020_si_dca.sql` (FORCE RLS). 1-minute ticks come from Supabase `pg_cron`, not `vercel.json` (Hobby stays daily-only). Missing `PRIVY_AUTHORIZATION_KEY` degrades Fast DCA with a clear status; CoW keeps working.
- **Schedule form on small phones:** cadence buttons wrap into a 3-column grid so Custom stays visible at 320px, and the save button label fits on one line.
- **Privy Auto-send:** Full Send wallet users can opt into capped automatic scheduled sends. Each schedule requires a per-run amount, a hard total cap (≤ amount × max sends), a finite max send count, and an end date within a year. Recipients, token, and chain stay locked. The runner claims each due row and advances `nextRunAt` before sending an exact native or ERC-20 transfer (never an unlimited approval), and stamps Base Builder Code on Base token transfers. `/api/cron/dca` runs these on the same 1-minute Supabase job. Coinbase Auto-pay stays off. Missing `PRIVY_AUTHORIZATION_KEY` leaves reminders working.
- Tests: `tests/dca.test.ts`, `tests/auto-send.test.ts`. Migration `drizzle/0021_si_auto_send.sql`.
- **Rollback:** v3.67.2.

# v3.67.2 — Trading reliability fixes (preview)

**Asked:** fix Farcaster multi-send fallback, sequential multi-token swap quote refresh, pre-sign simulation false positive, and multi-recipient balance warning.

- Farcaster multi-send fallback: if `wallet_sendCalls` fails before anything is submitted and the error is not a user rejection or paymaster error, `viaSendCalls` falls back to sending one transaction at a time while preserving the reason in diagnostics. Never falls back after a user rejection or after submission (`id` returned).
- Sequential multi-token swaps: refreshes quotes right before executing later sequential swap/bridge legs via `refreshSequentialCall`, re-verifies calldata with `checkQuote`, stops a leg if the fresh minimum output falls below the user-reviewed minimum, and isolates failures per `legGroup` so an unrelated token failure does not skip remaining tokens (while keeping approve → swap safety and user-rejection halts). Refreshed swap calldata on Base still carries Base Builder Code (`bc_bllid3hk`) via `attributeData`.
- Pre-sign simulation: `expectedOutflows` now counts `expectedSpend` for planned ERC-20 swaps/bridges whose `approve()` was skipped due to an existing allowance, while still blocking genuinely unexpected outflows.
- SendFlow inline balance warning: `isAmountOverBalance` and `AmountInput` multiply by recipient count when "Same amount to each" is selected.
- Tests: `tests/v3672-trading-fixes.test.ts`, `tests/base-builder-code.test.ts`, `tests/smart-wallet-builder-code.test.ts`, `tests/executor.test.ts`, `tests/simulate.test.ts`.
- **Rollback:** Base Builder Code (live prod) — dpl_ApzxBYm4GyVEuLnhcbXU5vngqNjh / bd32eab.

# Base Builder Code on Privy smart-wallet sends

**Asked:** make every Base transaction carry bc_bllid3hk, including embedded smart wallets (ERC-4337 UserOperations).

- New `src/features/app/privy/smart-suffix.ts`: a scoped Privy `dataSuffix` plugin registered on `PrivyProvider`. Privy's smart-wallet client takes the suffix only from that plugin and appends it to the END of the UserOperation callData (what Base reads for smart accounts).
- Scoped on purpose: `appendDataSuffix` is a no-op (embedded-EOA / wagmi sends keep using `attributeData`, so nothing doubles and plain transfers stay empty), and `suffix` is only set while a Base smart-wallet send is in flight. Other chains: unchanged.
- No change to amounts, recipients, approvals, routing or the paymaster.
- Tests: `tests/smart-wallet-builder-code.test.ts` (mock bundler captures the real UserOperation; no signing, no broadcast).

# v3.67.1 — Legal contact email

**Asked:** use the new legal email fullsend.tech1@gmail.com on Terms (and Privacy).

- `LEGAL_CONTACT` in `src/config/legal.ts` is now fullsend.tech1@gmail.com. Terms, Privacy and the legal-page footer all read from this constant. Last updated: December 3, 2026.
- The VAPID fallback uses the same address. Prod `VAPID_SUBJECT` is set to `mailto:fullsend.tech1@gmail.com`.
- The “SEND IT payment” text in `links.ts` is unchanged.
- Tests: `tests/v315.test.ts`, `tests/v367-audit-fixes.test.ts`.
- **Rollback:** v3.67 — dpl_D81MHaZwQLVxAiisnWzjvRdof16v / e140d25.

# v3.67 — Audit fixes

**Asked:** "Fix all of it" after the v3.66.1 read-only audit.

- Mobile perf: Vercel Analytics + usage beacon mount when idle (`deferred-extras.tsx`); Fund sheet and sound layer load as separate chunks. Privy is untouched and still eager.
- DB: `drizzle/0019_si_force_rls_legacy.sql` — FORCE RLS on si_fc_notify / si_handoff / si_push_subs / si_referrals / si_schedules (applied to Supabase).
- 320px: radar legend grid uses `minmax(0,1fr)` and hides the % column under 340px; chain chips wrap under 340px; header badge/actions no longer shrink; shorter search placeholders.
- Earn history: 22 s total budget, 11 s cap on the store sync, DB handle capped at 3 s; slow paths answer 503 "slow" instead of timing out at 30 s.
- 404 page title "Page not found · Full Send"; logo link name now comes from the wordmark ("Full Send").
- Small labels: `.si-tele` 9.5 → 10.5 px, `text-[9px]` → `text-[10px]`.
- VAPID fallback is `mailto:` + `LEGAL_CONTACT` (`src/config/legal.ts`). `/api/ai/status` has a light per-IP limit (120/min).
- pnpm override `decode-uri-component >=0.5.1`. zod GHSA-mrhx-c7xc-m3w5 left: vulnerable copies are zod 3.x inside Privy/Reown/Farcaster; the fix is 4.6.6+ (major API change), so forcing it would risk breaking sign-in.
- Not changed: `url.parse` DEP0169 comes from the `web-push` dependency (`web-push-lib.js`), not our code. Unused indexes kept (tables tiny; indexes match real queries).
- Tests: `tests/v367-audit-fixes.test.ts`.
- **Rollback:** v3.66.1 — dpl_6MuSDwqQQZ6fgiWqEu569fwZmUfi / 23d7d6f.

# v3.66.1 — Your coins title + Earn breathing room

**Asked:** “YOUR COINS” was squeezed to “YO” on desktop and mobile because the header also held Fund wallet and the Hide <$1 / Spam toggles. Earn card text also felt cramped.

- Panel titles no longer truncate (`flex-shrink-0` + `whitespace-nowrap`). The header and its action cluster wrap, so Fund wallet stays visible and the hide/spam toggles move to a second line on narrow widths instead of clipping the title. Same rule applies to every `Panel` (History already pinned its title this way).
- Earn card: more vertical space between groups, more padding in the In vault / Earned tiles, wallet-balance line further from the amount field and a bit larger, footnote with better line-height/margin and slightly larger type, Terms/Privacy footer further from the card. Schedule-this-send and payment-link forms get a little more room too.
- Tests: `tests/v3661-layout.test.ts`.
- **Rollback:** v3.66 — dpl_26vXVH5P21EY28JDsSkUMwJVBiKa / 1bfc946.

# v3.66 — Anonymous usage tracking (free tier)

**Asked:** turn on Vercel Web Analytics and persist privacy-safe install / first-send / send / sign-in counts, excluding owner and test wallets.

- **Vercel Web Analytics** (Hobby, free) plus `@vercel/analytics` `<Analytics />` in the root layout. Same-origin `/_vercel/insights`; Privy is unchanged (not deferred). Custom events are skipped (Hobby may not include them).
- **Privacy-safe counters** in Supabase (`si_usage_daily` + `si_usage_seen`, RLS forced, service-role / `fullsend_app` only). Daily totals in America/New_York. Metrics: `pwa_install` (appinstalled), `app_open_standalone` (standalone display-mode, once per device per day), `first_send` (once per wallet), `sends_success`, `bridges_landed`, `signins_daily_unique`. Wallets are stored only as a salted HMAC; no addresses or IPs. Owner/test wallets are excluded by hash compare. Tx counts are deduped by HMAC of the tx hash so track + history sync do not double-count.
- Client may only POST `pwa_install` / `app_open_standalone` to the rate-limited `/api/usage/event`. Sign-ins, first send, and success counts are server-side (`trackSignIn`, `/api/tx/track` close/landed, history sync).
- **Private stats:** `GET /api/usage/stats` (Bearer cron/admin secret) returns totals + last 30 days. Dashboard views: `si_usage_totals`, `si_usage_last_30`. No public page.
- Privacy policy updated (anonymous visit analytics and anonymous counts). Tests: `tests/v366-usage.test.ts`. Migration `drizzle/0018_si_usage.sql`.
- **Rollback:** v3.65 — dpl_EsaXGaaK6PqLguDm1Q3Lu7KzvTnY / 1fa09ce (the extra tables are harmless).

# v3.65 — Bridge landed, failed/stuck, and big incoming alerts

**Asked:** three more push types on top of v3.64: when a bridge lands (or fails/is refunded), when a send/swap/bridge fails or sits pending too long, and a distinct "big payment" notice above a user-set USD threshold.

- On submit, the app records the source tx (tied to the signed-in wallet) at `/api/tx/track`. The 5-minute schedules cron polls LI.FI `/status` for bridges and the chain receipt for EVM sends/swaps.
- **Bridge landed:** "Full Send · bridge landed" with destination chain and token symbol only (no amounts or addresses). FAILED / REFUNDED / PARTIAL use the failed/stuck category instead.
- **Failed or stuck:** revert, LI.FI failure, or still pending past ~10 minutes (EVM) / 2× the route estimate (bridges, floored at 10 minutes). One alert per tx (tag by hash); a later landed/failed update replaces the stuck notice. Tap opens History.
- **Big incoming:** optional USD floor in Settings → Alerts (default off). Uses the existing received-funds cron and CoinGecko ETH/BTC prices (stables as $1). Above-threshold items get "Full Send · big payment" instead of the regular received notice.
- Settings toggles: bridge landed and failed/stuck default on once phone alerts are enabled; big incoming is a threshold field (blank = off).
- If a Full Send tab is already visible, the service worker shows no lock-screen banner (and nothing extra in the tab).
- Tapping only opens the app; nothing is signed or sent from a notification.
- Tests: `tests/v365-push.test.ts`. Migration `drizzle/0017_si_tx_tracks.sql`.
- **Rollback:** v3.64 — dpl_CHQ3qLR4JJDmgzTiphxR9EuDBY7E / e742b68 (the extra table and columns are harmless).

# v3.64 — Themed push notifications

**Asked:** push notifications where it makes sense — definitely scheduled sends/reminders — in our theme.

- Built on the existing free Web Push stack (VAPID keys were already set; subscriptions already per-wallet, multi-device, pruned on 404/410/403). Opt-in only.
- Notifications: **payment due**, **coming up** (~1h before a payment that needs your wallet approval), **Auto-pay result** (sent / needs a look), **funds received** (existing alert, now themed). A paid request or incoming link is an incoming transfer, so it rides the funds-received alert. Earn withdrawals are instant, so no notification.
- Themed: "Full Send · …" titles, app icon + monochrome badge (`icons/badge-96.png`), one tag per category (new replaces old, no stacking), generic copy (no amounts/addresses). Buttons: **Review**, and **Snooze 1h** on due alerts (signed per-device token → `/api/push/snooze`, one more nudge from the 5-minute cron; table `si_push_snoozes`, RLS forced).
- The "payment due" setting in Alerts now also governs web push (previously ignored).
- Prompt appears once after you save a schedule (never on first load); Settings → Alerts has a "Phone alerts on this device" switch. Turning it on sends one sample. iOS: hint to add to Home Screen (16.4+).
- Tapping opens the app only; nothing is signed or sent from a notification.
- Tests: `tests/v364-push.test.ts`. Migration `drizzle/0016_si_push_snoozes.sql`.
- **Rollback:** v3.63.3 — dpl_tKp6hBdnYSj4foiJ9gQqnuGAG81j / 96a1a85 (the extra table is harmless).

# v3.63.3 — Chip-row arrows sit beside the chips, not on them

**Asked:** move the arrows over just a bit so they aren't overlapping the end.

- On a mouse or trackpad, each chip row reserves a 30px gutter on both sides, outside the scroll viewport, and the arrows live in those gutters. Both sides stay reserved so a hidden arrow (at the start or end) does not shift the chips. When you scroll all the way to the end, the last chip is fully visible — it is never under an arrow. The gutters hang in the surrounding space so the chip track keeps its width. Touch layout is unchanged. The 40% rest opacity, hover/focus, and reduced-motion behavior from v3.63.2 are unchanged.
- Tests: `tests/v3633-hscroll-gutter.test.ts`.
- **Rollback:** v3.63.2 — dpl_AF2Rh4erCuuPfifsz9LYJBaW1aJb / 5afce78.

# v3.63.2 — Quieter chip-row arrows

**Asked:** the scroll arrows were a little in the way; also make them kind of transparent.

- Arrows are a 26px glassy circle (36px hit area) instead of a solid 28px disc, sit in the edge fade (slightly stronger fade), and rest at 40% opacity with a thin border and blur. They go solid on row hover, arrow hover, or keyboard focus. Still desktop-pointer only; reduced motion skips the fade-in. Touch, labels, and layout are unchanged.
- Tests: `tests/v3632-hscroll-arrows.test.ts`.
- **Rollback:** v3.63.1 — dpl_GmqnjrKkVS3VLxbv8KDuxPthpov3 / 073286c.

# v3.63.1 — Trade (and other) chip rows scroll on a pointer

**Asked:** the Trade category, chain and Trending chip rows couldn't be scrolled right on a PC (~1024px wide).

- New shared `HScroll` on every overflowing chip row: Trade categories, Trade chains, Trending, the Wallet "filter by chain" row, and the command-bar examples. Vertical mouse wheel scrolls the row sideways when it can still move (at either end, the wheel goes back to the page). Click-drag pans the row and does not fire the chip's click. Left/right arrow buttons show on a fine pointer only when there's more content that way. Edge fades follow the scroll position. Keyboard focus scrolls the focused chip into view. Touch scrolling is unchanged. Reduced motion skips the smooth scroll. Arrows and fades overlay, so the layout does not shift. No global CSS on dialogs or Privy.
- Tests: `tests/v3631-hscroll.test.ts`.
- **Rollback:** v3.63 — dpl_8eiQtFi45RsCuVJkz36Qpw42qaKf / 90aca38.

# v3.63 — Durable Earn history, safer deps, lighter loads

**Asked:** do everything possible from the v3.62 recommended list (no paid RPC, no risky majors, never defer Privy).

- **Earn history answers in under a second.** New Supabase tables `si_earn_cursor` (one row per vault: last fully scanned block) and `si_earn_events` (every Deposit/Withdraw on the vault, tagged with the share owner), RLS forced, no anon/authenticated access, writes only by the server role (`drizzle/0015_si_earn_events.sql`). A request now scans only the blocks after the cursor (seconds of chain, 1 call), saves progress, and answers from the table. Backfilled once (the pinned Steakhouse Prime vault has 5 events in ~237 50k-block ranges). Prod before: 504 after 30s / 503 after 12.7s; after: 200 in 0.26–0.9s. If the cursor ever falls more than ~1 day behind, the server saves what it scanned and answers 503 so the in-browser scan still runs. Big public Morpho vaults keep the old path (too many events to store).
- **Dependencies.** Privy react-auth 3.51.0→3.52.2, privy wagmi 4.0.19→4.0.20, wagmi 2.19.1→2.19.5, viem 2.57.13→2.58.8, react-query, jose, sonner, tailwind-merge, tailwind/postcss and lint tooling to latest patch/minor; in-major overrides for ws, hono, cross-spawn, basic-ftp, glob, turbo. `pnpm audit`: 1 critical / 7 high / 21 moderate / 2 low → 0 / 3 / 14 / 1. The rest need majors inside Privy/WalletConnect/Farcaster/Solana SDKs (zod 3→4, uuid, stream-json, color-string, minimatch) and were left.
- **WalletConnect wallet list fetched once per load (was twice, ~187KB each).** Privy fetched it with its built-in default id, then again when the dashboard config arrived; the app now passes the dashboard's public project id up front.
- **Share sheet** in the header and payment-request card now loads only when opened.
- **Images.** Farcaster store screenshots 4.39MB→1.69MB (same 1284×2778 PNG), app icon/logo 547KB→359KB (still 1024² RGB PNG, no alpha), icon-512 172→51KB, maskable-512 137→87KB, OG/hero images ~45–58% smaller.
- **Service worker** keeps build assets in a separate cache capped at 150 files (oldest dropped); old caches are cleared on update.
- **Offline command parser** (used when Grok is unavailable) now understands "pay @bob 5 usdc", "10usdc", "trade/exchange/convert X to Y", "bridge 20 usdc from base to arbitrum", and "send $10 to alice.eth" (USDC, with a warning shown on review).
- **Dead RPC removed:** drpc's free tier allows 100-block log ranges, so it could never serve the Earn scan.
- **Not changed:** inline CSS stays on (turning it off cut the home HTML 705KB→27KB but delayed first paint 1.4s→3.5s on a throttled phone); the home page stays dynamic because its Farcaster embed metadata reads the link's query string.
- Tests: `tests/v363-earn-durable.test.ts`, `tests/v363-localparse.test.ts`.
- **Rollback:** v3.62 — dpl_FWJkGWBF4CPq6LJNTYC9PvkNGVWz / 517be79 (the new Supabase tables are additive and unused by v3.62).

# v3.62 — Full-app audit: Earn history timeout guard, branded 404

**Asked:** a complete check of the whole app for issues and improvements.

- **Earn history no longer hangs.** Vercel showed 16 "Task timed out after 30 seconds" errors on `/api/earn/history` in 30 days (6 users). Root cause: the scan walks every 50k-block range from the vault's first block (≈240 ranges × 2 calls today, growing daily, and publicnode is the only free Base RPC that allows 50k ranges — drpc free allows 100 blocks, so that fallback was dead). Now the server scan has a 12s budget with 16 parallel calls (per-call timeouts shrink to what's left, retries stop at the deadline); on expiry it answers a clean 503 so the app's existing in-browser scan starts at once instead of after a 30s Vercel timeout. The in-browser scan now runs 10 calls in parallel (was 4) with a 25s budget.
- **404 page** is now dark and on-brand (it was a bright white default page that flashed against the app), with a "Back to Full Send" button.
- Tests: `tests/v362-audit-fixes.test.tsx`.
- **Audit results (no change needed):** Supabase security advisors 0 findings, all 12 public tables RLS-enabled with no anon/authenticated grants; the three pg_cron jobs ran 0 failures in 7 days and the nightly stock check wrote 34 rows, 0 hidden; every API route returns 400/401 (never 5xx) for malformed input; all manifest/PWA/Farcaster/OG assets return 200; axe 0 violations; auto-pay is off (`/api/health` autopay=false).
- **Rollback:** v3.61.1 — dpl_2cS19bLvmU8vxAd4eZu8Yxostpdt / e4517c6.

# v3.61.1 — Next.js security patch, drop leftover V2 header label

**Asked:** upgrade Next.js past the 7 moderate advisories, and fix the desktop header still saying V2 next to FULL SEND.

- Next.js and `eslint-config-next` move from 16.4.3 to 16.4.6 (latest patched 16.4.x). The npm advisory feed reports no remaining Next advisories on 16.4.6. No other dependencies were bumped.
- The dim "v2" label that only appeared next to the wordmark on `sm+` screens is gone, so the header matches the mobile wordmark (just FULL SEND, plus the environment chip).
- **Rollback:** v3.61 — dpl_H1g6DNWneuuUPcdzEswxALAYgMLP / 32af24a.

# v3.61 — Art, motion and micro-feedback polish

**Asked:** improve the art, animations and graphics, then check for issues and improvements.

- **Empty states now have illustrations.** History, Contacts, Crews, Plans, Trade search, Swap and the empty coin list each show a small chrome-and-ice vector scene (clock, contact, crew triangle, calendar, magnifier, coin pair, planet) in the app's palette instead of plain text. Fixed 96×72 box, self-hosted inline SVG (no new files or deps), gentle float + twinkle.
- **Success moments.** The "FULL SENT." screen opens with a drawn check (ring, then tick). Each step in the progress list pops its icon when it finishes or fails, flashes a quick teal wash on success, and the progress bar glides with a soft glow.
- **Tabs.** Switching Assets / Plans / History / Contacts now fades the new panel in (it used to snap).
- **Loading shimmer.** Skeleton rows have a slightly brighter base and a wider, calmer sweep.
- **Buttons.** The chrome primary button has a pressed state (dims and drops its glow) so taps feel physical on touch.
- **Sign-in card.** The close ✕ is a round 36px target (was a bare 16px icon with a square focus box).
- All new motion is decorative, stops under `prefers-reduced-motion`, and adds no layout shift. No global CSS on `[role=dialog]` or Privy.
- Tests: `tests/v361-polish.test.tsx` (vitest now also picks up `.test.tsx`).
- **Check results:** typecheck, lint, 557 tests and the production build pass. axe (WCAG A/AA) finds 0 violations on onboarding, home, Plans, History, Contacts and Trade at 360px; no page-level horizontal overflow at 320/360/412/1366; every `public/` asset referenced from `src` exists. Next.js 16.4.3 is flagged by `npm audit` (7 moderate advisories, mostly `use cache` / Edge runtime features this app doesn't use) — upgrade proposed, not applied.
- **Rollback:** v3.60.1 — dpl_3YF3NdXVf6HPxba8R49N8s7zWgbD / 02aebe9.

# v3.60.1 — Restore official chain icons on Trade chips

**Asked:** chain filter chips on Trade showed broken-image icons.

- **Cause:** `/chains/icons/*.png` are git-tracked and present locally, but the v3.60 (and earlier preview) upload used an older `bundle-pub.tgz` that only had `/chains/base.svg` and `/chains/zora.png` — not the `icons/` folder. The box was refreshed mid-v3.60 and those files were never added to the deploy tarball. Also 404 on live: `app-hero-v5/v6`, `app-farcaster-image-v5/v6`, and the PWA screenshots `desktop.png` / `mobile.png` (current share art is already `-v7`, which was 200).
- Trade chips now use `ChainMark`, which falls back to a colored initial if a mark 404s, instead of a broken-image icon. (The portfolio radar already had this.)
- The public bundle for this deploy includes every git-tracked `public/` file. `verify-live.sh` fails if a checked `/chains/icons/*.png` or PWA screenshot is not 200.
- **Rollback:** v3.60 — dpl_DNyja3MNpz14j2vwrDuwjXurgJ27 / 2f79ea0.

# v3.60 — History overflow menu, scrollable activity cards

**Asked:** CSV for taxes was too easy to tap in the header (and cropped "HISTORY" to "HISTO"); also needed a way to browse History and Onchain Activity when the lists fill up.

- History header is now `HISTORY · N`, year export chips (from `sm` up; in the menu on a narrow phone), and a ⋯ overflow menu. The menu holds "Export CSV (taxes)", the not-tax-advice note, year exports on small screens, and "Clear history…". Clear still asks for confirmation. The always-visible CSV note line is gone.
- The menu is a `role="menu"` popover (keyboard: Esc, arrows, Home/End; touch/click outside to close) — not a dialog, and no global CSS on `[role=dialog]` or Privy.
- History and Onchain Activity lists use a max-height scroller (`overscroll-contain`, thin metallic scrollbar, fade at the bottom while more remains) so a long list stays inside the card and doesn't trap the page scroll on mobile.
- Onchain Activity pages 20 at a time with Show more, and can fetch the next Routescan cursor page (`/api/activity?next=`) when the first response has more. Base is already complete for the window, so later pages only ask Routescan.
- **Rollback:** v3.59 — dpl_4DieeqjLNkDjBVyFJzTfHjAp2gLy / b074cc4.

# v3.59 — Coinbase stocks link-out for US viewers

**Asked:** add a Coinbase stock-trading link for US users, since they can't buy tokenized stocks on Full Send, and keep it out of the way.

- US viewers (same `x-vercel-ip-country` geo signal that turns buying off) see a compact "Trade stocks on Coinbase" text link under the Stocks-tab unavailable note and under the swap-screen buy-blocked notice. Canada stays restricted with no link — Coinbase's stock desk is US-only.
- Opens https://www.coinbase.com/stocks in a new tab (`rel="noopener noreferrer"`), with a one-line "Opens an external site. Full Send isn't affiliated." note. In-flow, not floating; no endorsement.
- **Rollback:** v3.58 — dpl_FtAR3XgDzq9wQgNZajepp3YqevxH / df7203d.

# v3.58 — Activity CSV, plain-English failures, nightly stock route check, Zora creator search

**Asked:** US stocks via Coinbase? Zora coins? Would nightly stock checks cost credits? Add #7 (activity CSV) and #8 (failed-tx explanations).

- **Activity CSV (#7):** History → CSV (`full-send-activity-YYYY-MM-DD.csv`) now covers sends, swaps, bridges and Earn deposits/withdrawals with date (UTC), chain, tx hash, token in/out, amounts, USD value, fee USD and a simple cost basis (value + fee), plus the error and suggested fix. Ends with a "Not tax advice" note row. Earn actions are now recorded in History.
- **Failed transactions (#8):** `tx-errors.ts` turns wallet/RPC errors (rejected, gas, slippage, allowance, balance, expired quote, nonce, wrong network, unsupported, no route, pending, network, reverted) into a plain message + "What to do" fix, shown in send/swap/bridge/Earn flows, Solana swaps, and on shared receipts. Executor now detects rejection by kind, not string.
- **Nightly stock route check:** `/api/cron/stocks`, called daily at 09:45 UTC by Supabase pg_cron (job `fullsend-stocks`, secret from Vault; vercel.json entry kept too), CRON_SECRET-protected, quotes $25 USDC → each listing via LI.FI; under 90% retained counts as a fail. Two failed nights in a row hide the listing; one pass unhides it. Results in Supabase `si_stock_health` (RLS forced, app role only). Network errors are skipped, not counted. Runs on Supabase + Vercel free tiers, uses no Grok credits.
- **Zora:** Base Zora coins already route (LI.FI → Kyberswap/OKX). Token search now also resolves Zora handles (e.g. `bushid0toadz7`) to their Base creator coin via Zora's public profile API. The Zora chain itself (7777777) stays send-only — no keyless aggregator supports it.
- **Rollback:** v3.57 — dpl_D2fNXA6oUxdtj5vMqhjW2nKBGwHv / a7f6d88.

# v3.57 — Stock tokens: working routes, clear US note, market holidays

**Asked:** a full check of trading, routes, stocks and coins — couldn't trade stocks; are stock buys unavailable in the US?

- **US:** both issuers we list exclude US persons (xStocks: docs.xstocks.fi/docs/product-legal-overview; Ondo: docs.ondo.finance/ondo-stocks/eligibility). The app already turned buying off for US/Canada connections; the Stocks tab now says so up front instead of only on the swap screen.
- **Routes:** read-only LI.FI/Jupiter quotes showed xStocks on Ethereum/BSC had no route at $100 for 16 of 18 tokens, and lost 25–90% at $5, so the swap refused them (>10% impact) even for eligible users. Those EVM listings are removed; xStocks stay on Solana (<1% at $10) and Ondo on Ethereum (<1% at $5–$100). NFLXx/TBLLx (EVM-only) are dropped and blocked from token-list look-alikes. `scripts/check-stock-routes.ts` now needs a real $25 quote keeping ≥90% of value, not just "LI.FI knows the token".
- **Market status:** NYSE full-day holidays (2026–2027) show “US market closed (holiday)” instead of “open”.
- Too-thin stock error now points to the other issuer's version.
- Fixed a v3.56 lint error (unused import) and a brittle v3.55 test.
- Rollback target: v3.56 (`dpl_A4VY2pQ45Ce1eBBaBuHubQk9segU`, commit `dab2de3`).

# v3.56 — Withdraw earned or all, and text that fits

**Asked:** can Earn withdraw just the earned yield, or the whole position? And can we make sure wording/text actually fits (the crew edit panel was clipped)? Then a quick polish pass.

Withdraw now has **Earned** and **All** chips. Earned fills the exact earned amount and is explained (not silently disabled) when yield is unknown, zero, or already in the Aave balance. All exits the full position: ERC-4626 `redeem`s every share, Aave uses `type(uint256).max`, so you don’t leave dust behind even when the display is rounded. The amount field shows a short number (up to 4 decimal places); the exact value is what gets reviewed. The review dialog says whether it’s earned, all, or a typed amount. You still confirm in your wallet — nothing is sent automatically.

The crew edit panel (and the contact add form) now stack and shrink in the narrow desktop column, so “Save changes” and token labels aren’t cut off. Buttons use slightly tighter letter-spacing so uppercase labels fit. A few other tight grids (Solana send rows) wrap on small widths.

- tests/v356-earn-withdraw-fit.test.ts
- Rollback target: v3.55 (`dpl_8oGCWArG827mGPoXyEW4deUpUKpC`, commit `705c29a`).

# v3.55 — Earn amount field stays typeable after a deposit

**Asked:** after locking up in one of the Earn vaults, the amount field couldn’t be tapped or typed for another deposit.

The Deposit button was hard-disabled whenever the wallet read was zero. After a deposit that read is often stale or still loading (and switching to another vault starts a new read), so the form disappeared and couldn’t be opened — and because the button was natively disabled, it also didn’t show the usual “why” toast. The amount field now stays on screen after a deposit, after switching vaults, and after closing the share sheet; it is never disabled. Deposit/Withdraw are toggles, Max still fills the current wallet or vault balance, and a zero/unknown balance is a hint rather than a lock. You still review and confirm in your wallet; nothing is sent automatically.

- tests/v355-earn-amount.test.ts
- Rollback target: v3.54 (`dpl_GLBHq14ktqUwBmhxPYcQGpFufXgd`, commit `2b41e4b`).

# v3.54 — Official ETH, Base, and Optimism marks

**Asked:** three badges on the v3.53 card were still wrong or hard to read — the Ethereum diamond was too faint, Base looked like the Coinbase "C", and Optimism was an old red/white mark instead of the official OP token.

Ethereum now uses the official grey-purple diamond from ethereum.org on a lighter chip so the facets stay readable at 32px. Base uses The Square (Base Blue) from the official base.org / base/brand-kit. Optimism uses the official red circle with white "OP" from the Optimism brand kit. The other 13 badges are unchanged. Same official marks are used for in-app `/chains/icons`. Static art bumped to `-v7`; OG / invite URLs use `?v=354`. Test share URL: https://full-send.tech/?v=354

- tests/v354-chain-marks.test.ts
- Rollback target: v3.53 (`dpl_RSPqsBYVk1WALj5nMu9uh34G569G`, commit `c6079b9`).

# v3.53 — Official, readable chain logos on share cards

**Asked:** the 16 chain logos on the card were tiny and several looked cropped, squashed, or off-brand.

Each badge is now the official mark, fully visible, correct aspect ratio, centered with padding inside a uniform rounded-square chip with a dark fill and a metallic ring (pre-composited at 256×256 so the OG renderer never has to crop). The catalog rail is two neat rows of 8 at 32px on the 1200×630 card (34px on 1200×800), clear of the bottom-left ~460×120 X label zone and raised so it no longer collides with the orb. The in-app chain icons use the same official assets (`/chains/icons/{key}.png`) with `object-fit: contain` / SVG `meet` instead of cover/slice. Static art bumped to `-v6`; OG / invite URLs use `?v=353`. Test share URL: https://full-send.tech/?v=353

- tests/v353-chain-logos.test.ts
- Rollback target: v3.52 (`dpl_8gyidScmreNHB3hexcoqm2DQhmTf`, commit `6fc9563`).

# v3.52 — Accurate chain badges on share cards

**Asked:** the share card only showed Base, ETH, and Arbitrum at the bottom right, while the CHAINS readout said 16.

Catalog cards (home OG, invite / pitch, the static hero and Farcaster embed art) now take their badge list from `CHAIN_KEYS` — the same registry the app uses — so the badges and the CHAINS number always agree. Up to five chains stay as labeled chips; the full set is a compact row of logos (all 16 fit in the bottom-right, and the bottom-left ~460×120 stays clear for X's label). Send / swap / plan / receipt / Earn cards still show only the chains that share actually used. Art bumped to `app-hero-v5.png` / `app-farcaster-image-v5.png`, and OG / invite image URLs use `?v=352` so X and the CDN pick up the new card. Test share URL: https://full-send.tech/?v=352

- tests/v352-chain-badges.test.ts
- Rollback target: v3.51 (`dpl_B4uyNW6f49VZVRRMw4L6cWe2RVCP`, commit `0151fe3`).

# v3.51 — Drop "yield isn't guaranteed" from share captions

**Asked:** get rid of all the "yield isn't guaranteed" in parentheses (and the same phrase in other share/post copy).

The three header-pitch captions, the Earn deposit share lines, and the Earn share card no longer mention that yield isn't guaranteed. Sentences are cleaned up so they still read naturally and still fit an X post plus the link. The Earn panel risk notes and the terms page are unchanged.

- tests/v350-pitch-share.test.ts, tests/v349-share-sheet.test.ts
- Rollback target: v3.50 (`dpl_7apE1VgMTwdJLzaEDntPyzYMwpUX`, commit `4e5cb6e`).

# v3.50 — On-demand share button with a pithy app pitch

**Asked:** a small always-available button for an on-demand X share or copy, with a concise explainer of what Full Send can do attached to the post or copy.

A compact share icon now sits in the header (next to sound), on every screen, signed-in or not. It opens the v3.49 share sheet on a new **pitch** preset. The post is a short, honest rundown of the real features — batch pay many wallets in one review with as few signatures as the wallet allows, swap or bridge, scheduled payments, Earn on Base via Morpho or Aave (yield isn't guaranteed), contacts, and sleek receipts. Three captions rotate via “Try another line,” and each fits an X post plus the link (X counts a URL as 23 characters).

The link is the signed-in wallet's referral URL (`/?ref=CODE`, invite card) when they have a code, otherwise `https://full-send.tech`. Options are the same sheet: Post on X, native Share when the browser supports it, Copy link, and Copy post text (for this preset, the pitch plus the link). Cast still appears only in hosts that already support it.

- tests/v350-pitch-share.test.ts
- Rollback target: v3.49 (`dpl_BchkzAdXZxR7uu2qH1aDTZH8MfZM`, commit `1a13026`).

# v3.49 — Share sheet for X, copy, native share, and referrals

**Asked:** add a share function for X posts, copy share, and referrals.

One share sheet (space / metallic-blue, bottom sheet on mobile) is now reused everywhere a share makes sense: after a completed send, swap, trade or bridge; on a scheduled plan; after an Earn deposit; from Invite friends; on a history receipt; and on a payment / split request link.

Options, in that order:

- **Post on X** — opens `x.com/intent/post` with the post text and the share URL so X can unfurl the techy card.
- **Share** — the device's native share sheet (`navigator.share`), shown only when the browser supports it.
- **Copy link** and **Copy post text** — separate actions (the old single Copy put both on the clipboard together).
- **Cast** — only inside a Farcaster / Base-app host that already supports `composeCast`. It is no longer the first button, and the web fallback no longer sends people to farcaster.xyz.

Every shared URL automatically gets the signed-in wallet's referral code (`?ref=CODE`) when one exists, so shares feed v3.46 attribution. The code and any points stay off the screen. Invite links still use `/?ref=CODE` (invite card). Send / swap / Earn shares use `/launch?...&ref=CODE` (launch card). `/launch` now keeps the ref on the home CTA and records the click the same way `/` does, so the hop from an X card does not drop attribution.

Copy stays honest: invite lines say "as few signatures as your wallet allows," never a guaranteed single signature. Earn posts mention the asset and that yield isn't guaranteed. Existing send/swap/plan templates still say "one signature" only when `sg === 1`.

Also: the stale v3.45 manifest test now expects the v3.47 `-v4` hero / Farcaster art.

- tests/v349-share-sheet.test.ts
- Rollback target: v3.48 (`dpl_6StanBLDNDXdz7werVzDjzYrXGrn`, commit `8e6d545`).

# v3.48 — More Earn options: Morpho vaults + Aave v3 USDC

**Asked:** add more yield options like Morpho (and others), without taking the existing Privy Earn vault away.

Earn is now a small picker of curated, verified options on Base. The original Privy Earn vault (Steakhouse Prime USDC) is still first and still pinned server-side. New options:

- **Morpho / Gauntlet USDC Prime** `0xeE8F4eC5672F09119b96Ab6fB59C27E1b7e44b61` — listed Morpho vault, `asset()` = USDC, creation block 15327791 (Morpho API + on-chain name/asset).
- **Morpho / Steakhouse USDC** `0xbeeF010f9cb27031ad51e3333f9aF9C6B1228183` — listed, USDC, creation block 15183452.
- **Morpho / Moonwell Flagship USDC** `0xc1256Ae5FF1cf2719D4937adb3bbCCab2E00A2Ca` — listed, USDC, creation block 15620450.
- **Morpho / Moonwell Flagship ETH** `0xa0E430870c4604CcfC7B38Ca7845B1FF653D0ff1` — listed WETH vault, creation block 15620508. Deposits and withdrawals are WETH, not ETH.
- **Aave v3 USDC** — Pool `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5`, aToken `0x4e65fE4DbA92790696d040ac24Aa414708F5c0AB` (official aave-address-book + on-chain `UNDERLYING_ASSET_ADDRESS()` / `POOL()` / `getReserveData`). Supply and withdraw go through the Pool; the position is aUSDC, which grows in place, so “Earned” is shown as “In balance” rather than a separate figure.

Live APY and TVL come from Morpho’s public GraphQL API (`blue-api.morpho.org`, fallback `api.morpho.org`) and, for Aave, from the on-chain Protocol Data Provider (`liquidityRate` → compounded APY, `totalAToken` → TVL). The server route `/api/earn/options` caches for two minutes and falls back to a dash when an upstream is down. `/api/earn/history` now accepts an allowlisted `vault` (ERC-4626 only); the default is still the pinned Privy vault.

Deposit and withdraw go through the existing review dialog, then `executeBatches` / `chooseRoute` from v3.47: approve + deposit is one signature when the wallet is a smart account or advertises atomic batching, and the copy says so honestly when it will take two prompts. Nothing is signed or sent automatically. Direct Morpho and Aave deposits have no Full Send performance fee; the Privy Earn fee disclosure stays on that option only. Terms updated to match.

- tests/v348-yield-options.test.ts
- docs/yield-options-v348.md
- Rollback target: v3.47 (`dpl_EsquE4smmfsrnKCgK6bpbJu2sJyf`, commit `e849b81`).

# v3.47 — One signature where the wallet can do it, honest copy everywhere

**Reported:** a 3-recipient batch on Base from the Coinbase / Base app wallet asked for 3 signatures while the app and cards said "One review. One signature."

**Root cause.** The batching path only used `wallet_sendCalls` when `wallet_getCapabilities` explicitly said "atomic". Anything else — an empty `{}` answer, a different spelling (`atomic.supported`, legacy `atomicBatch`), an answer for all chains instead of the asked one, a thrown error, or no answer at all — was treated as "can't batch" and silently fell back to one wallet prompt per recipient. That is exactly what the Coinbase wallet (its SDK answers `{}` until it has cached capabilities) and the Base app mini-app host (Farcaster wallet protocol, which documents `wallet_sendCalls` but runs calls in order, never "atomic") do. Both ended up on the per-recipient path. The cards also claimed a signature count nobody had measured.

- **Capability detection** (`wallet-caps.ts`): reads every shape, picks the asked chain out of an all-chains answer, asks again without a chain filter, and recognises the wallet family (Farcaster / Base app host, Coinbase Wallet / Base Account / Coinbase browser provider). A Coinbase wallet that stays silent is asked for atomic batching (`atomicRequired`, so a wallet that can't comply refuses before anything is sent); the Farcaster / Base app host gets one confirmation (calls in order). A wallet that answers is believed.
- **Routing** (`executor.ts`, `chooseRoute`): smart account → 1 signature; atomic wallet → 1 signature, all-or-nothing; wallet with `wallet_sendCalls` but no atomic promise and independent payments → 1 confirmation, calls in order; plain EOA with 2+ native-ETH payments → 1 transaction through the canonical Multicall3 (`aggregate3Value`; recipients must be plain accounts, exact call simulated first, all-or-nothing); anything else (ERC-20 from a plain EOA, Permit2 legs) → one prompt per call, said plainly. Approve → swap/bridge is only ever batched when the wallet promises atomicity. If a wallet refuses `atomicRequired` for independent payments the executor retries once as an in-order batch (nothing was sent) before falling back; the reason is logged. Nothing is ever auto-signed, a rejected prompt never re-prompts, and a submitted-but-unconfirmed bundle is never resent.
- **Honest counts:** the review screen shows how each chain will go ("all at once, one signature" / "one confirmation, sent in order" / "one transaction" / "one by one — your wallet can't bundle these"). The run records the prompts it actually used (`confirmations`, also in synced history), and the share card / post text / receipt say "one signature" only when that number is exactly 1; 2+ shows "N confirmations"; unknown (home, old links) makes no claim. New `sg` card param (1–99, not for plans/milestones).
- **Copy:** cards now say "One review. One signature." only when true, otherwise "One review." / "One review. N confirmations." Home / marketing: "One review, as few signatures as your wallet allows"; mini-app "1 review — as few signatures as your wallet allows: 1 per chain on smart wallets"; Coinbase connect row "1 confirmation per chain". Static art re-rendered (`app-hero-v4.png`, `app-farcaster-image-v4.png`; manifest points at `-v4`).
- Tests: tests/v347-signatures.test.ts (capability shapes, families, the reported Coinbase / Base app scenarios, atomic step-down, honest copy and cards).

# v3.46 — Referral attribution + points (server-side, invisible)

Tracks, in the background only (no UI, no new public endpoint), which invite brought a new wallet and what that wallet does in the app.

- **Attribution:** a captured `?ref=CODE` (also from the Farcaster embed launch URL) travels with the first verified sign-in (`/api/auth/link`, `/api/auth/session`). First touch, immutable; only wallets new to the app; invalid/unknown codes, self-referrals and throwaway/test wallets ignored; a referrer over 100 new attributions/24h is `held`. The client drops the code after one successful sign-in.
- **Every successful in-app transaction** by a referred wallet (send, batch send, swap, bridge, sweep, scheduled/Auto-pay payment) is recorded once, deduped by chain + tx hash, after an onchain check (receipt success, mined after attribution, the wallet itself sent it; receiving never counts). Sources: synced history (on `/api/sync` push) and executed Auto-pay runs (read-only reconcile on sync pull; Auto-pay itself is untouched). USD is an estimate from the app's own history value (or exact for stablecoin Auto-pay).
- **Points** (`REFERRAL_RULES` v1, in code): signup 10; each tx 5; first tx +50; volume 1 per $100 capped 20/day; max 10 points-earning txs per wallet per day; dust (<$1) earns 0.
- **Tables** (migration `0012`, server-only, FORCE RLS, no anon/authenticated access, no views): `si_wallet_seen` (backfilled with every existing wallet), `si_referral_attributions`, `si_referral_events`. Supabase security advisors: no findings; performance: only INFO "unused index" on the new empty tables.
- Privacy page discloses referral attribution.
- Leaderboard SQL and details: docs/referrals-v346.md. Tests: tests/v346-referral-attribution.test.ts.

# v3.45 — Share cards redesign (shipped)

New space/HUD card system across home, send (single/batch/multi-chain/Zora), sweep/swap, trade, bridge, scheduled sends (weekly/monthly/daily/once), receipts, requests, milestones and referral invites. Fixes the flat-blue Base disc (`chain-base.png` was a flat square) and the label overlap; the bottom-left ~460×120 px is kept clear for X's own overlay label. See docs/share-cards-v345.md.

- **Referral links (`/?ref=CODE`) now use the invite card** for OG (1200×630, `/api/share/image/invite?ar=og`) and the Farcaster embed (1200×800, `/api/share/image/invite`). Only a well-formed 10-char code switches it; the code is never in an image URL, and the embed's launch URL keeps `?ref=` so attribution survives.
- **Next-run date on scheduled-send shares**: the schedules share sheet has a new opt-in toggle, "Show the next run date (off by default)". It is separate from the amount toggle (the amount opt-in alone never reveals the date), plan-only, and strictly validated (`nx=YYYY-MM-DD`, computed in the plan's own timezone).
- **Static art replaced** with the new brand card: `public/app-hero-v3.png` (1200×630) and `public/app-farcaster-image-v3.png` (1200×800); `src/settings/app-images.json` points at the `-v3` names so X/Farcaster refetch; the old unversioned names carry the same art. `scripts/brand/gen-brand.py` no longer writes them.
- Tests: tests/v345-share-cards.test.ts (nx gating, nextDay tz, invite metadata, static art sizes, render at both sizes, privacy).

New space/HUD card system across home, send (single/batch/multi-chain/Zora), sweep/swap, trade, bridge, scheduled sends (weekly/monthly/daily/once with next-run), receipts, requests, milestones, invite (proposed). Fixes flat-blue Base disc and label overlap. See docs/share-cards-v345.md.

# Full Send v2 — Changes (formerly SEND IT)

Rebuilt on top of the original Neynar Studio mini app (FID 901823). Brand kept: name **SEND IT**, tagline “One tap. Every chain. SEND IT.”, black splash, rocket launch animation, SFX (mute toggle, respects reduced motion), accessibility.

## v3.44 — Fix: send review crash ("This page couldn't load") and the dead-looking "Payments due" card
- **Review crash (any send, not only multi-recipient schedules):** the send review and the History tab both read the same cached query (`["activity", address]`) but expected different shapes (the review wanted a list, History stores `{items, sources}`). Once onchain activity had loaded, opening Review threw `TypeError: object is not iterable` and, with no error boundary, the host showed its blank "This page couldn't load". Fixed at the source (the review now selects just the list via `selectActivityItems`), the safety check tolerates any shape, and a new `src/app/error.tsx` shows "Something went wrong · Try again · Back to home" instead of the blank page.
- **"Payments due" card:** tapping *Open Plans* did switch to Plans, but on a phone the Plans panel is far below the card so nothing visibly happened. Now the whole card is tappable, it scrolls Plans into view, the tap target is 44px and the card sits above the decorative planet; the copy no longer mentions a "dismiss" button that never existed.
- tests/v344-due-plans.test.ts (6). Reproduced and verified with a headless mobile browser, throwaway wallet, 1- and 2-recipient due schedules (never signs). Auto-pay stays OFF.

## v3.43 — Contacts: Farcaster import removed; Crews gets Edit
- **Removed "Import from Farcaster follows"** from Contacts: the UI, `/api/fc/following`, `farcaster-following.ts` and their tests. Contacts you already saved — including ones imported earlier (source `farcaster`, `#farcaster` tag, fid) — are untouched and keep syncing. Tags, defaults, recent recipients and Send again are unchanged.
- **Crews (verified end to end in a browser with a throwaway wallet, two sessions, 390px mobile):**
  - New: **Edit crew** (rename, change coin, add/remove members by amount, amounts prefilled; Cancel discards). One form is used for create and edit with a live "N in crew" count.
  - New: **Delete asks first** ("your contacts stay"). Delete button is now a proper 32px tap target.
  - New: clearer empty states (no contacts → "Save a contact first"; contacts but no crews → "Tap New crew"). A crew whose contact was deleted shows an amber "N removed from contacts — Edit to fix", and Edit drops them on save.
  - "last used" (was "last"): Repeat only prefills a draft.
  - Verified working: create (name/amount validation), Repeat (prefills saved amounts, nothing signs), Select → "Send to N", sync of create/rename/delete between two sessions, no horizontal overflow with long names and 28 contacts.
- tests/v343-contacts-crews.test.ts (5); browser e2e: scripts/e2e/e2e-crews.mjs. Auto-pay stays OFF; no spender changes.

## v3.42 — Auto-pay (built, tested, **OFF in production**)
- **Auto-pay approval screen:** token, cap per period, every recipient + amount, schedule, end date and how to revoke — shown before anything is signed. **Auto-pay badge**, last-failure notice, **Revoke Auto-pay** (onchain `revoke`), Pause as the instant off switch, and an **execution history** (new `/api/schedules/runs`, table `si_autopay_runs`, FORCE RLS, server-only; applied + advisors clean). The Scheduled tab folds server results (runs, status, next run) back into this device.
- **Recipient bound into the signature:** `extraData` = the one recipient. The executor refuses unless the stored recipient equals what the user signed; amounts may be lowered but never exceed the signed allowance.
- **Executor hardened** (`executeSpend`): checks revoked/approved/owner/cap state onchain *before* sending (no gas burned on doomed txs), approves on `isApproved` (not `runs===0`), refuses an unfunded spender, handles *forward-after-spend* failures by retrying only the forward, and marks plans **revoked** when the wallet revokes.
- **Test mode, can't leak into production:** `SCHEDULE_EXECUTOR_CHAIN_IDS` (default `8453`); Base Sepolia (`84532`) works only when explicitly listed, RPC via `RPC_BASE_SEPOLIA`.
- **Notifications** on executed / failed / revoked (web push + Farcaster, honours the "payment due" preference; generic text, no amounts or addresses).
- **v3.41 fix:** the hourly `/api/cron/alerts` Vercel cron never registers on preview-promoted deploys (and Hobby only allows daily), so alerts were not running. It is now also triggered hourly by Supabase pg_cron (`fullsend-alerts`, same secrets as the schedules job); the Vercel entry is daily as a fallback.
- Tests: `tests/v342-autopay.test.ts` (21) + `tests/autopay-fork*.test.ts` (12, Base Sepolia fork, skipped unless `AUTOPAY_FORK_RPC` is set). See **docs/autopay-v342.md** (limits, go-live steps, gas). `drizzle/0011_si_autopay_runs.sql`.
- Production: `SCHEDULE_EXECUTOR_ENABLED` unset, no spender key, `autopay:false`.

## v3.41 — alerts + shareable receipts
- **Alerts (opt-in).** New `si_alert_prefs` table (FORCE RLS; server-only). Account sheet toggles: notify on received funds (USDC/ETH family above a floor, dust ignored), notify when a scheduled payment is due, quiet hours in your timezone, optional Farcaster FID for mini-app notifications (uses existing `si_fc_notify` tokens). Cron `/api/cron/alerts` (hourly) scans opted-in wallets via the same public activity sources as History — never spends, never signs. Due-plan Farcaster pings ride the existing schedules cron.
- **Receipts.** Signed shareable `/receipt/<token>` page (HMAC via LINK_SECRET, 90-day expiry, minted only for a history row you own). OG image via `/api/share/image/receipt`. Contact names appear in *your* history and on a receipt only if you opt in at mint time; the public page otherwise says "recipient". `/receipt/` is disallowed for search engines (preview bots still allowed, same as v3.39). CSV export per calendar year (this year / last year buttons).
- Nothing auto-signs or auto-sends. Auto-pay remains OFF.
- tests/v341-alerts-receipts.test.ts (10). drizzle/0010_si_alert_prefs.sql.

## v3.40 — safer sends and smarter contacts
- **Recipient safety (warnings only, never blocking).** The review step now checks the recipient against your contacts, your synced history **and the public onchain activity feed** (everything this wallet has sent on Base tokens plus other chains the feed covers). New: "First time sending to this address", **look-alike** (same first/last characters as a known contact / past recipient / earlier onchain recipient but a different address, names the contact it imitates) and **address poisoning** (a look-alike that also recently sent you a zero/dust transfer — the textbook trick), plus a softer note when an unknown address just sent you dust. Each warning has a **Dismiss** button (this send only). **Behaviour change:** the old hard "I checked the address" checkbox for look-alikes is gone — warnings are loud (red) but never gate Confirm.
- **Plain-English "what will happen"** line for send, batch, cross-chain send, swap and bridge (who gets what, which chain(s), how many wallet approvals, "transfers can't be undone" / "lands in your own wallet"). Pure function `what-happens.ts`.
- **Contacts:** tags (#family, #rent) with filter chips and "Select all #tag"; a **default coin and amount per contact** (Quick send then opens the composer with those lines drafted — only when every selected contact has a default for a coin you hold; otherwise it opens with just the people, as before); **Recent recipients** (last people you paid, one tap to send or save); **Send again** on history rows (same coin/amount/person, bridged or no-longer-held coins skipped and counted); **Import from Farcaster follows** (type a username or FID → pick people → added with their verified wallet, tagged #farcaster). The import uses Farcaster's public client API: no key, no cost, rate limited (`/api/fc/following`). Basenames (`name.base`) already resolved when adding a contact. Everything syncs through `si_wallet_data` (schema extended so the new fields are not dropped).
- Nothing here signs or sends: every quick send / send again is a draft that goes through Review as usual.
- tests/v340-safety-contacts.test.ts (18).

## v3.39 — X cards show, a real app icon, quick send to contacts, polish
- **X / social cards (root cause: robots.txt).** `/robots.txt` told *every* crawler `Disallow: /launch`, `/r/` and `/api/`. Twitterbot (and Facebook, LinkedIn, Slack, Discord, Telegram, WhatsApp) obey robots.txt, so X never fetched the share page **or** its og:image (`/api/share/image/…` is under `/api/`) and showed a bare link. The meta tags, image (1200x630 PNG, ~200 KB, `image/png`, CDN-cached), redirects (www → apex 308 only) and headers were already fine. Fix: preview crawlers get their own robots group with nothing disallowed; search engines still skip those paths (the pages are also `noindex`). Share pages also gained `og:type`, `og:site_name`, image alt/type. Details + curl proof: docs/share-cards-v339.md. X caches a "no card" result per URL, so test with a link that has a fresh query string.
- **New app icon** (code-generated: scripts/brand/gen-icons.py → SVG rasterised with headless Chrome): a polished black orb with a metallic-blue orbit ring and a bright spark on a deep-space plate. No Zora colours. Root cause of the generic purple-grid placeholder: `src/app/favicon.ico` was the stock purple-grid PNG renamed to .ico. Replaced by a real multi-size ICO (16/32/48) plus `icon.svg`, `icons/favicon-16/32.png`, `apple-touch-icon.png` (180, opaque), PWA icons 192/512 (+ maskable 192/512 with a safe zone), `app-icon` 1024 (no alpha, Farcaster/Base `iconUrl`), `app-logo` 1024 (Coinbase Wallet + WalletConnect), `app-splash` 200. Farcaster/Coinbase/wallet URLs use new `-v2` file names so their icon caches refresh; `<link>` tags and manifest icons carry `?v=339`; the service worker cache was bumped. Privy modal logo is now an absolute URL on the canonical host.
- **Quick send to contacts.** Tap a contact (or its checkbox) to select it; a pinned bar shows "Send to N" and opens the Send composer with those people already added (same-address contacts collapse to one chip, max 50). Each row also has its own Send button; "Select all" in the header; crews get a "Select" button that ticks their members so you can send with your own amounts. The composer's coin step now offers tap-to-add chips of your biggest holdings so a quick send never has to go back to the wallet. Nothing is signed or sent; you still review and confirm.
- **Polish.** Added the missing page `<h1>` (only axe finding on every screen); the Send/Swap progress steps now wrap instead of clipping "Confirm in wallet" on narrow phones; the Contacts rows have 40 px tap targets and two-line name/address layout.
- tests/v339-share-icons-contacts.test.ts (13): robots groups, share metadata, icon sizes/alpha/ICO validity/manifest files, recipient mapping (+ dedupe, cap).

## v3.38 — sync is automatic: no card, no button, no extra step
The "Turn on sync" card is gone. History, scheduled sends, contacts and crews save to your account and appear on every device and connection by themselves. Details: **docs/sync-v338.md**.
- **Signed in with Privy (email, Google, X, passkey, a linked wallet …):** the Privy access token you already have is sent to the new `POST /api/auth/link`; the server verifies it against Privy's JWKS (ES256, issuer `privy.io`, audience = our app id, `did:privy:` subject), asks Privy which wallets belong to that user (`PRIVY_APP_SECRET`, cached 5 min), and — only if the active wallet is one of them — issues the same 14-day wallet session as before. **No signature.** Embedded, linked external and smart wallets of one Privy user all work, on any device or domain.
- **Inside Farcaster / Base App (no Privy there):** Farcaster Quick Auth. The server verifies the token (audience = the host it was sent to) and the wallet must be verified on that FID. **No signature.**
- **Everything else** (an external wallet in the Coinbase browser / a normal browser with no Privy or Farcaster identity, a wallet that isn't linked to your login): one wallet signature, requested automatically **once per wallet per device**. If declined, the History and Plans panels show a single line of text "Not synced on this device yet. Sync this wallet" — no card. After the 14-day session lapses it renews itself the same way.
- Starts on login and on wallet switch; silently uploads anything that only exists on this device; one silent re-link if the server answers 401; waits for Privy / the host to finish loading (gives up after 15 s). Logged-out, demo and watch modes never start it and nothing breaks.
- Server guarantees unchanged: `/api/sync` and RLS take the owner only from the verified session; the new route can only ever mint a session for a wallet the proof says the user owns.
- Data is still keyed by wallet: any wallet linked to your Privy user opens its own data on any device (it does not merge different wallets' data).
- Push toggle no longer says "sync a schedule first"; it signs in the same way.
- tests/v338-link-auth.test.ts (10): real ES256 JWT checks (expired / wrong audience / wrong issuer / wrong key / tampered / non-Privy subject), wallet extraction, route tests incl. negatives (other user's wallet 403, forged 401, cross-user sync isolation, Quick Auth audience bound to host). scripts/e2e updated (no banner; one automatic signature; inline hint; renewal; link-route negatives).
- New dependency: `jose`.

## v3.37 — a token you pick from search now stays picked
**Bug:** in Swap → Crypto, tapping a search result (e.g. an unverified token like bushidotoadz7) cleared the search box and closed the list, and since a searched token isn't one of the popular chips, nothing in the picker showed it as chosen. It looked like the pick had vanished (the only trace was a small "You get" line further down).
- **Selected-token chip.** The pick now shows as a highlighted chip above the search bar: logo, symbol, name, short contract address, chain and "Selected", with a ✕ to clear it (back to USDC). The result list collapses and the phone keyboard closes so you see the chip.
- **Warnings stay, nothing blocks.** Unverified, low-liquidity, look-alike or no-price tokens keep an amber note under the chip. You can still pick and quote them.
- **Same from Trade.** Opening a searched token from the Trade tab lands in Swap with the same chip and warning.
- Checked the other pickers by tap on a phone-sized screen: "Search every chain", stock tokens (selection and notices persist) and Trade search.
- tests/v337-picker.test.ts, scripts/e2e/e2e-picker.mjs (touch events, mobile viewport; the quote request is checked to be for the picked token)

## v3.36 — scheduled sends verified end to end, and made honest about what's switched on
Verified live (real Supabase, real pg_cron, throwaway wallets, a browser with an injected test wallet; nothing was ever signed or sent except the sign-in message). Report: **docs/verify-v336.md**.
- **Scheduled sends:** create one-time and weekly (Fri 9:00 America/New_York), pause, resume, skip (+7 days), edit, cancel, and "another wallet can't see or touch yours" all pass against the live API. The Supabase cron (every 5 min) flagged a due one-time send 31 s after its time, and marking it done after a confirmed payment finished it with no further reminders.
- **No empty promises:** this deployment has no auto-pay executor (`/api/health` now reports `autopay:false`), so the Auto-pay option is disabled with a plain "not available yet" (it used to be selectable and fail at the end). Phone alerts (web push) are configured on the server; the Remind-me text now says reminders also show on the home card and as a Plans badge, and the "Alert me" button only appears where alerts can work.
- **Partly failed batch:** a due multi-recipient plan where one transfer fails now advances only the legs that landed. Before, nothing advanced, so the paid legs would be asked for again.
- **Reminders made before sign-in reach the server:** the sync now registers them once, so the server's cron can send the phone alert for them (before, only reminders created while already signed in could).
- Tests: NY time (EST/EDT both directions), rollover after a late payment, run counts, skip/edit, prefill, done-after-tx, partial batches. Browser e2e: two devices on two domains, sign-in banner, history/schedule/pause sync, due card, Review & pay prefill, session expiry and renewal.
- tests/v336-lifecycle.test.ts, scripts/e2e/

## v3.35 — history, scheduled sends, contacts and crews live in your account, not on the device
**Why v3.33's move didn't reach you:** it needed you to open the *old* address, tap "Move", sign, then open the new address and tap "Import" — and the Farcaster app now opens full-send.tech, so the old address (where your data was saved) was never shown. Nothing had been uploaded (the bridge table has had 0 rows) and nothing had been deleted.
- **Supabase is the source of truth.** New table `si_wallet_data` (RLS forced, one row per wallet + kind + id, tombstones for deletes). History, scheduled sends/reminders, contacts and crews sync through `/api/sync`; this device only keeps a cache. The server takes the wallet only from your signed session, never from the request.
- **One signature, then it just works.** Sign in once with your wallet (not a transaction, no gas): a 14-day session is kept on the device, and on every visit — any domain, browser, phone, or Farcaster/Coinbase Wallet webview — it pulls what your account has and backs up what the device has that the account doesn't. Opening full-send.vercel.app once on the old device or app and tapping **Turn on sync** uploads everything that was stranded there.
- **Edits, cancels and deletes follow you.** Last write wins, deletes propagate to every device, and an edit made while a sync is running is never overwritten.
- **Due and missed sends can't hide.** A due scheduled send now shows on the home screen, not only in Plans. A one-time send whose time passed without being sent shows as **Missed** with Review & pay now / Dismiss. Nothing is ever sent automatically.
- **Onchain activity** under History: ERC-20 transfers in and out of your wallet read straight from the chain (Base via free RPC logs for common tokens; other chains via Routescan), minus the transactions already in your history.
- **Security:** the "is something waiting?" lookup on `/api/handoff` now needs your session (the last audit's minor leak is closed); the v3.33 importer stays as a fallback. RLS policy `fullsend_app_owner` only exposes rows where `owner = app.wallet`, which the server sets per transaction; anon/authenticated have no privileges; no security-definer functions or views. Negative tests: another wallet can't read, overwrite, delete or plant records.
- Not synced on purpose: the Earn receipt ledger (Earned is now computed from the chain), preferences, and session tokens.
- tests/v335-sync.test.ts

## v3.34 — security and functional audit
- The full report, with each finding's severity, is in **docs/audit-v334.md**. It found 0 Critical issues. The 2 High findings (Earned, stranded device data) were fixed in v3.33.
- **Crypto swaps now have a price-impact hold.** When price impact plus fees would take more than 5% of what you put in, you get an "I understand — continue" screen before review. Stock-token swaps already had this.
- **More reliable Earned.** Every public RPC call in the Earn log scan is retried up to 3 times with backoff before the next RPC is tried. A single dropped request no longer makes the API return 503.
- **Clearer wallet sign-in text.** It now says the signature is for managing scheduled sends and moving your saved data. The client and server texts match, and it's still not a transaction.
- Checked and OK: every API route's auth, same-origin and rate limits; RLS on all 5 Supabase tables (0 advisor lints); cron and webhook auth; no secrets in client bundles; headers; transaction-building safety; a demo sweep of every page and flow on both hosts with no console or network errors.
- Not fixed: transitive dependency advisories that have no safe override yet (see the report), the `'unsafe-inline'` CSP that Next.js needs, and web-push subscriptions, which you need to turn on again on full-send.tech.
- tests/v334-audit.test.ts

## v3.33 — history, scheduled sends and Earned are back after the domain move
- **Root cause, history and scheduled sends.** Both are stored on the device, in the browser's localStorage (`sendit:history:v2` and `sendit:schedules`). Browsers keep localStorage separately for each site address. When Full Send moved to full-send.tech (v3.29/v3.30), and Farcaster started opening it there, the new address started with empty storage. Nothing was deleted: the data is still on full-send.vercel.app in the same browser or app.
  - Supabase `si_schedules` has 0 rows, so the 11/11 send is a device reminder, not a server auto-pay. Reminders never execute by themselves.
  - The pg_cron job is healthy: every 5 minutes, all HTTP 200.
- **Root cause, Earned "—".** Base Blockscout's API now answers both our server and browsers with a Cloudflare challenge (HTTP 403 HTML). `/api/earn/history` therefore returned 503, and the browser fallback failed the same way.
  - On full-send.vercel.app, the receipt ledger saved on that device covered the gap. full-send.tech has no ledger, so Earned showed "—".
- **Fix, Earned.** Deposit and Withdraw history now comes straight from free, keyless public Base RPCs (`scanEarnFlows` in lib/earn.ts):
  - It uses chunked `eth_getLogs` filtered to the wallet: publicnode at 50k blocks per call, with drpc at 10k as a fallback.
  - The server caches results incrementally for each wallet, and the browser runs the same scan if the API is down. Blockscout is kept only as a last resort.
  - Checked against a real position (0.75 + 0.25 USDC in, all out, 1.001142 back in): Earned = +0.000119 USDC.
- **Fix, history, scheduled sends, contacts, crews and the Earn ledger.** There is now a one-time, wallet-bound move from full-send.vercel.app to full-send.tech:
  - Opening the old address with your wallet connected shows a "Full Send has moved" card. Its button uploads an allowlisted copy of that data under your wallet's sign-in signature (no transaction, no gas) and opens full-send.tech.
  - full-send.tech offers "Import" (one more signature), merges the data in (existing entries win, nothing is overwritten) and deletes the server copy. Copies also expire after 14 days.
  - Upload, download and delete all require a session for the same wallet, so nobody can plant data in another person's app or read it. Session tokens and other secrets are never included.
  - The copy is stored in a new table, `si_handoff`, created by `drizzle/0008_si_handoff.sql`. RLS is on, the table is server-role only, and the migration is applied.
  - The Supabase row is the only cross-site channel: no iframe, popup or postMessage bridge. Those would hit browsers' storage partitioning and COOP anyway.
- tests/v333-handoff-earn.test.ts

## v3.32 — cleaner Zora orb
- **Removed the tiny dot on the Zora orb.** It wasn't the orb "eye": it was a 2.6px lavender (#c9a2ff) badge drawn at the top-right of the *Zora coins* blip, to tell Zora coins apart from the Zora chain. The legend and readout labels already show which is which, so the badge is gone.
- **New sheen on Zora blips** (both the Zora chain and Zora coins), via a new `ZoraSheen` component in hud.tsx:
  - a soft, wide glossy highlight sitting where the Zora logo's own highlight is;
  - a gentle edge shade for depth;
  - a slow opacity "breathe" that is switched off under reduced motion.
- The black orbs and the radar core's living eye are unchanged.
- **Mini Zora orb replaces the flat purple dot.** The radar legend (ZORA and ZORA COINS), the chain chips, `ChainBadge` and the token chain badge now use a small Zora gradient orb (`.si-zora-orb`, built from the logo's colours) instead of a flat purple dot.
- **Flat Zora colour is now the logo blue** (`ZORA_BLUE` = `#4178F1`, sampled from `public/chains/zora.png`), replacing the old purple `#A855F7`. It's used for allocation bar segments, blip halos, telemetry and the Zora creator/content coin tag.
- tests/v332-zora-orb.test.ts

## v3.31 — complete Farcaster manifest
- **Every manifest field is filled in** and passes the official `domainManifestSchema` from `@farcaster/miniapp-core` 0.5.1, on full-send.tech and full-send.vercel.app. Both signatures are unchanged, and each host lists only its own URLs.
- **New fields:**
  - `imageUrl`: the 3:2 `/app-farcaster-image.png`.
  - `buttonTitle`: "Open Full Send".
  - `webhookUrl`: `/api/farcaster/webhook`.
  - `screenshotUrls`: 3 portrait 1284x2778 shots (radar home, Trade, batch Send review) taken in demo mode.
  - `castShareUrl`: `/share`.
  - `noindex`: false.
- **Copy rewritten** to cover 16 chains, batch send and swap, bridging, Earn and scheduling. It stays within the spec limits and avoids the characters the spec forbids.
  - The tagline is no longer cut off. Before, it was truncated to "One tap. Every chain. Full Sen".
  - The `ogTitle` has its own text now instead of repeating the name.
- **Tags:** multichain, swap, bridge, payments, wallet (replacing defi and crypto).
- **Category:** `primaryCategory` is now **finance** (was utility). Reverting it is a one-line change in `src/settings/app-settings.json`.
- **Chains:** `requiredChains` is now Ethereum and Base. Zora and Optimism were dropped because listing them hid the app on hosts without those chains. Other chains still work inside the app.
- **Capabilities:** `requiredCapabilities` is left unset on purpose. The app falls back to Privy when the host wallet isn't there.
- **Icon:** the new `/app-icon.png` is a 1024x1024 RGB PNG with no alpha, as the spec requires. The rounded corners of the old `app-logo.png` were transparent; they're now filled with the background art. `app-logo.png` is kept for the PWA and WalletConnect.
- **Webhook** (`src/lib/server/fc-webhook.ts`):
  - Each event's JSON Farcaster Signature is verified with Ed25519 (node:crypto).
  - The signing key must be an active app key for that FID in the Optimism KeyRegistry. This is a free public RPC read, with no paid verifier.
  - Responses: bad or tampered events get 400, keys that aren't registered get 401, and an RPC failure gets 503.
  - Notification tokens are upserted or deleted in the new `si_fc_notify` table. It's created by migration `drizzle/0007_si_fc_notify.sql`, has RLS on and is readable only by the server role. The migration is applied to Supabase.
- **Share extension:** `/share?castHash=&castFid=&viewerFid=` redirects to `/?tip=<fid>&cast=<hash>`.
  - The app looks up the cast author's primary verified wallet and opens Send prefilled with USDC on Base, or the best asset you hold.
  - The amount is left empty, and nothing is ever sent automatically.
- tests/v331-manifest.test.ts covers the official schema on both hosts, image sizes and alpha, webhook signature, tamper and store behaviour, and share parsing.

## v3.30 — full-send.tech is a signed Farcaster mini app
- Added the accountAssociation for **full-send.tech** (`src/config/account-association.full-send.tech.json`). I verified it before adding it:
  - The header is `{fid: 901823, type: "custody", key: 0xA7a5…f777}` and the payload is `{domain: "full-send.tech"}`.
  - The EIP-191 signature over `header.payload` recovers to 0xA7a5…f777, which is the current onchain `custodyOf(901823)` in the Optimism IdRegistry.
- https://full-send.tech/.well-known/farcaster.json now serves that signature. full-send.vercel.app keeps its own manifest and signature, unchanged.
- Farcaster cast cards, `fc:miniapp` launch actions and embed images now use full-send.tech, through the automatic `NEXT_PUBLIC_MINIAPP_HOST` switch from v3.29.
- Tests added to tests/v329-domain.test.ts check the decoded fields and signature recovery.

## v3.29 — full-send.tech
- **Canonical home is now `https://full-send.tech`.** Hosts are defined in one place, `src/config/domains.ts`: canonical, www and the legacy `full-send.vercel.app`. `NEXT_PUBLIC_BASE_URL` still overrides the canonical host, and Vercel's auto `*.vercel.app` production URL is no longer used as a fallback. Share links, referral and payment-request URLs, OG/Twitter images, `metadataBase`, `<link rel=canonical>`, and the new `robots.txt` and `sitemap.xml` all use the canonical home. The share sheet now links to the canonical home rather than whichever deploy URL it was opened on.
- **www → apex:** `www.full-send.tech/*` gets a 308 to `https://full-send.tech/*` (next.config `redirects()`). `full-send.vercel.app` is never redirected; old links, the cron target and the mini app keep working there.
- **Per-host Farcaster manifest:** `/.well-known/farcaster.json` serves each host's own `homeUrl`, images and `canonicalDomain`, plus the `accountAssociation` signed for that exact domain. Associations are keyed by the domain inside their signed payload, so a mislabelled one can't be served. full-send.vercel.app keeps its existing FID 901823 signature. full-send.tech is served unsigned until it's signed: paste the signature into `src/config/account-association.full-send.tech.json` or set env `FARCASTER_ASSOCIATION_FULL_SEND_TECH`.
- **Farcaster embeds:** `fc:miniapp` launch actions, embed images and cast embeds use `NEXT_PUBLIC_MINIAPP_HOST`, which is computed at build. It's full-send.tech once signed, otherwise full-send.vercel.app, so cast cards keep launching a verified mini app during the switch.
- **Verify scripts:** `scripts/verify-live.sh [url]` and `scripts/smoke-signin.mjs [url]` take the target host and default to full-send.tech. verify-live also checks that the manifest's homeUrl and signature match the host, and that www redirects.
- No origin allowlist changes were needed. API same-origin checks and wallet sign-in messages use the request's own host, and the CSP uses `'self'`.
- tests/v329-domain.test.ts

## v3.28 — every chain checked; unsupported chains hidden from Swap/Send
- **Blast "didn't load" (root cause):** every RPC the app had for Blast had stopped answering. `rpc.blast.io` (viem's default) failed to connect, `blast-rpc.publicnode.com` returned 403, and `blast.drpc.org` doesn't serve `eth_getBalance`. LI.FI doesn't index Blast either, so the native balance read failed with nothing to fall back on, and the radar flagged Blast as failed. Fixes:
  - Blast now uses the free, keyless `blast.api.pocket.network` (CORS OK) with `lb.routeme.sh` as a backup.
  - viem's dead default is skipped (`DEAD_DEFAULT_RPC`).
  - Every server read path now builds its RPC list through one helper, `rpcUrls()`: wallet scan, token index and `serverClient`.
  - A failed native balance read gets one quiet retry before a chain is reported.
  - Blast tokens (USDB, WETH, BLAST) are read directly by multicall.
  - Blast and Zora ETH are priced off mainnet ETH; they used to show as unpriced.
  - Removed the dead `eth`, `base` and `polygon` llamarpc fallbacks.
- **Capability map:** `lib/chain-caps.ts` is the single source of truth, mapping each chain to {balances, send, swap, bridgeIn, bridgeOut}. It was measured with the new read-only `scripts/chain-check/capabilities.mts`: balance scan, gas estimates for zero-value native and ERC20 transfers, and LI.FI quotes for same-chain swaps, bridge in and bridge out (hub: Base), plus Solana bridge in and out. Results are in `scripts/chain-check/caps-2026-11-09.json`. RPC health comes from `scripts/chain-check/rpcs.mts`.
  - Result: 14 chains pass everything. Blast and Zora pass balances and send but have no swap or bridge routes, because LI.FI doesn't list either chain.
- **Hidden, not disabled:** chains without swap or bridge routes are removed from:
  - the "Recipient receives on" and "Collect it on" pickers (`destOptions()`);
  - the Trade page chain chips;
  - the Grok command prompt, where the chain list now comes from the map.
- **Commands and planner:** `enforceChainCaps()` drops any swap, dust sweep or cross-chain send that touches an unsupported chain and adds a plain warning. Same-network sends on Blast and Zora still work.
- **Swap flow:** coins on chains without routes are left out, with a short note.
- **Your coins:** those coins stay listed with a "Send only" tag.
- **Radar:** "chains checked" now counts only chains that actually loaded.
- tests/v328-chains.test.ts

## v3.27 — LI.FI API key
- Every LI.FI call goes through one server-only helper, `lib/server/lifi.ts` `lifiHeaders()`, which sends `x-lifi-api-key` from LIFI_API_KEY (never NEXT_PUBLIC). That covers quotes, Solana quotes, status, token lists, wallet balances, and the token lookups in market search and the logo proxy, which previously went out without the key.
- `/api/swap/quote` forwards LI.FI's numeric rate-limit headers as `x-lifi-ratelimit-limit` and `x-lifi-ratelimit-remaining`, so the active limit can be checked.
- The LI.FI integrator string now defaults to `full-send` (was `sendit`); LIFI_INTEGRATOR can still override it.
- tests/v327-lifi.test.ts

## v3.26 — living orb eyes, official Zora logo, accurate Earned
- **Orb eyes:** every black orb's white highlight now acts like an eye. One shared controller (`lib/orb-eyes.ts`, hook `useOrbEye`) drives three CSS variables per orb (`--ex`, `--ey`, `--eb`), so it's transform-only with no layout work. Rects are read in one batch, only while attention is active. Eyes make random idle saccades and blink now and then. All orbs except the radar core also look toward the pointer and toward taps or focus on cards and buttons, then ease back. There's a single listener set and rAF that sleeps when settled; it stops while the tab is hidden, stays static under prefers-reduced-motion, ignores events inside Privy, and adds no CSS for dialogs or Privy. Covered: radar core (idle only), panel-title orb dots (Earn, Insights, …), Trade card planet, hero planet and add-app prompt.
- **Zora logo:** `/chains/zora.png` is now the official Zora orb from the ethereum-lists/chains icon for chain 7777777 (IPFS `QmYQf9VKTzPwQiU5xQMNbJKKGasLDVoXs2S86Ay77MStp7`), downscaled from 2390px to a crisp 160px PNG. It replaces the hand-drawn `zora.svg` on the radar blip, the chain chips and the share-card logo. The blip ring was retinted to match.
- **Earned fix (root cause):** the old Earned value was `vault value − (deposits − withdrawals)` from a per-device localStorage ledger. The user's first 0.75 USDC deposit never made it into the ledger (made before or outside it, or the receipt wait failed), so Earned showed 1.0011 − 0.25 = +0.7511. After the full 1.0011 withdrawal, deposits − withdrawals went negative (−0.7511), so Earned stayed +0.7511 with 0 in the vault. Now:
  - Earned comes from this wallet's onchain ERC-4626 Deposit/Withdraw events on the pinned vault, read through the new `/api/earn/history` route (free Blockscout API, with a browser fallback). It works across devices.
  - It uses average-cost basis, so a withdrawal removes principal pro rata and a full withdrawal resets to 0.
  - It's shown only when the history explains the current share balance. Otherwise it shows "—"; it's 0 when the position is 0, never negative, with a sanity clamp.
  - A new per-device receipt ledger (`si-earn2:`) covers indexer lag. The old `si-earn:` ledger is ignored.
  - A deposit or withdraw whose confirmation times out now says "Sent…" instead of "Cancelled — nothing was moved."
- **Route and scheduled-send fixes** (merged from `route-fixes`):
  - A scheduled send no longer falls through to sending immediately, and times use the user's zone.
  - Celo's native token is handled correctly.
  - Token resolution and the target picker were fixed.
  - USDT approvals reset to 0 before re-approving.
  - Relay routes re-quote.
  - The Permit2 deadline is set at signing time.
  - Tests: `tests/route-fixes-routes.test.ts`, `tests/route-fixes-schedule.test.ts`.
- Tests: `tests/v326.test.ts` covers a reproduction of the user's real history, cost basis, log parsing, the history route, the eye maths and controller rules, and the Zora asset.

## v3.25 — function/mechanics pass + security audit
- Earn: vault address, chain and asset are now pinned server-side (DEFAULT_VAULT_PIN = Steakhouse Prime USDC on Base, optional EARN_VAULT_PIN override). If the Privy API returns anything else, Earn is hidden instead of building deposit txs to it.
- Logo proxy: in-memory lookup cache is now bounded (was unbounded for positive hits).
- Verify: hash-based leak scan (scripts/leak-hash.py). `.fullsend-secrets/*.sha256` stores only sha256+length, so the Privy app secret and Earn vault id are now checked in live JS without storing them.
- tests/v325.test.ts: vault pin, exact-amount Earn approvals, no NEXT_PUBLIC Privy secrets, bounded logo memo.
- Audited (no change needed): session/IDOR on schedules, push and referrals (401/404), cron 401/401/200 + QStash signature, same-origin 403, per-route rate limits, zod validation incl. amount overflow and slippage caps, logo SSRF (input validated, host allowlist), CSP/HSTS/nosniff/frame-ancestors, Supabase RLS on all 3 tables with no anon/auth grants (0 advisor lints).

## v3.24 — sign-in hotfix
- Root cause of dead sign-in/connect in v3.23: a global `[role="dialog"][aria-modal="true"] { backdrop-filter }` rule matched Privy's own `#privy-dialog`; backdrop-filter makes a containing block for fixed children, so the Privy modal rendered ~1000px below the viewport. Buttons played sounds but nothing visible opened. Rule removed; v3.23 polish otherwise kept.
- Added tests/v324.test.ts (no global dialog/Privy selectors in CSS) and scripts/smoke-signin.mjs (Get started → email/Google/Connect wallet must open the Privy modal); verify-live.sh now runs it; run before every alias switch.

## v3.23 — polish, code splitting, Zora coins chip
- Consistent black-glass panels with metallic-blue rim + focus glow, mini black-orb title markers, rim/ghost button styles, tabular numbers, styled inputs/notices/dialog backdrops; reduced-motion respected.
- Lazy-loaded ShareSheet, AddAppPrompt and WeeklyQuote via dynamic imports.
- Chain filter chips: Zora coins split from Base (`zora-coins` filter, `matchesFilter`) matching the radar; radar blip clicks set the same filter.
- Rotated DB role password (verified live: db ok); removed .prev.

## v3.3

- **Quote of the week:** a subtle line under the header with a space/science quote and its attribution, from a curated list of 56 checked quotes. Sagan, Einstein, Galileo, Kepler, Newton, Tsiolkovsky, Hawking, Feynman, Copernicus, Hubble, Curie, Goddard and others are included; well-known misattributions are left out. The quote is picked by ISO week number (UTC), so everyone sees the same one and it changes Monday 00:00 UTC. It's a metallic-blue italic line that fades in, stays on one line with an ellipsis, and expands on tap to show the full quote and its source. Its height is reserved, so nothing shifts, and there is no network request.
- **Trade card:** the planet icon was absolutely positioned and floated over "TRADE" and the subtitle. It now sits inline with its own space (`.si-planet-icon`). Checked at 390, 768, 1024 and 1440 px wide. The only other planet (the landing hero) is intentionally centered.
- Tests: ISO-week math, weekly stability and the Monday rollover, at least 52 unique attributed quotes.

## v3.2

- **Official contracts first:** name search now asks CoinGecko for the top matching coins and adds their official contract on every supported chain (verified, with logo, decimals and rank). These rank above copies; e.g. "bonk" → Solana DezXAZ8z…B263 first, "dogwifhat" → the real $WIF.
- **Address search:** CoinGecko's own record for a contract is also checked, so famous Solana mints (BONK by DezX… address) resolve with logo and decimals even when DEX/Jupiter lookups hiccup.
- **Logo fallback (/api/logo):** CoinGecko → LI.FI token API → DexScreener → TrustWallet → 404 monogram. Redirects only to allow-listed image hosts (added static.debank.com, s2.coinmarketcap.com, 1inch token CDN).
- **Caching:** empty/failed upstream lookups are no longer cached for 10 minutes.
- **Mobile/a11y:** search boxes are `type="search"` with spellcheck, autocorrect and autocapitalize off (no red squiggles under addresses, search key on mobile keyboards).
- **Verified:** swap with TABOSHI on MAX and toby at 0 shows "toby has no amount and will be skipped", See price enabled ($7.28) and reaches the quote ("Confirm in wallet · 3 taps"). Nothing was signed.

## v3.1

### Added
- **Search any token** by name, symbol or contract/mint in every picker and on Trade: LI.FI lists (all chains + Solana), DexScreener (long-tail & meme coins), Jupiter (Solana), CoinGecko /search (rank), and on-chain ERC-20 name/symbol/decimals on every supported chain for unlisted contracts. Ranked by match, then liquidity / market cap; results show liquidity and flag **unverified**, **low-liquidity** and **look-alike** tokens. Everything cached 10 min server-side + CDN.
- Wallet (wagmi) reads now use the same free public RPC fallback list as the server.

### Changed
- Dependencies: safe in-range patch/minor updates (`pnpm update`); prod advisories down from 17 to 10 (remaining are transitive and need major upgrades upstream).

## v3.0

### Fixed
- **Swap "See price" stuck**: coins with an empty or 0 amount are now skipped (with a "Remove" link) instead of blocking the swap; the button enables when ≥1 coin has a valid amount. Full-precision MAX values parse exactly (bigint via parseUnits).
- **No silently disabled buttons**: See price, Review, Confirm, Solana Review/Send/Quote/Sign and Schedule Save always say why they're blocked; tapping shows the reason (toast / shake + focus).
- "Moved across" label is correct for multi-coin selections (empty / "some coins moved across" / "moved across").
- **Balances**: every chain now reads through a fallback list of free public RPCs (publicnode, drpc, llamarpc, official) so one busy node no longer drops a chain's coins; clearer "Some chains didn't load — Retry" notice with a Retry button.

### Changed
- How it works is chain-neutral ("All your coins across many chains, in one place").
- Balance HUD is a sleek radar: chain-logo blips sized by value, sweep lights them up, tap for chain · $ · %; reduced-motion respected.

## v2.9 — Trade page, every token with its logo, wallet switching

- **Trade page** (`?go=trade`, "Trade" card on home): categories All · Majors · Stocks · Stablecoins · DeFi · Memes · AI · Gaming/NFT · L2/infra · Real-world; chain filter for all 16 EVM chains + Solana; trending strip; rank, price, 24h change; "Show more" paging. Search by name, symbol or contract address / Solana mint (live LI.FI / Jupiter lookup). Tapping a coin opens Swap with it preselected (on the chain you filter by, else where you hold most, else Base) — you still enter the amount and review before your wallet asks.
- **Free data, cached**: CoinGecko (10 min server cache, stale-on-error, 60 s back-off on 429, CDN s-maxage) with an automatic LI.FI price fallback; Jupiter for Solana. New routes `/api/market`, `/api/tokens/search`, `/api/logo`.
- **Token picker** in Swap: popular chips with logos + search across one or every chain, contract paste, chain badge, short address, price, look-alike warning. "You get [logo] SYM · address" line. The chosen contract is pinned into routing.
- **Logos everywhere** (portfolio, Solana rows, send/swap rows, picker, Trade, review "You get"): LI.FI → CoinGecko → TrustWallet → monogram.
- **Wallet switching**: account menu "Switch wallet" section — "Switch account in your browser wallet" (opens the extension's account picker via `wallet_requestPermissions`), "Use a different wallet", hint, Disconnect. When the account changes, half-built plans/quotes and selections for the old address are cleared, balances/history refetch, and a "Switched to 0x…" toast shows (fixes stale quotes surviving a switch).
- **How it works** is chain-neutral; step 2 points to Trade.
- Destination chain list no longer says "moved across" for the chain your coins are already on.

## v2.8 — Plain language, clearer flows, faster first load

**Send**
- Step strip (Who & how much → Review → Confirm in wallet); panels "1 · Who are you sending to?" and "2 · What and how much?".
- Inline validation above a disabled Review button: no recipient, no token, missing amount, over balance. Friendlier name-lookup and duplicate-recipient errors.
- "Recipient receives on" picker with a plain explainer for networks and bridging.

**Review screen (send & swap)**
- "Review before you send": one-sentence "What will happen", amount, estimated fees, total, networks, number of approvals, and "Who gets it · check the address".
- Every step is in a collapsible "Show every step" section. "?" explainers cover gas, slippage, approvals, chains, bridges, view-only and signatures.
- The button now says "Confirm in wallet · N taps", and the back button says "Edit".

**Progress & success**
- Plain statuses: Waiting, Approve in your wallet, Processing on the network, Done, Didn't go through. The header switches to "Finished" when everything is done.
- "What's next" on success: do another one, share, or go back to the wallet. Failures and partial failures explain what happened.

**Swap**
- Flow is now From first, then To. The default target is ETH when you're swapping USDC, and the button stays blocked if you would swap a coin into itself.
- Slippage ("price protection") and Permit2 ("fewer pop-ups") moved into Advanced settings with explainers. The button reads "See price · $X".

**Stocks**
- Plain wording for issuer, custody, liquidity and price impact (asks above 2%, refuses above 10%).

**Schedules**
- "How often", "When it's due…": Remind me (recommended) vs Auto-pay, both explained in plain words. "Next payments" preview and a clearer empty state.

**Request / split**
- Renamed "Ask to be paid", with an intro line, visible labels, and inline validation. "Create link (free, 1 wallet tap)".
- After the link is created: a "Link ready" message, Copy / Share / Post on X, and "Make another link".

**Speed**
- Farcaster mini-app SDK and connector load lazily, and only inside a Farcaster frame. Zod and Solana web3 are out of first load.
- First-load JS: 28 → 22 chunks, ~1621 → ~1128 KB minified (~484 → ~330 KB gzip).
- Lighthouse mobile TBT ~0.37s → ~0.14s, TTI ~4.8s → ~4.4s. TTI is still above the 2s target: the remaining cost is wagmi/viem in the root provider.

## v2.7 — See every coin, clearer, faster

**Assets (root cause fixed).** The scan only checked an allowlist of priced tokens (capped at 400) for one address, Blockscout was blocked/missing on 5 chains, and Ethereum timed out (504 after 30s). Now:
- One `/api/balances` call per wallet scans all 16 chains in parallel: LI.FI wallet index (keyless, every indexed token + prices) + native RPC per chain + Alchemy (if keyed) or Blockscout; multicall only if LI.FI is down. Short per-source timeouts, 30s server cache with in-flight dedupe; Refresh forces a fresh scan.
- Every Farcaster-verified wallet (EVM + Solana) is merged in (from mini-app context FID, `?fid=`, or Neynar by address if keyed). Linked wallets are view-only (you can only sign with the connected one). "Include linked" toggle.
- Solana: names, logos and prices via Jupiter.
- Unpriced tokens show as "No price" instead of being hidden; suspected spam is hidden behind a "Spam (n)" toggle; "Hide <$1" toggle.
- Read-only watch mode: `?watch=0x…` or `?fid=N`.

**UX.** Plain-language labels ("Total balance", "Your coins", "Spendable here"), tooltips, empty states, friendly errors, a dismissible 4-step "How it works" guide, clearer boot lines.

**Speed.** CSS inlined into HTML (one less render-blocking request), mono font no longer preloaded, boot overlay is shorter and tap-to-skip, the backdrop canvas starts after idle, `/api/tokens` is CDN-cached (1h + 1 day SWR).

## v2.6 — Stable address

- Public: Vercel Authentication is off for the project (no per-alias exemption exists for *.vercel.app), so all preview URLs are public. The cron endpoint still requires CRON_SECRET.
- `/api/stocks` and `/api/tokens` are now behind `guard()` (same-origin plus rate limit). The rate limit is in memory, per serverless instance, so it isn't enforced reliably; configure Upstash (free tier) for real limits.

- Stable free alias **https://full-send.vercel.app**, pointing at the latest preview deployment (no production deploy). `NEXT_PUBLIC_BASE_URL` (Preview) is set to it and now takes priority over Vercel's auto production URL for the manifest, OG and homeUrl.
- The pg_cron trigger now calls the alias, so it no longer changes on every deploy.
- The Farcaster `accountAssociation` is still signed for the old neynar.app domain, so it must be re-signed for the new domain (steps in SETUP.md).

## v2.5 — Full Send + Supabase

- **Renamed to Full Send** everywhere users see it: wordmark (chrome FULL + slanted metallic-blue SEND with a light streak), metadata, PWA manifest, Farcaster manifest name (`accountAssociation` untouched; a name change doesn't need re-signing, only a domain change would), share/OG images, regenerated icons/hero/splash (`scripts/brand/gen-brand.py`), service worker, copy and docs. Kept on purpose: `sendit:*` localStorage keys (so saved data survives), the `SEND IT payment` signed-link message (so existing links still verify), the default LI.FI integrator id `sendit`, the audio file name, and the Vercel project/repo name `send-it-v2`.
- **Supabase provisioned:** project `full-send` (us-east-1, Free plan). Migrations 0001–0006 are applied. A least-privilege `fullsend_app` role is used instead of the postgres superuser. RLS is on with policies scoped only to that role. pg_cron + pg_net run a 5-minute trigger whose secrets are kept in Vault. Security advisor: 0 findings. Performance advisor: only "unused index" notices on the new, empty DB (a redundant index was dropped).
- `GET /api/health` (DB round-trip). The postgres client uses `prepare: false` for the transaction-mode pooler.
- Preview env vars set: DATABASE_URL, SESSION_SECRET, LINK_SECRET, CRON_SECRET, VAPID keys/subject.


## v2.4 — Oct 28, 2026 (tokenized stocks + schedules v2)

### Tokenized stocks
- A curated, extensible registry in `src/features/app/lib/stocks.ts` (36 entries) holds xStocks (Backed) on Ethereum, BNB Chain and Solana, and Ondo Global Markets on Ethereum. Every address is checksummed and comes from the issuer, and it is only listed if a live route exists. `scripts/check-stock-routes.ts` re-checks the routes with read-only LI.FI token/quote calls.
- The Swap panel has a **Stocks** segment with search, an issuer filter, ticker, issuer badge, ETF tag, chain badges and price (`/api/stocks`). EVM swaps go through LI.FI and Solana swaps go through Jupiter.
- Notices on review cover the issuer, geo/KYC limits ("detect and warn, do not bypass"; US persons and other restricted regions are warned), US market hours, thin liquidity and price impact.

### Schedules v2
- Multi-recipient groups and crews, each with its own token and amount per leg, plus a group name.
- Frequencies: once, daily, weekly, every 2 weeks, monthly (day 1–31, clamped to the month's last day) and custom (every N days or weeks). Any IANA time zone with minute precision, DST-safe.
- Ends on a date or after N runs. The next 5 runs are previewed live.
- Pause, resume, edit (cadence, amounts, label, end), skip next and cancel. Cancelling also revokes each auto-pay permission onchain, and each revoke is confirmed in the wallet.
- Push reminders for synced schedules. EOAs get a reminder and a prefilled one-tap batch, and the user always reviews and signs. Auto-runs happen only under Coinbase Smart Wallet spend permissions on Base. An edit that would exceed a permission is refused with "revoke and re-create".
- Schedulers: QStash (signature-verified POST), pg_cron + pg_net, or the Vercel daily cron fallback (`0 15 * * *`). An atomic claim (compare-and-set on `next_run_at`) stops overlapping triggers from double-running.
- Fix: the permission period is now the shortest gap minus 1 hour, so DST shifts can't block a run.
- Migration `drizzle/0003_si_schedules_v2.sql`.
- Still not supported: cross-chain legs and Solana schedules.

## v2.3 — Oct 28, 2026 (space-age ASMR sounds)

- **New sound engine** (`src/features/app/audio/`): `asmr-synth.ts` synthesizes 12 short (40–260 ms), soft, airy sounds with plain Web Audio. There are no audio files and no Tone.js. Pitch varies by ±10–35 cents per play, and everything passes through a gentle lowpass.
- **One central bus** (`sound-engine.ts` → `sfx(id)`) with per-sound and global throttling. Haptics are paired for toggles, success and error, on top of the existing tap haptics.
- `SoundLayer` covers every control with one delegated click listener:
  - buttons and links → tap; Cancel/Close/Back → soft tap; Review/Confirm/Send it/Launch → lock-in
  - tabs → whoosh; switches and checkboxes → chimes; token rows → select/deselect chimes
  - native `<dialog>` open/close and added or removed dialogs → rising/falling tones; sonner toasts → success/error
  - any element can override with `data-sfx="<id>|off"`
- **Settings**: the HUD speaker opens a panel with sounds on/off, a volume slider and an optional ambient hum (off by default). Saved in localStorage (`sendit:sound`). Defaults to on at 35%, but off under prefers-reduced-motion.
- **Load and playback rules**: nothing loads or plays before the first user gesture. The synth module and the AudioContext are created on the first pointerdown or keydown, so first load is unaffected (Lighthouse mobile is still 94). If the AudioContext can't run (blocked in a Farcaster or Coinbase webview), the app stays silent.
- The legacy Tone.js launch sequence now follows the same settings and plays softer.
- Demo: `screens/sound-demo.wav`, rendered from the same synth graph with OfflineAudioContext in headless Chromium.
- Tests: `tests/sound.test.ts` covers defaults, reduced motion, persistence and validation, throttle and pitch variation.

## v2.2 — Oct 28, 2026 (go-live pass)

- **Go-live readiness**: Upstash Redis rate limiting on API routes with an in-memory fallback; Supabase/Postgres migrations (`0002` adds push, referrals and RLS); E2E plan plus Anvil-fork signing tests (batched transfers, Permit2); a full env var table in SETUP.md.
- **Permit2**: approve Permit2 once, then signature-based swaps. Replayed permits revert (fork-tested).
- **Solana**: LI.FI SOL→EVM routes, the Farcaster in-host Solana wallet, Token-2022 balances and sends.
- **Address book**: contacts resolve ENS, Basenames and Farcaster `@fname`s; **crews** (saved groups) are sendable in one batch.
- **Grok drafting copilot + risk flags**: Grok drafts only. Review shows risk flags for impostor, look-alike and lure tokens, unpriced tokens, bad prices or high price impact, and recipient-safety checks.
- **History**: timeline of launches with status, plus CSV export.
- **Mobile**: Lighthouse mobile **92–95** (was 74–83). The UI-kit barrel is gone, Tone.js loads on first sound, wagmi reconnects only the last connector, the space background starts after load, and modals mount on first use. Fixed a horizontal overflow on phones (grid column min-width). Adds PWA install and manifest screenshots, push reminders for due schedules, and Capacitor notes.
- **Growth**: referral links (`?ref=` with a deterministic HMAC code and click counting; attribution only, never moves funds); Farcaster pay embeds on request links; a **fee switch that is off by default** (`FEE_ENABLED=1` plus `LIFI_FEE` ≤ 1%, disclosed on review).
- Still never auto-signs: every transaction needs review and explicit confirmation in the wallet.

## v2.1 — Oct 28, 2026

- **Simulate before signing**: every review runs a preflight (`eth_simulateV1`/`eth_call` per call, balance-delta summary). Confirm is disabled while simulating or on any block-level flag; warnings need an extra "I read the simulation warnings" tick; and the user must always tick "I checked every recipient…". Never auto-signs.
- **Scheduled & recurring sends** (`/api/schedules`, Plans tab): one-off or daily/weekly/monthly; SIWE-style session; Postgres (`drizzle/0001_si_schedules.sql`); daily Vercel Cron. The default is reminder-only, so the user confirms each run in-app. Optional executor via user-granted spend permissions only.
- **Signed split/request links** (`/r/[token]`): HMAC-signed (constant-time verify), expiring ≤30 days, memo sanitized and never put in the embed image; Farcaster `fc:miniapp` embed + OG image; payer still reviews and signs.
- **Pay gas in any token**: server-side ERC-7677 paymaster proxy (`/api/paymaster`, method + chain allowlist, no key in browser); sponsor or ERC-20 mode on EIP-5792 wallets.
- **Solana**: Privy Solana wallets, balances (SOL/SPL), batch SOL/SPL sends (≤8 lines, idempotent ATA creation) built client-side, user-signed and relayed by `/api/solana/send` (server never signs). EVM→Solana bridging via LI.FI with recipient pubkey verified inside the calldata.
- **Launch cards** (`/launch`): shareable result card to Farcaster/X. Amounts are hidden unless the user opts in.
- **UI**: opaque sticky action dock (`.si-dock`) on review screens, padded Request/Split and Solana panels.
- See SECURITY.md for the review.

## Security fixes
- **Removed the unlimited (MAX_UINT256) approval to Multicall3** in the original sweep flow — anyone could drain approved tokens via the public Multicall3. Approvals are now exact-amount to the LI.FI router only, inside the same bundle as the swap.
- CoinGecko key moved server-side (`/api/coingecko` proxy); no keys in client code. All secrets are env vars (`src/config/private-config.ts`); `process.env` is lint-restricted to `src/config/*`.
- **Never auto-sign**: every transaction (user or Grok-generated) goes through Review → explicit confirm checkbox → Send. Grok only produces a *draft*. Demo mode cannot sign. Privy wallet UIs stay on (extra confirm).
- Hidden fees removed; the only fee is the optional, disclosed `LIFI_FEE`.

## Features
- **Grok** (`XAI_API_KEY`): command bar → structured, zod-validated plan → reviewed batch; portfolio insights; plain-English transaction explanations on review. Without a key: local parser + "Grok unavailable" state.
- **Batching**: one signature per chain via `wallet_sendCalls` (EIP-5792, `atomicRequired`), approve + swap in one bundle, optional ERC-7677 paymaster, "N signatures needed" on review, EOA fallback with a step-by-step stepper, per-step error/retry.
- **Privy onboarding**: email / Google / Apple / wallet (+ Farcaster) login, embedded wallets for users without one, **ERC-4337 smart wallets → 1 signature per chain + optional sponsored gas**, external wallets from Privy's list (Coinbase, Base Account, MetaMask, Rainbow, WalletConnect). First-run flow: Welcome → Sign in → Wallet ready → Fund/Receive (QR + copy). Account sheet (receive / sign out). Falls back to the plain connect modal when no app id.
- **Host-aware connectors**: Farcaster/Base App → mini app connector; Coinbase in-app browser → injected; browsers → Privy or Coinbase Smart Wallet / injected / WalletConnect.
- **16 EVM chains** (Ethereum, Base, Optimism, Arbitrum, Polygon, BNB, Avalanche, Zora, Linea, Scroll, zkSync, Blast, Gnosis, Mantle, Celo, Unichain) with RPC overrides.
- **LI.FI**: same-chain swaps, cross-chain send & swap; review shows route, tool, fees, gas, ETA, min received, signatures per source chain; **bridge status tracking** (`/api/swap/status`).
- **Asset detection**: Multicall balance scan over LI.FI token lists on all chains (Alchemy when keyed), priced via CoinGecko/LI.FI.
- Recipient resolution: 0x, ENS (fallback RPC transport), Farcaster @fname (Neynar).
- **Standalone app**: desktop multi-column layout (≥1024px), mobile 424px, **PWA** (manifest, maskable icons, offline page, safe SW).
- **Manifest**: `farcaster.json` accountAssociation untouched; optional `baseBuilder` for Base.
- Offline parser now understands "consolidate everything into X on Y" (the suggestion chip previously failed without Grok).
- Strong types (zod at every API boundary), loading skeletons, empty and error states everywhere, toasts.

## Not finished / future work
- Privy path is type-checked and builds, but was **not exercised against a live Privy app** (no app id in this environment); screenshots show the no-Privy fallback.
- Non-EVM chains (Solana, Bitcoin, Sui) — LI.FI supports them; needs separate wallet stacks.
- Permit2 / EIP-2612 signatures to drop the approve call for EOAs.
- Relay / Across fallback when LI.FI has no route.
- Privy Farcaster login inside mini app frames (currently the native connector is used there).
- Neynar Studio back-button / navigation note from the original template not revisited.
- `NEXT_PUBLIC_USER_FID` unset emits a non-fatal config warning during build.
- No transactions were sent during testing; on-chain execution is untested end-to-end.

## UI redesign — "Chrome Orbit"
- Centralized design tokens in `src/app/globals.css` (`--si-*`): navy-black surfaces (#03060f/#060c1c), text #e8f1ff / muted #8fa3c2, ice accent #7fdcff, cyan #38bdf8, steel #9db7d9, violet #a78bfa, ok-teal #5eead4, red #ff6b8a, amber #fbbf24; chrome/holo gradients. AA contrast on all text tokens.
- Fonts: Orbitron (display/labels, via next/font) + Geist Sans (body) + Geist Mono (numbers).
- Metallic chrome text with sheen (`.si-metal`), glass HUD panels with corner brackets (`.si-panel`), holographic chain badges, chrome buttons, micro-interactions (`.si-lift`).
- New canvas backdrop (`animated-bg.tsx`): 3 parallax star layers (pointer/scroll), shooting stars, nebula haze, ringed planet with orbiting moon. No grid, no green. DPR capped at 1.5.
- Rocket launch: chrome/ice rockets, planet-horizon glow, metallic countdown, warp-speed radial streak canvas.
- Landing hero gains orbiting planet decoration. Sketch styles removed.
- `prefers-reduced-motion`: static starfield frame, no warp, CSS animations disabled.

## Visual polish / HUD (phase 3)
- **Crisp rendering:** canvases render at device pixel ratio (DPR capped at 2 on touch devices, 2.5 otherwise). Borders are 0.5px hairlines on hi-dpi screens (`--si-hair`). Icons are lucide SVGs, with SVG `TokenGlyph` fallbacks for tokens. Emoji and text glyphs (✓ ✕ ›) have been removed.
- **Background (`animated-bg.tsx`):**
  - A banded planet that rotates, with storm ovals, a fresnel rim light, a multi-band ring and the ring's shadow.
  - Three depth layers of stars with colour temperature, twinkle and diffraction spikes. They move with pointer and scroll parallax.
  - A drifting nebula, satellites with blinking nav lights, meteors, grain and a vignette.
  - Animation pauses while the tab is hidden. Reduced motion shows a single static frame.
- **HUD (`hud.tsx`):**
  - `OrbitMap`: a radar map where assets orbit as nodes sized by value. Tapping a node filters by chain.
  - `TelemetryStrip`: live block height and gas for each chain, read-only, using `use-chain-telemetry.ts`.
  - `BootSequence`: plays once per session.
  - `RouteArcs`: animated arcs on cross-chain review.
  - `MissionChecks`: go/no-go checks for each chain during the launch countdown.
- **Motion:**
  - Count-ups, staggered lists, a magnetic glow on buttons and a spring segmented indicator.
  - Sheet and view transitions, scanlines when an input has focus, and targeting-reticle selection.
  - An animated allocation bar and shimmer skeletons.
  - Haptics (`lib/haptics.ts`): Farcaster haptics inside a mini app, `navigator.vibrate` elsewhere, off under reduced motion.
- **Declutter:** the asset list collapses to 8 rows with a "Show all" toggle. Command chips sit in a faded horizontal scroller. Spacing is more consistent.
- **Fixes:**
  - The landing CTA buttons were squashed on mobile.
  - The onboarding close button overlapped the progress bar.
  - Repeated "Skipped" route errors are now shown once.
  - The duplicate period in "Grok drafted" notices is gone.
- **Share images:** re-themed to ice blue and violet.
- **Screen recording:** `screens/alive.webm` and `screens/alive.mp4`.

## v3.22 — secret rotation hardening

- Rotated CRON_SECRET, LINK_SECRET, SESSION_SECRET and the VAPID keypair (Preview env + Supabase Vault `cron_secret`). No values in the repo.
- Push: subscriptions made with an old VAPID key are detected (`keyMismatch`), dropped and silently re-subscribed when permission is already granted; otherwise the toggle shows off so the user can re-enable. The server now also prunes 403 responses (stale VAPID).
- Sessions: an old token gets a 401, which clears it client-side; the user signs in again (a signed message, never a transaction).
- `scripts/verify-live.sh`: live checks (health, cron auth 401/200, leak scan) that never source the secrets folder or print values.

## v3.21 — Orb redesign

- The Zora blips (Zora chain and ZORA COINS) are now faithful Zora brand orbs. They are glossy spheres lit from the upper right (white to pink, purple, blue, deep-blue edge) with a warm lower-left bounce and edge shading. They fill the blip edge to edge, with no metallic disk or generic gloss on top.
- All decorative orbs (the radar center, the Trade card icon, the add-app prompt icon and the large `.si-planet`) are now a deep glossy black sphere. Each has a crisp white specular spot upper right with a soft bloom, a soft secondary reflection lower left, a faint inner gradient, a metallic-blue rim light and edge glow, a slow glint drift, and an occasional sheen sweep. They no longer look like Zora.
- The orbs are pure CSS/SVG with no images. prefers-reduced-motion turns off the drift and sheen.
- Screenshots: screens/v3/v321-*.

## v3.20 — Zora on the radar + HUD polish

- Zora chain holdings of $2 or more get their own blip with the real Zora orb logo (local SVG: /chains/zora.svg).
- Zora creator and content coins on Base whose combined value is $2 or more get a separate "ZORA COINS" blip. Their value is subtracted from the Base slice, so blip and legend percentages still add up. Spam is excluded.
- Hovering, tapping or focusing a blip shows its value, share and coin count in the readout.
- The Base logo is now a crisp local SVG instead of the flat blue disc.
- Blips are glowing tokens: chain-colored halo, metallic rim, glass highlight, an entrance animation, and a gentle pulse sized by value. A collision-free layout keeps blips from overlapping and inside the ring.
- The radar has a refined sweep (soft beam plus a bright edge), a slowly drifting outer ring, crisper tick marks and bearing labels, and a glossy metallic-blue core.
- There is a new legend grid (chain, value, share) for multiple holdings, and the readout pill now sits inside the radar.
- The allocation bar is beveled, with gradient segments matching the radar slices. The balance figures use tabular numbers with a soft glow.
- prefers-reduced-motion turns off the blip entrance, pulse and drift (the sweep was already off). No new runtime libraries were added.
- Tests: tests/v320.test.ts (Zora split, $2 threshold, no overlap). Screenshots: screens/v3/v320-*.

## v3.19 — Farcaster detection + Farcaster wallet

- Farcaster mini-app detection now uses the SDK handshake (`sdk.isInMiniApp()` + `sdk.context`) with a 1.5 s quick check and an 8 s background probe, so it works in the slow farcaster.xyz desktop iframe and the mobile apps. If the handshake answers late, the app switches into Farcaster mode then. The user agent is no longer relied on.
- Fixed: the bootstrap effect could be cancelled by re-renders before detection finished.
- In Farcaster, the Farcaster wallet (`sdk.wallet.getEthereumProvider`) is listed first and marked "Recommended in Farcaster", with your @username and avatar. It auto-connects when no wallet is connected. Other wallets are listed below it. Outside Farcaster the row is hidden.
- The account sheet now shows "Switch wallet" inside Farcaster too, and it opens the same ordered picker.
- The Farcaster Solana wallet (`sdk.experimental.getSolanaProvider`) is used when the client provides one.
- Privy is still not loaded inside Farcaster.
- Tests: tests/v319.test.ts. Simulated the Farcaster host locally (an iframe plus a comlink host, including a 2.5–3 s delayed handshake). Screenshots: screens/v3/v319-*.

## v3.18 — login fix
- Root cause: v3.17's deferred Privy boot opened the welcome sheet before a saved Privy session restored. "Sign in" then called `login()` on an already-authenticated Privy, which does nothing: no modal, no Google account chooser, and a fake "Creating your wallet…" spinner.
- Fix: the deferred Privy boot is rolled back (Privy mounts right away in normal browsers). The welcome sheet waits for `privy.ready` and never auto-opens for a signed-in user. On the choose step, a restored session shows "You're signed in as …" with Continue / Use a different account. Every sign-in button logs out any stale session first, so Privy's modal always opens.
- Clear states: "Loading secure sign-in…" until Privy is ready, then "Loading your wallet…" (existing wallet) or "Creating your wallet…" (new). The spinner clears if the Privy modal is closed, and after a 25 s timeout a retry message shows instead of an endless spinner.
- In-app browsers (Instagram, X, Telegram, generic WebView) get a note to use email or open the page in Safari/Chrome, because Google blocks OAuth in embedded webviews. Farcaster and Coinbase Wallet still use the native wallet stack (no Privy).
- Verified: Privy's Google redirect already sends `prompt=select_account`, so Google's chooser shows once the modal really opens.
- Kept from v3.17: the (app) route group (light legal pages), lazy Earn panel, legal links prefetch off, small Privy logo, preconnect, status caching.

## v3.17 — speed refactor
- Providers moved into an `(app)` route group: /terms, /privacy, /launch, /r no longer ship wallet/Privy JS (/terms JS 856 KB → 145 KB).
- Privy loads eagerly only for first-time visitors / OAuth returns (`privyEager`); returning users get the light wagmi stack first and Privy on idle or first tap. Onboarding step state moved to jotai so it survives the provider swap; "Loading secure sign-in…" spinner instead of a blank state.
- EarnPanel code-split; legal links `prefetch={false}`; Privy modal logo uses 17 KB icon instead of 156 KB PNG; preconnect/dns-prefetch for auth.privy.io; /api/ai/status CDN cached.
- wagmi 3 upgrade deferred.

## v3.16 — Match new Privy login settings (Oct 31, 2026)
- Sign-in screen reads `sms_auth`, `twitter_oauth`, `farcaster_auth`, `passkey_auth` from the public Privy config and shows matching buttons (email-or-phone, X, Farcaster, Passkey) only when enabled; Privy `loginMethods` extended accordingly.
- No change needed for funding: the app already requests USDC on Base explicitly.

## v3.15 — Terms & Privacy (Oct 31, 2026)
- New `/terms` and `/privacy` pages (plain English, Chrome Orbit styling, mobile-friendly, "Last updated: October 31, 2026", contact bushid0toadz777@gmail.com). Shared layout in `src/features/legal/legal-page.tsx`.
- Content checked against the code: non-custodial signing, Privy login, MoonPay/Coinbase on-ramp, LI.FI/Jupiter routes, Morpho Earn vault (performance fee, risk of loss), Supabase schedules/push/referrals, xAI commands, localStorage-only data, Vercel logs + IP rate limiting, no analytics, no data selling.
- Linked from the sign-in screen ("By continuing you agree to…"), account sheet, landing footer and Home footer.
- tests/v315.test.ts (render + required disclosures).

## v3.14 — Earn turned on

- `PRIVY_EARN_VAULT_ID` set for Preview and Development (Vercel CLI, read from the environment). The development value matches. The preview value is Sensitive, so the CLI only returns a placeholder.
- Vault checked against the Privy Earn API: Steakhouse Prime USDC (Morpho), USDC on Base (8453), 5.68% user APY, 0.70% app share, about $139M in the vault.
- The Earn panel now shows on live.
- `/api/earn/vault` no longer returns the vault ID, and "not configured" replies are no longer cached (`no-store`).

## v3.13 — Earn (Privy vaults) + funding gate

- **Earn panel** (`earn-panel.tsx`, under "Your coins"): shows the vault APY and TVL, your balance in the vault and what you've earned. Deposit is approve then `deposit`, and Withdraw is `withdraw`/`redeem` on the vault's ERC-4626 contract. Every step opens a Chrome Orbit review dialog first and is then signed by you in your wallet. Nothing is sent automatically. You must accept a risk disclosure before the buttons appear.
- `/api/earn/vault`: a read-only server route that gets the vault details from Privy with server-side credentials. It returns only public fields (no admin wallet or fees). Set `PRIVY_EARN_VAULT_ID` to turn Earn on; without it the panel is hidden.
- `privateConfig.privyEarnVaultId` added.
- The fiat gate now also counts `funding_config.methods` (for example MoonPay), not only `fiat_on_ramp_enabled`.
- tests/v313.test.ts (4 tests).

## v3.12 — Privy live on preview + Fund wallet

- **Privy env**: `NEXT_PUBLIC_PRIVY_APP_ID` + `PRIVY_APP_SECRET` added to Vercel (Preview + Development only, encrypted, never production). Works without a client ID.
- **Login methods follow the dashboard**: the app reads the public Privy app config, so Google/Apple buttons only show when they are enabled there.
- **Privy modal fix**: onboarding steps out of the top layer while Privy's login modal is open, then comes back when it closes. Before this, the email modal sat hidden underneath.
- **Fund wallet**: the button sits in the empty-wallet state, the onboarding "Wallet connected" step, the account menu and the coins (Assets) header. It uses Privy `useFundWallet` (card / Apple Pay), defaulting to USDC or ETH on Base. It only appears when `fiat_on_ramp_enabled` is on in the dashboard. Otherwise the sheet shows a friendly note.
- **Receive (free)**: the fund sheet always shows a QR code and copy-address as the free fallback.
- Tests: `tests/v312.test.ts`.

## v3.11 — leftover polish

- Plans header: when plans are paused it now reads "Scheduled · 2 paused" or "1 active · 2 paused" instead of "0" (`scheduledCount`).
- New Chrome Orbit `ConfirmDialog` (`useConfirm` + `ConfirmHost`) replaces every `window.confirm` in the app: schedule delete/revoke, clearing history, saving a duplicate contact address, and leaving a send/swap via the logo. It is an alertdialog with focus starting on the safe button, a Tab focus trap, Esc/backdrop to cancel, a danger-styled destructive button, and focus returned afterwards.
- Wallet list: the Coinbase SDK connector no longer claims the `com.coinbase.wallet` rdns, so a detected Coinbase extension (or any EIP-6963 wallet) gets its own row and icon instead of being folded into "Coinbase / Smart Wallet".
- Privy: verified the live deploy has no Privy env vars (`/api/ai/status` → privy:false), so email sign-in stays off until it is configured. See SETUP.md.
- Tests: tests/v311.test.ts. Screens are in screens/v3/v311-*.

## v3.10 — untested screens pass

- Request links: "Ask to be paid" lists only native or priced, warning-free coins (new `isRequestable`), so spam and look-alike tokens no longer show.
- Connect modal: removed the developer env-var text. The generic "Browser wallet" row is hidden when an extension announces itself, and an empty state was added.
- Schedules: recurring labels use the generic zone name ("Every Friday at 09:00 ET"), so they no longer show EDT after DST ends.
- Share sheet: a toast appears when copying is blocked, and a failed card image no longer pulses forever.
- Contacts: added editing (the contact id is kept, so crews stay intact), and deleting a contact clears the stale "Name already used" error.
- Plural fixes for "recipient(s)" and "token(s)".
- Tests: tests/v310.test.ts and an Eastern-time check. Screens are in screens/v3/v310-*.

## v3.9 — Full audit (flows, security, polish)

**Flows (live LI.FI quotes + eth_simulateV1 / Solana simulateTransaction, no keys):** same-chain swaps (ETH↔USDC, USDC→DEGEN, DAI→ETH on Base), cross-chain swaps (Base→Arbitrum, Arbitrum→Optimism), bridge sends (Base→Arbitrum, Polygon→Base, Ethereum→Base), batch multi-recipient send (5 calls, 1 batch), Solana (SOL→USDC, SOL→Base USDC) — all PASS with exact-amount approvals to the LI.FI diamond and minimum received = 99.5% at 0.5% slippage. Scripts: `scripts/audit/live-routes.mjs`, `scripts/audit/batch-send.mts`.
- Bridge status: new `bridge-status.ts` — REFUNDED / PARTIAL surfaced, a DONE reported on the wrong chain → "still settling", legs past the 30-min poll → UNKNOWN; BridgeTag copy updated.
- Unsupported chains (e.g. Blast, Zora) now get a friendly 422 before hitting LI.FI; upstream route errors are mapped/sanitized (`route-errors.ts`) for swap and Solana quotes.
- Stocks: removed NFLXx Solana deployment (~90% price impact route); 70/71 routes OK.
- Permit2 copy now says exactly what "Fewer pop-ups" does (default remains exact per-swap).

**Security:** logo host allow-list tightened (no more "any host containing ipfs"); share-card logo fetch re-checks the final URL after redirects; rate limits on /api/logo misses and the OG image renderer. Verified: RLS on all Supabase tables (0 advisor lints), no server secrets in client bundle, timing-safe signed links, cron Bearer/QStash auth, CSP/HSTS/nosniff headers, no open redirects or raw HTML sinks. Remaining `pnpm audit` items are transitive (Farcaster SDK zod 3, WalletConnect decode-uri-component, Solana jayson, Neynar CLI) without non-breaking patches.

**Tests:** `tests/audit-v39.test.ts` (bridge status, route errors, logo allow-list).

## v3.8.1 — Share-card fixes: real chain logos, one font, faster renders

- **Chain logos now render.** The root cause was that the chain-icon CDN serves WebP, even for `.jpg` URLs, and Satori can't decode WebP. 16 chain logos and 8 token logos are now bundled as 128px PNGs in `src/assets/logos/` and inlined as data URIs. The orb is still the fallback.
- **Consistent font.** The body font is now Inter Tight Medium/Bold (OFL) instead of Space Grotesk, whose glyphs looked slab or serif-like in chips. The family was renamed `Body`, so every text node uses it. Fonts are subset to Latin, which brings them to about 38/38/15KB.
- **Faster first render.** Card backdrops (gradients, starfield, planet) are pre-rendered as JPGs in `src/assets/bg/` and drawn as a single image, with the live backdrop as the fallback. Fonts, common logos and backdrops are loaded when the module starts. Local render time fell from about 2.5–3s to 0.14–0.8s per card.

## v3.8 — Composed share cards

- **New share cards**: one designed 1200×800 (3:2) card for each kind of share: Batch send (recipients orbiting the chain), Swap (tokens flowing into the target), Trade (token orb with rings and a chain badge), Cross-chain (two chain planets joined by an arc and a comet), Scheduled plan (clock dial with a cadence arc), Milestone (number in a ring), plus a Request card and the brand card. They use the Chrome Orbit look: metallic planet with a ring, starfield, chrome frame, Orbitron wordmark and Space Grotesk text. The fonts ship with the app (static OFL fonts in `src/assets/fonts`). Chain and token logos are drawn from embedded data URIs with a short timeout; if a logo fails, a chrome monogram orb is drawn instead. The same card works as OG/Twitter at 1200×630 (`ar=og`).
- **Caching**: cards are deterministic, cached in the browser for 1 h and at the CDN for 30 days. Request cards are not cached.
- **Privacy**: cards never show a full address (request payees appear as `0x1234…abcd`). Dollar amounts are opt-in.
- **Copy rewrite**: rotating, plain-spoken templates for each kind (`src/features/app/lib/share-copy.ts`), with "Try another line". No hype, and not centred on any one chain or app.
- **Share sheet**: one Share button opens a sheet with a live card preview, the copy text, an amount toggle, and Cast / Post on X / Copy. Plans in Schedules can be shared too.
- **Embeds**: each kind has its own Farcaster button title ("Swap on Full Send", …), the fc:miniapp image is 3:2, and OG uses the 1.91:1 version.
- Removed the leftover SEND_IT strings and the old spaceship backgrounds from the share images.

## v3.7 — "Save Full Send" prompt in Farcaster

- Inside a Farcaster / Base App mini app host, if `sdk.context.client.added` is false, a metallic-blue glass card appears 4 s after load: "Save Full Send — Add it to your Farcaster apps" with **Add app** / **Not now**.
- Add app calls `sdk.actions.addMiniApp()`; success shows "Added ✓" + success sound; RejectedByUser just closes; InvalidDomainManifest / other errors show a friendly message.
- Never shown outside Farcaster or when already added; "Not now" snoozes 7 days (localStorage `sendit:addAppDismissed`); hidden while coins are selected so it never overlaps the Send/Swap bar.
- No notifications requested (no webhook configured). QA: `?demo=1&fcsim=1` simulates the host.
- Tests: tests/add-app-prompt.test.ts.

## v3.6 — Pinned selection bar

- When 1+ coins are selected, a fixed bottom bar shows "N coins selected · $total", Send, Swap and Clear selection, so you never scroll through hundreds of coins to act.
- Bar is portaled to <body> (the Home view's transform animation made `position: fixed` stick to the list in Farcaster/Coinbase webviews, cutting it off).
- Chrome Orbit metallic-blue glass, slide-up (off with reduced motion), safe-area inset padding, z-index above content; centered, matching the content column on desktop.
- Page gets extra bottom padding while the bar is visible so the last coin and Insights stay reachable. Send/Swap flows unchanged.

## v3.5 — Farcaster manifest re-signed

- accountAssociation re-signed for `full-send.vercel.app` (FID 901823, custody key) in src/config/account-association.json; fixes the domain mismatch that triggered mini-app warnings.
- Verified all manifest URLs (home, icon, splash, hero, og) use https://full-send.vercel.app.
