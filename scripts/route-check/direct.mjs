// Direct LI.FI quotes with the SAME params as /api/swap/quote and /api/solana/quote (keyless: ~75 quotes / 2 h per IP — keep the list short).
// Saves the raw quotes so tests/scripts can re-run the app's own guards (checkQuote / checkSolQuote) and simulate the tx. Read-only.
import { appendFileSync, readFileSync } from "node:fs";
const OUT = process.env.OUT ?? "/workspace/rc/direct.jsonl";
const FROM = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";
const SOLA = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const cases = JSON.parse(readFileSync(process.argv[2], "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const c of cases) {
  const p = new URLSearchParams({ fromChain: String(c.fc), toChain: String(c.tc), fromToken: c.ft, toToken: c.tt, fromAmount: c.amt, fromAddress: c.from ?? FROM, toAddress: c.to ?? (c.tc === 1151111081099710 ? SOLA : FROM), slippage: String(c.slip ?? 0.005), integrator: "sendit", ...(c.fc === 1151111081099710 ? {} : { order: "CHEAPEST" }) });
  const t0 = Date.now();
  const r = await fetch(`https://li.quest/v1/quote?${p}`);
  const j = await r.json().catch(() => ({}));
  const e = j.estimate ?? {};
  const rec = { ...c, status: r.status, ms: Date.now() - t0, remaining: r.headers.get("ratelimit-remaining"), tool: j.toolDetails?.name ?? j.tool, toolKey: j.tool, steps: (j.includedSteps ?? []).map((s) => s.tool), gasUsd: (e.gasCosts ?? []).reduce((s, g) => s + Number(g.amountUSD ?? 0), 0), feeUsd: (e.feeCosts ?? []).reduce((s, f) => s + Number(f.amountUSD ?? 0), 0), eta: e.executionDuration, fromUsd: e.fromAmountUSD, toUsd: e.toAmountUSD, toAmount: e.toAmount, toAmountMin: e.toAmountMin, approvalAddress: e.approvalAddress, toDecimals: j.action?.toToken?.decimals, action: j.action, tx: j.transactionRequest, message: j.message, code: j.code };
  appendFileSync(OUT, JSON.stringify(rec) + "\n");
  process.stderr.write(`${r.status} ${c.label} | ${rec.tool ?? j.message ?? ""} | left ${rec.remaining}\n`);
  if (r.status === 429) break;
  await sleep(600);
}
