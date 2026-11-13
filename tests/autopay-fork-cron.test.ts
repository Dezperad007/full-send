// Full-route e2e on a Base Sepolia FORK: POST /api/schedules (server verifies the wallet's ERC-1271 signature onchain) →
// cron route executes → history API → revoke → cron stops. Needs AUTOPAY_FORK_RPC + AUTOPAY_TEST_SPENDER_FILE (key file, never printed).
import { describe, expect, it, vi } from "vitest";

const env = await vi.hoisted(async () => {
  const { readFileSync } = await import("node:fs");
  const f = process.env.AUTOPAY_TEST_SPENDER_FILE;
  if (process.env.AUTOPAY_FORK_RPC && f) {
    process.env.SCHEDULE_SPENDER_KEY = readFileSync(f, "utf8").trim();
    process.env.SCHEDULE_EXECUTOR_ENABLED = "true";
    process.env.SCHEDULE_EXECUTOR_CHAIN_IDS = "84532";
    process.env.RPC_BASE_SEPOLIA = process.env.AUTOPAY_FORK_RPC;
  }
  process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef";
  process.env.CRON_SECRET = "cron-secret-0123456789";
  return { on: !!(process.env.AUTOPAY_FORK_RPC && f) };
});

import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, parseEther } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { toCoinbaseSmartAccount } from "viem/account-abstraction";
import { baseSepolia } from "viem/chains";
import { buildSpendPermission, SPEND_PERMISSION_MANAGER, smartWalletOwnerAbi, spendPermissionAbi, spendPermissionDomain, spendPermissionTypes } from "@/features/app/lib/schedule";
import { issueSession } from "@/lib/server/session";
import { _setStore, memoryStore } from "@/lib/server/schedule-store";
import { _setRunStore, memoryRunStore } from "@/lib/server/autopay-runs";
import { _resetRateLimits } from "@/lib/server/guard";

const RPC = process.env.AUTOPAY_FORK_RPC!;
const NATIVE = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" as const;

