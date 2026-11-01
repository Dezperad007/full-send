import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
const load = async () => (await import("@/config/private-config")).privateConfig.lifiFee;
describe("fee switch", () => {
  it("is off by default even when LIFI_FEE is set", async () => { vi.stubEnv("LIFI_FEE", "0.005"); expect(await load()).toBe(0); });
  it("applies when FEE_ENABLED=1", async () => { vi.stubEnv("FEE_ENABLED", "1"); vi.stubEnv("LIFI_FEE", "0.005"); expect(await load()).toBe(0.005); });
  it("rejects fees above 1%", async () => { vi.stubEnv("FEE_ENABLED", "1"); vi.stubEnv("LIFI_FEE", "0.05"); expect(await load()).toBe(0); });
});
