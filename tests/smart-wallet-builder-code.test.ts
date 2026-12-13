// Base Builder Code (ERC-8021) for Privy smart-wallet sends (ERC-4337 UserOperations). Nothing is signed for real or broadcast:
// a mock bundler captures the eth_sendUserOperation request that the real permissionless/viem client builds, and the test checks the
// UserOperation callData ends with the bc_bllid3hk suffix (Base only), exactly like the Base docs say attribution is read.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Attribution } from "ox/erc8021";
import { createPublicClient, custom, encodeFunctionData, erc20Abi, type Hex } from "viem";
import { base, mainnet } from "viem/chains";
import { entryPoint07Address, toSmartAccount } from "viem/account-abstraction";
import { createSmartAccountClient } from "permissionless";
import { DATA_SUFFIX } from "@/lib/base-attribution";
import { smartAccountSuffixPlugin, withSmartAccountSuffix } from "@/features/app/privy/smart-suffix";

const owner = "0x1111111111111111111111111111111111111111" as const;
const sender = "0x4444444444444444444444444444444444444444" as const;
const to = "0x2222222222222222222222222222222222222222" as const;
const erc20 = encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, 5n] });
const BASE_CALLDATA = "0xe9ae5c53" + "00".repeat(64); // stand-in for the account's own execute(...) encoding of the calls
const hex = (n: number) => ("0x" + n.toString(16)) as Hex;

/** A smart-account client that behaves like Privy's inner one (permissionless createSmartAccountClient) with a mock bundler. */
async function mockSmartClient(chain: typeof base | typeof mainnet) {
  const sent: { callData: Hex }[] = [];
  const pub = createPublicClient({ chain, transport: custom({ request: async () => "0x" }) });
  const account = await toSmartAccount({
    client: pub,
    entryPoint: { abi: [] as never, address: entryPoint07Address, version: "0.7" },
    async decodeCalls() { return []; },
    async encodeCalls() { return BASE_CALLDATA as Hex; },
    async getAddress() { return sender; },
    async getFactoryArgs() { return { factory: undefined, factoryData: undefined }; },
    async getNonce() { return 0n; },
    async getStubSignature() { return "0x" + "11".repeat(65) as Hex; },
    async sign() { return "0x" + "22".repeat(65) as Hex; },
    async signMessage() { return "0x" + "22".repeat(65) as Hex; },
    async signTypedData() { return "0x" + "22".repeat(65) as Hex; },
    async signUserOperation() { return "0x" + "22".repeat(65) as Hex; },
  } as never);
  const bundler = custom({
    async request({ method, params }: { method: string; params?: unknown }) {
      const p = params as unknown[];
      if (method === "eth_estimateUserOperationGas") return { callGasLimit: hex(100000), verificationGasLimit: hex(100000), preVerificationGas: hex(50000) };
      if (method === "eth_sendUserOperation") { sent.push(p[0] as { callData: Hex }); return "0x" + "ab".repeat(32); }
      if (method === "eth_getUserOperationReceipt") {
        return {
          userOpHash: "0x" + "ab".repeat(32), entryPoint: entryPoint07Address, sender, nonce: "0x0", actualGasUsed: "0x1", actualGasCost: "0x1", success: true, logs: [],
          receipt: { transactionHash: "0x" + "cd".repeat(32), transactionIndex: "0x0", blockHash: "0x" + "ee".repeat(32), blockNumber: "0x1", from: owner, to: entryPoint07Address, cumulativeGasUsed: "0x1", gasUsed: "0x1", contractAddress: null, logs: [], logsBloom: "0x" + "00".repeat(256), status: "0x1", effectiveGasPrice: "0x1", type: "0x2" },
        };
      }
      throw new Error("unexpected bundler method " + method);
    },
  });
  const client = createSmartAccountClient({ account, chain, bundlerTransport: bundler, userOperation: { estimateFeesPerGas: async () => ({ maxFeePerGas: 1n, maxPriorityFeePerGas: 1n }) } });
  /** What Privy's smart-wallet sendTransaction does: read the registered data-suffix plugin's suffix and pass it as dataSuffix. */
  const privyLikeSend = (calls: { to: Hex; data?: Hex; value?: bigint }[]) => {
    const suffix = smartAccountSuffixPlugin.suffix;
    return client.sendTransaction({ calls, ...(suffix ? { dataSuffix: suffix } : {}) } as never);
  };
  return { sent, privyLikeSend };
}

