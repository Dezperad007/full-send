"use client";

import { useConfirm } from "@/features/app/components/confirm-dialog";
import { Check, Download, MoreHorizontal, Pencil, Repeat, Send, Users, X, RotateCcw, Share2 } from "lucide-react";

import { useEffect, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { ACTIVITY_PAGE_SIZE, nextActivityVisible, type ActivityItem } from "@/features/app/lib/activity";
import { isAddress } from "viem";
import { CHAINS, txUrl } from "@/features/app/lib/chains";
import { fmtAmount, fmtUsd, fromBaseUnits, shortAddr, uid } from "@/features/app/lib/format";
import type { Address, HistoryEntry, ResolvedRecipient, TokenAsset } from "@/features/app/lib/types";
import { chainStatuses, historyToCsv } from "@/features/app/lib/history-export";
import { historyCsvForYear, withContactNames } from "@/features/app/lib/receipts";
import { crewError, crewToLines, type Crew } from "@/features/app/lib/crews";
import { allTags, contactsToDraft, parseTags, recentRecipients, sendAgainLines } from "@/features/app/lib/contacts-smart";
import { cn } from "@/lib/cn";
import { SyncHint } from "@/features/app/components/sync-hint";
import { addressBookAtom, contactSelectionAtom, crewsAtom, historyAtom, screenAtom } from "@/features/app/state/atoms";
import { useResolver } from "@/features/app/hooks/use-resolve";
import { api } from "@/features/app/lib/schedule-api";
import { Btn, Empty, Notice, Panel, ScrollFade } from "@/features/app/components/ui";
import { ShareSheet } from "@/features/app/components/share-sheet";
import { shareOrigin } from "@/features/app/lib/share-url";

type ActivityRes = { items: ActivityItem[]; sources: Record<string, boolean>; next?: string | null };

/** What the chain says this wallet sent and received (public data), minus the transactions already shown above. */
function OnchainActivity({ history }: { history: HistoryEntry[] }) {
  const { address } = useAccount();
  const book = useAtomValue(addressBookAtom);
  const q = useQuery({
    queryKey: ["activity", address?.toLowerCase()],
    enabled: !!address,
    staleTime: 120_000,
    queryFn: async () => {
      const r = await fetch(`/api/activity?address=${address}`, { cache: "no-store" });
      if (!r.ok) throw new Error("Onchain activity unavailable");
      return (await r.json()) as ActivityRes;
    },
  });
  const [extra, setExtra] = useState<ActivityItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [shown, setShown] = useState(ACTIVITY_PAGE_SIZE);
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreErr, setMoreErr] = useState(false);
  useEffect(() => { setExtra([]); setShown(ACTIVITY_PAGE_SIZE); setMoreErr(false); }, [address]);
  useEffect(() => { setCursor(q.data?.next ?? null); }, [q.data?.next]);
  if (!address) return null;
  const seen = new Set(history.flatMap((h) => h.lines.map((l) => (l.hash ?? "").toLowerCase())));
  const seenRow = new Set<string>();
  const items = [...(q.data?.items ?? []), ...extra].filter((x) => {
    if (seen.has(x.hash.toLowerCase())) return false;
    const k = `${x.hash}-${x.token}-${x.dir}-${x.amount}`;
    if (seenRow.has(k)) return false;
    seenRow.add(k);
    return true;
  });
  const visible = items.slice(0, shown);
  const hasLocalMore = shown < items.length;
  const canPage = hasLocalMore || !!cursor;
  const name = (a: string) => book.find((b) => b.address.toLowerCase() === a.toLowerCase())?.label ?? shortAddr(a as Address);
  const chain = (id: number) => Object.values(CHAINS).find((c) => c.id === id);
  const showMore = async () => {
    if (hasLocalMore) { setShown((n) => nextActivityVisible(n, items.length)); return; }
    if (!cursor || moreBusy) return;
    setMoreBusy(true); setMoreErr(false);
    try {
      const r = await fetch(`/api/activity?address=${address}&next=${encodeURIComponent(cursor)}`, { cache: "no-store" });
      if (!r.ok) throw new Error("page");
      const body = (await r.json()) as ActivityRes;
      setExtra((xs) => [...xs, ...(body.items ?? [])]);
      setCursor(body.next ?? null);
      setShown((n) => n + ACTIVITY_PAGE_SIZE);
    } catch { setMoreErr(true); } finally { setMoreBusy(false); }
  };
  return (
    <Panel title={`Onchain activity${items.length ? ` · ${visible.length}${items.length > visible.length || cursor ? "+" : ""}` : ""}`}>
      {q.isLoading ? <p className="p-3 text-xs text-[var(--si-dim)]">Reading the chain…</p>
        : q.error ? <p className="p-3 text-xs text-[var(--si-amber)]">Couldn&apos;t read onchain activity right now.</p>
        : items.length === 0 ? <p className="p-3 text-xs text-[var(--si-dim)]">No other token transfers found for this wallet in the last 60 days{q.data && !q.data.sources.base ? " (Base lookup is unavailable right now)" : ""}.</p>
        : (
          <ScrollFade label="Onchain activity">
            <ul className="divide-y divide-[var(--si-line)] text-xs">
              {visible.map((x) => {
                const c = chain(x.chainId);
                return (
                  <li key={`${x.hash}-${x.token}-${x.dir}-${x.amount}`} className="flex items-center gap-2 p-3">
                    <span className={x.dir === "in" ? "text-[var(--si-ok)]" : "text-[var(--si-accent)]"} aria-label={x.dir === "in" ? "Received" : "Sent"}>{x.dir === "in" ? "↓" : "↑"}</span>
                    <span className="min-w-0 flex-1 truncate"><b className="si-num">{fmtAmount(Number(fromBaseUnits(BigInt(x.amount), x.decimals)))} {x.symbol}</b> {x.dir === "in" ? "from" : "to"} {name(x.counterparty)}</span>
                    <span className="text-[10px] text-[var(--si-dim)]">{x.ts ? new Date(x.ts).toLocaleDateString() : ""} {c?.short ?? ""}</span>
                    {c && <a className="text-[var(--si-cyan)] underline" href={txUrl(c.key, x.hash as `0x${string}`)} target="_blank" rel="noreferrer">tx</a>}
                  </li>
                );
              })}
            </ul>
            {canPage && (
              <div className="p-2">
                <Btn size="sm" variant="ghost" className="w-full" loading={moreBusy} onClick={() => void showMore()}>Show more</Btn>
                {moreErr && <p className="pt-1 text-center text-[10px] text-[var(--si-amber)]">Couldn&apos;t load more right now.</p>}
              </div>
            )}
          </ScrollFade>
        )}
    </Panel>
  );
}

