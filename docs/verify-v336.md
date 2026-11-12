# v3.36 verification report (scheduled sends, sync, regression)

All live checks used throwaway wallets with no funds. Nothing was ever signed or sent except the sign-in **message**; every other wallet method was refused by the test wallet. Scripts: `scripts/e2e/` (`e2e-sched.mjs`, `e2e-sync.mjs`, `e2e-ui.mjs`).

## Scheduled sends (live API, real Supabase + pg_cron) — all PASS
| Check | Result |
|---|---|
| Create one-time and weekly (Fri 09:00 America/New_York, 3 runs) | PASS (next run = a Friday, 09:00 New York) |
| Pause / resume / skip (+7 days) / edit amount / cancel | PASS |
| Another wallet can't see or change yours (404 / empty list) | PASS |
| Auto-pay without a valid signature, or while the executor is off | refused (400/503) |
| Supabase cron (`fullsend-schedules`, every 5 min) flags a due one-time send | PASS, 31 s after its time (`dueSince` set, `nextRunAt` parked) |
| Mark done after the user's confirmed payment | PASS: status done, runs=1, no more reminders |
| pg_cron health, 24 h | 288/288 succeeded, every response HTTP 200 |
| Daily Vercel cron (fallback) endpoint auth | 401 / 401 / 200 (no / bad / good secret) |

Unit tests (tests/v336-lifecycle.test.ts): 9:00 ET one-time on 11/13/2026 = 14:00Z; weekly Friday keeps 9:00 local across both DST changes; a late payment rolls to the next Friday (not the missed one); run counts finish; skip/edit; Review & pay prefill (recipient, token, amount; no draft without the asset); done-after-tx; partly failed batch advances only landed legs; reminders created before sign-in are queued for the server.

## Auto-pay and alerts: what is really on
- **Auto-pay executor: OFF** on this deployment (`executor=false`, no spender). Nothing can move funds by itself. The UI now says so instead of offering a choice that failed at the end.
- **Phone alerts (web push): configured** (server accepts subscriptions). Alerts need each device to tap "Alert me when payments are due" once (per origin). Actual delivery to a phone can't be tested without a real device.

## Sync, browser e2e (injected test wallet, two isolated browser profiles) — all PASS
Sign-in banner shows "signature, not a transaction"; exactly one message signature; banner clears; 14-day session stored. Device A's history, due one-time schedule, weekly schedule, contact and crew appear on device B after one signature; due card on home; Plans lists both; **Review & pay now** opens a draft of 4 USDC → bob; the review safety check blocks the payment when the wallet can't cover it (fake balance, so nothing could be sent); pausing on B reaches A; expiring the session makes the app ask for exactly one renewal signature, and data stays visible. No page errors.
Cross-domain (full-send.tech ↔ full-send.vercel.app) passed on the previous build; the final build was run on one preview host with two isolated profiles.

## Regression
Demo sweep of tabs, trade, swap quote, review, /terms /privacy /share, farcaster manifest, sitemap: no console or network errors. verify-live (incl. smoke sign-in via Privy modal for email/Google/wallet): PASS. Earn vault API and panel render: PASS. Real-DB isolation/LWW/tombstone/oversize/activity checks (e2e-sync): all PASS.

## Not verifiable without a real wallet / phone
See the checklist in the release report: a real transaction confirm after Review & pay (marks done), an actual push on a phone, Farcaster/Coinbase in-app webview behaviour, Smart Wallet passkey flows.
