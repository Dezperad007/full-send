/**
 * Recipient safety: flags first-time recipients and address-poisoning
 * lookalikes (same leading/trailing hex as a known address, different middle).
 */
import { getAddress, isAddress } from "viem";
import type { AddressBookEntry, HistoryEntry } from "@/features/app/lib/types";

export type RecipientFlag = "new" | "lookalike" | "self" | "known";

export type RecipientCheck = {
  address: `0x${string}`;
  checksum: string;
  flags: RecipientFlag[];
  /** Known address this one imitates (for lookalikes). */
  resembles?: string;
};

export function knownAddresses(history: HistoryEntry[], book: AddressBookEntry[]): Set<string> {
  const s = new Set<string>();
  for (const c of book) s.add(c.address.toLowerCase());
  for (const h of history) {
    if (h.demo) continue;
    for (const l of h.lines) if (l.to && l.status === "success") s.add(l.to.toLowerCase());
  }
  return s;
}

/** Same first 4 + last 4 hex chars but a different address = classic poisoning pattern. */
export function isLookalike(a: string, b: string): boolean {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x === y || x.length !== 42 || y.length !== 42) return false;
  return x.slice(2, 6) === y.slice(2, 6) && x.slice(-4) === y.slice(-4);
}

export function checkRecipient(address: string, known: Set<string>, self?: string): RecipientCheck {
  if (!isAddress(address)) throw new Error("Invalid address");
  const lower = address.toLowerCase();
  const flags: RecipientFlag[] = [];
  let resembles: string | undefined;
  if (self && lower === self.toLowerCase()) flags.push("self");
  if (known.has(lower)) flags.push("known");
  else {
    flags.push("new");
    for (const k of known) {
      if (isLookalike(lower, k)) {
        flags.push("lookalike");
        resembles = getAddress(k);
        break;
      }
    }
  }
  return { address: lower as `0x${string}`, checksum: getAddress(address), flags, resembles };
}