describe("Privy smart-wallet UserOperations carry the Base Builder Code", () => {
  it("Base: ERC-20 transfer + approve-style batch → UserOperation callData ends with the bc_bllid3hk suffix and keeps the account's own encoding in front", async () => {
    const { sent, privyLikeSend } = await mockSmartClient(base);
    await withSmartAccountSuffix(8453, () => privyLikeSend([{ to, data: erc20 }, { to, data: erc20, value: 0n }]));
    expect(sent).toHaveLength(1);
    const cd = sent[0].callData;
    expect(cd.startsWith(BASE_CALLDATA)).toBe(true);
    expect(cd.endsWith(DATA_SUFFIX.slice(2))).toBe(true);
    expect(cd).toBe((BASE_CALLDATA + DATA_SUFFIX.slice(2)) as Hex); // exactly once, nothing else changed
    expect(Attribution.fromData(cd)?.codes).toEqual(["bc_bllid3hk"]);
  });
  it("Base: a plain native-ETH send through the smart wallet is attributed too (suffix is on the UserOperation, not on a call's data)", async () => {
    const { sent, privyLikeSend } = await mockSmartClient(base);
    await withSmartAccountSuffix(8453, () => privyLikeSend([{ to, value: 1n }]));
    expect(Attribution.fromData(sent[0].callData)?.codes).toEqual(["bc_bllid3hk"]);
  });
  it("other chains: UserOperation callData is untouched", async () => {
    const { sent, privyLikeSend } = await mockSmartClient(mainnet);
    await withSmartAccountSuffix(1, () => privyLikeSend([{ to, data: erc20 }]));
    expect(sent[0].callData).toBe(BASE_CALLDATA);
  });
  it("the plugin is scoped: no suffix outside a Base send (also after a send finished or failed)", async () => {
    expect(smartAccountSuffixPlugin.suffix).toBeFalsy();
    await withSmartAccountSuffix(8453, async () => { expect(smartAccountSuffixPlugin.suffix).toBe(DATA_SUFFIX); });
    expect(smartAccountSuffixPlugin.suffix).toBeFalsy();
    await expect(withSmartAccountSuffix(8453, async () => { throw new Error("rejected"); })).rejects.toThrow("rejected");
    expect(smartAccountSuffixPlugin.suffix).toBeFalsy();
    await withSmartAccountSuffix(1, async () => { expect(smartAccountSuffixPlugin.suffix).toBeFalsy(); });
  });
  it("embedded-EOA / wagmi sends are not touched by the plugin (attributeData stays their only suffix: no doubling, no data on plain transfers)", () => {
    expect(smartAccountSuffixPlugin.appendDataSuffix({ data: erc20 })).toBe(erc20);
    expect(smartAccountSuffixPlugin.appendDataSuffix({ data: "0x" })).toBe("0x");
  });
  it("guard: the installed Privy smart-wallet client still reads the plugin's suffix and sends it as dataSuffix", () => {
    const dir = join(process.cwd(), "node_modules/@privy-io/react-auth/dist/esm");
    const chunk = readdirSync(dir).filter((f) => f.startsWith("smart-wallets-") && f.endsWith(".mjs")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    expect(chunk.length).toBeGreaterThan(0);
    expect(chunk).toMatch(/\?\.suffix,\w+=\{calls:\w+,maxFeePerGas:\w+\.maxFeePerGas,maxPriorityFeePerGas:\w+\.maxPriorityFeePerGas,nonce:[^}]*\.\.\.\w+\?\{dataSuffix:\w+\}:\{\}\}/);
  });
});
