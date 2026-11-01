# Full Send v2 — Security review (Oct 28, 2026)

## Invariants
- **The app never signs for the user.** Every transaction (EVM and Solana) is built client-side, shown on a review screen, and signed in the user's wallet only after they tick "I checked every recipient, amount and route". There is no auto-sign path.
- **No secrets in the client bundle.** API keys (xAI, Neynar, CoinGecko, Alchemy, LI.FI, paymaster, Solana RPC) are server-only and read through `src/config/private-config.ts`. `NEXT_PUBLIC_*` holds only public ids.
- **The server never holds user funds.** The only server key is the optional `SCHEDULE_SPENDER_KEY`, and it can act only within spend permissions the user granted on-chain (capped token, amount and period). It is off unless `SCHEDULE_EXECUTOR_ENABLED=true`.
- **The Farcaster manifest** (`/.well-known/farcaster.json`) and its accountAssociation are unchanged.

## Controls by surface
| Surface | Controls |
|---|---|
| Swaps (LI.FI) | Quote guard: `to` must be the verified LI.FI diamond, approvals are exact-amount, and the receiver is checked inside the calldata (EVM address or Solana pubkey). Quotes expire. |
| Review / simulation | Per-call simulation with balance deltas. Block-level flags disable Confirm, warnings need extra acknowledgement, and large or risky sends need extra ticks. |
| Paymaster proxy `/api/paymaster` | Method allowlist (`pm_getPaymasterStubData/Data`), chain allowlist, canonical EntryPoints only, sender format check, client `context` replaced server-side, rate-limited. The upstream URL and key stay server-side. |
| Signed links `/r/[token]` | HMAC-SHA256 with `LINK_SECRET` and constant-time compare. They expire (≤30 days), use a strict zod payload and a sanitized memo (control, bidi and URL-like text stripped). Verification fails closed without a secret. The payer still reviews and signs. |
| Schedules | Wallet-signed (SIWE-style) login issues an HMAC-signed bearer session token (`SESSION_SECRET`). It is a header, not a cookie, so it is CSRF-immune inside the mini-app iframe. Owner-scoped queries, per-owner cap, `CRON_SECRET` bearer on the cron route. Reminder-only by default. |
| Solana | Unsigned tx built in the browser and signed by the user's wallet. `/api/solana/send` only relays already-signed base64 (size-limited, rate-limited, same-origin). Recipient validation rejects EVM addresses and self. Token-2022 sends are refused. |
| Launch cards `/launch` | Strictly parsed numeric/enum params, no free text. Amount hidden unless the user opts in. noindex. |
| API routes generally | zod validation, same-origin check (cross-origin returns 403), per-IP rate limits, upstream timeouts, no stack traces in responses. |

## Findings
| Severity | Finding | Status |
|---|---|---|
| High (dependency) | 2 advisories in transitive `zod@3` (pulled by a dependency, not used by app code) | Accepted; app uses zod 4. Re-check on dependency updates. |
| Medium | Legacy `NEXT_PUBLIC_PAYMASTER_URL` would expose a keyed paymaster URL | Documented as discouraged; use `PAYMASTER_URL` + the proxy. |
| Medium | In-memory rate limiter is per-instance on serverless | Acceptable for a preview. Use Upstash/Vercel KV for production. |
| Medium | `SCHEDULE_SPENDER_KEY` is a hot key if the executor is enabled | Off by default. Limited by on-chain spend permissions. Store as a Vercel encrypted env var and rotate it. |
| Low | Public Solana RPC is rate-limited and could return stale blockhashes | Set `SOLANA_RPC_URL` to a dedicated provider. |
| Low | Simulation coverage depends on RPC support for `eth_simulateV1`, with a fallback to per-call `eth_call` | Missing support is surfaced to the user as a warning. |
| Info | Cron runs daily on Hobby, so schedules are day-granular | Documented. |

## Reporting
Contact the owner (FID 901823) privately. Do not open public issues for vulnerabilities.
