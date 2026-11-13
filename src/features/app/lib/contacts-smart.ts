/** v3.40 smarter contacts: tags, per-contact defaults, recent recipients, "send again". Pure — unit tested. Nothing here signs or sends. */
import { uid } from "@/features/app/lib/format";
import type { Address, AddressBookEntry, HistoryEntry, ResolvedRecipient, TokenAsset, TransferLine } from "@/features/app/lib/types";
import { MAX_QUICK_SEND } from "@/features/app/lib/contacts-send";

export const MAX_TAGS = 8;

/** "Family, rent  #work" → ["family","rent","work"] (lowercase, ≤24 chars, unique, ≤8). */
export function parseTags(input: string): string[] {
  const out: string[] = [];
  for (const raw of input.split(/[,\n#]+/)) {
    const t = raw.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9\-_]/g, "").slice(0, 24);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}
export const allTags = (book: AddressBookEntry[]) => [...new Set(book.flatMap((c) => c.tags ?? []))].sort();

/** The coin a contact's default points at, if the wallet holds it right now. */
export function defaultAsset(c: AddressBookEntry, assets: TokenAsset[]): TokenAsset | null {
  if (!c.defaultAmount || !c.defaultChainId) return null;
  const tok = c.defaultToken?.toLowerCase();
  return assets.find((a) => a.chainId === c.defaultChainId && (tok ? a.contractAddress?.toLowerCase() === tok : a.isNative) && !a.spam) ?? null;
}

/**
 * Selected contacts → either full draft lines (when EVERY selected contact has a usable default coin + amount) or just recipients
 * (the composer then asks for coin and amount). Never mixes, so nobody is silently sent less than they expect.
 */
export function contactsToDraft(book: AddressBookEntry[], ids: readonly string[], assets: TokenAsset[]):
  { lines: TransferLine[] | null; recipients: ResolvedRecipient[]; capped: boolean; withDefaults: number } {
  const want = new Set(ids);
  const seen = new Set<string>();
  const picked: AddressBookEntry[] = [];
  let capped = false;
  for (const c of book) {
    if (!want.has(c.id)) continue;
    const k = c.address.toLowerCase();
    if (seen.has(k)) continue;
    if (picked.length >= MAX_QUICK_SEND) { capped = true; break; }
    seen.add(k);
    picked.push(c);
  }
  const recipients = picked.map((c): ResolvedRecipient => ({ input: c.label, address: c.address, label: c.label, source: "addressBook" }));
  const assetsFor = picked.map((c) => defaultAsset(c, assets));
  const withDefaults = assetsFor.filter(Boolean).length;
  if (!picked.length || withDefaults !== picked.length) return { lines: null, recipients, capped, withDefaults };
  const lines = picked.map((c, i): TransferLine => ({ id: `contact:${c.id}:${uid()}`, asset: assetsFor[i]!, amount: c.defaultAmount!, recipient: recipients[i] }));
  return { lines, recipients, capped, withDefaults };
}

export type Recent = { address: Address; label: string; at: number; count: number; contactId?: string };

/** "5 USDC → mom" / "5 USDC → mom on Base (USDC)" → parts. */
export function parseLineLabel(label: string): { amount: string; symbol: string; who: string } | null {
  const m = /^(\d+(?:\.\d+)?) (\S{1,20}) → (.+?)(?: on [^()]+ \([^)]*\))?$/.exec(label.trim());
  return m ? { amount: m[1], symbol: m[2], who: m[3] } : null;
}

/** Who this wallet paid most recently (successful transfers in synced history), newest first, one row per address. */
export function recentRecipients(history: HistoryEntry[], book: AddressBookEntry[], self: string | undefined, limit = 6): Recent[] {
  const byAddr = new Map<string, Recent>();
  const names = new Map(book.map((c) => [c.address.toLowerCase(), c]));
  for (const h of history) {
    if (h.demo || h.mode !== "send") continue;
    for (const l of h.lines) {
      if (l.status !== "success" || !l.to) continue;
      const k = l.to.toLowerCase();
      if (self && k === self.toLowerCase()) continue;
      const cur = byAddr.get(k);
      if (cur) { cur.count++; cur.at = Math.max(cur.at, h.timestamp); continue; }
      const c = names.get(k);
      byAddr.set(k, { address: l.to, label: c?.label ?? parseLineLabel(l.label)?.who ?? `${l.to.slice(0, 6)}…${l.to.slice(-4)}`, at: h.timestamp, count: 1, contactId: c?.id });
    }
  }
  return [...byAddr.values()].sort((a, b) => b.at - a.at).slice(0, limit);
}

/** Draft lines that repeat the successful transfers of a past send (same coin, chain, amount, person). Bridged/swap lines are skipped. */
export function sendAgainLines(h: HistoryEntry, assets: TokenAsset[], book: AddressBookEntry[]): { lines: TransferLine[]; skipped: number } {
  const lines: TransferLine[] = [];
  let skipped = 0;
  for (const l of h.lines) {
    const p = parseLineLabel(l.label);
    if (h.mode !== "send" || l.status !== "success" || !l.to || l.bridge || !p) { if (l.status === "success") skipped++; continue; }
    const asset = assets.find((a) => a.chain === l.chain && a.symbol.toUpperCase() === p.symbol.toUpperCase() && !a.spam);
    if (!asset) { skipped++; continue; }
    const c = book.find((b) => b.address.toLowerCase() === l.to!.toLowerCase());
    lines.push({ id: `again:${h.id}:${uid()}`, asset, amount: p.amount, recipient: { input: c?.label ?? p.who, address: l.to, label: c?.label ?? p.who, source: c ? "addressBook" : "address" } });
  }
  return { lines, skipped };
}
