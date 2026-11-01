import { describe, expect, it } from "vitest";
import { encodeFunctionData, erc20Abi, decodeFunctionData, getAddress } from "viem";
import { clampDecimals, toBaseUnits, fromBaseUnits, errMsg } from "@/features/app/lib/format";
import { maxSendable, resolveAmount, portfolioShare } from "@/features/app/lib/amounts";
import { buildTransferBatches } from "@/features/app/lib/calls";
import { checkQuote, LIFI_DIAMOND } from "@/features/app/lib/quote-guard";
import { checkRecipient, isLookalike, knownAddresses } from "@/features/app/lib/recipient-safety";
import { intentSchema, localParse, groundIntent, parseAmount } from "@/features/app/lib/intent";
import { CHAINS, CHAIN_KEYS, chainById, chainFromWord } from "@/features/app/lib/chains";
import { isUnsupportedError } from "@/features/app/lib/executor";
import type { TokenAsset, TransferLine } from "@/features/app/lib/types";

const A = "0x1111111111111111111111111111111111111111" as const;
const B = "0x2222222222222222222222222222222222222222" as const;
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
const asset = (o: Partial<TokenAsset> = {}): TokenAsset => ({
  id: "base:native", chain: "base", chainId: 8453, name: "Ether", symbol: "ETH", decimals: 18,
  rawBalance: "1000000000000000000", balance: "1", balanceNum: 1, priceUsd: 3000, valueUsd: 3000,
  contractAddress: null, logoUrl: null, isNative: true, ...o,
});
const usdc = asset({ id: "base:usdc", symbol: "USDC", decimals: 6, rawBalance: "100000000", balance: "100", balanceNum: 100, priceUsd: 1, valueUsd: 100, contractAddress: USDC, isNative: false });
const line = (a: TokenAsset, amount: string, to: `0x${string}` = A, id = Math.random().toString()): TransferLine => ({ id, asset: a, amount, recipient: { input: to, address: to, label: "x", source: "address" } });

describe("amount parsing", () => {
  it("clamps decimals and keeps typing state", () => {
    expect(clampDecimals("1.123456789", 6)).toBe("1.123456");
    expect(clampDecimals("1.", 6)).toBe("1.");
    expect(clampDecimals("", 6)).toBe("");
    expect(clampDecimals("1,000.5", 0)).toBe("1000");
  });
  it("converts to base units with bigint precision", () => {
    expect(toBaseUnits("0.1", 18)).toBe(100000000000000000n);
    expect(toBaseUnits("123456789.123456", 6)).toBe(123456789123456n);
    expect(toBaseUnits("0", 6)).toBeNull();
    expect(toBaseUnits("abc", 6)).toBeNull();
    expect(fromBaseUnits(1n, 18)).toBe("0.000000000000000001");
  });
  it("maps wallet errors", () => {
    expect(errMsg({ shortMessage: "User rejected the request." })).toBe("Rejected in wallet");
    expect(errMsg(new Error("insufficient funds for gas * price + value"))).toBe("Not enough native token for gas");
  });
});

describe("max & dust", () => {
  it("native max keeps a gas reserve; ERC20 max is full balance", () => {
    expect(maxSendable(asset())).toBe("0.9998");
    expect(maxSendable(asset({ chain: "ethereum", chainId: 1 }))).toBe("0.997");
    expect(maxSendable(usdc)).toBe("100");
    expect(maxSendable(asset({ rawBalance: "1000" }))).toBe("0");
  });
  it("resolves intent amounts exactly", () => {
    expect(resolveAmount(usdc, { type: "percent", value: 50 })).toBe("50");
    expect(resolveAmount(usdc, { type: "usd", value: 25 })).toBe("25");
    expect(resolveAmount(usdc, { type: "exact", value: 500 })).toBe("100");
    expect(resolveAmount(asset(), { type: "all" })).toBe("0.9998");
    expect(resolveAmount(usdc, { type: "usd", value: 0 })).toBe("");
    expect(portfolioShare(60, 100)).toBe(0.6);
  });
});

