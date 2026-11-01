import { describe, expect, it } from "vitest";
import { probeMiniApp, fcUserFrom, miniEnv, withTimeout } from "@/features/app/lib/environment";
import { orderConnectors } from "@/features/app/lib/connector-order";

const never = new Promise<never>(() => {});
const user = { fid: 42, username: "dez", pfpUrl: "https://x/p.png" };

describe("v3.19 Farcaster detection", () => {
  it("quick isInMiniApp true", async () => {
    const r = await probeMiniApp({ isInMiniApp: async () => true, context: Promise.resolve({ user }) }, 50, 50);
    expect(r.isMiniApp).toBe(true);
    expect(fcUserFrom(r.ctx)?.username).toBe("dez");
  });
  it("slow web-client handshake: isInMiniApp times out but context arrives", async () => {
    const ctx = new Promise((r) => setTimeout(() => r({ user, client: { clientFid: 9152 } }), 80));
    const r = await probeMiniApp({ isInMiniApp: () => never, context: ctx as never }, 20, 500);
    expect(r.isMiniApp).toBe(true);
    expect(miniEnv(r.ctx, "desktop").kind).toBe("farcaster");
    expect(miniEnv(r.ctx, "desktop").fcUser?.pfpUrl).toBe(user.pfpUrl);
  });
  it("plain iframe: never resolves → not a mini app", async () => {
    const r = await probeMiniApp({ isInMiniApp: async () => false, context: never }, 20, 40);
    expect(r.isMiniApp).toBe(false);
  });
  it("Base App client fid", () => {
    expect(miniEnv({ client: { clientFid: 309857 }, user }, "mobile").kind).toBe("base-app");
  });
  it("withTimeout falls back on rejection", async () => {
    expect(await withTimeout(Promise.reject(new Error("x")), 50, 7)).toBe(7);
  });
});

describe("v3.19 connector order", () => {
  const cs = [{ id: "farcaster" }, { id: "injected" }, { id: "coinbaseWalletSDK" }, { id: "com.coinbase.wallet", type: "injected" }];
  it("Farcaster first inside Farcaster", () => {
    expect(orderConnectors(cs, { fcHost: true, announced: true }).map((c) => c.id)).toEqual(["farcaster", "coinbaseWalletSDK", "com.coinbase.wallet"]);
  });
  it("hidden on the web", () => {
    expect(orderConnectors(cs, { fcHost: false, announced: false }).map((c) => c.id)).toEqual(["injected", "coinbaseWalletSDK", "com.coinbase.wallet"]);
  });
});
