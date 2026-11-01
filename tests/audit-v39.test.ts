import { describe, expect, it } from "vitest";
import { interpretBridgeStatus } from "@/features/app/lib/bridge-status";
import { friendlyRouteError } from "@/lib/server/route-errors";
import { safeLogo } from "@/lib/server/token-index";

const TX = "0x" + "ab".repeat(32);

describe("interpretBridgeStatus", () => {
  it("in flight → null", () => {
    expect(interpretBridgeStatus({ status: "PENDING" } as never, 42161)).toBeNull();
  });
  it("DONE on the right chain keeps receiving tx", () => {
    const r = interpretBridgeStatus({ status: "DONE", substatus: "COMPLETED", receivingChainId: 42161, receivingTx: TX } as never, 42161);
    expect(r?.status).toBe("DONE");
  });
  it("DONE on a different chain → UNKNOWN (bogus hash match)", () => {
    const r = interpretBridgeStatus({ status: "DONE", receivingChainId: 4663, receivingTx: TX } as never, 8453);
    expect(r?.status).toBe("UNKNOWN");
  });
  it("refund / partial substatus surface", () => {
    expect(interpretBridgeStatus({ status: "DONE", substatus: "REFUNDED", receivingChainId: 8453 } as never, 8453)?.status).toBe("REFUNDED");
    expect(interpretBridgeStatus({ status: "DONE", substatus: "PARTIAL", receivingChainId: 8453 } as never, 8453)?.status).toBe("PARTIAL");
  });
  it("FAILED", () => {
    expect(interpretBridgeStatus({ status: "FAILED" } as never, 8453)?.status).toBe("FAILED");
  });
});

describe("friendlyRouteError", () => {
  it("maps no-route and rate limit, sanitizes", () => {
    expect(friendlyRouteError("No available quotes for the requested transfer", 404)).toMatch(/No route/);
    expect(friendlyRouteError("anything", 429)).toMatch(/busy/i);
    const s = friendlyRouteError("<script>x</script>" + "a".repeat(400), 500);
    expect(s).not.toMatch(/</);
    expect(s.length).toBeLessThanOrEqual(121);
  });
});

describe("safeLogo host allow-list", () => {
  it("allows known CDNs and gateways", () => {
    expect(safeLogo("https://assets.coingecko.com/coins/images/1/small/x.png")).not.toBeNull();
    expect(safeLogo("https://ipfs.io/ipfs/Qm123")).not.toBeNull();
    expect(safeLogo("https://bafy123.ipfs.dweb.link/x.png")).not.toBeNull();
  });
  it("rejects look-alike / arbitrary hosts", () => {
    for (const u of ["https://evil-ipfs.attacker.com/x.png", "https://ipfs.io.evil.com/x", "http://ipfs.io/x", "https://169.254.169.254/latest", "javascript:alert(1)"]) expect(safeLogo(u)).toBeNull();
  });
});
