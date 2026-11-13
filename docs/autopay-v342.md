# Auto-pay (v3.42) — how it works, how it was tested, how to turn it on

**Status in production: OFF.** `SCHEDULE_EXECUTOR_ENABLED` is unset/false and no spender key exists, so `/api/health` reports `autopay:false`, the app never offers Auto-pay, and due schedules stay reminders.

## What the user sees
1. *Schedule this send* → choose **Auto-pay** (only offered with a Coinbase Smart Wallet on Base, a repeating schedule, and a deployment where Auto-pay is on).
2. **Review Auto-pay** screen: token, cap per period, every recipient and amount, the schedule, the end date, how to revoke. Nothing is signed until **Approve & sign**.
3. One wallet signature per recipient (each permission is bound to ONE recipient).
4. Scheduled tab: **Auto-pay** badge, "ran N×", last failure (plain English), **Revoke Auto-pay** (onchain `revoke`, the wallet confirms), Pause (stops payments immediately), and an **Auto-pay history** list with tx links.
5. Push / Farcaster notification after each cron tick that executed, failed or found a revoked permission (generic text, no amounts or addresses).

## What is enforced where
| Guarantee | Enforced by |
|---|---|
| Never more than the cap per period; stops at the end date; revoke works | **Onchain** (Coinbase SpendPermissionManager) |
| Only the one signed recipient | Signed into the permission (`extraData` = recipient); **checked by our executor** before every spend and every forward |
| Exact scheduled amount (never above the signed allowance), run limits, expiry, paused/revoked | Executor guards (`executeSpend`) |
| A revoke in the wallet stops it | Executor reads `isRevoked` before spending and marks the plan revoked; the contract also refuses |

**Honest limit:** `spend()` pays the *spender* address and the executor then forwards to the recipient in a second transaction. The recipient is therefore not enforced by the contract. If the spender key leaked, an attacker could move up to one cap per period to any address until the permission ends or the user revokes. Keep the spender key server-only, keep it funded with a *small* amount of gas only, and use short end dates.
If the forward fails after the pull, the run is recorded as "forward pending" and the next run forwards only (never a second spend).

## Tests
* `tests/v342-autopay.test.ts` — guards, chain allowlist, notifications, approval copy, API (always runs).
* `tests/autopay-fork.test.ts`, `tests/autopay-fork-cron.test.ts` — **real** SpendPermissionManager + Coinbase Smart Wallet factory bytecode on a Base Sepolia fork:
  ```
  anvil --fork-url https://sepolia.base.org --chain-id 84532 --port 8546 &
  AUTOPAY_FORK_RPC=http://127.0.0.1:8546 AUTOPAY_TEST_SPENDER_FILE=/path/to/testnet-spender-key \
    npx vitest run --no-file-parallelism tests/autopay-fork.test.ts tests/autopay-fork-cron.test.ts
  ```
  Covers: smart wallet deploy + manager enabled, one signed approval, server verifies the ERC-1271 signature onchain, cron executes once, history, over-cap rejected (server **and** contract), wrong recipient/amount rejected, next period pays again, failed forward retried without a second spend, revoke stops it, in-app revoke drops the stored signature, mainnet-only executors refuse the test chain.

## Turning it on for real (Base mainnet)
1. Generate a **new** spender key (never reuse the testnet one). Fund that address with a small amount of ETH on Base (≈0.005 ETH is plenty; see gas below). Alternative: a paymaster — not wired in this release.
2. Vercel dashboard → Environment Variables (Production): `SCHEDULE_SPENDER_KEY=<key>`, `SCHEDULE_EXECUTOR_ENABLED=true`. Leave `SCHEDULE_EXECUTOR_CHAIN_IDS` unset (defaults to Base only). Optional: `NEXT_PUBLIC_RPC_BASE` to a paid/private RPC for reliability.
3. Redeploy, then check `/api/health` → `autopay:true`.
4. First live test with a small amount to your own second wallet, a 1-day cadence and a near end date; confirm one real Coinbase Smart Wallet signs the permission (extraData is non-empty) and that the Coinbase wallet UI accepts it.
5. Watch the spender's ETH balance; the executor refuses to run (and tells the user "temporarily out of gas") below ~0.00002 ETH.
