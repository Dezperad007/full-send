import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dataSchema } from "@/features/app/lib/wallet-sync-schema";

const ME = "0x1111111111111111111111111111111111111111";
const addr = "0x2222222222222222222222222222222222222222";

describe("v3.43 Farcaster follows import is gone, saved contacts are not", () => {
  it("route, helper and UI are removed", () => {
    expect(existsSync("src/app/api/fc/following/route.ts")).toBe(false);
    expect(existsSync("src/lib/server/farcaster-following.ts")).toBe(false);
    const ui = readFileSync("src/features/app/components/history-contacts.tsx", "utf8");
    expect(ui).not.toMatch(/FollowsImport|api\/fc\/following|from Farcaster follows/);
  });
  it("a contact that was imported earlier (source farcaster + fid + #farcaster tag) still validates and syncs", () => {
    const old = { id: "c1", label: "dwr", address: addr, createdAt: 1, name: "@dwr", source: "farcaster", fid: 3, tags: ["farcaster"] };
    expect(dataSchema("contact", ME).safeParse(old).success).toBe(true);
  });
  it("tags, defaults and the rest of the contact fields remain", () => {
    const c = { id: "c2", label: "mom", address: addr, createdAt: 1, tags: ["family"], defaultChainId: 8453, defaultToken: null, defaultSymbol: "ETH", defaultAmount: "0.01" };
    expect(dataSchema("contact", ME).safeParse(c).success).toBe(true);
  });
});

describe("v3.43 crews: edit exists, delete asks first", () => {
  const ui = readFileSync("src/features/app/components/history-contacts.tsx", "utf8");
  it("has an edit form, a confirm before delete, and a helpful empty state when there are no contacts", () => {
    expect(ui).toMatch(/function CrewForm/);
    expect(ui).toMatch(/Edit crew/);
    expect(ui).toMatch(/Delete crew "/);
    expect(ui).toMatch(/Save a contact first/);
  });
});
