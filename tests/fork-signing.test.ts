// Full signing flow on a Base fork with a LOCAL TEST KEY (anvil default #1 — public, no real funds).
// Run: anvil --fork-url https://mainnet.base.org --port 8545 & FORK_RPC=http://127.0.0.1:8545 pnpm vitest run tests/fork-signing.test.ts
import { describe, expect, it } from "vitest";
import { createTestClient, createWalletClient, erc20Abi, formatUnits, http, maxUint256, parseAbi, parseEther, publicActions } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { buildTransferBatches } from "@/features/app/lib/calls";
import { checkQuote } from "@/features/app/lib/quote-guard";
import { simulateBatch } from "@/features/app/lib/simulate";
import { checkPermit, encodePermit2Call, PERMIT2, PERMIT2_PROXY, permit2ProxyAbi, permitDeadline, permitTypedData, type Permit2Leg } from "@/features/app/lib/permit2";
import type { TokenAsset } from "@/features/app/lib/types";

const RPC = process.env.FORK_RPC;
const acct = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const WETH = "0x4200000000000000000000000000000000000006" as const;
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
const R1 = "0x5e4d000000000000000000000000000000000011" as const;
const wethAbi = parseAbi(["function deposit() payable"]);

describe.skipIf(!RPC)("base fork — local-key signing flow", () => {
  const t = createTestClient({ chain: base, mode: "anvil", transport: http(RPC) }).extend(publicActions);
  const w = createWalletClient({ account: acct, chain: base, transport: http(RPC) });
  const mk = (o: Partial<TokenAsset>): TokenAsset => ({ id: "x", chain: "base", chainId: 8453, name: "", symbol: "ETH", decimals: 18, rawBalance: parseEther("10").toString(), balance: "10", balanceNum: 10, priceUsd: 1, valueUsd: 1, contractAddress: null, logoUrl: null, isNative: true, ...o });
  const send = async (to: `0x${string}`, data?: `0x${string}`, value?: bigint) => {
    const h = await w.sendTransaction({ to, data, value }); // signed locally, sent raw
    return t.waitForTransactionReceipt({ hash: h });
  };

  it("review → simulate → sign → confirm a transfer batch", async () => {
    await t.reset({ jsonRpcUrl: "https://mainnet.base.org" });
    await t.setBalance({ address: acct.address, value: parseEther("10") });
    expect((await send(WETH, undefined, parseEther("1"))).status).toBe("success"); // wrap via fallback
    const r = buildTransferBatches([
      { id: "a", asset: mk({}), amount: "0.1", recipient: { input: R1, address: R1, label: "", source: "address" } },
      { id: "b", asset: mk({ symbol: "WETH", contractAddress: WETH, isNative: false, rawBalance: parseEther("1").toString() }), amount: "0.5", recipient: { input: R1, address: R1, label: "", source: "address" } },
    ]);
    if (!r.ok) throw new Error("build");
    const sim = await simulateBatch(t, acct.address, r.batches[0]);
    expect(sim.blocked).toBe(false);
    for (const c of r.batches[0].calls) expect((await send(c.to, c.data, c.value)).status).toBe("success");
    expect(await t.readContract({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [R1] })).toBe(parseEther("0.5"));
  }, 60_000);

  it("Permit2: approve once, then exact-amount signature + one tx swaps WETH→USDC; replay reverts", async () => {
    await t.reset({ jsonRpcUrl: "https://mainnet.base.org" });
    await t.setBalance({ address: acct.address, value: parseEther("10") });
    const amount = parseEther("0.01");
    const q = await fetch(`https://li.quest/v1/quote?fromChain=8453&toChain=8453&fromToken=${WETH}&toToken=${USDC}&fromAmount=${amount}&fromAddress=${acct.address}&slippage=0.01`).then((r) => r.json());
    if (!q.transactionRequest) return console.warn("LI.FI unavailable", q.message);
    const tx = q.transactionRequest;
    expect(checkQuote({ fromChainId: 8453, fromToken: WETH, fromAmount: amount, receiver: acct.address, approvalAddress: q.estimate.approvalAddress, tx: { to: tx.to, data: tx.data, value: BigInt(tx.value).toString(), chainId: tx.chainId } }).ok).toBe(true);
    await t.reset({ jsonRpcUrl: "https://mainnet.base.org" });
    await t.setBalance({ address: acct.address, value: parseEther("10") });
    await w.writeContract({ address: WETH, abi: wethAbi, functionName: "deposit", value: parseEther("0.05") });
    // one-time approval to Permit2
    const ap = await w.writeContract({ address: WETH, abi: erc20Abi, functionName: "approve", args: [PERMIT2[8453], maxUint256] });
    expect((await t.waitForTransactionReceipt({ hash: ap })).status).toBe("success");

    const leg: Permit2Leg = { chainId: 8453, token: WETH, amount, deadline: permitDeadline(Date.now(), null), diamondCalldata: tx.data };
    expect(checkPermit(leg, { token: WETH, amount })).toBeNull();
    const nonce = await t.readContract({ address: PERMIT2_PROXY[8453], abi: permit2ProxyAbi, functionName: "nextNonce", args: [acct.address] });
    const sig = await acct.signTypedData(permitTypedData(leg, nonce)); // the one user signature
    const data = encodePermit2Call(leg, nonce, sig);
    const before = await t.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [acct.address] });
    const rc = await t.waitForTransactionReceipt({ hash: await w.sendTransaction({ to: PERMIT2_PROXY[8453], data, value: BigInt(tx.value), gas: 2_000_000n }) });
    expect(rc.status).toBe("success");
    const got = (await t.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [acct.address] })) - before;
    expect(got).toBeGreaterThanOrEqual(BigInt(q.estimate.toAmountMin));
    // exactly `amount` WETH left the wallet
    expect(await t.readContract({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [acct.address] })).toBe(parseEther("0.04"));
    // replaying the same signature fails (nonce consumed)
    await expect(w.sendTransaction({ to: PERMIT2_PROXY[8453], data, value: BigInt(tx.value), gas: 2_000_000n })).rejects.toThrow();
    console.log("permit2 swap 0.01 WETH →", formatUnits(got, 6), "USDC");
  }, 90_000);
});
