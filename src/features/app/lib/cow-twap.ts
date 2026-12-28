/**
 * CoW Protocol programmatic TWAP encoding for Next.js + wagmi + viem.
 *
 * Official EOA / any-account flow (no ethers, no CoW SDK runtime):
 *  1. Wrap native ETH → WETH when the sell token is native.
 *  2. Approve ComposableCowPoller for the total sell amount (partial / exact).
 *  3. factory.executeOwnHooks([...]) deploys the caller's CoW Shed if needed and:
 *       - ComposableCoW.create(TWAP params, dispatch=true)
 *       - Shed approves GPv2VaultRelayer
 *       - Poller.registerFromShed (JIT funding from the connected wallet)
 *
 * Cancellation: Poller.revoke from the funder + Shed removes the ComposableCoW order.
 *
 * Addresses are CREATE2 singletons, identical on every CoW TWAP chain.
 */
import {
  encodeAbiParameters,
  encodeFunctionData,
  keccak256,
  parseAbiParameters,
  type Address,
  type Hex,
} from "viem";
import { NATIVE_TOKEN, type ChainKey } from "@/features/app/lib/chains";
import { isNativeToken, wrappedNative } from "@/features/app/lib/dca";

export const COMPOSABLE_COW = "0xfdaFc9d1902f4e0b84f65F49f244b32b31013b74" as const;
export const TWAP_HANDLER = "0x6cF1e9cA41f7611dEf408122793c358a3d11E5a5" as const;
export const COMPOSABLE_COW_POLLER = "0xd8088f0d57dB91AC6404FB3a9723A890100a6bB3" as const;
export const COW_SHED_FACTORY = "0x221c28Ec177CF7da6f837DfD0052Ba8F265Fb4CA" as const;
export const GPV2_VAULT_RELAYER = "0xC92E8bdf79f0507f65a392b0ab4667716BFE0110" as const;
export const GPV2_SETTLEMENT = "0x9008D19f58AAbD9eD0D60971565AA8510560ab41" as const;
export const CURRENT_BLOCK_TIMESTAMP_FACTORY = "0x52eD56Da04309Aca4c3FECC595298d80C2f16BAc" as const;

/** Empty CoW appData hash (32 zero bytes) — default metadata digest. */
export const EMPTY_APP_DATA = "0x0000000000000000000000000000000000000000000000000000000000000000" as const;

export type TwapData = {
  sellToken: Address;
  buyToken: Address;
  receiver: Address;
  partSellAmount: bigint;
  minPartLimit: bigint;
  t0: bigint;
  n: bigint;
  t: bigint;
  span: bigint;
  appData: Hex;
};

export type ConditionalOrderParams = {
  handler: Address;
  salt: Hex;
  staticInput: Hex;
};

export type ShedCall = {
  target: Address;
  value: bigint;
  callData: Hex;
  allowFailure: boolean;
  isDelegateCall: boolean;
};

export type CowTwapPlan = {
  chain: ChainKey;
  chainId: number;
  owner: Address;
  sellToken: Address;
  buyToken: Address;
  sellIsNative: boolean;
  buyIsNative: boolean;
  partSellAmount: bigint;
  minPartLimit: bigint;
  parts: number;
  intervalSec: number;
  startSec: number;
  salt: Hex;
  wrapAmount: bigint;
};

const TWAP_DATA_ABI = parseAbiParameters(
  "address sellToken, address buyToken, address receiver, uint256 partSellAmount, uint256 minPartLimit, uint256 t0, uint256 n, uint256 t, uint256 span, bytes32 appData",
);

const POLLER_ABI = [
  {
    type: "function",
    name: "register",
    stateMutability: "nonpayable",
    inputs: [{
      name: "schedule",
      type: "tuple",
      components: [
        { name: "handler", type: "address" },
        { name: "authEpoch", type: "uint96" },
        { name: "funder", type: "address" },
        { name: "owner", type: "address" },
        { name: "salt", type: "bytes32" },
        { name: "staticInput", type: "bytes" },
      ],
    }],
    outputs: [{ name: "id", type: "bytes32" }],
  },
  {
    type: "function",
    name: "registerFromShed",
    stateMutability: "nonpayable",
    inputs: [{
      name: "schedule",
      type: "tuple",
      components: [
        { name: "handler", type: "address" },
        { name: "authEpoch", type: "uint96" },
        { name: "funder", type: "address" },
        { name: "owner", type: "address" },
        { name: "salt", type: "bytes32" },
        { name: "staticInput", type: "bytes" },
      ],
    }],
    outputs: [{ name: "id", type: "bytes32" }],
  },
  {
    type: "function",
    name: "revoke",
    stateMutability: "nonpayable",
    inputs: [
      { name: "handler", type: "address" },
      { name: "owner", type: "address" },
      { name: "salt", type: "bytes32" },
    ],
    outputs: [{ name: "id", type: "bytes32" }],
  },
  {
    type: "function",
    name: "schedules",
    stateMutability: "view",
    inputs: [{ name: "id", type: "bytes32" }],
    outputs: [
      { name: "handler", type: "address" },
      { name: "authEpoch", type: "uint96" },
      { name: "funder", type: "address" },
      { name: "owner", type: "address" },
      { name: "salt", type: "bytes32" },
      { name: "staticInput", type: "bytes" },
    ],
  },
] as const;

