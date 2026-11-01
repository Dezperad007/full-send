import { uid } from "@/features/app/lib/format";
import type { AddressBookEntry, TokenAsset, TransferLine } from "@/features/app/lib/types";

/** A saved group of contacts with per-member amounts. "Repeat" only builds a DRAFT batch; the user still reviews + signs. */
export type CrewMember = { contactId: string; amount: string };
export type Crew = {
  id: string;
  name: string;
  chainId: number;
  /** null = native */
  token: `0x${string}` | null;
  symbol: string;
  members: CrewMember[];
  createdAt: number;
  lastRunAt?: number;
};

export const MAX_CREW = 50;

export function crewError(c: Pick<Crew, "name" | "members">, book: AddressBookEntry[]): string | null {
  if (!c.name.trim()) return "Name the crew";
  if (c.members.length === 0) return "Add at least one member";
  if (c.members.length > MAX_CREW) return `Max ${MAX_CREW} members`;
  const ids = new Set<string>();
  for (const m of c.members) {
    if (ids.has(m.contactId)) return "A contact is listed twice";
    ids.add(m.contactId);
    if (!book.some((b) => b.id === m.contactId)) return "A member is no longer in your contacts";
    if (!/^\d+(\.\d+)?$/.test(m.amount) || Number(m.amount) <= 0) return "Every member needs an amount > 0";
  }
  return null;
}

/** Draft transfer lines for a crew. Unknown contacts/assets are reported, never silently dropped. */
export function crewToLines(c: Crew, book: AddressBookEntry[], assets: TokenAsset[]): { lines: TransferLine[]; errors: string[] } {
  const errors: string[] = [];
  const asset = assets.find((a) => a.chainId === c.chainId && (c.token ? a.contractAddress?.toLowerCase() === c.token.toLowerCase() : a.isNative));
  if (!asset) return { lines: [], errors: [`You don't hold ${c.symbol} on that chain right now`] };
  const lines: TransferLine[] = [];
  for (const m of c.members) {
    const who = book.find((b) => b.id === m.contactId);
    if (!who) { errors.push("A member was removed from contacts"); continue; }
    lines.push({
      id: `crew:${c.id}:${uid()}`,
      asset,
      amount: m.amount,
      recipient: { input: who.label, address: who.address, label: who.label, source: "addressBook" },
    });
  }
  return { lines, errors };
}
