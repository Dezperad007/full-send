import { CHAINS, type ChainKey } from "@/features/app/lib/chains";
import type { ExecLine, HistoryEntry } from "@/features/app/lib/types";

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

export const CSV_HEADER = ["timestamp_utc", "batch_id", "mode", "demo", "chain", "chain_id", "label", "status", "value_usd", "recipient", "tx_hash", "bridge_status", "receiving_tx", "error"];

export function historyToCsv(entries: HistoryEntry[]): string {
  const rows = [CSV_HEADER.join(",")];
  for (const h of [...entries].sort((a, b) => a.timestamp - b.timestamp)) {
    for (const l of h.lines) {
      rows.push([new Date(h.timestamp).toISOString(), h.id, h.mode, h.demo ? "yes" : "no", l.chain, CHAINS[l.chain]?.id ?? "", l.label, l.status, l.valueUsd.toFixed(2), l.to ?? "", l.hash ?? "", l.bridgeStatus ?? "", l.receivingTx ?? "", l.error ?? ""].map(csvCell).join(","));
    }
  }
  return rows.join("\r\n") + "\r\n";
}
