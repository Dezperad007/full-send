import { describe, expect, it } from "vitest";
import { getTransactionDecoder, getBase64Encoder, getCompiledTransactionMessageDecoder } from "@solana/kit";
import { buildSolanaBatch, solRecipientError, LIFI_SOLANA_CHAIN_ID } from "@/features/app/lib/solana";

const FROM = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const TO = "HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH";
const USDC = { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", symbol: "USDC", decimals: 6, raw: "5000000", program: "spl" as const };
const SOL = { mint: null, symbol: "SOL", decimals: 9, raw: "1000000000", program: "native" as const };
const bh = { blockhash: "omfQnfiEuEMWm6Dh2Kf88nVrZyEedWTabS4snmhPWVW", lastValidBlockHeight: 1n };

describe("solana batch", () => {
  it("packs SOL + SPL (with idempotent ATA) into ONE unsigned tx", async () => {
    const r = await buildSolanaBatch(FROM, [{ asset: SOL, to: TO, raw: 1000n }, { asset: USDC, to: TO, raw: 2_000_000n }], bh);
    expect(r.instructions).toBe(3);
    const tx = getTransactionDecoder().decode(getBase64Encoder().encode(r.base64));
    const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
    expect((msg as unknown as { instructions: unknown[] }).instructions.length).toBe(3);
    expect(Object.values(tx.signatures).every((s) => s === null)).toBe(true); // never signed here
  });
  it("rejects bad input", async () => {
    expect(solRecipientError("0x" + "1".repeat(40), FROM)).toMatch(/EVM/);
    expect(solRecipientError(FROM, FROM)).toMatch(/own/);
    await expect(buildSolanaBatch(FROM, [{ asset: SOL, to: TO, raw: 0n }], bh)).rejects.toThrow();
    await expect(buildSolanaBatch(FROM, [], bh)).rejects.toThrow();
  });
  it("uses LI.FI's Solana chain id", () => expect(LIFI_SOLANA_CHAIN_ID).toBe(1151111081099710));
});

import { checkQuote } from "@/features/app/lib/quote-guard";
import { getAddressEncoder } from "@solana/kit";
import fx from "./fixtures/lifi-base-to-sol.json";
const hex = (a: string) => Buffer.from(getAddressEncoder().encode(a as never)).toString("hex");
describe("EVM→Solana route guard (live LI.FI fixture)", () => {
  const base = { fromChainId: 8453, fromToken: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", fromAmount: 20_000_000n, receiver: "0x11f111f111f111F111f111F111F111F111f111", tx: fx.tx as never, approvalAddress: fx.approval };
  it("accepts when the Solana recipient is in calldata", () => expect(checkQuote({ ...base, solanaReceiverHex: hex(TO) }).ok).toBe(true));
  it("blocks a swapped recipient", () => expect(checkQuote({ ...base, solanaReceiverHex: hex(FROM) }).ok).toBe(false));
});

import { rowsToLines } from "@/features/app/lib/solana";
describe("rowsToLines", () => {
  const assets = [SOL, USDC];
  it("aggregates spend per asset", () => {
    expect(rowsToLines([{ id: "1", to: TO, mint: "SOL", amount: "0.6" }, { id: "2", to: TO, mint: "SOL", amount: "0.6" }], assets, FROM)).toMatch(/Not enough SOL/);
    const ok = rowsToLines([{ id: "1", to: TO, mint: USDC.mint, amount: "5" }], assets, FROM);
    expect(Array.isArray(ok) && ok[0].raw).toBe(5_000_000n);
  });
});

import { checkSolQuote, TOKEN_2022 } from "@/features/app/lib/solana";
describe("Token-2022 + Solana→EVM guard", () => {
  it("Token-2022 transfers use the Token-2022 program for ATA + transferChecked", async () => {
    const PYUSD = { mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", symbol: "PYUSD", decimals: 6, raw: "5000000", program: "token2022" as const };
    const r = await buildSolanaBatch(FROM, [{ asset: PYUSD, to: TO, raw: 1_000_000n }], bh);
    const tx = getTransactionDecoder().decode(getBase64Encoder().encode(r.base64));
    const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes) as unknown as { staticAccounts: string[]; instructions: { programAddressIndex: number }[] };
    const programs = msg.instructions.map((i) => msg.staticAccounts[i.programAddressIndex]);
    expect(programs[1]).toBe(TOKEN_2022);
    expect(r.instructions).toBe(2);
  });
  const want = { fromAddress: FROM, fromToken: "11111111111111111111111111111111", fromAmount: "100000000", toChainId: 8453, toToken: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", toAddress: "0x11f111f111f111F111f111F111F111F111f111" };
  const good = { action: { fromAmount: "100000000", fromToken: { address: want.fromToken }, toChainId: 8453, toToken: { address: want.toToken.toLowerCase() }, toAddress: want.toAddress.toLowerCase() } };
  it("accepts a matching quote signed only by the user", () => expect(checkSolQuote(want, good, { signers: [FROM] })).toBeNull());
  it("rejects recipient / amount / extra signer tampering", () => {
    expect(checkSolQuote(want, { action: { ...good.action, toAddress: "0x" + "2".repeat(40) } }, { signers: [FROM] })).toMatch(/recipient/);
    expect(checkSolQuote(want, { action: { ...good.action, fromAmount: "1" } }, { signers: [FROM] })).toMatch(/amount/);
    expect(checkSolQuote(want, good, { signers: [FROM, TO] })).toMatch(/signer/);
    expect(checkSolQuote(want, good, { signers: [TO] })).toMatch(/signer/);
  });
});
