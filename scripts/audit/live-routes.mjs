/**
 * Read-only live audit: fetch real LI.FI quotes through the app's own /api/swap/quote
 * (server guard applies), then simulate approve+swap on the SOURCE chain with
 * eth_simulateV1 (no signing, no keys, nothing broadcast).
 * Usage: BASE=http://localhost:3177 node scripts/audit/live-routes.mjs
 */
import { encodeAbiParameters, keccak256, encodeFunctionData, parseAbi, formatUnits } from "viem";
const BASE = process.env.BASE ?? "http://localhost:3177";
const RPC = { 1: "https://ethereum-rpc.publicnode.com", 8453: "https://base-rpc.publicnode.com", 42161: "https://arbitrum-one-rpc.publicnode.com", 10: "https://optimism-rpc.publicnode.com", 137: "https://polygon-bor-rpc.publicnode.com" };
const N = "0x0000000000000000000000000000000000000000";
const USDC = { 1: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", 8453: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", 42161: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", 10: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85", 137: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359" };
const DAI_BASE = "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb", DEGEN = "0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed";
// ->native legs pay an EOA (vault holders are contracts without receive()).
// Read-only holders (protocol vaults) used only as simulated senders.
const HOLDER = { 1: "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb", 8453: "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb", 42161: "0x724dc807b04555b71ed48a6896b6F41593b8C637", 10: "0x38d693cE1dF5AaDF7bC62595A37D667aD57922e5", 137: "0xA4D94019934D8333Ef880ABFFbF2FDd611C762BD" };
const RECIP = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";
const erc = parseAbi(["function approve(address,uint256)", "function balanceOf(address) view returns (uint256)"]);
async function rpc(chain, method, params) {
  const r = await fetch(RPC[chain], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  return r.json();
}
const cases = [
  ["same-chain swap ETH→USDC (Base)", 8453, 8453, N, USDC[8453], "2000000000000000", null, true],
  ["same-chain swap USDC→ETH (Base, exact approve)", 8453, 8453, USDC[8453], N, "5000000", RECIP, false],
  ["same-chain swap USDC→DEGEN (Base)", 8453, 8453, USDC[8453], DEGEN, "5000000", null, false],
  ["multi-token leg DAI→ETH (Base)", 8453, 8453, DAI_BASE, N, "5000000000000000000", RECIP, false],
  ["cross-chain swap USDC Base→ETH Arbitrum", 8453, 42161, USDC[8453], N, "10000000", null, false],
  ["cross-chain swap ETH Arbitrum→USDC Optimism", 42161, 10, N, USDC[10], "3000000000000000", null, true],
  ["cross-chain send USDC Base→recipient Arbitrum", 8453, 42161, USDC[8453], USDC[42161], "10000000", RECIP, false],
  ["cross-chain send USDC Polygon→recipient Base", 137, 8453, USDC[137], USDC[8453], "10000000", RECIP, false],
  ["cross-chain send ETH Ethereum→recipient Base", 1, 8453, N, N, "5000000000000000", RECIP, true],
];
const rows = [];
for (const [name, fc, tc, ft, tt, amt, to, native] of cases) {
  const from = native ? "0x1111111111111111111111111111111111111111" : HOLDER[fc];
  const t0 = Date.now();
  const res = await fetch(`${BASE}/api/swap/quote`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fromChainId: fc, toChainId: tc, fromToken: ft, toToken: tt, fromAmount: amt, fromAddress: from, ...(to ? { toAddress: to } : {}) }) });
  const q = await res.json();
  if (!res.ok) { rows.push({ name, quote: `FAIL ${res.status} ${q.error}` }); continue; }
  const calls = [];
  if (ft !== N) calls.push({ from, to: ft, data: encodeFunctionData({ abi: erc, functionName: "approve", args: [q.approvalAddress, BigInt(amt)] }) });
  calls.push({ from, to: q.tx.to, data: q.tx.data, value: "0x" + BigInt(q.tx.value).toString(16) });
  let stateOverrides = native ? { [from]: { balance: "0x56BC75E2D63100000" } } : undefined;
  // Bridged OZ ERC20 (DAI on Base): balances mapping at slot 0 → give the simulated sender a balance.
  if (ft === DAI_BASE) stateOverrides = { [ft]: { stateDiff: { [keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [from, 0n]))]: "0x" + (10n ** 21n).toString(16).padStart(64, "0") } } };
  const sim = await rpc(fc, "eth_simulateV1", [{ blockStateCalls: [{ calls, stateOverrides }], validation: false }, "latest"]);
  const results = sim.result?.[0]?.calls ?? [];
  const simOk = results.length === calls.length && results.every((c) => c.status === "0x1");
  const gas = results.map((c) => parseInt(c.gasUsed, 16)).join("+");
  rows.push({ name, quote: `OK ${q.tool}`, out: `${formatUnits(BigInt(q.toAmount), q.toDecimals)} ${q.toSymbol} (min ${formatUnits(BigInt(q.toAmountMin), q.toDecimals)})`, minRatio: (Number(q.toAmountMin) / Number(q.toAmount)).toFixed(4), gasUsd: q.gasUsd.toFixed(3), feeUsd: q.feeUsd.toFixed(3), approve: q.approvalAddress, sim: sim.error ? `RPC ${sim.error.message.slice(0, 60)}` : simOk ? `PASS gas ${gas}` : `REVERT ${JSON.stringify(results.map((c) => c.status + (c.error?.message ?? "")).slice(0, 3)).slice(0, 120)}`, ms: Date.now() - t0 });
}
console.log(JSON.stringify(rows, null, 1));
