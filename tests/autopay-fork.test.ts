// Auto-pay e2e against a Base Sepolia FORK (real deployed SpendPermissionManager + Coinbase Smart Wallet factory bytecode).
// Runs only with AUTOPAY_FORK_RPC=http://127.0.0.1:8546  (anvil --fork-url https://sepolia.base.org --chain-id 84532 --port 8546).
// Throwaway keys only. Optional AUTOPAY_TEST_SPENDER_FILE = path to the testnet spender key file (never printed).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, parseEther, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { toCoinbaseSmartAccount } from "viem/account-abstraction";
import { baseSepolia } from "viem/chains";
import { buildSpendPermission, SPEND_PERMISSION_MANAGER, smartWalletOwnerAbi, spendPermissionAbi, spendPermissionDomain, spendPermissionTypes, type Cadence } from "@/features/app/lib/schedule";
import { AutopayError, buildExecutor, runDue, type RunEvent } from "@/lib/server/schedule-runner";
import { memoryStore } from "@/lib/server/schedule-store";

const RPC = process.env.AUTOPAY_FORK_RPC;
const NATIVE = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" as const;
const manager = SPEND_PERMISSION_MANAGER;

describe.skipIf(!RPC)("auto-pay · Base Sepolia fork e2e", () => {
  const transport = http(RPC);
  const pub = createPublicClient({ chain: baseSepolia, transport });
  const tc = createTestClient({ chain: baseSepolia, mode: "anvil", transport });
  const owner = privateKeyToAccount(generatePrivateKey());
  const spenderKey = (process.env.AUTOPAY_TEST_SPENDER_FILE ? readFileSync(process.env.AUTOPAY_TEST_SPENDER_FILE, "utf8").trim() : generatePrivateKey()) as Hex;
  const spender = privateKeyToAccount(spenderKey);
  const wallet = createWalletClient({ account: spender, chain: baseSepolia, transport });
  const ownerWallet = createWalletClient({ account: owner, chain: baseSepolia, transport });
  const recipient = privateKeyToAccount(generatePrivateKey()).address;
  const other = privateKeyToAccount(generatePrivateKey()).address;
  const AMOUNT = parseEther("0.01");
  const exec = buildExecutor(spender, () => ({ pub, wallet }) as never, (id) => id === 84532);
  const store = memoryStore();
  const events: RunEvent[] = [];
  let sp: ReturnType<typeof buildSpendPermission>;
  let sig: Hex;
  let smart: Awaited<ReturnType<typeof toCoinbaseSmartAccount>>;
  const cadence: Cadence = { freq: "weekly", weekday: 5, hourUtc: 15 };
  const bal = (a: Hex) => pub.getBalance({ address: a });
  const tick = async (id: string, patch: object = {}) => {
    await store.update(id, { nextRunAt: 1, status: "active", ...patch });
    return runDue(store, Date.now(), exec, 50, async (e) => { events.push(e); });
  };

  it("setup: smart wallet deployed, funded, manager enabled, ONE signed approval", async () => {
    await tc.setBalance({ address: owner.address, value: parseEther("1") });
    await tc.setBalance({ address: spender.address, value: parseEther("1") });
    smart = await toCoinbaseSmartAccount({ client: pub, owners: [owner], version: "1.1" });
    const { factory, factoryData } = await smart.getFactoryArgs();
    const h = await ownerWallet.sendTransaction({ to: factory, data: factoryData });
    expect((await pub.waitForTransactionReceipt({ hash: h })).status).toBe("success");
    await tc.setBalance({ address: smart.address, value: parseEther("1") });
    // the wallet must list the manager as an owner before it can be charged
    const add = await ownerWallet.writeContract({ address: smart.address, abi: smartWalletOwnerAbi, functionName: "addOwnerAddress", args: [manager] });
    await pub.waitForTransactionReceipt({ hash: add });
    expect(await pub.readContract({ address: smart.address, abi: smartWalletOwnerAbi, functionName: "isOwnerAddress", args: [manager] })).toBe(true);

    const blk = await pub.getBlock();
    const start = Number(blk.timestamp) - 60;
    sp = buildSpendPermission({ account: smart.address, spender: spender.address, token: NATIVE, amount: AMOUNT, cadence, start, end: start + 30 * 86400, salt: 7n, recipient });
    sig = await smart.signTypedData({ domain: spendPermissionDomain(84532), types: spendPermissionTypes, primaryType: "SpendPermission", message: sp });
    await store.insert({
      id: "s1", owner: smart.address.toLowerCase(), mode: "permission", label: "e2e", chainId: 84532, token: NATIVE.toLowerCase(), tokenSymbol: "ETH", decimals: 18,
      amount: AMOUNT.toString(), recipient: recipient.toLowerCase(), recipientLabel: "r", cadence, expiresAt: sp.end, nextRunAt: 1, maxRuns: null,
      permission: { signature: sig, data: { ...sp, allowance: sp.allowance.toString(), salt: sp.salt.toString() } },
    });
  });

  it("cron executes once: recipient receives exactly the amount, history + runs updated", async () => {
    const before = await bal(recipient);
    const b0 = await pub.getBlockNumber();
    const rep = await tick("s1");
    expect(rep.map((r) => r.outcome)).toEqual(["executed"]);
    // gas actually used by the spender's txs on this first run (approveWithSignature, spend, forward)
    const gas: bigint[] = [];
    for (let n = b0 + 1n; n <= (await pub.getBlockNumber()); n++) {
      const b = await pub.getBlock({ blockNumber: n, includeTransactions: true });
      for (const t of b.transactions) if (t.from.toLowerCase() === spender.address.toLowerCase()) gas.push((await pub.getTransactionReceipt({ hash: t.hash })).gasUsed);
    }
    console.log("AUTOPAY_GAS_FIRST_RUN", gas.map(String).join(","));
    expect(gas).toHaveLength(3);
    expect((await bal(recipient)) - before).toBe(AMOUNT);
    const row = (await store.get("s1"))!;
    expect(row.runs).toBe(1);
    expect(row.lastTx).toMatch(/^0x/);
    expect(events.at(-1)).toMatchObject({ status: "executed", amount: AMOUNT.toString() });
  });

  it("cap enforced: a second pull in the same period is rejected (server guard AND the contract)", async () => {
    const before = await bal(recipient);
    const rep = await tick("s1");
    expect(rep[0]).toMatchObject({ outcome: "failed", code: "CAP" });
    expect(await bal(recipient)).toBe(before);
    // bypass the server entirely: the manager itself refuses over-allowance and repeat spends
    await expect(pub.call({ account: spender.address, to: manager, data: encodeFunctionData({ abi: spendPermissionAbi, functionName: "spend", args: [sp, AMOUNT * 2n] }) })).rejects.toThrow();
    await expect(pub.call({ account: spender.address, to: manager, data: encodeFunctionData({ abi: spendPermissionAbi, functionName: "spend", args: [sp, AMOUNT] }) })).rejects.toThrow();
  });

  it("wrong recipient / amount rejected before anything moves", async () => {
    const before = await bal(recipient), beforeOther = await bal(other);
    const rep = await tick("s1", { recipient: other.toLowerCase() });
    expect(rep[0]).toMatchObject({ outcome: "failed", code: "GUARD" });
    expect(rep[0].detail).toMatch(/bound/);
    const rep2 = await tick("s1", { recipient: recipient.toLowerCase(), amount: (AMOUNT * 2n).toString() });
    expect(rep2[0]).toMatchObject({ outcome: "failed", code: "GUARD" });
    expect(await bal(recipient)).toBe(before);
    expect(await bal(other)).toBe(beforeOther);
    await store.update("s1", { amount: AMOUNT.toString(), recipient: recipient.toLowerCase() });
  });

  it("next period pays again (cap is per period)", async () => {
    await tc.increaseTime({ seconds: 8 * 86400 });
    await tc.mine({ blocks: 1 });
    const before = await bal(recipient);
    const rep = await tick("s1");
    expect(rep[0].outcome).toBe("executed");
    expect((await bal(recipient)) - before).toBe(AMOUNT);
    expect((await store.get("s1"))!.runs).toBe(2);
  });

  it("a failed forward is retried WITHOUT a second spend", async () => {
    await tc.increaseTime({ seconds: 8 * 86400 });
    await tc.mine({ blocks: 1 });
    await tc.setCode({ address: recipient, bytecode: "0x60006000fd" }); // recipient contract that reverts on receive
    const walletBefore = await bal(smart.address);
    const rep = await tick("s1");
    expect(rep[0]).toMatchObject({ outcome: "failed", code: "FORWARD_PENDING" });
    const pulled = walletBefore - (await bal(smart.address));
    expect(pulled).toBe(AMOUNT);
    expect(((await store.get("s1"))!.permission as { pendingForward?: unknown }).pendingForward).toBeTruthy();
    await tc.setCode({ address: recipient, bytecode: "0x" });
    const rBefore = await bal(recipient);
    const rep2 = await tick("s1");
    expect(rep2[0].outcome).toBe("executed");
    expect((await bal(recipient)) - rBefore).toBe(AMOUNT);
    expect(walletBefore - (await bal(smart.address))).toBe(AMOUNT); // still only ONE pull for this period
    expect(((await store.get("s1"))!.permission as { pendingForward?: unknown }).pendingForward).toBeUndefined();
  });

  it("revoke stops it: onchain revoke → executor refuses, schedule marked revoked, nothing moves", async () => {
    await tc.increaseTime({ seconds: 8 * 86400 });
    await tc.mine({ blocks: 1 });
    const data = encodeFunctionData({ abi: spendPermissionAbi, functionName: "revoke", args: [sp] });
    // the smart wallet itself calls manager.revoke (in the app: the user's wallet transaction)
    const h = await ownerWallet.writeContract({ address: smart.address, abi: [{ type: "function", name: "execute", stateMutability: "payable", inputs: [{ name: "target", type: "address" }, { name: "value", type: "uint256" }, { name: "data", type: "bytes" }], outputs: [] }], functionName: "execute", args: [manager, 0n, data] });
    await pub.waitForTransactionReceipt({ hash: h });
    expect(await pub.readContract({ address: manager, abi: spendPermissionAbi, functionName: "isRevoked", args: [sp] })).toBe(true);
    const before = await bal(recipient), walletBefore = await bal(smart.address);
    const rep = await tick("s1");
    expect(rep[0]).toMatchObject({ outcome: "failed", code: "REVOKED" });
    expect((await store.get("s1"))!.status).toBe("revoked");
    expect(events.at(-1)?.status).toBe("revoked");
    expect(await bal(recipient)).toBe(before);
    expect(await bal(smart.address)).toBe(walletBefore);
    // and even a direct spend by the spender key now reverts onchain
    await expect(pub.call({ account: spender.address, to: manager, data: encodeFunctionData({ abi: spendPermissionAbi, functionName: "spend", args: [sp, AMOUNT] }) })).rejects.toThrow();
    // a revoked schedule is never picked up again
    expect(await runDue(store, Date.now(), exec)).toEqual([]);
  });

  it("chain allowlist: mainnet-only executors refuse the test chain", async () => {
    const mainnetOnly = buildExecutor(spender, () => ({ pub, wallet }) as never, (id) => id === 8453);
    const row = (await store.get("s1"))!;
    await expect(mainnetOnly(row)).rejects.toBeInstanceOf(AutopayError);
  });
});
