# Account sync (v3.35): where each thing lives

| Data | Source of truth | Device | Notes |
|---|---|---|---|
| History (sends, swaps, tx hashes, batch grouping, bridge route info) | Supabase `si_wallet_data` kind `history`, keyed by lowercase wallet | cache | Written within ~2 s of every confirmed tx once the wallet has signed in. Demo entries are never synced. |
| Scheduled sends / reminders (incl. one-time) | `si_wallet_data` kind `schedule` | cache | Create, edit, pause, cancel and skip all sync. Auto-pay (spend-permission) legs still also live in `si_schedules` for the cron. Reminders never sign or send; due and missed ones show on the home screen. |
| Contacts, crews | `si_wallet_data` kinds `contact`, `crew` | cache | |
| Onchain activity | The chain (Base RPC logs; Routescan for other chains) | none | Public data, read on demand, merged under History. |
| Earn "Earned" | The chain (vault Deposit/Withdraw logs) | optional receipt ledger | Not synced: it is derived. |
| Session token | HMAC, 14 days | localStorage | Opens only this wallet's synced data and schedule reminders; never funds. |

## Access model
- The browser never talks to Supabase. It calls `/api/sync` with a bearer session minted from a wallet signature (EOA, ERC-1271 or ERC-6492).
- The server takes the wallet only from that session. Inside every database transaction it runs `select set_config('app.wallet', <wallet>, true)`; the RLS policy `fullsend_app_owner` lets the `fullsend_app` role see or write only rows with `owner = app.wallet`. `FORCE ROW LEVEL SECURITY` is on, `anon`/`authenticated` have no privileges, there are no views and no security-definer functions, and no Supabase API key (and no service-role key) is used anywhere.
- Every record is validated with zod (kind-specific shape, size caps, history/schedule must name the signing wallet, unknown fields dropped, client clock clamped to now + 5 min). Per-kind row caps: history 1000, schedules 400, contacts 500, crews 100.
- Conflicts: last write wins by update time; deletes are tombstones, so a stale device cannot resurrect them.

## What the user does once
Open the app on each device/app where data was saved before (for the old data: `https://full-send.vercel.app` in the same browser or Farcaster/Coinbase webview) and tap **Turn on sync**. After that nothing else is needed on any device.
