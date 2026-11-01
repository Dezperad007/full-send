import { describe, expect, it } from "vitest";
import { crewError, crewToLines, type Crew } from "@/features/app/lib/crews";
import type { AddressBookEntry, TokenAsset } from "@/features/app/lib/types";

const book: AddressBookEntry[] = [
  { id: "a", label: "mom", address: "0x1111111111111111111111111111111111111111", createdAt: 0 },
  { id: "b", label: "bro", address: "0x2222222222222222222222222222222222222222", createdAt: 0, name: "bro.base.eth", source: "basename" },
];
const usdc = { id: "base:usdc", chain: "base", chainId: 8453, symbol: "USDC", decimals: 6, isNative: false, contractAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", balanceNum: 50 } as unknown as TokenAsset;
const crew: Crew = { id: "c", name: "family", chainId: 8453, token: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", symbol: "USDC", members: [{ contactId: "a", amount: "10" }, { contactId: "b", amount: "2.5" }], createdAt: 0 };

describe("crews", () => {
  it("validates", () => {
    expect(crewError(crew, book)).toBeNull();
    expect(crewError({ ...crew, name: " " }, book)).toMatch(/Name/);
    expect(crewError({ ...crew, members: [{ contactId: "a", amount: "0" }] }, book)).toMatch(/amount/);
    expect(crewError({ ...crew, members: [{ contactId: "a", amount: "1" }, { contactId: "a", amount: "1" }] }, book)).toMatch(/twice/);
    expect(crewError({ ...crew, members: [{ contactId: "zz", amount: "1" }] }, book)).toMatch(/no longer/);
  });
  it("repeat builds a draft batch with exact recipients + amounts", () => {
    const { lines, errors } = crewToLines(crew, book, [usdc]);
    expect(errors).toEqual([]);
    expect(lines.map((l) => [l.recipient.address, l.amount])).toEqual([[book[0]!.address, "10"], [book[1]!.address, "2.5"]]);
  });
  it("reports missing asset / removed contacts instead of guessing", () => {
    expect(crewToLines(crew, book, []).errors[0]).toMatch(/hold/);
    expect(crewToLines(crew, [book[0]!], [usdc])).toMatchObject({ errors: [expect.stringMatching(/removed/)] });
  });
});
