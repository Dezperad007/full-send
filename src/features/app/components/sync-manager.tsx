"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAtomValue, useStore, type PrimitiveAtom } from "jotai";
import { useAccount, useSignMessage } from "wagmi";
import { toast } from "sonner";
import { clientEnv } from "@/config/client-env";
import { needsRemote, remoteBody } from "@/features/app/lib/schedule-local";
import { Btn } from "@/features/app/components/ui";
import { CANONICAL_HOST, LEGACY_HOSTS } from "@/config/domains";
import { api, sessionToken, signIn } from "@/features/app/lib/schedule-api";
import { applyBack, reconcile, stableHash, syncSummary, type Item, type Lists, type Meta, type Remote, type SyncKind } from "@/features/app/lib/wallet-sync";
import { collectHandoff, handoffSummary, mergeHandoff, HANDOFF_DONE_KEY, type Handoff } from "@/features/app/lib/handoff";
import { addressBookAtom, crewsAtom, historyAtom, schedulesAtom, syncStateAtom, type SyncState } from "@/features/app/state/atoms";
import type { Address } from "@/features/app/lib/types";

// the four device lists, typed loosely on purpose: the sync logic only cares about `id` + JSON
const ATOMS = { history: historyAtom, schedule: schedulesAtom, contact: addressBookAtom, crew: crewsAtom } as unknown as Record<SyncKind, PrimitiveAtom<Item[]>>;
const KINDS = Object.keys(ATOMS) as SyncKind[];
const metaKey = (o: string) => `sendit:sync:meta:${o}`;
const curKey = (o: string) => `sendit:sync:cursor:${o}`;
const onKey = (o: string) => `sendit:sync:on:${o}`;
const rd = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const wr = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const isCanonical = () => typeof location !== "undefined" && location.hostname === CANONICAL_HOST;

/** What of a local list belongs to this wallet: history only for its own account (never demo), reminders unowned-or-own, contacts and crews all. */
function managed(kind: SyncKind, owner: string) {
  return (it: Item) => {
    if (kind === "history") return String(it.account ?? "").toLowerCase() === owner && it.demo !== true;
    if (kind === "schedule") return !it.owner || String(it.owner).toLowerCase() === owner;
    return true;
  };
}
const stamp = (kind: SyncKind, owner: string, it: Item): Item => (kind === "schedule" && !it.owner ? { ...it, owner } : it);

/**
 * v3.35: Supabase is the source of truth for a wallet's history, scheduled sends, contacts and crews. This device only caches them.
 * One wallet signature (no transaction, no gas) opens a 14-day session; after that every visit — on any domain, browser, phone or
 * in-app webview — pulls what the account has and pushes what this device has that the account doesn't (so nothing stays stranded).
 * Nothing here signs or sends a transaction.
 */