const CLEAR_HISTORY = { title: "Clear history?", body: "Removes this wallet's send history from Full Send, including your account and your other devices. Onchain records are unaffected.", confirm: "Clear", danger: true as const };

/** Overflow menu for CSV export and Clear — keeps the History title from being cropped, and keeps tax export / wipe one confirm away. Not a dialog (never role=dialog). */
function HistoryOverflow({ named, year, onYear, onClear }: { named: HistoryEntry[]; year: number; onYear: (y: number) => void; onClear: () => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const items = () => [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); setOpen(false); btn.current?.focus(); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
      e.preventDefault();
      const list = items();
      if (!list.length) return;
      const i = list.indexOf(document.activeElement as HTMLElement);
      const next = e.key === "Home" ? 0 : e.key === "End" ? list.length - 1 : e.key === "ArrowDown" ? (i + 1) % list.length : (i <= 0 ? list.length - 1 : i - 1);
      list[next]!.focus();
    };
    document.addEventListener("pointerdown", onDoc);
    document.addEventListener("keydown", onKey);
    items()[0]?.focus();
    return () => { document.removeEventListener("pointerdown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div className="relative" ref={root}>
      <button ref={btn} type="button" className="si-focus grid size-8 place-items-center rounded-md text-[var(--si-muted)] hover:text-[var(--si-text)]" aria-label="More history actions" aria-haspopup="menu" aria-expanded={open} aria-controls="si-history-menu" onClick={() => setOpen((v) => !v)}>
        <MoreHorizontal className="size-4" aria-hidden />
      </button>
      {open && (
        <div ref={menu} id="si-history-menu" role="menu" aria-label="History actions" className="si-panel absolute right-0 z-30 mt-1 w-[min(16rem,calc(100vw-2.5rem))] whitespace-normal p-1.5 shadow-lg">
          <button type="button" role="menuitem" className="si-focus flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[12px] text-[var(--si-text)] hover:bg-white/5" onClick={() => { downloadCsv(named); setOpen(false); }}>
            <Download className="size-3.5 shrink-0" aria-hidden /> Export CSV (taxes)
          </button>
          <p className="px-2 pb-2 text-[10px] leading-snug break-words whitespace-normal text-[var(--si-dim)]">Estimates only, not tax advice. Covers sends, swaps, bridges and Earn, with fees and a simple cost basis.</p>
          <button type="button" role="menuitem" className="si-focus flex w-full rounded-md px-2 py-2 text-left text-[12px] text-[var(--si-text)] hover:bg-white/5 sm:hidden" onClick={() => { onYear(year); setOpen(false); }}>Export {year} CSV</button>
          <button type="button" role="menuitem" className="si-focus flex w-full rounded-md px-2 py-2 text-left text-[12px] text-[var(--si-text)] hover:bg-white/5 sm:hidden" onClick={() => { onYear(year - 1); setOpen(false); }}>Export {year - 1} CSV</button>
          <button type="button" role="menuitem" className="si-focus flex w-full rounded-md px-2 py-2 text-left text-[12px] text-[var(--si-red)] hover:bg-white/5" onClick={() => { setOpen(false); onClear(); }}>Clear history…</button>
        </div>
      )}
    </div>
  );
}

export function HistoryPanel({ assets = [] }: { assets?: TokenAsset[] }) {
  const ask = useConfirm();
  const [history, setHistory] = useAtom(historyAtom);
  const book = useAtomValue(addressBookAtom);
  const year = new Date().getUTCFullYear();
  const named = history.map((h) => withContactNames(h, book));
  const downloadYear = (y: number) => {
    const csv = historyCsvForYear(named, y);
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = `full-send-${y}.csv`; a.click();
  };
  return (
    <div className="space-y-4">
    <SyncHint />
    <Panel title={`History · ${history.length}`} titleClassName="shrink-0 whitespace-nowrap" action={history.length ? <>
      <Btn size="sm" variant="ghost" className="hidden sm:inline-flex" aria-label={`Export ${year} CSV`} onClick={() => downloadYear(year)}>{year}</Btn>
      <Btn size="sm" variant="ghost" className="hidden sm:inline-flex" aria-label={`Export ${year - 1} CSV`} onClick={() => downloadYear(year - 1)}>{year - 1}</Btn>
      <HistoryOverflow named={named} year={year} onYear={downloadYear} onClear={async () => { if (await ask(CLEAR_HISTORY)) setHistory([]); }} />
    </> : null}>
      {history.length === 0 ? (
        <Empty art="history" title="No launches yet" body="Your sends and swaps show up here, saved to your account so they follow you to any device." />
      ) : (
        <ScrollFade label="History">
          <ol className="si-timeline relative ml-3 border-l border-[var(--si-line)]">{named.map((h) => <HistoryRow key={h.id} h={h} assets={assets} />)}</ol>
        </ScrollFade>
      )}
    </Panel>
    <OnchainActivity history={history} />
    </div>
  );
}

function downloadCsv(history: HistoryEntry[]) {
  const url = URL.createObjectURL(new Blob([historyToCsv(history)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `full-send-activity-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const STATE_TONE = { done: "text-[var(--si-ok)] border-[var(--si-ok)]/40", partial: "text-[var(--si-amber)] border-[var(--si-amber)]/40", failed: "text-[var(--si-red)] border-[var(--si-red)]/40", pending: "text-[var(--si-cyan)] border-[var(--si-cyan)]/40 animate-pulse" } as const;

function HistoryRow({ h, assets }: { h: HistoryEntry; assets: TokenAsset[] }) {
  const book = useAtomValue(addressBookAtom);
  const setScreen = useSetAtom(screenAtom);
  const { address: me } = useAccount();
  const again = h.mode === "send" && !h.demo ? sendAgainLines(h, assets, book) : { lines: [], skipped: 0 };
  const per = chainStatuses(h);
  const worst = per.some((c) => c.state === "pending") ? "pending" : per.every((c) => c.state === "done") ? "done" : per.every((c) => c.state === "failed") ? "failed" : "partial";
  const [open, setOpen] = useState(false);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [receiptToken, setReceiptToken] = useState("");
  const ok = h.lines.filter((l) => l.status === "success").length;
  const explain = useMutation({
    mutationFn: async () => {
      const r = await fetch("/api/ai/explain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: h.mode, lines: h.lines.slice(0, 60).map((l) => ({ label: l.label, chain: l.chain, status: l.status, hash: l.hash })) }),
      });
      if (!r.ok) throw new Error("Explain unavailable");
      return (await r.json()) as { text: string };
    },
  });
  return (
    <li className="relative p-3 pl-4 text-xs">
      <span aria-hidden className={`absolute -left-[5px] top-4 size-2.5 rounded-full border bg-[var(--si-bg,#050a18)] ${STATE_TONE[worst]}`} />
      <button className="flex w-full items-center gap-2 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={`text-[10px] font-bold uppercase ${h.mode === "swap" ? "text-[var(--si-violet)]" : "text-[var(--si-accent)]"}`}>{h.mode}</span>
        <span className="min-w-0 flex-1 truncate">{h.summary}</span>
        {h.demo && <span className="text-[10px] text-[var(--si-amber)]">DEMO</span>}
        <span className="si-num">{fmtUsd(h.totalUsd)}</span>
      </button>
      <p className="mt-0.5 text-[10px] text-[var(--si-dim)]">
        {new Date(h.timestamp).toLocaleString()} · {ok}/{h.lines.length} ok · {h.batched ? "batched" : "sequential"}
      </p>
      <div className="mt-1 flex flex-wrap gap-1" aria-label="Per-chain status">
        {per.map((c) => (
          <span key={c.chain} className={`rounded-full border px-1.5 py-px text-[10px] font-bold uppercase ${STATE_TONE[c.state]}`}>
            {CHAINS[c.chain]?.short ?? c.chain} {c.state === "done" ? "✓" : c.state} {c.total > 1 ? `${c.ok}/${c.total}` : ""}
          </span>
        ))}
      </div>
      {open && (
        <div className="mt-2 space-y-1">
          {h.lines.map((l) => (
            <p key={l.id} className="flex gap-2 text-[11px]">
              <span className={l.status === "success" ? "text-[var(--si-ok)]" : "text-[var(--si-red)]"}>{l.status === "success" ? <Check className="size-3.5" strokeWidth={2.5} /> : <X className="size-3.5" strokeWidth={2.5} />}</span>
              <span className="min-w-0 flex-1 truncate">{l.label} · {CHAINS[l.chain]?.short}</span>
              {l.hash && !h.demo && <a className="text-[var(--si-cyan)] underline" href={txUrl(l.chain, l.hash)} target="_blank" rel="noreferrer">tx</a>}
            </p>
          ))}
          {!h.demo && h.lines.some((l) => l.hash) && me && (
            <>
            <Btn size="sm" variant="ghost" onClick={async () => {
              try {
                const j = await api<{ path: string }>(me, "/api/receipts", { method: "POST", body: JSON.stringify({ id: h.id, names: true }) });
                const token = j.path.split("/").pop() ?? "";
                setReceipt(`${shareOrigin()}${j.path}`);
                setReceiptToken(token);
              } catch (e) { alert(e instanceof Error ? e.message : "Receipt failed — sign in to sync first"); }
            }}><Share2 className="size-3.5" /> Share receipt</Btn>
            {receipt && <ShareSheet target={{ kind: "link", title: "Receipt", text: "I just sent with Full Send. Here's the receipt.", url: receipt, image: receiptToken ? `/api/share/image/receipt?t=${receiptToken}` : undefined }} onClose={() => setReceipt(null)} />}
            </>
          )}
          {again.lines.length > 0 && (
            <Btn size="sm" variant="ghost" onClick={() => setScreen({ name: "send", prefill: again.lines, note: `Send again: ${again.lines.length} payment${again.lines.length === 1 ? "" : "s"} from ${new Date(h.timestamp).toLocaleDateString()}${again.skipped ? ` · ${again.skipped} not repeatable (bridged, or a coin you no longer hold)` : ""}. Review before you sign.` })}><RotateCcw className="size-3.5" /> Send again</Btn>
          )}
          <Btn size="sm" variant="ghost" loading={explain.isPending} onClick={() => explain.mutate()}>Explain with Grok</Btn>
          {explain.data && <pre className="whitespace-pre-wrap border-l-2 border-[var(--si-cyan)]/60 pl-2 font-sans text-[var(--si-text)]">{explain.data.text}</pre>}
          {explain.error && <Notice tone="error">{explain.error.message}</Notice>}
        </div>
      )}
    </li>
  );
}

export function ContactsPanel({ assets = [] }: { assets?: TokenAsset[] }) {
  const ask = useConfirm();
  const [book, setBook] = useAtom(addressBookAtom);
  const resolve = useResolver();
  const [label, setLabel] = useState("");
  const [target, setTarget] = useState("");
  const [preview, setPreview] = useState<ResolvedRecipient | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [csel, setCsel] = useAtom(contactSelectionAtom);
  const setScreen = useSetAtom(screenAtom);
  const picked = new Set(csel);
  const toggle = (id: string) => setCsel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const history = useAtomValue(historyAtom);
  const { address: me } = useAccount();
  const [tagF, setTagF] = useState<string | null>(null);
  const [tagsIn, setTagsIn] = useState("");
  const [defCoin, setDefCoin] = useState("");
  const [defAmt, setDefAmt] = useState("");
  const resetExtras = () => { setTagsIn(""); setDefCoin(""); setDefAmt(""); };
  const tags = allTags(book);
  const shownBook = tagF ? book.filter((c) => c.tags?.includes(tagF)) : book;
  const recents = recentRecipients(history, book, me, 6);
  const heldCoins = assets.filter((a) => !a.spam);
  const quickSend = (ids: string[]) => {
    const d = contactsToDraft(book, ids, assets);
    if (!d.recipients.length) return;
    setScreen(d.lines ? { name: "send", prefill: d.lines, note: `Quick send using ${d.lines.length === 1 ? "their" : "each contact's"} saved coin and amount. Review before you sign.` } : { name: "send", recipients: d.recipients });
    setCsel([]);
  };
  const lookup = useMutation({
    mutationFn: async () => {
      const t = target.trim();
      if (!t) throw new Error("Enter 0x, name.eth, name.base or @fname");
      const r = isAddress(t) ? ({ input: t, address: t as Address, label: shortAddr(t as Address), source: "address" } as ResolvedRecipient) : await resolve(t);
      setPreview(r);
      if (!label.trim()) setLabel(r.source === "farcaster" ? r.label.replace(/^@/, "") : r.label.split(".")[0] ?? "");
      return r;
    },
  });
  const add = useMutation({
    mutationFn: async () => {
      const name = label.trim();
      if (!name) throw new Error("Give it a name");
      if (book.some((b) => b.id !== editId && b.label.toLowerCase() === name.toLowerCase())) throw new Error("Name already used");
      const r = preview && preview.input === target.trim() ? preview : await lookup.mutateAsync();
      if (book.some((b) => b.id !== editId && b.address.toLowerCase() === r.address.toLowerCase()) && !(await ask({ title: "Address already saved", body: "That address is already saved under another name. Save anyway?", confirm: "Save anyway" }))) return;
      const src = r.source === "addressBook" ? "address" : r.source;
      const dc = heldCoins.find((a) => a.id === defCoin);
      if (defAmt.trim() && !dc) throw new Error("Pick a default coin for that amount");
      if (defAmt.trim() && !/^\d+(\.\d+)?$/.test(defAmt.trim())) throw new Error("Default amount must be a number");
      const extras = { tags: parseTags(tagsIn), defaultChainId: dc?.chainId, defaultToken: dc ? ((dc.isNative ? null : (dc.contractAddress as Address)) ?? null) : undefined, defaultSymbol: dc?.symbol, defaultAmount: dc && defAmt.trim() ? defAmt.trim() : undefined };
      const entry = { label: name, address: r.address, name: src === "address" ? undefined : r.label, source: src, ...extras, tags: extras.tags.length ? extras.tags : undefined, fid: r.fid ?? book.find((b) => b.id === editId)?.fid };
      // Editing keeps the id so crews that include this contact stay intact.
      setBook(editId ? book.map((b) => (b.id === editId ? { ...b, ...entry } : b)) : [...book, { id: uid(), createdAt: Date.now(), ...entry }]);
      setEditId(null);
      setLabel("");
      setTarget("");
      setPreview(null);
      resetExtras();
    },
  });
  return (
    <>
      <Panel title={`Contacts · ${book.length}`} action={book.length > 1 ? <Btn size="sm" variant="ghost" onClick={() => setCsel(csel.length === book.length ? [] : book.map((b) => b.id))}>{csel.length === book.length ? "Clear" : "Select all"}</Btn> : null}>
        <form className="grid min-w-0 grid-cols-1 gap-2 p-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <input aria-label="Name" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="name" className="h-9 min-w-0 si-input px-2 text-sm" />
          <input aria-label="Address, ENS, Basename or @fname" value={target} onChange={(e) => { setTarget(e.target.value); setPreview(null); }} onBlur={() => target.trim() && !preview && lookup.mutate()} placeholder="0x / ens / @name" className="h-9 min-w-0 si-input px-2 font-mono text-sm" />
          <Btn type="submit" size="sm" className="h-9" loading={add.isPending || lookup.isPending}>{editId ? "Update" : "Save"}</Btn>
        </form>
        <div className="grid min-w-0 grid-cols-1 gap-2 px-3 pb-3" aria-label="Optional contact details">
          <input aria-label="Tags (comma separated)" value={tagsIn} onChange={(e) => setTagsIn(e.target.value)} placeholder="tags: family, rent" className="h-8 min-w-0 si-input px-2 text-xs" />
          <select aria-label="Default coin" value={defCoin} onChange={(e) => setDefCoin(e.target.value)} className="h-8 min-w-0 si-input px-1 text-xs">
            <option value="">default coin…</option>
            {heldCoins.slice(0, 80).map((a) => <option key={a.id} value={a.id}>{a.symbol} · {CHAINS[a.chain]?.short}</option>)}
          </select>
          <input aria-label="Default amount" inputMode="decimal" value={defAmt} onChange={(e) => setDefAmt(e.target.value)} placeholder="amount" className="h-8 min-w-0 si-input px-2 text-xs" />
        </div>
        {editId && (
          <p className="flex items-center gap-2 px-3 pb-2 text-[11px] text-[var(--si-dim)]">
            Editing a contact
            <button type="button" className="ml-auto underline" onClick={() => { setEditId(null); setLabel(""); setTarget(""); setPreview(null); resetExtras(); add.reset(); lookup.reset(); }}>Cancel edit</button>
          </p>
        )}
        {preview && (
          <p className="flex items-center gap-2 px-3 pb-2 text-[11px] text-[var(--si-dim)]">
            <span className="rounded border border-[var(--si-line)] px-1 text-[10px] uppercase">{preview.source}</span>
            <span className="truncate">{preview.label}</span>
            <span className="ml-auto font-mono text-[var(--si-text)]">{preview.address}</span>
          </p>
        )}
        {(add.error ?? lookup.error) && <div className="px-3 pb-2"><Notice tone="error">{(add.error ?? lookup.error)!.message}</Notice></div>}
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-3 pb-2" role="group" aria-label="Filter by tag">
            {tags.map((t) => <button key={t} type="button" aria-pressed={tagF === t} onClick={() => setTagF(tagF === t ? null : t)} className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide", tagF === t ? "border-[var(--si-accent)] bg-[var(--si-accent)] text-black" : "border-[var(--si-line)] text-[var(--si-dim)]")}>#{t}</button>)}
            {tagF && shownBook.length > 1 && <button type="button" className="text-[10px] uppercase underline text-[var(--si-dim)]" onClick={() => setCsel(shownBook.map((b) => b.id))}>Select all #{tagF}</button>}
          </div>
        )}
        {recents.length > 0 && (
          <div className="border-t border-[var(--si-line)] px-3 py-2" aria-label="Recent recipients">
            <p className="si-tele mb-1">RECENT RECIPIENTS</p>
            <ul className="space-y-1">
              {recents.map((r) => (
                <li key={r.address} className="flex items-center gap-2 text-xs">
                  <span className="min-w-0 flex-1 truncate"><b>{r.label}</b> <span className="font-mono text-[10px] text-[var(--si-dim)]">{shortAddr(r.address)} · {r.count}×</span></span>
                  {!r.contactId && <button type="button" className="text-[10px] uppercase underline text-[var(--si-dim)]" onClick={() => { setLabel(r.label.startsWith("0x") ? "" : r.label); setTarget(r.address); setPreview(null); }}>Save</button>}
                  <button type="button" className="grid size-8 place-items-center rounded-lg text-[var(--si-accent)] hover:bg-[rgba(76,141,255,.14)]" aria-label={`Send to ${r.label}`} onClick={() => (r.contactId ? quickSend([r.contactId]) : setScreen({ name: "send", recipients: [{ input: r.label, address: r.address, label: r.label, source: "address" }] }))}><Send className="size-3.5" /></button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {book.length === 0 ? (
          <Empty art="contacts" title="No contacts" body='Save people once, then just say "send 10 USDC to mom".' />
        ) : (
          <ul className="divide-y divide-[var(--si-line)]">
            {shownBook.map((c) => {
              const on = picked.has(c.id);
              return (
                <li key={c.id} className={cn("flex items-center gap-1 px-1.5 py-1 text-xs", on && "bg-[rgba(76,141,255,.10)]")}>
                  <button type="button" role="checkbox" aria-checked={on} aria-label={`Select ${c.label}`} onClick={() => toggle(c.id)} className="grid size-10 shrink-0 place-items-center">
                    <span className={cn("grid size-5 place-items-center rounded-md border", on ? "border-[var(--si-accent)] bg-[var(--si-accent)] text-black" : "border-[var(--si-line)]")}>{on && <Check className="size-3.5" strokeWidth={3} />}</span>
                  </button>
                  <button type="button" onClick={() => toggle(c.id)} className="min-w-0 flex-1 py-1 text-left" aria-label={`${on ? "Unselect" : "Select"} ${c.label}`}>
                    <span className="flex items-baseline gap-1.5"><b className="truncate">{c.label}</b>{c.name && <span className="truncate text-[10px] text-[var(--si-cyan)]">{c.name}</span>}</span>
                    <span className="block font-mono text-[10px] text-[var(--si-dim)]">{shortAddr(c.address)}{c.defaultAmount && c.defaultSymbol ? ` · ${c.defaultAmount} ${c.defaultSymbol}` : ""}{c.tags?.length ? ` · ${c.tags.map((t) => `#${t}`).join(" ")}` : ""}</span>
                  </button>
                  <button className="grid size-9 place-items-center rounded-lg text-[var(--si-accent)] hover:bg-[rgba(76,141,255,.14)]" aria-label={`Send to ${c.label}`} title={`Send to ${c.label}`} onClick={() => quickSend([c.id])}><Send className="size-4" /></button>
                  <button className="grid size-9 place-items-center text-[var(--si-dim)] hover:text-[var(--si-cyan)]" aria-label={`Edit ${c.label}`} onClick={() => { setEditId(c.id); setLabel(c.label); setTarget(c.name ?? c.address); setPreview(null); setTagsIn((c.tags ?? []).join(", ")); const dc = c.defaultChainId ? heldCoins.find((a) => a.chainId === c.defaultChainId && (c.defaultToken ? a.contractAddress?.toLowerCase() === c.defaultToken.toLowerCase() : a.isNative)) : undefined; setDefCoin(dc?.id ?? ""); setDefAmt(dc ? c.defaultAmount ?? "" : ""); add.reset(); lookup.reset(); }}><Pencil className="size-3.5" /></button>
                  <button className="grid size-9 place-items-center text-[var(--si-dim)] hover:text-[var(--si-red)]" aria-label={`Delete ${c.label}`} onClick={() => { setBook(book.filter((b) => b.id !== c.id)); setCsel((s) => s.filter((x) => x !== c.id)); if (editId === c.id) { setEditId(null); setLabel(""); setTarget(""); } add.reset(); }}><X className="size-3.5" /></button>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
      <CrewsPanel assets={assets} />
    </>
  );
}

/** Create or edit a crew. A contact is "in" the crew when it has an amount; clear the amount to remove them. */
function CrewForm({ initial, assets, onSave, onCancel }: { initial?: Crew; assets: TokenAsset[]; onSave: (c: Omit<Crew, "id" | "createdAt">) => void; onCancel: () => void }) {
  const book = useAtomValue(addressBookAtom);
  const held = assets.filter((a) => a.balanceNum > 0);
  const sameAsset = (a: TokenAsset, c: Crew) => a.chainId === c.chainId && (c.token ? a.contractAddress?.toLowerCase() === c.token.toLowerCase() : !!a.isNative);
  const keep = initial && !held.some((a) => sameAsset(a, initial));
  const [name, setName] = useState(initial?.name ?? "");
  const [assetId, setAssetId] = useState(() => (initial ? (held.find((a) => sameAsset(a, initial))?.id ?? "keep") : (held[0]?.id ?? "")));
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries((initial?.members ?? []).map((m) => [m.contactId, m.amount])));
  const [err, setErr] = useState<string | null>(null);
  const gone = (initial?.members ?? []).filter((m) => !book.some((b) => b.id === m.contactId)).length;
  const count = book.filter((b) => (amounts[b.id] ?? "").trim()).length;
  const save = () => {
    const a = held.find((x) => x.id === assetId);
    if (!a && !(initial && assetId === "keep")) return setErr("Load a wallet with a balance first");
    const members = book.filter((b) => (amounts[b.id] ?? "").trim()).map((b) => ({ contactId: b.id, amount: amounts[b.id].trim() }));
    const e = crewError({ name, members }, book);
    if (e) return setErr(e);
    const tok = a ? { chainId: a.chainId, token: a.isNative ? null : (a.contractAddress as `0x${string}`), symbol: a.symbol } : { chainId: initial!.chainId, token: initial!.token, symbol: initial!.symbol };
    onSave({ name: name.trim(), ...tok, members, lastRunAt: initial?.lastRunAt });
  };
  return (
    <div className="min-w-0 max-w-full space-y-2 overflow-x-hidden p-3 text-xs" role="group" aria-label={initial ? `Edit crew ${initial.name}` : "New crew"}>
      <div className="grid min-w-0 grid-cols-1 gap-2">
        <input aria-label="Crew name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="crew name (e.g. rent)" className="h-9 w-full min-w-0 si-input px-2 text-sm" />
        <select aria-label="Token" value={assetId} onChange={(e) => setAssetId(e.target.value)} className="h-9 w-full min-w-0 max-w-full si-input px-2 text-sm">
          {keep && <option value="keep">{initial!.symbol} (not in your wallet now)</option>}
          {held.map((a) => <option key={a.id} value={a.id}>{a.symbol} · {CHAINS[a.chain]?.short}</option>)}
        </select>
      </div>
      <p className="text-[var(--si-dim)]">Type an amount for each person who&apos;s in this crew. Leave it blank (or clear it) to leave them out. <b>{count} in crew</b>.</p>
      {gone > 0 && <Notice tone="warn">{gone} saved member{gone === 1 ? " is" : "s are"} no longer in your contacts and will be dropped when you save.</Notice>}
      <div className="max-h-72 min-w-0 space-y-1 overflow-y-auto pr-1">
        {book.map((b) => (
          <label key={b.id} className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 truncate">{b.label} <span className="font-mono text-[var(--si-dim)]">{shortAddr(b.address)}</span></span>
            <input aria-label={`Amount for ${b.label}`} inputMode="decimal" value={amounts[b.id] ?? ""} onChange={(e) => setAmounts({ ...amounts, [b.id]: e.target.value.replace(/[^0-9.]/g, "") })} placeholder="—" className="si-num h-8 w-20 shrink-0 si-input px-2 text-right sm:w-24" />
          </label>
        ))}
      </div>
      {err && <Notice tone="error">{err}</Notice>}
      <div className="flex min-w-0 flex-wrap gap-2">
        <Btn size="sm" variant="ghost" className="shrink-0" onClick={onCancel}>Cancel</Btn>
        <Btn size="sm" className="min-w-0 flex-1 whitespace-normal" onClick={save}>{initial ? "Save changes" : "Save crew"}</Btn>
      </div>
    </div>
  );
}

function CrewsPanel({ assets }: { assets: TokenAsset[] }) {
  const ask = useConfirm();
  const book = useAtomValue(addressBookAtom);
  const [crews, setCrews] = useAtom(crewsAtom);
  const setScreen = useSetAtom(screenAtom);
  const setCsel = useSetAtom(contactSelectionAtom);
  const [editing, setEditing] = useState<string | null>(null); // "new" | crew id
  const [err, setErr] = useState<string | null>(null);
  const repeat = (c: Crew) => {
    const { lines, errors } = crewToLines(c, book, assets);
    if (!lines.length) return setErr(errors[0] ?? "Nothing to send");
    setErr(null);
    setCrews(crews.map((x) => (x.id === c.id ? { ...x, lastRunAt: Date.now() } : x)));
    setScreen({ name: "send", prefill: lines, note: `Crew "${c.name}" · ${lines.length} payment${lines.length === 1 ? "" : "s"}${errors.length ? ` · ${errors.length} skipped` : ""}. Review before you sign.` });
  };
  return (
    <Panel title={`Crews · ${crews.length}`} action={book.length ? <Btn size="sm" variant="ghost" onClick={() => { setErr(null); setEditing(editing === "new" ? null : "new"); }}>{editing === "new" ? "Cancel" : "New crew"}</Btn> : null}>
      {editing === "new" && <CrewForm assets={assets} onCancel={() => setEditing(null)} onSave={(c) => { setCrews([...crews, { ...c, id: uid(), createdAt: Date.now() }]); setEditing(null); }} />}
      {err && <div className="px-3 pb-2"><Notice tone="error">{err}</Notice></div>}
      {crews.length === 0 ? (
        <Empty art="crews" title="No crews" body={book.length ? "Group contacts with set amounts, then repeat the whole batch in one tap (you still review & sign). Tap New crew to start." : "A crew is a group of saved contacts with set amounts. Save a contact first, then you can build a crew here."} />
      ) : (
        <ul className="divide-y divide-[var(--si-line)]">
          {crews.map((c) => (
            <li key={c.id} className="min-w-0 text-xs">
              {editing === c.id ? (
                <CrewForm initial={c} assets={assets} onCancel={() => setEditing(null)} onSave={(n) => { setCrews(crews.map((x) => (x.id === c.id ? { ...x, ...n } : x))); setEditing(null); }} />
              ) : (
                <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <Users className="size-3.5 text-[var(--si-cyan)]" aria-hidden />
                  <span className="min-w-0 max-w-full truncate font-bold">{c.name}</span>
                  <span className="text-[var(--si-dim)]">{c.members.length} {c.members.length === 1 ? "person" : "people"} · {c.symbol}{c.lastRunAt ? ` · last used ${new Date(c.lastRunAt).toLocaleDateString()}` : ""}</span>
                  {c.members.some((m) => !book.some((b) => b.id === m.contactId)) && <span className="text-[var(--si-amber)]">· {c.members.filter((m) => !book.some((b) => b.id === m.contactId)).length} removed from contacts — Edit to fix</span>}
                  <span className="ml-auto flex flex-wrap items-center gap-1.5">
                    <Btn size="sm" variant="ghost" aria-label={`Edit crew ${c.name}`} onClick={() => { setErr(null); setEditing(c.id); }}><Pencil className="size-3.5" aria-hidden /> Edit</Btn>
                    <Btn size="sm" variant="ghost" aria-label={`Select the members of ${c.name} in Contacts`} title="Select these people in Contacts, then Send to N with your own amounts" onClick={() => setCsel(c.members.map((m) => m.contactId).filter((id) => book.some((b) => b.id === id)))}>Select</Btn>
                    <Btn size="sm" onClick={() => repeat(c)}><Repeat className="size-3.5" aria-hidden /> Repeat</Btn>
                    <button type="button" className="si-focus grid size-8 place-items-center rounded-lg text-[var(--si-dim)] hover:text-[var(--si-red)]" aria-label={`Delete crew ${c.name}`}
                      onClick={async () => { if (await ask({ title: `Delete crew "${c.name}"?`, body: "Your contacts stay. Only this saved group and its amounts are removed.", confirm: "Delete", cancel: "Keep", danger: true })) setCrews(crews.filter((x) => x.id !== c.id)); }}><X className="size-3.5" /></button>
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
