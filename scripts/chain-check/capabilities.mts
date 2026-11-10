// Per-chain capability check: balances, send, swap, bridgeIn, bridgeOut (+ Solana bridges). Read-only:
// balance reads, eth_estimateGas on zero-value transfers, and LI.FI quotes through the app's own API. Nothing is signed or sent.
// Usage: npx tsx scripts/chain-check/capabilities.mts [baseUrl]   (OUT=caps.json)
// Feed the result into src/features/app/lib/chain-caps.ts (the app's source of truth) by hand after review.
import { createPublicClient, encodeFunctionData, erc20Abi, fallback, http } from "viem";
import { CHAIN_KEYS, CHAINS, type ChainKey } from "../../src/features/app/lib/chains";
import { rpcUrls } from "../../src/features/app/lib/rpc";
const BASE = process.argv[2] ?? "http://localhost:3311";
const FROM = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"; // well-known public address (quotes/reads only)
const TO = "0x1111111111111111111111111111111111111111"; // plain EOA (zkSync reverts gas estimates to 0x…dEaD)
const SOL = 1151111081099710, USDC_SOL = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", SOL_ADDR = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const SOL_NATIVE = "11111111111111111111111111111111";
type Tok = { address: string; symbol: string; decimals: number; priceUSD?: number };
type Cell = { ok: boolean; note: string };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const toks: Record<number, Tok[]> = {};
async function tokens(id: number) { return (toks[id] ??= ((await (await fetch(`${BASE}/api/tokens?chainId=${id}`)).json()) as { tokens?: Tok[] }).tokens ?? []); }
// Chains LI.FI doesn't index return no token list; fall back to well-known tokens so the route is still exercised.
const ZERO = "0x0000000000000000000000000000000000000000";
const KNOWN: Record<number, { native: Tok; stable: Tok }> = {
  81457: { native: { address: ZERO, symbol: "ETH", decimals: 18, priceUSD: 3000 }, stable: { address: "0x4300000000000000000000000000000000000003", symbol: "USDB", decimals: 18, priceUSD: 1 } },
  7777777: { native: { address: ZERO, symbol: "ETH", decimals: 18, priceUSD: 3000 }, stable: { address: "0xCccCCccc7021b32EBb4e8C08314bD62F7c653EC4", symbol: "USDzC", decimals: 6, priceUSD: 1 } },
};
const native = async (id: number) => {
  const l = await tokens(id), sym = Object.values(CHAINS).find((c) => c.id === id)?.viem.nativeCurrency.symbol;
  return l.find((t) => /^0x0{40}$/.test(t.address)) ?? l.find((t) => t.symbol === sym) ?? KNOWN[id]?.native;
};
const stable = async (id: number) => { const l = await tokens(id); for (const s of ["USDC", "USDC.E", "USDT", "USDB", "DAI"]) { const t = l.find((x) => x.symbol.toUpperCase() === s); if (t) return t; } return KNOWN[id]?.stable; };
const raw = (t: Tok, usd: number) => { const p = t.priceUSD || (/USD/i.test(t.symbol) ? 1 : 0); if (!p) return null; return BigInt(Math.round((usd / p) * 10 ** Math.min(t.decimals, 12))) * 10n ** BigInt(Math.max(0, t.decimals - 12)); };
let last = 0;
async function quote(body: object, path = "/api/swap/quote"): Promise<Cell> {
  const wait = last + 1100 - Date.now(); if (wait > 0) await sleep(wait); last = Date.now();
  try {
    const r = await fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = (await r.json().catch(() => ({}))) as { tx?: unknown; tool?: string; error?: string };
    return r.status === 200 && j.tx ? { ok: true, note: j.tool ?? "ok" } : { ok: false, note: `${r.status} ${j.error ?? ""}`.trim().slice(0, 90) };
  } catch (e) { return { ok: false, note: (e as Error).message.slice(0, 90) }; }
}
async function firstOk(tries: (() => Promise<Cell | null>)[]): Promise<Cell> {
  let lastCell: Cell = { ok: false, note: "no token pair" };
  for (const t of tries) { const c = await t(); if (c?.ok) return c; if (c) lastCell = c; }
  return lastCell;
}
const evm = (from: number, to: number, ft: Tok, tt: Tok, amt: bigint) => ({ fromChainId: from, toChainId: to, fromToken: ft.address, toToken: tt.address, fromAmount: String(amt), fromAddress: FROM });
const pairQuote = async (from: number, to: number) => {
  const nf = await native(from), nt = await native(to), sf = await stable(from), st = await stable(to);
  return firstOk([
    async () => (nf && nt && raw(nf, 5) ? quote(evm(from, to, nf, nt, raw(nf, 5)!)) : null),
    async () => (sf && st && raw(sf, 5) ? quote(evm(from, to, sf, st, raw(sf, 5)!)) : null),
    async () => (nf && st && raw(nf, 5) ? quote(evm(from, to, nf, st, raw(nf, 5)!)) : null),
  ]);
};
const rows: Record<string, Record<string, Cell>> = {};
const balRes = (await (await fetch(`${BASE}/api/balances?address=${FROM}`)).json()) as { results: { chain: string; assets: unknown[]; error: string | null }[] };
for (const k of CHAIN_KEYS as readonly ChainKey[]) {
  const id = CHAINS[k].id, row: Record<string, Cell> = {};
  const b = balRes.results.find((x) => x.chain === k);
  row.balances = b && !b.error ? { ok: true, note: `${b.assets.length} assets` } : { ok: false, note: b?.error ?? "missing" };
  // send: build + gas-estimate a zero-value native transfer and a zero-amount ERC20 transfer (no signature, no broadcast)
  const c = createPublicClient({ chain: CHAINS[k].viem, transport: fallback(rpcUrls(k, undefined, CHAINS[k].viem.rpcUrls.default.http[0]).map((u) => http(u, { timeout: 8000, retryCount: 0 }))) });
  const err = (e: unknown) => (e as Error).message.split("\n")[0].slice(0, 70);
  const g1 = await c.estimateGas({ account: FROM, to: TO, value: 0n }).then(String, (e) => `ERR ${err(e)}`);
  const st = await stable(id);
  // zero-amount transfer to the sender itself (some tokens revert on transfers to the burn address)
  const g2 = st ? await c.estimateGas({ account: FROM, to: st.address as `0x${string}`, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [FROM, 0n] }) }).then(String, (e) => `ERR ${err(e)}`) : "ERR no stable";
  row.send = { ok: !g1.startsWith("ERR") && !g2.startsWith("ERR"), note: `native ${g1} / ${st?.symbol ?? "erc20"} ${g2}` };
  const n = await native(id), s = await stable(id);
  row.swap = await firstOk([
    async () => (n && s && raw(n, 5) ? quote(evm(id, id, n, s, raw(n, 5)!)) : null),
    async () => (n && s && raw(s, 5) ? quote(evm(id, id, s, n, raw(s, 5)!)) : null),
  ]);
  const hub = k === "base" ? CHAINS.arbitrum.id : CHAINS.base.id;
  row.bridgeIn = await pairQuote(hub, id);
  row.bridgeOut = await pairQuote(id, hub);
  rows[k] = row;
  console.error(k.padEnd(10), Object.entries(row).map(([c2, v]) => `${c2}:${v.ok ? "PASS" : "FAIL"}`).join(" "));
}
// Solana: bridge in (Base USDC -> SOL USDC) and out (SOL -> Base USDC), as the app's Solana panel uses them
{
  const su = await stable(CHAINS.base.id);
  const bIn = su ? await quote({ fromChainId: CHAINS.base.id, toChainId: SOL, fromToken: su.address, toToken: USDC_SOL, fromAmount: String(raw(su, 5)), fromAddress: FROM, toAddress: SOL_ADDR }) : { ok: false, note: "no base usdc" };
  const bOut = su ? await quote({ fromAddress: SOL_ADDR, fromToken: SOL_NATIVE, fromAmount: "30000000", toChainId: CHAINS.base.id, toToken: su.address, toAddress: FROM }, "/api/solana/quote") : { ok: false, note: "no base usdc" };
  rows.solana = { bridgeIn: bIn, bridgeOut: bOut };
  console.error("solana    ", `bridgeIn:${bIn.ok ? "PASS" : "FAIL"} bridgeOut:${bOut.ok ? "PASS" : "FAIL"}`);
}
console.log(JSON.stringify(rows, null, 1));
if (process.env.OUT) (await import("node:fs")).writeFileSync(process.env.OUT, JSON.stringify(rows, null, 1));