const COMPOSABLE_ABI = [
  {
    type: "function",
    name: "create",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          { name: "handler", type: "address" },
          { name: "salt", type: "bytes32" },
          { name: "staticInput", type: "bytes" },
        ],
      },
      { name: "dispatch", type: "bool" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "remove",
    stateMutability: "nonpayable",
    inputs: [{ name: "singleOrderHash", type: "bytes32" }],
    outputs: [],
  },
  {
    type: "function",
    name: "hash",
    stateMutability: "pure",
    inputs: [{
      name: "params",
      type: "tuple",
      components: [
        { name: "handler", type: "address" },
        { name: "salt", type: "bytes32" },
        { name: "staticInput", type: "bytes" },
      ],
    }],
    outputs: [{ name: "", type: "bytes32" }],
  },
] as const;

const FACTORY_ABI = [
  {
    type: "function",
    name: "executeOwnHooks",
    stateMutability: "payable",
    inputs: [{
      name: "calls",
      type: "tuple[]",
      components: [
        { name: "target", type: "address" },
        { name: "value", type: "uint256" },
        { name: "callData", type: "bytes" },
        { name: "allowFailure", type: "bool" },
        { name: "isDelegateCall", type: "bool" },
      ],
    }],
    outputs: [{ name: "proxy", type: "address" }],
  },
  {
    type: "function",
    name: "proxyOf",
    stateMutability: "view",
    inputs: [{ name: "who", type: "address" }],
    outputs: [{ name: "", type: "address" }],
  },
] as const;

const WETH_ABI = [
  { type: "function", name: "deposit", stateMutability: "payable", inputs: [], outputs: [] },
] as const;

const ERC20_APPROVE_ABI = [
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "spender", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ name: "", type: "bool" }] },
] as const;

export type TwapValidation = { ok: true } | { ok: false; reason: string };

export function validateTwapData(d: TwapData): TwapValidation {
  if (d.sellToken.toLowerCase() === d.buyToken.toLowerCase()) return { ok: false, reason: "Sell and buy tokens must differ" };
  if (d.sellToken === "0x0000000000000000000000000000000000000000" || d.buyToken === "0x0000000000000000000000000000000000000000") {
    return { ok: false, reason: "CoW TWAP needs ERC-20 tokens (wrap native ETH to WETH first)" };
  }
  if (d.partSellAmount <= 0n) return { ok: false, reason: "Part sell amount must be positive" };
  if (d.minPartLimit <= 0n) return { ok: false, reason: "Minimum buy per part must be positive" };
  if (d.t0 >= 2n ** 32n - 1n) return { ok: false, reason: "Start time is out of range" };
  if (d.n < 2n || d.n > 2n ** 32n - 1n) return { ok: false, reason: "CoW TWAP needs between 2 and 2^32-1 parts" };
  if (d.t <= 0n || d.t > 365n * 86400n) return { ok: false, reason: "Interval must be between 1 second and 365 days" };
  if (d.span > d.t) return { ok: false, reason: "Span cannot exceed the interval" };
  if (!/^0x[0-9a-fA-F]{64}$/.test(d.appData)) return { ok: false, reason: "Invalid appData hash" };
  return { ok: true };
}

export function encodeTwapStaticInput(d: TwapData): Hex {
  const v = validateTwapData(d);
  if (!v.ok) throw new Error(v.reason);
  return encodeAbiParameters(TWAP_DATA_ABI, [
    d.sellToken, d.buyToken, d.receiver, d.partSellAmount, d.minPartLimit, d.t0, d.n, d.t, d.span, d.appData,
  ]);
}

export function twapParams(d: TwapData, salt: Hex): ConditionalOrderParams {
  return { handler: TWAP_HANDLER, salt, staticInput: encodeTwapStaticInput(d) };
}

/** Matches ComposableCoW.hash(params) = keccak256(abi.encode(params)). */
export function hashConditionalOrder(params: ConditionalOrderParams): Hex {
  return keccak256(
    encodeAbiParameters(
      parseAbiParameters("(address handler, bytes32 salt, bytes staticInput)"),
      [params],
    ),
  );
}

export function encodeComposableCreate(params: ConditionalOrderParams, dispatch = true): Hex {
  return encodeFunctionData({ abi: COMPOSABLE_ABI, functionName: "create", args: [params, dispatch] });
}

export function encodeComposableRemove(orderHash: Hex): Hex {
  return encodeFunctionData({ abi: COMPOSABLE_ABI, functionName: "remove", args: [orderHash] });
}