export function SyncManager({ account }: { account: Address | null | undefined }) {
  const store = useStore();
  const { chainId } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const sync = useAtomValue(syncStateAtom);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const queued = useRef<"full" | "inc" | null>(null);
  const attempted = useRef<Set<string>>(new Set());
  const owner = account?.toLowerCase();
  const setSync = useCallback((v: SyncState) => store.set(syncStateAtom, v), [store]);

  const run = useCallback(async (full: boolean) => {
    if (!owner) return;
    if (!sessionToken(owner)) { setSync({ state: "needs-signin" }); return; }
    if (running.current) { queued.current = full || queued.current === "full" ? "full" : "inc"; return; }
    running.current = true;
    try {
      if (store.get(syncStateAtom).state !== "synced") setSync({ state: "syncing" });
      const meta: Meta = (() => { try { return JSON.parse(rd(metaKey(owner)) ?? "{}") as Meta; } catch { return {}; } })();
      const firstTime = Object.keys(meta).length === 0;
      const since = full ? 0 : Number(rd(curKey(owner)) ?? 0) || 0;
      const pulled = await api<{ records: Remote[]; cursor: number; now: number }>(owner, `/api/sync?since=${since}`);
      // snapshot what this wallet owns on the device
      const lists = { history: [], schedule: [], contact: [], crew: [] } as Lists;
      const snaps = {} as Record<SyncKind, Map<string, string>>;
      for (const k of KINDS) {
        const mine = store.get(ATOMS[k]).filter(managed(k, owner));
        snaps[k] = new Map(mine.map((x) => [x.id, stableHash(x)]));
        lists[k] = mine.map((x) => stamp(k, owner, x));
      }
      const r = reconcile(lists, pulled.records, meta, Date.now(), since === 0);
      const cursor = pulled.cursor;
      for (let i = 0; i < r.push.length; i += 150) {
        const res = await api<{ now: number; rejectedCount: number; rejected: string[] }>(owner, "/api/sync", { method: "POST", body: JSON.stringify({ records: r.push.slice(i, i + 150) }) });
        if (res.rejectedCount) console.warn("sync: some records were refused", res.rejected);
      }
      for (const k of KINDS) {
        const next = (prev: Item[]) => {
          const merged = applyBack(prev, snaps[k], r.lists[k], managed(k, owner));
          return k === "history" ? merged.sort((a, b) => Number(b.timestamp ?? 0) - Number(a.timestamp ?? 0)) : merged;
        };
        const prev = store.get(ATOMS[k]);
        const after = next(prev);
        if (JSON.stringify(after) !== JSON.stringify(prev)) store.set(ATOMS[k], after);
      }
      wr(metaKey(owner), JSON.stringify(r.meta));
      wr(curKey(owner), String(cursor));
      setSync({ state: "synced", at: Date.now() });
      // Push on: a reminder made before sign-in only exists on this device, so the server could never nudge for it. Register it (once per id).
      if (clientEnv.vapidPublicKey) {
        const todo = needsRemote(store.get(schedulesAtom), owner, Date.now()).filter((s) => !attempted.current.has(s.id));
        for (const s of todo) {
          attempted.current.add(s.id);
          const id = await api<{ id: string }>(owner, "/api/schedules", { method: "POST", body: JSON.stringify(remoteBody(s)) }).then((x) => x.id, () => undefined);
          if (id) store.set(schedulesAtom, (all) => all.map((x) => (x.id === s.id ? { ...x, remoteId: id, owner: x.owner ?? (owner as Address) } : x)));
        }
      }
      const msg = syncSummary(r);
      if (msg && (firstTime || r.applied.history + r.applied.schedule + r.applied.contact + r.applied.crew > 0)) toast.success(msg);
    } catch (e) {
      const status = (e as { status?: number }).status;
      setSync(status === 401 ? { state: "needs-signin" } : { state: "error", error: e instanceof Error ? e.message : "Sync failed" });
    } finally {
      running.current = false;
      const q = queued.current; queued.current = null;
      if (q) setTimeout(() => void run(q === "full"), 300);
    }
  }, [owner, store, setSync]);

  /** Canonical host only: pull in anything a v3.33 "move" parked for this wallet, then refresh. */
  const importParked = useCallback(async () => {
    if (!owner || !isCanonical() || rd(HANDOFF_DONE_KEY)) return;
    try {
      const { pending } = await api<{ pending: boolean }>(owner, "/api/handoff?pending=1");
      if (!pending) { wr(HANDOFF_DONE_KEY, String(Date.now())); return; }
      const { handoff } = await api<{ handoff: Handoff }>(owner, "/api/handoff");
      const added = mergeHandoff(localStorage, handoff);
      await api(owner, "/api/handoff", { method: "DELETE" }).catch(() => {});
      wr(HANDOFF_DONE_KEY, String(Date.now()));
      toast.success(handoffSummary(added));
      setTimeout(() => location.reload(), 900);
    } catch { /* nothing parked, or not signed in */ }
  }, [owner]);

  const enable = useCallback(async () => {
    if (!account || !owner) return;
    setBusy(true);
    try {
      if (!sessionToken(owner)) await signIn(account, chainId ?? 8453, (m) => signMessageAsync({ message: m }));
      wr(onKey(owner), "1");
      await run(true);
      await importParked();
    } catch (e) {
      setSync({ state: "needs-signin", error: e instanceof Error ? e.message : undefined });
      toast.error(e instanceof Error ? e.message : "Couldn't turn on sync");
    } finally { setBusy(false); }
  }, [account, owner, chainId, signMessageAsync, run, importParked, setSync]);

  // first run per wallet: sync if we already have a session, or ask once more if the user turned sync on before on this device
  const tried = useRef<string | null>(null);
  useEffect(() => {
    if (!owner) { setSync({ state: "off" }); return; }
    if (tried.current === owner) return;
    tried.current = owner;
    if (sessionToken(owner)) { void run(true).then(importParked); return; }
    setSync({ state: "needs-signin" });
    if (rd(onKey(owner))) void enable();
  }, [owner, run, enable, importParked, setSync]);

  // keep it live: edits push within seconds; other devices' changes arrive on focus and every minute
  useEffect(() => {
    if (!owner) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { clearTimeout(t); t = setTimeout(() => void run(false), 1500); };
    const unsubs = KINDS.map((k) => store.sub(ATOMS[k], soon));
    const vis = () => { if (document.visibilityState === "visible") void run(false); };
    document.addEventListener("visibilitychange", vis);
    const iv = setInterval(() => { if (document.visibilityState === "visible") void run(false); }, 60_000);
    return () => { clearTimeout(t); unsubs.forEach((u) => u()); document.removeEventListener("visibilitychange", vis); clearInterval(iv); };
  }, [owner, store, run]);

  if (!account || sync.state !== "needs-signin") return null;
  const hasLocal = !!collectHandoff(typeof localStorage !== "undefined" ? localStorage : { length: 0, key: () => null, getItem: () => null, setItem: () => {} });
  return (
    <div role="region" aria-label="Sync your account data" className="si-panel mb-3 p-3 text-[12px]">
      <p className="font-semibold text-[var(--si-text)]">Keep your history and scheduled sends on every device</p>
      <p className="mt-1 text-[var(--si-muted)]">
        Sign in once with your wallet and your history, scheduled sends and contacts are saved to your account, so they show up on any browser, phone or wallet app you open Full Send in. It&apos;s a signature, not a transaction, and costs no gas.
        {hasLocal ? " What's already saved on this device will be backed up too." : isCanonical() ? ` Used the old address before? Open ${LEGACY_HOSTS[0]} once on that device or app and turn sync on there.` : ""}
      </p>
      {sync.error && <p className="mt-1 text-[var(--si-red)]">{sync.error}</p>}
      <div className="mt-2 flex gap-2">
        <Btn size="sm" loading={busy} onClick={() => void enable()}>Turn on sync</Btn>
      </div>
    </div>
  );
}
