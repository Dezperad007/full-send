/**
 * v3.35 wallet sync (pure logic, shared by the browser and tests).
 *
 * Supabase (si_wallet_data) is the source of truth for a wallet's history, scheduled sends, contacts and crews; this
 * device's storage is only a cache. Every record is {kind, id, u (updatedAt ms), data | null (tombstone)}.
 * `reconcile` merges the device's lists with the server's records (last write wins by `u`, tombstones win ties)
 * and returns the new local lists plus exactly what has to be pushed. It never needs the device clock to be right
 * about *other* devices' edits, only about this device's own edits (the server also clamps `u` to "now + 5 min").
 */
export const SYNC_KINDS = ["history", "schedule", "contact", "crew"] as const;
export type SyncKind = (typeof SYNC_KINDS)[number];

export type Item = Record<string, unknown> & { id: string };
export type Remote = { kind: SyncKind; id: string; u: number; data: Item | null };
export type Push = { kind: SyncKind; id: string; u: number; data: Item | null };
/** What this device last agreed on with the server: `${kind}:${id}` → content hash + the `u` it carried. */
export type Meta = Record<string, { h: string; u: number }>;

/** Stable JSON (sorted keys) → short FNV-1a hash. Only used to notice local edits, never for security. */
export function stableHash(v: unknown): string {
  const s = JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + s.length.toString(36);
}

/** The best "last changed" time an item carries by itself (used the first time we see it). */
export function itemTime(kind: SyncKind, it: Item): number {
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
  return n(it.updatedAt) || n(it.timestamp) || n(it.createdAt) || 0;
}

export type Lists = Record<SyncKind, Item[]>;
export const emptyLists = (): Lists => ({ history: [], schedule: [], contact: [], crew: [] });

export type ReconcileResult = { lists: Lists; push: Push[]; meta: Meta; applied: Record<SyncKind, number>; sentUp: Record<SyncKind, number> };

/** `full` = `remote` is the server's complete set (not an incremental pull), so a record missing there is really missing. */
export function reconcile(local: Lists, remote: Remote[], meta: Meta, now: number, full = true): ReconcileResult {
  const out = emptyLists();
  const push: Push[] = [];
  const nextMeta: Meta = { ...meta };
  const applied = { history: 0, schedule: 0, contact: 0, crew: 0 } as Record<SyncKind, number>;
  const sentUp = { history: 0, schedule: 0, contact: 0, crew: 0 } as Record<SyncKind, number>;
  const rem = new Map(remote.map((r) => [`${r.kind}:${r.id}`, r]));

  for (const kind of SYNC_KINDS) {
    const seen = new Set<string>();
    for (const it of local[kind]) {
      const key = `${kind}:${it.id}`;
      if (!it.id || seen.has(key)) continue;
      seen.add(key);
      const h = stableHash(it);
      const m = meta[key];
      const r = rem.get(key);
      const localU = !m ? (itemTime(kind, it) || now) : m.h === h ? m.u : now; // unseen → its own time; unchanged → what we agreed; edited → now
      if (!r && !full && m && m.h === h) {
        // incremental pull: the server simply had nothing newer, and we have no local edits
        out[kind].push(it);
      } else if (r && r.u > localU) {
        // server has a newer version (or a delete) → take it
        if (r.data) { out[kind].push(r.data); nextMeta[key] = { h: stableHash(r.data), u: r.u }; applied[kind]++; }
        else { delete nextMeta[key]; applied[kind]++; }
      } else if (r && r.u === localU) {
        // same version on both sides (the server only strips unknown fields); a same-time delete wins
        if (r.data) { out[kind].push(it); nextMeta[key] = { h, u: localU }; }
        else { delete nextMeta[key]; applied[kind]++; }
      } else {
        // local is new, edited, or newer → push it
        out[kind].push(it); push.push({ kind, id: it.id, u: localU, data: it }); sentUp[kind]++;
        nextMeta[key] = { h, u: localU };
      }
    }
    // remote-only records
    for (const r of remote) {
      if (r.kind !== kind) continue;
      const key = `${kind}:${r.id}`;
      if (seen.has(key)) continue;
      const m = meta[key];
      if (r.data) {
        if (m && m.u >= r.u) {
          // we knew this record and it's gone locally → the user deleted it here → tombstone it (unless the server has a newer edit)
          push.push({ kind, id: r.id, u: now, data: null }); sentUp[kind]++; delete nextMeta[key];
        } else {
          out[kind].push(r.data); nextMeta[key] = { h: stableHash(r.data), u: r.u }; applied[kind]++;
        }
      } else if (m) delete nextMeta[key];
    }
  }
  // known-but-vanished records the server doesn't return (incremental pulls): deleted locally → tombstone
  const remKeys = new Set(rem.keys());
  for (const key of Object.keys(meta)) {
    const [kind, ...rest] = key.split(":");
    const id = rest.join(":");
    if (!SYNC_KINDS.includes(kind as SyncKind) || remKeys.has(key)) continue;
    if (local[kind as SyncKind].some((x) => x.id === id)) continue;
    push.push({ kind: kind as SyncKind, id, u: now, data: null }); sentUp[kind as SyncKind]++; delete nextMeta[key];
  }
  return { lists: out, push, meta: nextMeta, applied, sentUp };
}

export function syncSummary(r: Pick<ReconcileResult, "applied" | "sentUp">): string | null {
  const a = r.applied, s = r.sentUp;
  const part = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : "");
  const down = [part(a.history, "history item", "history items"), part(a.schedule, "scheduled send", "scheduled sends"), part(a.contact, "contact", "contacts"), part(a.crew, "crew", "crews")].filter(Boolean);
  const up = [part(s.history, "history item", "history items"), part(s.schedule, "scheduled send", "scheduled sends"), part(s.contact, "contact", "contacts"), part(s.crew, "crew", "crews")].filter(Boolean);
  if (down.length) return `Synced: brought in ${down.join(", ")}.`;
  if (up.length && up.join("").length) return `Backed up ${up.join(", ")} to your account.`;
  return null;
}

/** Schedules that should be shown prominently: due now, or missed (their time passed and they were never sent). */
export function overdueSchedules<T extends { status: string; nextRunAt: number; expiresAt: number }>(list: T[], now: number): { due: T[]; missed: T[] } {
  const live = list.filter((s) => s.status === "active" && s.nextRunAt <= now);
  const due = live.filter((s) => now < s.expiresAt);
  const missed = live.filter((s) => now >= s.expiresAt);
  return { due, missed };
}

/** Writes a sync result back into a live list without clobbering edits made while the network call was in flight.
 *  `snap` = id → hash of each managed item as it was when the sync started. */
export function applyBack(prev: Item[], snap: Map<string, string>, result: Item[], managed: (it: Item) => boolean): Item[] {
  const byId = new Map(result.map((r) => [r.id, r]));
  const prevIds = new Set(prev.map((p) => p.id));
  const out: Item[] = [];
  const used = new Set<string>();
  for (const p of prev) {
    if (!managed(p)) { out.push(p); continue; }
    const base = snap.get(p.id);
    if (base === undefined || stableHash(p) !== base) { out.push(p); used.add(p.id); continue; } // created or edited mid-sync: keep, next cycle pushes it
    const r = byId.get(p.id);
    if (r) { out.push(r); used.add(p.id); } // else: removed by another device
  }
  for (const r of result) if (!used.has(r.id) && !(snap.has(r.id) && !prevIds.has(r.id))) out.push(r); // (deleted here mid-sync: don't resurrect)
  return out;
}