export function encodePollerRegisterFromShed(schedule: {
  handler: Address; authEpoch: number | bigint; funder: Address; owner: Address; salt: Hex; staticInput: Hex;
}): Hex {
  return encodeFunctionData({
    abi: POLLER_ABI,
    functionName: "registerFromShed",
    args: [{ ...schedule, authEpoch: BigInt(schedule.authEpoch) }],
  });
}

export function encodePollerRevoke(owner: Address, salt: Hex): Hex {
  return encodeFunctionData({
    abi: POLLER_ABI,
    functionName: "revoke",
    args: [TWAP_HANDLER, owner, salt],
  });
}

export function encodeExecuteOwnHooks(calls: ShedCall[]): Hex {
  return encodeFunctionData({ abi: FACTORY_ABI, functionName: "executeOwnHooks", args: [calls] });
}

export function encodeWrapNative(): Hex {
  return encodeFunctionData({ abi: WETH_ABI, functionName: "deposit" });
}

export function encodeApprove(spender: Address, amount: bigint): Hex {
  return encodeFunctionData({ abi: ERC20_APPROVE_ABI, functionName: "approve", args: [spender, amount] });
}

export function shedCall(target: Address, callData: Hex, value = 0n): ShedCall {
  return { target, value, callData, allowFailure: false, isDelegateCall: false };
}

export function resolveCowTokens(chain: ChainKey, sellToken: string, buyToken: string): { sell: Address; buy: Address; sellIsNative: boolean; buyIsNative: boolean } {
  const wrap = wrappedNative(chain);
  const sellIsNative = isNativeToken(sellToken);
  const buyIsNative = isNativeToken(buyToken);
  if ((sellIsNative || buyIsNative) && !wrap) throw new Error("This chain has no wrapped native token for CoW TWAP");
  return {
    sell: (sellIsNative ? wrap! : sellToken) as Address,
    buy: (buyIsNative ? wrap! : buyToken) as Address,
    sellIsNative,
    buyIsNative,
  };
}

export function buildCowTwapData(p: CowTwapPlan, _shed: Address): TwapData {
  const tokens = resolveCowTokens(p.chain, p.sellToken, p.buyToken);
  return {
    sellToken: tokens.sell,
    buyToken: tokens.buy,
    receiver: p.owner, // proceeds return to the connected wallet, not the shed
    partSellAmount: p.partSellAmount,
    minPartLimit: p.minPartLimit,
    t0: BigInt(p.startSec),
    n: BigInt(p.parts),
    t: BigInt(p.intervalSec),
    span: 0n,
    appData: EMPTY_APP_DATA,
  };
}

export type CowSetupTx = { to: Address; data: Hex; value: bigint; label: string };

/**
 * Wallet calls to place a TWAP. Caller fills `shed` from factory.proxyOf(owner)
 * (deterministic even before the shed is deployed).
 */
export function buildCowSetupCalls(p: CowTwapPlan, shed: Address, authEpoch = 0): CowSetupTx[] {
  const tokens = resolveCowTokens(p.chain, p.sellToken, p.buyToken);
  const data = buildCowTwapData(p, shed);
  const params = twapParams(data, p.salt);
  const total = p.partSellAmount * BigInt(p.parts);
  const out: CowSetupTx[] = [];
  if (tokens.sellIsNative) {
    const wrap = wrappedNative(p.chain)!;
    out.push({ to: wrap, data: encodeWrapNative(), value: total, label: "Wrap native to WETH" });
  }
  out.push({
    to: tokens.sell,
    data: encodeApprove(COMPOSABLE_COW_POLLER, total),
    value: 0n,
    label: "Approve CoW Poller for this plan",
  });
  const hooks: ShedCall[] = [
    shedCall(COMPOSABLE_COW, encodeComposableCreate(params, true)),
    shedCall(tokens.sell, encodeApprove(GPV2_VAULT_RELAYER, total)),
    shedCall(COMPOSABLE_COW_POLLER, encodePollerRegisterFromShed({
      handler: TWAP_HANDLER,
      authEpoch,
      funder: p.owner,
      owner: shed,
      salt: p.salt,
      staticInput: params.staticInput,
    })),
  ];
  out.push({ to: COW_SHED_FACTORY, data: encodeExecuteOwnHooks(hooks), value: 0n, label: "Place CoW TWAP" });
  return out;
}

export function buildCowCancelCalls(p: { owner: Address; shed: Address; salt: Hex; orderHash: Hex }): CowSetupTx[] {
  return [
    { to: COMPOSABLE_COW_POLLER, data: encodePollerRevoke(p.shed, p.salt), value: 0n, label: "Stop CoW funding" },
    {
      to: COW_SHED_FACTORY,
      data: encodeExecuteOwnHooks([shedCall(COMPOSABLE_COW, encodeComposableRemove(p.orderHash))]),
      value: 0n,
      label: "Cancel CoW TWAP",
    },
  ];
}

export function randomSalt(): Hex {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return (`0x${[...b].map((x) => x.toString(16).padStart(2, "0")).join("")}`) as Hex;
}

export { NATIVE_TOKEN };