describe.skipIf(!env.on)("auto-pay · full API route e2e on Base Sepolia fork", async () => {
  const { POST, GET } = await import("@/app/api/schedules/route");
  const { PATCH } = await import("@/app/api/schedules/[id]/route");
  const { GET: RUNS } = await import("@/app/api/schedules/runs/route");
  const { GET: CRON } = await import("@/app/api/cron/schedules/route");
  const { spenderAddress } = await import("@/lib/server/schedule-runner");
  const transport = http(RPC);
  const pub = createPublicClient({ chain: baseSepolia, transport });
  const tc = createTestClient({ chain: baseSepolia, mode: "anvil", transport });
  const owner = privateKeyToAccount(generatePrivateKey());
  const ownerWallet = createWalletClient({ account: owner, chain: baseSepolia, transport });
  const recipient = privateKeyToAccount(generatePrivateKey()).address;
  const AMOUNT = parseEther("0.005");
  const cadence = { freq: "weekly", weekday: 5, hourUtc: 15 } as const;
  const req = (path: string, init: { method?: string; body?: unknown; who: string }) =>
    new Request(`https://app.test${path}`, { method: init.method ?? "GET", headers: { host: "app.test", "x-real-ip": Math.random().toString(), "content-type": "application/json", authorization: `Bearer ${issueSession("test-session-secret-0123456789abcdef", init.who)}` }, body: init.body ? JSON.stringify(init.body) : undefined });
  const cron = () => CRON(new Request("https://app.test/api/cron/schedules", { headers: { authorization: "Bearer cron-secret-0123456789" } })).then((r) => r.json());
  let who = "" as `0x${string}`;
  let id = "";
  let sp: ReturnType<typeof buildSpendPermission>;

  it("approval is accepted by the server (signature checked onchain) and nothing moves yet", async () => {
    _setStore(memoryStore()); _setRunStore(memoryRunStore()); _resetRateLimits();
    const smart = await toCoinbaseSmartAccount({ client: pub, owners: [owner], version: "1.1" });
    who = smart.address.toLowerCase() as `0x${string}`;
    await tc.setBalance({ address: owner.address, value: parseEther("1") });
    const { factory, factoryData } = await smart.getFactoryArgs();
    await pub.waitForTransactionReceipt({ hash: await ownerWallet.sendTransaction({ to: factory, data: factoryData }) });
    await tc.setBalance({ address: smart.address, value: parseEther("1") });
    await pub.waitForTransactionReceipt({ hash: await ownerWallet.writeContract({ address: smart.address, abi: smartWalletOwnerAbi, functionName: "addOwnerAddress", args: [SPEND_PERMISSION_MANAGER] }) });
    await tc.setBalance({ address: spenderAddress()!, value: parseEther("1") });
    const start = Number((await pub.getBlock()).timestamp) - 60;
    sp = buildSpendPermission({ account: smart.address, spender: spenderAddress()!, token: NATIVE, amount: AMOUNT, cadence, start, end: start + 30 * 86400, salt: 9n, recipient });
    const signature = await smart.signTypedData({ domain: spendPermissionDomain(84532), types: spendPermissionTypes, primaryType: "SpendPermission", message: sp });
    const body = { mode: "permission", chainId: 84532, token: NATIVE, tokenSymbol: "ETH", decimals: 18, amount: AMOUNT.toString(), recipient, recipientLabel: "r", cadence, expiresAt: sp.end, permission: { signature, data: { ...sp, allowance: sp.allowance.toString(), salt: sp.salt.toString() } } };
    // a forged signature is refused
    const bad = await POST(req("/api/schedules", { method: "POST", who, body: { ...body, permission: { ...body.permission, signature: "0x" + "00".repeat(65) } } }));
    expect(bad.status).toBe(400);
    const ok = await POST(req("/api/schedules", { method: "POST", who, body }));
    expect(ok.status).toBe(201);
    id = (await ok.json()).id;
    expect((await (await GET(req("/api/schedules", { who }))).json()).schedules).toHaveLength(1);
  });

  it("cron executes the payment once and writes history; a second tick in the same period does nothing", async () => {
    const before = await pub.getBalance({ address: recipient });
    // make it due now
    const { getStore } = await import("@/lib/server/schedule-store");
    await (await getStore())!.update(id, { nextRunAt: 1 });
    const r1 = await cron();
    expect(r1).toMatchObject({ ok: true, executed: 1, failed: 0 });
    expect((await pub.getBalance({ address: recipient })) - before).toBe(AMOUNT);
    const h = await (await RUNS(req("/api/schedules/runs", { who }))).json();
    expect(h.runs).toHaveLength(1);
    expect(h.runs[0]).toMatchObject({ status: "executed", amount: AMOUNT.toString(), recipient: recipient.toLowerCase() });
    const r2 = await cron();
    expect(r2.ran).toBe(0);
  });

  it("revoke in the wallet → the next cron records a revoked event and moves nothing", async () => {
    await tc.increaseTime({ seconds: 8 * 86400 }); await tc.mine({ blocks: 1 });
    const { getStore } = await import("@/lib/server/schedule-store");
    await (await getStore())!.update(id, { nextRunAt: 1 });
    const smartAddr = who;
    const data = encodeFunctionData({ abi: spendPermissionAbi, functionName: "revoke", args: [sp] });
    await pub.waitForTransactionReceipt({ hash: await ownerWallet.writeContract({ address: smartAddr, abi: [{ type: "function", name: "execute", stateMutability: "payable", inputs: [{ name: "target", type: "address" }, { name: "value", type: "uint256" }, { name: "data", type: "bytes" }], outputs: [] }], functionName: "execute", args: [SPEND_PERMISSION_MANAGER, 0n, data] }) });
    const before = await pub.getBalance({ address: recipient });
    const r = await cron();
    expect(r).toMatchObject({ executed: 0, failed: 1 });
    expect(await pub.getBalance({ address: recipient })).toBe(before);
    const h = await (await RUNS(req("/api/schedules/runs", { who: smartAddr }))).json();
    expect(h.runs[0].status).toBe("revoked");
    expect((await (await GET(req("/api/schedules", { who: smartAddr }))).json()).schedules).toHaveLength(0);
    expect((await cron()).ran).toBe(0);
  });

  it("in-app revoke (PATCH) drops the stored signature", async () => {
    const { getStore } = await import("@/lib/server/schedule-store");
    const st = (await getStore())!;
    await st.update(id, { status: "active", permission: { signature: "0x1", data: {} } as never });
    expect((await PATCH(req(`/api/schedules/${id}`, { method: "PATCH", who, body: { action: "revoke" } }), { params: Promise.resolve({ id }) })).status).toBe(200);
    const row = (await st.get(id))!;
    expect(row.status).toBe("revoked");
    expect(row.permission).toBeNull();
  });
});
