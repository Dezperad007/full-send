/**
 * Re-runs the app's own quote guards on saved LI.FI quotes and test-runs every EVM transaction with eth_call
 * (state overrides give the public test address a balance + allowance). Read-only — nothing is signed or sent.
 * Usage: npx tsx scripts/route-check/guard-sim.mts /workspace/rc/direct.jsonl
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, encodeAbiParameters, encodeFunctionData, erc20Abi, http, keccak256, maxUint256, toHex, type Address, type Hex } from "viem";
import { getAddressEncoder, getCompiledTransactionMessageDecoder, getTransactionDecoder } from "@solana/kit";
import { chainById } from "../../src/features/app/lib/chains";
import { checkQuote } from "../../src/features/app/lib/quote-guard";
import { checkSolQuote, LIFI_SOLANA_CHAIN_ID } from "../../src/features/app/lib/solana";

const FROM = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045" as Address;
type Rec = { cat: string; label: string; fc: number; tc: number; ft: string; tt: string; amt: string; from?: string; to?: string; status: number; tool?: string; approvalAddress?: string; tx?: { to: string; data: string; value?: string; chainId?: number }; action?: Record<string, unknown>; message?: string; [k: string]: unknown };
const recs: Rec[] = readFileSync(process.argv[2], "utf8").trim().split("\n").map((l) => JSON.parse(l));
const word = (a: string) => encodeAbiParameters([{ type: "address" }], [a as Address]);
const mapSlot = (key: Hex, slot: bigint) => keccak256(`${key}${encodeAbiParameters([{ type: "uint256" }], [slot]).slice(2)}` as Hex);
const clients = new Map<number, ReturnType<typeof createPublicClient>>();
const client = (id: number) => { if (!clients.has(id)) clients.set(id, createPublicClient({ chain: chainById(id)!.viem, transport: http(undefined, { timeout: 20_000 }) })); return clients.get(id)!; };

/** Finds the balance and allowance mapping slots of an ERC-20 by probing with state overrides. */
async function tokenOverrides(chainId: number, token: Address, spender: Address) {
  const c = client(chainId);
  const big = toHex(10n ** 30n, { size: 32 });
  let bal: bigint | null = null;
  for (let i = 0n; i < 20n; i++) {
    const slot = mapSlot(word(FROM), i);
    try {
      const r = await c.call({ to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [FROM] }), stateOverride: [{ address: token, stateDiff: [{ slot, value: big }] }] });
      if (r.data && BigInt(r.data) === 10n ** 30n) { bal = i; break; }
    } catch { /* next */ }
  }
  if (bal === null) return null;
  for (let i = 0n; i < 20n; i++) {
    const slot = mapSlot(word(spender), BigInt(mapSlot(word(FROM), i)));
    try {
      const r = await c.call({ to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: "allowance", args: [FROM, spender] }), stateOverride: [{ address: token, stateDiff: [{ slot, value: toHex(maxUint256, { size: 32 }) }] }] });
      if (r.data && BigInt(r.data) === maxUint256) return [{ slot: mapSlot(word(FROM), bal), value: big }, { slot, value: toHex(maxUint256, { size: 32 }) }];
    } catch { /* next */ }
  }
  return null;
}

const out: Record<string, unknown>[] = [];
for (const r of recs) {
  const row: Record<string, unknown> = { cat: r.cat, label: r.label, status: r.status, tool: r.tool, gasUsd: r.gasUsd, feeUsd: r.feeUsd, eta: r.eta, fromUsd: r.fromUsd, toUsd: r.toUsd, message: r.message };
  if (r.status !== 200 || !r.tx) { out.push({ ...row, guard: "no quote" }); continue; }
  if (r.fc === LIFI_SOLANA_CHAIN_ID) {
    try {
      const tx = getTransactionDecoder().decode(Uint8Array.from(Buffer.from(r.tx.data, "base64")));
      const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
      const signers = msg.staticAccounts.slice(0, msg.header.numSignerAccounts).map(String);
      const bad = checkSolQuote({ fromAddress: r.from!, fromToken: r.ft, fromAmount: r.amt, toChainId: r.tc, toToken: r.tt, toAddress: r.to ?? FROM }, r as never, { signers });
      row.guard = bad ?? "ok"; row.solTxBytes = tx.messageBytes.length; row.signers = signers.length;
    } catch (e) { row.guard = `decode error ${(e as Error).message}`; }
    out.push(row); continue;
  }
  const solHex = r.tc === LIFI_SOLANA_CHAIN_ID ? Buffer.from(getAddressEncoder().encode((r.to ?? "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM") as never)).toString("hex") : undefined;
  const g = checkQuote({ fromChainId: r.fc, fromToken: r.ft, fromAmount: BigInt(r.amt), receiver: r.to ?? FROM, tx: { to: r.tx.to, data: r.tx.data, value: r.tx.value ?? "0", chainId: r.tx.chainId }, approvalAddress: r.approvalAddress ?? null, solanaReceiverHex: solHex });
  row.guard = g.ok ? "ok" : g.reason;
  if (g.ok) row.extraNative = g.extraNativeValue.toString();
  // eth_call simulation
  try {
    const native = /^0x0{40}$/.test(r.ft);
    const so: { address: Address; balance?: bigint; code?: Hex; stateDiff?: { slot: Hex; value: Hex }[] }[] = [{ address: FROM, balance: 10n ** 24n, code: "0x" }];
    if (!native) {
      const ov = await tokenOverrides(r.fc, r.ft as Address, r.approvalAddress as Address);
      if (!ov) { row.sim = "skip: couldn't find token storage slots"; out.push(row); continue; }
      so.push({ address: r.ft as Address, stateDiff: ov });
    }
    await client(r.fc).call({ account: FROM, to: r.tx.to as Address, data: r.tx.data as Hex, value: BigInt(r.tx.value ?? "0"), stateOverride: so });
    row.sim = "ok";
  } catch (e) {
    const m = (e as { shortMessage?: string; details?: string; message?: string });
    row.sim = `revert: ${(m.details ?? m.shortMessage ?? m.message ?? "").slice(0, 160)}`;
  }
  out.push(row);
  process.stderr.write(`${row.guard === "ok" ? "G-ok" : "G-FAIL"} ${String(row.sim).slice(0, 60).padEnd(60)} ${r.label}\n`);
}
writeFileSync(process.argv[3] ?? "/workspace/rc/guard-sim.json", JSON.stringify(out, null, 1));
