// Probe every RPC the app uses (viem default + PUBLIC_RPCS) with eth_getBalance. Read-only.
// Usage: npx tsx scripts/chain-check/rpcs.mts
import { CHAIN_KEYS, CHAINS } from "../../src/features/app/lib/chains";
import { PUBLIC_RPCS } from "../../src/features/app/lib/rpc";
const W = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";
const out: Record<string, { url: string; ok: boolean; ms: number; err?: string }[]> = {};
await Promise.all(CHAIN_KEYS.map(async (k) => {
  const urls = [CHAINS[k].viem.rpcUrls.default.http[0], ...PUBLIC_RPCS[k]];
  out[k] = await Promise.all(urls.map(async (url) => {
    const t = Date.now();
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [W, "latest"] }), signal: AbortSignal.timeout(6000) });
      const j = await r.json().catch(() => ({})) as { result?: string; error?: { message?: string } };
      return { url, ok: typeof j.result === "string", ms: Date.now() - t, err: j.error?.message ?? (r.ok ? undefined : `HTTP ${r.status}`) };
    } catch (e) { return { url, ok: false, ms: Date.now() - t, err: (e as Error).message.slice(0, 80) }; }
  }));
}));
for (const k of CHAIN_KEYS) console.log(k.padEnd(10), out[k].map((x) => `${x.ok ? "OK " : "BAD"} ${x.ms}ms ${x.url}${x.err ? " (" + x.err + ")" : ""}`).join("\n           "));
if (process.env.OUT) (await import("node:fs")).writeFileSync(process.env.OUT, JSON.stringify(out, null, 1));
