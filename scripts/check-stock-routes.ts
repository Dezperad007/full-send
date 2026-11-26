/**
 * Verify every registry entry has a live route before listing it.
 *   pnpm tsx scripts/check-stock-routes.ts
 * EVM: LI.FI must know the token (it's routable). Solana: LI.FI quote USDC → mint must return a route.
 * Read-only: requests quotes only, never signs or sends anything.
 */
import { STOCKS } from "../src/features/app/lib/stocks";

const LIFI = "https://li.quest/v1";
const SOL_USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SOL_CHAIN = 1151111081099710;
const DUMMY_SOL = "5ZWj7a1f8tWkjBESHKgrLmXshuXxqeY9SYcfbshpAqPG"; // quote-only placeholder, never funded
const evmChain = { ethereum: 1, bsc: 56 } as const;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  let bad = 0;
  for (const s of STOCKS) for (const d of s.deployments) {
    let ok = false;
    try {
      if (d.chain === "solana") {
        const q = new URL(`${LIFI}/quote`);
        Object.entries({ fromChain: SOL_CHAIN, toChain: SOL_CHAIN, fromToken: SOL_USDC, toToken: d.address, fromAmount: "10000000", fromAddress: DUMMY_SOL }).forEach(([k, v]) => q.searchParams.set(k, String(v)));
        ok = (await fetch(q)).ok;
      } else {
        // v3.57: "LI.FI knows the token" was not enough (xStocks on EVM had no liquidity). Require a real $25 USDC quote
        // that keeps at least 90% of the value (the swap screen refuses anything worse).
        const usdc = d.chain === "ethereum" ? ["0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", 6] as const : ["0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", 18] as const;
        const q = new URL(`${LIFI}/quote`);
        Object.entries({ fromChain: evmChain[d.chain], toChain: evmChain[d.chain], fromToken: usdc[0], toToken: d.address, fromAmount: (25n * 10n ** BigInt(usdc[1])).toString(), fromAddress: "0x1111111111111111111111111111111111111111" }).forEach(([k, v]) => q.searchParams.set(k, String(v)));
        const r = await fetch(q);
        const j = r.ok ? ((await r.json()) as { estimate?: { toAmountUSD?: string } }) : null;
        ok = Number(j?.estimate?.toAmountUSD ?? 0) >= 22.5;
      }
    } catch { ok = false; }
    if (!ok) bad++;
    console.log(`${ok ? "OK  " : "FAIL"} ${s.symbol.padEnd(8)} ${d.chain.padEnd(8)} ${d.address}`);
    await sleep(400);
  }
  console.log(bad ? `\n${bad} deployment(s) without a route — remove or investigate before listing.` : "\nAll routes OK.");
  process.exit(bad ? 1 : 0);
}
main();
