/**
 * Read-only: build a 5-recipient batch send (USDC + ETH on Base) with the app's own
 * buildTransferBatches, then simulate the whole batch with eth_simulateV1. Nothing is signed or sent.
 *   npx tsx scripts/audit/batch-send.mts
 */
import { buildTransferBatches } from "../../src/features/app/lib/calls";
import type { TokenAsset, TransferLine } from "../../src/features/app/lib/types";

const FROM = "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb"; // read-only holder, used only as simulated sender
const usdc: TokenAsset = { id: "base:usdc", chain: "base", chainId: 8453, name: "USD Coin", symbol: "USDC", decimals: 6, rawBalance: "1000000000000", balance: "1000000", balanceNum: 1e6, priceUsd: 1, valueUsd: 1e6, contractAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", logoUrl: null, isNative: false } as TokenAsset;
const eth: TokenAsset = { ...usdc, id: "base:native", symbol: "ETH", decimals: 18, rawBalance: "100000000000000000000", contractAddress: null, isNative: true } as TokenAsset;
const to = ["0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", "0x2222222222222222222222222222222222222222", "0x3333333333333333333333333333333333333333"] as const;
const lines: TransferLine[] = [
  ...to.map((a, i) => ({ id: `u${i}`, asset: usdc, recipient: { address: a, label: a.slice(0, 6) }, amount: "1.25" }) as TransferLine),
  ...to.slice(0, 2).map((a, i) => ({ id: `e${i}`, asset: eth, recipient: { address: a, label: a.slice(0, 6) }, amount: "0.0001" }) as TransferLine),
];
const b = buildTransferBatches(lines);
if (!b.ok) throw new Error(JSON.stringify(b.errors));
const calls = b.batches[0].calls.map((c) => ({ from: FROM, to: c.to, data: c.data, value: c.value ? `0x${c.value.toString(16)}` : undefined }));
const r = await fetch("https://base-rpc.publicnode.com", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_simulateV1", params: [{ blockStateCalls: [{ calls, stateOverrides: { [FROM]: { balance: "0x56BC75E2D63100000" } } }], validation: false }, "latest"] }) }).then((x) => x.json());
const res = r.result?.[0]?.calls ?? [];
console.log(`batches=${b.batches.length} calls=${calls.length} statuses=${res.map((c: { status: string }) => c.status).join(",")} ${res.length === calls.length && res.every((c: { status: string }) => c.status === "0x1") ? "PASS" : "FAIL"}`);