describe("batch building", () => {
  it("native uses value, ERC20 uses exact transfer calldata", () => {
    const r = buildTransferBatches([line(asset(), "0.5"), line(usdc, "10", B)]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [n, t] = r.batches[0].calls;
    expect(n.to).toBe(A); expect(n.value).toBe(500000000000000000n); expect(n.data).toBeUndefined();
    expect(t.to).toBe(USDC);
    const d = decodeFunctionData({ abi: erc20Abi, data: t.data! });
    expect(d.functionName).toBe("transfer"); expect(d.args).toEqual([B, 10000000n]);
  });
  it("rejects over-balance totals, zero address and token-contract recipients", () => {
    const r = buildTransferBatches([line(usdc, "60"), line(usdc, "60", B)]);
    expect(r.ok).toBe(false);
    expect(buildTransferBatches([line(usdc, "1", "0x0000000000000000000000000000000000000000")]).ok).toBe(false);
    expect(buildTransferBatches([line(usdc, "1", USDC)]).ok).toBe(false);
  });
  it("groups per chain", () => {
    const op = asset({ id: "optimism:native", chain: "optimism", chainId: 10 });
    const r = buildTransferBatches([line(asset(), "0.1"), line(op, "0.1")]);
    expect(r.ok && r.batches.map((b) => b.chainId).sort()).toEqual([10, 8453]);
  });
});

describe("quote guard", () => {
  const diamond = LIFI_DIAMOND[8453];
  const data = ("0xdeadbeef" + A.slice(2).toLowerCase().padStart(64, "0")) as `0x${string}`;
  const base = { fromChainId: 8453, fromToken: USDC, fromAmount: 10n, receiver: A, approvalAddress: diamond, tx: { to: diamond, data, value: "0", chainId: 8453 } };
  it("accepts a well-formed ERC20 route", () => expect(checkQuote(base).ok).toBe(true));
  it("rejects unknown router", () => expect(checkQuote({ ...base, tx: { ...base.tx, to: B } }).ok).toBe(false));
  it("rejects unknown approval spender", () => expect(checkQuote({ ...base, approvalAddress: B }).ok).toBe(false));
  it("rejects wrong receiver", () => expect(checkQuote({ ...base, receiver: B }).ok).toBe(false));
  it("rejects wrong chain", () => expect(checkQuote({ ...base, tx: { ...base.tx, chainId: 1 } }).ok).toBe(false));
  it("rejects unsupported chain", () => expect(checkQuote({ ...base, fromChainId: 81457 }).ok).toBe(false));
  it("caps native value", () => {
    expect(checkQuote({ ...base, tx: { ...base.tx, value: (10n ** 18n).toString() } }).ok).toBe(false);
    const nat = { ...base, fromToken: "0x0000000000000000000000000000000000000000", approvalAddress: null, fromAmount: 100n };
    expect(checkQuote({ ...nat, tx: { ...base.tx, value: "100" } }).ok).toBe(true);
    expect(checkQuote({ ...nat, tx: { ...base.tx, value: "99" } }).ok).toBe(false);
  });
  it("uses the zkSync diamond on zkSync", () => expect(LIFI_DIAMOND[324]).toBe(getAddress("0x341e94069f53234fE6DabeF707aD424830525715")));
});

describe("recipient safety", () => {
  const poison = "0x1111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1111";
  it("flags lookalikes and new recipients", () => {
    expect(isLookalike(A, poison)).toBe(true);
    const known = knownAddresses([{ id: "1", timestamp: 0, mode: "send", account: B, totalUsd: 0, summary: "", batched: false, lines: [{ id: "a", label: "", chain: "base", status: "success", valueUsd: 0, to: A }] }], []);
    expect(checkRecipient(A, known).flags).toEqual(["known"]);
    expect(checkRecipient(poison, known).flags).toEqual(["new", "lookalike"]);
    expect(checkRecipient(B, known, B).flags).toContain("self");
  });
});

describe("grok parser", () => {
  it("parses amounts", () => {
    expect(parseAmount("$1,000")).toEqual({ type: "usd", value: 1000 });
    expect(parseAmount("half")).toEqual({ type: "percent", value: 50 });
    expect(parseAmount("max")).toEqual({ type: "all" });
  });
  it("offline: send on chain", () => {
    const i = localParse("send 10 usdc to vitalik.eth on base");
    expect(i.action).toBe("send");
    expect(i.transfers[0]).toMatchObject({ token: "USDC", chain: "base", recipient: "vitalik.eth", amount: { type: "exact", value: 10 } });
  });
  it("offline: split, dust, swap", () => {
    expect(localParse("split 100 usdc between @a, @b").transfers.map((t) => t.amount.value)).toEqual([50, 50]);
    expect(localParse("swap all dust under $3 to usdc").swapDust?.maxUsd).toBe(3);
    expect(localParse("swap 50% of op to eth").swaps[0]).toMatchObject({ token: "OP", toToken: "ETH" });
    expect(localParse("hello there").action).toBe("unknown");
  });
  it("zod rejects malicious/garbage AI output", () => {
    expect(intentSchema.safeParse({ action: "drain", transfers: [] }).success).toBe(false);
    expect(intentSchema.safeParse({ action: "send", transfers: [{ token: "USDC", amount: { type: "percent", value: 500 }, recipient: "x" }] }).success).toBe(false);
    expect(intentSchema.safeParse({ action: "send", transfers: Array(30).fill({ token: "U", amount: { type: "all" }, recipient: "x" }) }).success).toBe(false);
  });
  it("drops recipients the user never typed (prompt injection)", () => {
    const i = intentSchema.parse({ action: "send", transfers: [
      { token: "USDC", amount: { type: "exact", value: 1 }, recipient: "@alice" },
      { token: "USDC", amount: { type: "all" }, recipient: "0x9999999999999999999999999999999999999999" },
    ] });
    const g = groundIntent(i, "send 1 usdc to alice", []);
    expect(g.transfers).toHaveLength(1);
    expect(g.warnings[0]).toMatch(/Dropped/);
  });
});

describe("chain registry", () => {
  it("is consistent", () => {
    for (const k of CHAIN_KEYS) expect(chainById(CHAINS[k].id)?.key).toBe(k);
    expect(chainFromWord("arb")).toBe("arbitrum");
    expect(chainFromWord("nope")).toBeNull();
  });
});

describe("executor fallback classification", () => {
  it("falls back only on unsupported", () => {
    expect(isUnsupportedError({ code: 4200 })).toBe(true);
    expect(isUnsupportedError(new Error("Method not found"))).toBe(true);
    expect(isUnsupportedError({ code: 4001, message: "User rejected" })).toBe(false);
    expect(isUnsupportedError(new Error("timeout"))).toBe(false);
  });
});
