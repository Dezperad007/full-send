"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAtomValue, useStore, type PrimitiveAtom } from "jotai";
import { useAccount, useSignMessage } from "wagmi";
import { toast } from "sonner";
import { clientEnv } from "@/config/client-env";
import { needsRemote, remoteBody } from "@/features/app/lib/schedule-local";
import { CANONICAL_HOST } from "@/config/domains";
import { api, linkSession, sessionToken, signIn } from "@/features/app/lib/schedule-api";
import { loadFcSdk } from "@/features/app/lib/fc-sdk";
import { applyBack, reconcile, stableHash, syncSummary, type Item, type Lists, type Meta, type Remote, type SyncKind } from "@/features/app/lib/wallet-sync";
import { handoffSummary, mergeHandoff, HANDOFF_DONE_KEY, type Handoff } from "@/features/app/lib/handoff";
import { addressBookAtom, crewsAtom, environmentAtom, environmentReadyAtom, historyAtom, privyAuthAtom, privyBootAtom, schedulesAtom, syncActionsAtom, syncStateAtom, type SyncState } from "@/features/app/state/atoms";
import type { Address } from "@/features/app/lib/types";

// the four device lists, typed loosely on purpose: the sync logic only cares about `id` + JSON
const ATOMS = { history: historyAtom, schedule: schedulesAtom, contact: addressBookAtom, crew: crewsAtom } as unknown as Record<SyncKind, PrimitiveAtom<Item[]>>;
const KINDS = Object.keys(ATOMS) as SyncKind[];
const metaKey = (o: string) => `sendit:sync:meta:${o}`;
const curKey = (o: string) => `sendit:sync:cursor:${o}`;
/** When we last asked this wallet for the signature on this device (only wallets with no silent route are ever asked; re-asked only once the 14-day session has surely lapsed). */
const ASK_AGAIN_AFTER = 13 * 86_400_000;
const askedKey = (o: string) => `sendit:sync:asked:${o}`;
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
 * Supabase is the source of truth for a wallet's history, scheduled sends, contacts and crews; this device only caches them.
 * v3.38: sync starts by itself — no card, no button. How the wallet is proven, in order:
 *   1. an existing 14-day session on this device;
 *   2. the user's Privy login (access token → server verifies it and checks the wallet is linked to that user) — no signature;
 *   3. inside Farcaster / Base App: Quick Auth (server checks the wallet is verified on that FID) — no signature;
 *   4. otherwise (an external wallet with no Privy/Farcaster identity): ONE wallet signature, asked once per wallet per device.
 * It then pulls what the account has and pushes whatever this device has that the account doesn't. Never signs a transaction.
 */
export function SyncManager({ account }: { account: Address | null | undefined }) {
  const store = useStore();
  const { chainId } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const boot = useAtomValue(privyBootAtom);
  const pa = useAtomValue(privyAuthAtom);
  const envReady = useAtomValue(environmentReadyAtom);
  const running = useRef(false);
  const queued = useRef<"full" | "inc" | null>(null);
  const attempted = useRef<Set<string>>(new Set());
  const owner = account?.toLowerCase();
  const setSync = useCallback((v: SyncState) => store.set(syncStateAtom, v), [store]);
  const retried401 = useRef(false);
  const [giveUp, setGiveUp] = useState(false);
  const live = useRef({ boot, pa, envReady, giveUp });
  live.current = { boot, pa, envReady, giveUp };

  /** Silent route (no wallet prompt). "wait" = the identity provider hasn't finished loading yet. */
  const tryLink = useCallback(async (): Promise<"ok" | "wait" | "none"> => {
    if (!owner) return "none";
    if (sessionToken(owner)) return "ok";
    const { boot, pa, envReady, giveUp } = live.current;
    if (!giveUp && ((boot !== "off" && !pa?.ready) || !envReady)) return "wait";
    if (pa?.ready && pa.authenticated) {
      const t = await pa.getToken();
      if (t && (await linkSession(owner, "privy", t)).ok) return "ok";
    }
    if (store.get(environmentAtom).isMiniApp) {
      try {
        const sdk = await loadFcSdk();
        const { token } = await sdk.quickAuth.getToken();
        if (token && (await linkSession(owner, "farcaster", token)).ok) return "ok";
      } catch { /* host without Quick Auth, or the user isn't signed in there */ }
    }
    return "none";
  }, [owner, store]);

  const run = useCallback(async (full: boolean) => {
    if (!owner) return;
    if (!sessionToken(owner) && (await tryLink()) !== "ok") { setSync({ state: "needs-signin" }); return; }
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
      retried401.current = false;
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
      // 401 = the session ran out or was rejected: get a fresh one the same silent way and try once more.
      if (status === 401 && !retried401.current) { retried401.current = true; queued.current = "full"; }
      setSync(status === 401 ? { state: "needs-signin" } : { state: "error", error: e instanceof Error ? e.message : "Sync failed" });
    } finally {
      running.current = false;
      const q = queued.current; queued.current = null;
      if (q) setTimeout(() => void run(q === "full"), 300);
    }
  }, [owner, store, setSync, tryLink]);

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

  /** The one-time signature for wallets with no silent route. `quiet` = automatic ask: a refusal is not an error. */
  const enable = useCallback(async (quiet = false): Promise<boolean> => {
    if (!account || !owner) return false;
    try {
      if (!sessionToken(owner) && (await tryLink()) !== "ok") await signIn(account, chainId ?? 8453, (m) => signMessageAsync({ message: m }));
      await run(true);
      await importParked();
      return true;
    } catch (e) {
      setSync({ state: "needs-signin" });
      if (!quiet) toast.error(e instanceof Error ? e.message : "Couldn't turn on sync");
      return false;
    }
  }, [account, owner, chainId, signMessageAsync, run, importParked, setSync, tryLink]);

  useEffect(() => {
    store.set(syncActionsAtom, { enable: () => enable(false) });
    return () => store.set(syncActionsAtom, null);
  }, [enable, store]);

  // If the identity provider never shows up (blocked script, offline), stop waiting for it after a while.
  useEffect(() => {
    if (!owner) { setGiveUp(false); return; }
    const t = setTimeout(() => setGiveUp(true), 15_000);
    return () => clearTimeout(t);
  }, [owner]);

  // Start by itself on login and on wallet switch (this effect re-runs for every new `owner`).
  const tried = useRef<string | null>(null);
  useEffect(() => {
    if (!owner) { tried.current = null; setSync({ state: "off" }); return; }
    if (tried.current === owner) return;
    let cancelled = false;
    void (async () => {
      const r = await tryLink();
      if (cancelled || r === "wait") return; // re-runs when Privy / the host finishes loading
      tried.current = owner;
      if (r === "ok") { await run(true); await importParked(); return; }
      // No silent route for this wallet: ask for the signature once; after that only an inline hint offers it again.
      if (Date.now() - (Number(rd(askedKey(owner))) || 0) > ASK_AGAIN_AFTER) { wr(askedKey(owner), String(Date.now())); await enable(true); } else setSync({ state: "needs-signin" });
    })();
    return () => { cancelled = true; };
  }, [owner, boot, pa?.ready, pa?.authenticated, envReady, giveUp, run, enable, importParked, tryLink, setSync]);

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

  return null;
}
