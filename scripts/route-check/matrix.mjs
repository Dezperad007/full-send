// Live quote matrix against the deployed app's own API routes. Read-only: quotes only, nothing is signed or sent.
// Usage: node scripts/route-check/matrix.mjs [baseUrl]   (ONLY=same,bridge,mesh,combo,tosol,unsup  OUT=file.json)
// Per-chain capability sweep (balances/send/swap/bridgeIn/bridgeOut for every chain + Solana): scripts/chain-check/capabilities.mts
// NOTE: without LIFI_API_KEY, LI.FI allows ~75 quotes per 2 h per IP — the full matrix (~230 quotes) needs a key or several runs.
import { writeFileSync } from "node:fs";
const BASE = process.argv[2] ?? "https://full-send.vercel.app";
const FROM = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"; // well-known public address (quotes only)
const SOL_DEST = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM"; // well-known public Solana address (receiver only)
const SOL = 1151111081099710;
const USDC_SOL = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const CHAINS = { ethereum: 1, base: 8453, arbitrum: 42161, optimism: 10, polygon: 137, bsc: 56, avalanche: 43114, zksync: 324, linea: 59144, scroll: 534352, unichain: 130, gnosis: 100, mantle: 5000, celo: 42220, blast: 81457, zora: 7777777 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const toks = {};
async function tokens(id) {
  if (!toks[id]) toks[id] = (await (await fetch(`${BASE}/api/tokens?chainId=${id}`)).json()).tokens ?? [];
  return toks[id];
}
const pick = async (id, sym) => (await tokens(id)).find((t) => t.symbol.toUpperCase() === sym.toUpperCase());
const native = async (id) => (await tokens(id)).find((t) => /^0x0{40}$/.test(t.address));
const popular = async (id) => { const l = await tokens(id); for (const s of ["WBTC", "cbBTC", "WETH", "DAI", "USDT"]) { const t = l.find((x) => x.symbol === s); if (t) return t; } return null; };
const raw = (t, usd) => { const p = t.priceUSD || (/USD/i.test(t.symbol) ? 1 : 0); if (!p) return null; const n = usd / p; return BigInt(Math.round(n * 10 ** Math.min(t.decimals, 12))) * 10n ** BigInt(Math.max(0, t.decimals - 12)); };
const results = [];
let last = 0;
async function quote(cat, label, body, path = "/api/swap/quote", gap = 1100) {
  const wait = last + gap - Date.now(); if (wait > 0) await sleep(wait); last = Date.now();
  const t0 = Date.now();
  let status = 0, j = {};
  try { const r = await fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); status = r.status; j = await r.json().catch(() => ({})); } catch (e) { j = { error: String(e) }; }
  const ok = status === 200 && (j.tx || typeof j.tx === "string");
  const rec = { cat, label, ok, status, ms: Date.now() - t0, tool: j.tool, bridge: j.bridge, gasUsd: j.gasUsd, feeUsd: j.feeUsd, eta: j.durationSec, fromUsd: j.fromAmountUsd, toUsd: j.toAmountUsd, extra: j.extraNativeValue, error: j.error, body, tx: j.tx, approvalAddress: j.approvalAddress };
  results.push(rec);
  writeFileSync(process.env.OUT ?? "/workspace/matrix-out.json", JSON.stringify(results, null, 1));
  process.stderr.write(`${ok ? "PASS" : "FAIL"} ${cat} | ${label} | ${j.tool ?? ""} ${j.error ?? ""}\n`);
  return rec;
}
const evm = (from, to, ft, tt, amt, extra = {}) => ({ fromChainId: from, toChainId: to, fromToken: ft.address, toToken: tt.address ?? tt, fromAmount: String(amt), fromAddress: FROM, ...extra });
const only = process.env.ONLY;
const want = (c) => !only || only.split(",").includes(c);
const LIFI = ["ethereum", "base", "arbitrum", "optimism", "polygon", "bsc", "avalanche", "zksync", "linea", "scroll", "unichain", "gnosis", "mantle", "celo"];
const AMTS = [["small", 3], ["mid", 300]];
// 1. same-chain swaps
if (want("same")) for (const k of LIFI) {
  const id = CHAINS[k]; const n = await native(id), u = await pick(id, "USDC"), p = await popular(id);
  for (const [an, usd] of AMTS) {
    if (n && u) await quote("same-chain", `${k} ${n.symbol}->USDC ${an}`, evm(id, id, n, u, raw(n, usd)));
    if (n && u) await quote("same-chain", `${k} USDC->${n.symbol} ${an}`, evm(id, id, u, n, raw(u, usd)));
    if (u && p) await quote("same-chain", `${k} USDC->${p.symbol} ${an}`, evm(id, id, u, p, raw(u, usd)));
  }
}
// 2. EVM<->EVM bridges, hub = base (both directions), native->native & USDC->USDC
if (want("bridge")) for (const k of LIFI.filter((x) => x !== "base")) {
  const a = CHAINS.base, b = CHAINS[k];
  for (const [x, y, xn] of [[a, b, "base->" + k], [b, a, k + "->base"]]) {
    const nx = await native(x), ny = await native(y), ux = await pick(x, "USDC"), uy = await pick(y, "USDC");
    for (const [an, usd] of AMTS) {
      if (an === "mid" && !["ethereum", "arbitrum", "optimism", "polygon", "bsc", "avalanche"].includes(k)) continue;
      if (nx && ny) await quote("evm-bridge", `${xn} ${nx.symbol}->${ny.symbol} ${an}`, evm(x, y, nx, ny, raw(nx, usd)));
      if (ux && uy) await quote("evm-bridge", `${xn} USDC->USDC ${an}`, evm(x, y, ux, uy, raw(ux, usd)));
    }
  }
}
// 2b. mesh between majors (not via base), USDC small
if (want("mesh")) { const M = ["ethereum", "arbitrum", "optimism", "polygon", "bsc", "avalanche"]; for (const x of M) for (const y of M) if (x !== y) { const ux = await pick(CHAINS[x], "USDC"), uy = await pick(CHAINS[y], "USDC"); await quote("evm-bridge", `${x}->${y} USDC->USDC small`, evm(CHAINS[x], CHAINS[y], ux, uy, raw(ux, 5))); } }
// 3. swap+bridge combos
if (want("combo")) for (const [x, y] of [["base", "arbitrum"], ["arbitrum", "polygon"], ["optimism", "bsc"], ["ethereum", "base"], ["polygon", "avalanche"], ["bsc", "base"], ["avalanche", "optimism"], ["linea", "base"], ["zksync", "arbitrum"], ["gnosis", "base"], ["celo", "base"], ["mantle", "arbitrum"]]) {
  const nx = await native(CHAINS[x]), uy = await pick(CHAINS[y], "USDC"), ux = await pick(CHAINS[x], "USDC"), ny = await native(CHAINS[y]);
  await quote("swap+bridge", `${x} ${nx.symbol} -> ${y} USDC`, evm(CHAINS[x], CHAINS[y], nx, uy, raw(nx, 20)));
  await quote("swap+bridge", `${x} USDC -> ${y} ${ny.symbol}`, evm(CHAINS[x], CHAINS[y], ux, ny, raw(ux, 20)));
}
// 4. EVM -> Solana
if (want("tosol")) for (const k of ["ethereum", "base", "arbitrum", "optimism", "polygon", "bsc", "avalanche", "linea", "zksync"]) {
  const id = CHAINS[k]; const n = await native(id), u = await pick(id, "USDC");
  for (const [an, usd] of [["small", 10], ["mid", 300]]) {
    await quote("evm->solana", `${k} ${n.symbol}->SOL ${an}`, evm(id, SOL, n, "11111111111111111111111111111111", raw(n, usd), { toAddress: SOL_DEST }));
    await quote("evm->solana", `${k} USDC->USDC(sol) ${an}`, evm(id, SOL, u, USDC_SOL, raw(u, usd), { toAddress: SOL_DEST }));
  }
}
// 5. unsupported chains (expect clean 422)
if (want("unsup")) for (const k of ["zora", "blast"]) {
  await quote("unsupported", `${k} ETH->USDC`, { fromChainId: CHAINS[k], toChainId: CHAINS[k], fromToken: "0x0000000000000000000000000000000000000000", toToken: "0x0000000000000000000000000000000000000001", fromAmount: "1000000000000000", fromAddress: FROM });
  await quote("unsupported", `base ETH -> ${k}`, { fromChainId: 8453, toChainId: CHAINS[k], fromToken: "0x0000000000000000000000000000000000000000", toToken: "0x0000000000000000000000000000000000000000", fromAmount: "1000000000000000", fromAddress: FROM });
}
writeFileSync(process.env.OUT ?? "/workspace/matrix-out.json", JSON.stringify(results, (k, v) => (typeof v === "bigint" ? v.toString() : v), 1));
const pass = results.filter((r) => r.ok).length; process.stderr.write(`DONE ${pass}/${results.length}\n`);
