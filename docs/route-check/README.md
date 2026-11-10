# Route check — 2026-11-09 (branch `route-fixes`, not deployed)

Read-only: live quotes + `eth_call` simulations with state overrides. Nothing was signed or sent.

- `2026-11-09-app-matrix.log`: quotes through the live app's `/api/swap/quote` (same-chain matrix; the bridge part was cut off when LI.FI's keyless limit hit).
- `2026-11-09-direct-guard-sim.json`: 63 direct LI.FI quotes using the app's exact params, re-checked with the app's `checkQuote` / `checkSolQuote` and test-run with `eth_call`.

Re-run: `node scripts/route-check/direct.mjs scripts/route-check/cases-2026-11-09.json` then
`npx tsx scripts/route-check/guard-sim.mts /workspace/rc/direct.jsonl`.
Keyless LI.FI allows ~75 quotes per 2 h per IP. Set `LIFI_API_KEY` (free) in Vercel before real traffic.
