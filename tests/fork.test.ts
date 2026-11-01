// Runs only with FORK_RPC=http://127.0.0.1:8545 (anvil --fork-url https://mainnet.base.org). Test keys only.
import { describe, expect, it } from "vitest";
import { createTestClient, http, publicActions, walletActions, erc20Abi, parseEther, formatUnits } from "viem";
import { base } from "viem/chains";
import { buildTransferBatches } from "@/features/app/lib/calls";
import { checkQuote } from "@/features/app/lib/quote-guard";
import { simulateBatch, NATIVE } from "@/features/app/lib/simulate";
import type { TokenAsset } from "@/features/app/lib/types";

const RPC = process.env.FORK_RPC;
const ME = "0x5e4d000000000000000000000000000000005e4d" as const; // fresh impersonated test address
const WETH = "0x4200000000000000000000000000000000000006" as const;
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
const R1 = "0x5e4d000000000000000000000000000000000001" as const, R2 = "0x5e4d000000000000000000000000000000000002" as const;

describe.skipIf(!RPC)("base fork", () => {
  const c = createTestClient({ chain: base, mode: "anvil", transport: http(RPC) }).extend(publicActions).extend(walletActions);
  const mk = (o: Partial<TokenAsset>): TokenAsset => ({ id: "x", chain: "base", chainId: 8453, name: "", symbol: "ETH", decimals: 18, rawBalance: parseEther("100").toString(), balance: "100", balanceNum: 100, priceUsd: 1, valueUsd: 1, contractAddress: null, logoUrl: null, isNative: true, ...o });

  it("setup", async () => { await c.setBalance({ address: ME, value: parseEther("100") }); await c.impersonateAccount({ address: ME }); });

  it("executes a built native + ERC20 batch exactly", async () => {
    await c.sendTransaction({ account: ME, to: WETH, value: parseEther("2") }); // wrap → WETH
    const weth = mk({ symbol: "WETH", contractAddress: WETH, isNative: false, rawBalance: parseEther("2").toString() });
    const r = buildTransferBatches([
      { id: "a", asset: mk({}), amount: "0.25", recipient: { input: R1, address: R1, label: "", source: "address" } },
      { id: "b", asset: weth, amount: "1.5", recipient: { input: R2, address: R2, label: "", source: "address" } },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const before1 = await c.getBalance({ address: R1 });
    const before2 = await c.readContract({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [R2] });
    for (const call of r.batches[0].calls) {
      const h = await c.sendTransaction({ account: ME, to: call.to, data: call.data, value: call.value });
      expect((await c.waitForTransactionReceipt({ hash: h })).status).toBe("success");
    }
    expect((await c.getBalance({ address: R1 })) - before1).toBe(parseEther("0.25"));
    expect((await c.readContract({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [R2] })) - before2).toBe(parseEther("1.5"));
  });

  it("insufficient gas surfaces as a mapped error", async () => {
    const poor = "0x000000000000000000000000000000000000bEEF";
    await c.setBalance({ address: poor, value: 1n });
    await c.impersonateAccount({ address: poor });
    await expect(c.sendTransaction({ account: poor, to: R1, value: 1n })).rejects.toThrow(/insufficient funds/i);
  });

  it("a live LI.FI ETH→USDC quote passes the guard and simulates on the fork", async () => {
    await c.reset({ jsonRpcUrl: "https://mainnet.base.org" });
    const q = await fetch(`https://li.quest/v1/quote?fromChain=8453&toChain=8453&fromToken=0x0000000000000000000000000000000000000000&toToken=${USDC}&fromAmount=${parseEther("0.01")}&fromAddress=${ME}&slippage=0.01`).then((r) => r.json());
    if (!q.transactionRequest) return console.warn("LI.FI unavailable", q.message);
    const tx = q.transactionRequest;
    expect(checkQuote({ fromChainId: 8453, fromToken: "0x0000000000000000000000000000000000000000", fromAmount: parseEther("0.01"), receiver: ME, approvalAddress: null, tx: { to: tx.to, data: tx.data, value: BigInt(tx.value).toString(), chainId: tx.chainId } }).ok).toBe(true);
    await c.reset({ jsonRpcUrl: "https://mainnet.base.org" }); // re-fork at head so quote state matches
    await c.setBalance({ address: ME, value: parseEther("100") }); await c.impersonateAccount({ address: ME });
    const before = await c.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [ME] });
    const h = await c.sendTransaction({ account: ME, to: tx.to, data: tx.data, value: BigInt(tx.value), gas: 2_000_000n });
    expect((await c.waitForTransactionReceipt({ hash: h })).status).toBe("success");
    const got = (await c.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [ME] })) - before;
    expect(got).toBeGreaterThanOrEqual(BigInt(q.estimate.toAmountMin));
    console.log("swapped 0.01 ETH →", formatUnits(got, 6), "USDC");
  }, 60_000);

  it("simulates a batch with eth_simulateV1: predicted deltas, and blocks a revert", async () => {
    await c.reset({ jsonRpcUrl: "https://mainnet.base.org" });
    await c.setBalance({ address: ME, value: parseEther("5") });
    const eth = mk({ rawBalance: parseEther("5").toString() });
    const ok = buildTransferBatches([{ id: "a", asset: eth, amount: "1", recipient: { input: R1, address: R1, label: "", source: "address" } }]);
    if (!ok.ok) throw new Error("build");
    const sim = await simulateBatch(c, ME, ok.batches[0]);
    expect(sim.method).toBe("simulateV1");
    expect(sim.blocked).toBe(false);
    const d = sim.deltas.find((x) => x.token === NATIVE)!;
    expect(d.diff).toBeLessThanOrEqual(-parseEther("1"));
    // USDC transfer with zero USDC balance → revert → blocked
    const usdc = mk({ symbol: "USDC", decimals: 6, contractAddress: USDC, isNative: false, rawBalance: "1000000" });
    const bad = buildTransferBatches([{ id: "b", asset: usdc, amount: "1", recipient: { input: R2, address: R2, label: "", source: "address" } }]);
    if (!bad.ok) throw new Error("build");
    const s2 = await simulateBatch(c, ME, bad.batches[0]);
    expect(s2.blocked).toBe(true);
    expect(s2.flags[0].code).toBe("revert");
    console.log("sim:", sim.method, sim.deltas.map((x) => `${x.symbol} ${x.diff}`), "| revert:", s2.flags[0].message);
  }, 60_000);
});
