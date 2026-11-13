# Referral attribution + points (v3.46)

Server-side only and invisible in the UI. No endpoint reads or exposes any of it (the only referral routes remain `POST /api/referrals`, `GET /api/referrals` (own click count) and `POST /api/referrals/click`).

## Flow
1. `/?ref=CODE` (also the Farcaster embed launch URL) → `captureReferral()` stores the code once per device (`localStorage`, `sessionStorage` fallback).
2. On the next verified sign-in (`/api/auth/link` for Privy/Farcaster, `/api/auth/session` for wallet signatures) the client sends `ref`; after a successful sign-in it deletes it (one wallet per device at most).
3. Server (`src/lib/server/referral-attribution.ts`), best effort, never blocks or fails sign-in, 3.5 s budget:
   - marks the wallet in `si_wallet_seen`; only a first sighting with no stored app data counts as "new";
   - the code must exist in `si_referrals` (the HMAC can't be reversed); no self-referral; throwaway/burn/repeating wallets and the owner's own wallets are ignored; a referrer over 100 new attributions/24h gets `held` rows (no points, for review);
   - writes `si_referral_attributions` (PK = referred wallet → first touch, immutable) and a `signup` event.
4. Transactions: after a sync push (`/api/sync` POST) the wallet's new **successful** history lines (sends, batch sends, swaps, bridges, sweeps), and on sync pull (at most every 10 min per wallet) its executed Auto-pay runs (`scheduled`, read from `si_autopay_runs`; nothing in Auto-pay changed), are each verified onchain and written once, deduped by chain + tx hash across the whole ledger:
   - receipt status = success; mined after the attribution (2 min skew); the wallet itself sent it (tx `from`, an ERC-20 `Transfer` *from* it, or its ERC-4337 `UserOperationEvent`). Receiving a transfer never counts. Auto-pay txs (server-originated) skip only the sender check;
   - at most 8 verifications per push and 60 per wallet per hour; txs before the attribution are ignored without any RPC call.
   - Limit: a history row is client-reported, so "went through the app" = the app recorded it + the onchain facts above; it isn't cryptographic proof.

## Tables (all FORCE RLS; revoked from anon/authenticated/public; policy for `fullsend_app` only; no views)
- `si_wallet_seen(owner, first_seen_at)`: backfilled with every wallet already in `si_wallet_data`, `si_schedules`, `si_autopay_runs`, `si_push_subs`, `si_referrals`, `si_alert_prefs`.
- `si_referral_attributions(referred PK, referrer, code, status active|held, attributed_at)`.
- `si_referral_events(id, referred, referrer, kind signup|tx, tx_kind send|batch_send|swap|bridge|sweep|scheduled, points, base_points, vol_points, bonus_points, is_first, rule_v, dedupe_key, tx, chain_id, usd_est, usd_basis, occurred_at, created_at)`. `occurred_at` is block time for tx rows. **`usd_est` is an estimate**: the app's own USD value when it recorded the history line (`usd_basis = app_history`) or the exact amount for stablecoin Auto-pay (`stable_amount`); NULL when unknown. Unique: `(referred, kind, dedupe_key)` and `(chain_id, tx)`.

## Points schedule (`REFERRAL_RULES`, v1)
signup 10 · each tx 5 · first points-earning tx +50 · volume 1 per $100 est., max 20/wallet/UTC day · max 10 points-earning txs/wallet/UTC day (more are recorded with 0) · a tx with a known value under $1 earns 0. `points` on each row is what was awarded under `rule_v`; change the schedule in code and bump `v` (old rows keep their score; recompute from `base_points/vol_points/bonus_points` or re-score from `usd_est`, `kind` and `is_first` if you ever want to).

## Leaderboard SQL (run in the Supabase SQL editor / MCP; the tables are not reachable from the Data API)
```sql
-- By referrer: referred wallets, active referred wallets (>=1 verified tx), tx count, est. volume, points
select a.referrer,
       count(distinct a.referred)                              as referred_wallets,
       count(distinct e.referred) filter (where e.kind = 'tx') as active_referred,
       count(*)                   filter (where e.kind = 'tx') as tx_count,
       coalesce(sum(e.usd_est)    filter (where e.kind = 'tx'), 0) as est_volume_usd,   -- estimate
       coalesce(sum(e.points), 0)                              as points
from si_referral_attributions a
left join si_referral_events e on e.referred = a.referred
where a.status = 'active'
group by a.referrer
order by points desc, tx_count desc;

-- Same, last 30 days of activity only
select a.referrer, count(distinct e.referred) as active_30d, count(*) as tx_30d, coalesce(sum(e.points),0) as points_30d
from si_referral_attributions a join si_referral_events e on e.referred = a.referred
where a.status = 'active' and e.occurred_at > now() - interval '30 days'
group by 1 order by points_30d desc;

-- What kinds of transactions each referrer's people make
select a.referrer, e.tx_kind, count(*) as n, coalesce(sum(e.usd_est),0) as est_volume_usd
from si_referral_attributions a join si_referral_events e on e.referred = a.referred and e.kind = 'tx'
group by 1,2 order by 1, n desc;

-- Held attributions to review (referrer over the daily cap)
select referrer, count(*) from si_referral_attributions where status = 'held' group by 1 order by 2 desc;
```
Join to `si_referrals` on `owner = referrer` for the code. Addresses are stored lowercase.
