/** Public receipt shaping + CSV-by-year. Pure — unit tested. Never includes private data beyond what's onchain unless the owner opted in to names. */
import type { AddressBookEntry, HistoryEntry } from "@/features/app/lib/types";
import { historyToCsv } from "@/features/app/lib/history-export";
import { explainTxError } from "@/features/app/lib/tx-errors";

/** Replace recipient addresses in labels with contact names for the OWNER only. */
export function withContactNames(h: HistoryEntry, book: AddressBookEntry[]): HistoryEntry {
  const map = new Map(book.map((c) => [c.address.toLowerCase(), c.label]));
  return {
    ...h,
    lines: h.lines.map((l) => {
      if (!l.to) return l;
      const name = map.get(l.to.toLowerCase());
      if (!name) return l;
      return { ...l, label: l.label.replace(/→\s+.+$/, `→ ${name}`) };
    }),
  };
}

/** Public receipt view: strip anything that isn't already on the chain (no owner, no demo flag; names only when opted in). */
export function publicReceipt(h: HistoryEntry, names: boolean, book: AddressBookEntry[]): {
  id: string; timestamp: number; mode: "send" | "swap" | "earn"; totalUsd: number; summary: string; batched: boolean;
  lines: { label: string; chain: string; status: string; to?: string; hash?: string; valueUsd: number; bridgeStatus?: string; receivingTx?: string; error?: string; errorHint?: string }[];
} {
  const named = names ? withContactNames(h, book) : h;
  return {
    id: named.id, timestamp: named.timestamp, mode: named.mode, totalUsd: named.totalUsd,
    summary: names ? named.summary : named.summary.replace(/\bto\b.+$/i, "to recipient(s)"),
    batched: named.batched,
    lines: named.lines.filter((l) => l.status === "success" || l.status === "error").slice(0, 40).map((l) => ({
      label: names ? l.label : l.label.replace(/→\s+.+$/, "→ recipient"),
      chain: l.chain, status: l.status, to: l.to, hash: l.hash, valueUsd: l.valueUsd, bridgeStatus: l.bridgeStatus, receivingTx: l.receivingTx,
      ...(l.status === "error" ? { error: explainTxError(l.error ?? "").message, errorHint: explainTxError(l.error ?? "").fix } : {}),
    })),
  };
}

/** CSV for one calendar year (UTC). */
export function historyCsvForYear(entries: HistoryEntry[], year: number): string {
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  return historyToCsv(entries.filter((h) => h.timestamp >= start && h.timestamp < end));
}
