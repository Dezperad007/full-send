import type { AddressBookEntry, ResolvedRecipient } from "@/features/app/lib/types";

/** Most recipients one quick send will carry (same cap as a crew). */
export const MAX_QUICK_SEND = 50;

/**
 * Selected contacts → the recipient chips the Send composer starts with. Book order, one per address (two contacts that point at the
 * same wallet become one chip), contacts that no longer exist are dropped, and the list is capped. Nothing is amounts or tokens:
 * the composer still asks for those and the user reviews and signs as usual.
 */
export function contactsToRecipients(book: AddressBookEntry[], ids: readonly string[]): { recipients: ResolvedRecipient[]; capped: boolean } {
  const want = new Set(ids);
  const seen = new Set<string>();
  const recipients: ResolvedRecipient[] = [];
  let capped = false;
  for (const c of book) {
    if (!want.has(c.id)) continue;
    const key = c.address.toLowerCase();
    if (seen.has(key)) continue;
    if (recipients.length >= MAX_QUICK_SEND) { capped = true; break; }
    seen.add(key);
    recipients.push({ input: c.label, address: c.address, label: c.label, source: "addressBook" });
  }
  return { recipients, capped };
}
