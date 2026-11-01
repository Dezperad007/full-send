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
        ok = (await fetch(`${LIFI}/token?chain=${evmChain[d.chain]}&token=${d.address}`)).ok;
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
