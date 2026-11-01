# Full Send — End-to-end test plan

Rule for every scenario: **nothing is signed or sent without the tester tapping Confirm and approving in the wallet.** Use test wallets with small/no funds; never production keys.

## Automated
| Layer | Command | Covers |
|---|---|---|
| Unit / API | `pnpm test` | planners, guards, risk analysis, Permit2 typed data, rate limiter (memory + Upstash mock), API validation |
| Base fork (test keys) | `anvil --fork-url https://mainnet.base.org --port 8545` then `FORK_RPC=http://127.0.0.1:8545 pnpm vitest run tests/fork*.test.ts` | multi-transfer batch, insufficient gas, live LI.FI quote guard + swap, `eth_simulateV1` deltas/revert blocking, **local-key full signing flow**, **Permit2 approve-once → exact-amount signature → proxy swap, replay rejected** |
| Migrations | `DATABASE_URL=… pnpm db:migrate` twice (2nd run must be a no-op) | schema, RLS enabled |
| Lighthouse | `npx lighthouse <url> [--preset=desktop]` | mobile ≥ 90 target, desktop ≥ 95 |

## Manual (preview deploy, per wallet type)
Wallets: MetaMask (EOA, EIP-7702 "ready"), Coinbase Smart Wallet, Privy embedded, Farcaster mini-app wallet, Phantom (Solana).

1. **Connect / demo** — landing → connect; demo mode never prompts a wallet.
2. **Multi-send** — 3 recipients (0x, ENS, Basename) across 2 chains → review shows exact amounts, signature count, simulation deltas → reject in wallet = nothing sent; approve = statuses reach success with explorer links.
3. **Swap (EOA, Permit2 once)** — first swap of a token: Permit2 approval tx + permit signature + 1 tx. Second swap of same token: **signature + 1 tx, no approval**. Check signature request shows exact amount and ≤30 min deadline.
4. **Swap (smart wallet)** — approve+swap in one atomic prompt; Permit2 toggle hidden.
5. **Bridge** — cross-chain consolidate; status tracker until DONE; history row updates per chain.
6. **Solana** — SOL→Base USDC via LI.FI (Phantom signs one tx); SPL + Token-2022 send.
7. **Requests / Farcaster** — create request link, open embed in a Warpcast cast, pay from feed (review screen still required).
8. **Crews** — save crew, one-tap repeat → lands on review, never auto-sends.
9. **Grok copilot** — "send 5 usdc to vitalik.eth and jesse.base.eth" → draft only; risk flags shown for a poisoned look-alike address and a scam token.
10. **Schedules + push** — create a due schedule, enable notifications, run cron → push arrives; tapping opens review.
11. **History** — CSV export opens in a spreadsheet; per-chain status chips correct.
12. **Rate limit** — 30+ rapid `/api/ai` calls → 429; with Upstash set, limit holds across two browser sessions / instances.
13. **Failure paths** — paymaster down, quote expired (re-quote), wallet rejects network switch, RPC 429.
