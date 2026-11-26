import { CHAINS, type ChainKey } from "@/features/app/lib/chains";
import type { ExecLine, HistoryEntry } from "@/features/app/lib/types";
import { explainTxError } from "@/features/app/lib/tx-errors";

export type ChainStatus = { chain: ChainKey; total: number; ok: number; failed: number; pending: number; state: "done" | "partial" | "failed" | "pending" };

const isOk = (l: ExecLine) => l.status === "success" && (!l.bridge || l.bridgeStatus === "DONE" || l.bridgeStatus === undefined);
const isPending = (l: ExecLine) => l.status === "pending" || l.status === "signing" || (l.status === "success" && !!l.bridge && l.bridgeStatus === "PENDING");

/** Per-chain rollup for the timeline. */
export function chainStatuses(h: HistoryEntry): ChainStatus[] {
  const m = new Map<ChainKey, ExecLine[]>();
  for (const l of h.lines) m.set(l.chain, [...(m.get(l.chain) ?? []), l]);
  return [...m].map(([chain, ls]) => {
    const pending = ls.filter(isPending).length;
    const ok = ls.filter((l) => isOk(l) && !isPending(l)).length;
    const failed = ls.length - ok - pending;
    const state = pending ? "pending" : failed === 0 ? "done" : ok === 0 ? "failed" : "partial";
    return { chain, total: ls.length, ok, failed, pending, state };
  });
}

/** Spreadsheet-safe cell: quotes, and neutralises =,+,-,@ formula injection from token labels. */
export function csvCell(v: unknown): string {
  let s = v === undefined || v === null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const CSV_HEADER = ["timestamp_utc", "batch_id", "type", "mode", "demo", "chain", "chain_id", "label", "status", "token_in", "amount_in", "token_out", "amount_out", "value_usd", "fee_usd", "cost_basis_usd", "recipient", "tx_hash", "bridge_status", "receiving_tx", "error", "what_to_do"];

export const CSV_NOTE = "# Not tax advice. USD values are estimates from the quote at the time; cost_basis_usd is a simple estimate (USD value spent to acquire token_out, or deposited). Check with a tax professional.";

/** Activity type for a line (older entries without `kind` are inferred from mode/label). */
export function lineType(h: HistoryEntry, l: ExecLine): string {
  const k = l.kind ?? (h.mode === "earn" ? (/withdraw/i.test(l.label) ? "withdraw" : "deposit") : h.mode === "send" ? (l.bridge ? "bridge" : "transfer") : l.bridge ? "bridge" : /approv|permit2 once/i.test(l.label) ? "approve" : "swap");
  return { transfer: "send", swap: "swap", bridge: l.to && h.mode === "send" ? "send_crosschain" : "bridge", approve: "approve", fee: "fee", deposit: "earn_deposit", withdraw: "earn_withdraw" }[k] ?? k;
}

/** Simple cost basis: what you paid (USD at the time) for the coin you received; deposits carry their USD value. Empty when unknown. */
export function costBasis(type: string, l: ExecLine): string {
  if (l.status !== "success" || !(l.valueUsd > 0)) return "";
  if (type === "swap" || type === "bridge" || type === "earn_deposit") return (l.valueUsd + (l.trade?.feeUsd ?? 0)).toFixed(2);
  return "";
}

export function historyToCsv(entries: HistoryEntry[]): string {
  const rows = [CSV_HEADER.join(",")];
  for (const h of [...entries].sort((a, b) => a.timestamp - b.timestamp)) {
    for (const l of h.lines) {
      const type = lineType(h, l);
      const tr = l.trade;
      rows.push([
        new Date(h.timestamp).toISOString(), h.id, type, h.mode, h.demo ? "yes" : "no", l.chain, CHAINS[l.chain]?.id ?? "", l.label, l.status,
        tr?.inSymbol ?? "", tr?.inAmount ?? "", tr?.outSymbol ?? "", tr?.outAmount ?? "",
        l.valueUsd > 0 ? l.valueUsd.toFixed(2) : "", tr?.feeUsd !== undefined ? tr.feeUsd.toFixed(2) : "", costBasis(type, l),
        l.to ?? "", l.hash ?? "", l.bridgeStatus ?? "", l.receivingTx ?? "", l.error ?? "", l.status === "error" ? (l.errorHint ?? explainTxError(l.error ?? "").fix) : "",
      ].map(csvCell).join(","));
    }
  }
  rows.push(csvCell(CSV_NOTE));
  return rows.join("\r\n") + "\r\n";
}
