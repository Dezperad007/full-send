"use client";

import { useConfirm } from "@/features/app/components/confirm-dialog";
import { Check, Download, Pencil, Repeat, Send, Users, X, RotateCcw, Share2 } from "lucide-react";

import { useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import type { ActivityItem } from "@/features/app/lib/activity";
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
import { Btn, Empty, Notice, Panel } from "@/features/app/components/ui";

type ActivityRes = { items: ActivityItem[]; sources: Record<string, boolean> };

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
  if (!address) return null;
  const seen = new Set(history.flatMap((h) => h.lines.map((l) => (l.hash ?? "").toLowerCase())));
  const items = (q.data?.items ?? []).filter((x) => !seen.has(x.hash.toLowerCase())).slice(0, 40);
  const name = (a: string) => book.find((b) => b.address.toLowerCase() === a.toLowerCase())?.label ?? shortAddr(a as Address);
  const chain = (id: number) => Object.values(CHAINS).find((c) => c.id === id);
  return (
    <Panel title={`Onchain activity${items.length ? ` · ${items.length}` : ""}`}>
      {q.isLoading ? <p className="p-3 text-xs text-[var(--si-dim)]">Reading the chain…</p>
        : q.error ? <p className="p-3 text-xs text-[var(--si-amber)]">Couldn&apos;t read onchain activity right now.</p>
        : items.length === 0 ? <p className="p-3 text-xs text-[var(--si-dim)]">No other token transfers found for this wallet in the last 60 days{q.data && !q.data.sources.base ? " (Base lookup is unavailable right now)" : ""}.</p>
        : (
          <ul className="divide-y divide-[var(--si-line)] text-xs">
            {items.map((x) => {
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
        )}
    </Panel>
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
    <Panel title={`History · ${history.length}`} action={history.length ? <span className="flex gap-1"><Btn size="sm" variant="ghost" onClick={() => downloadCsv(named)}><Download className="size-3.5" /> CSV</Btn><Btn size="sm" variant="ghost" onClick={() => downloadYear(year)}>{year}</Btn><Btn size="sm" variant="ghost" onClick={() => downloadYear(year - 1)}>{year - 1}</Btn><Btn size="sm" variant="ghost" onClick={async () => (await ask({ title: "Clear history?", body: "Removes this wallet's send history from Full Send, including your account and your other devices. Onchain records are unaffected.", confirm: "Clear", danger: true })) && setHistory([])}>Clear</Btn></span> : null}>
      {history.length === 0 ? (
        <Empty title="No launches yet" body="Your sends and swaps show up here, saved to your account so they follow you to any device." />
      ) : (
        <ol className="si-timeline relative ml-3 border-l border-[var(--si-line)]">{named.map((h) => <HistoryRow key={h.id} h={h} assets={assets} />)}</ol>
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
  a.download = `full-send-history-${new Date().toISOString().slice(0, 10)}.csv`;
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
        <span className={`text-[9px] font-bold uppercase ${h.mode === "swap" ? "text-[var(--si-violet)]" : "text-[var(--si-accent)]"}`}>{h.mode}</span>
        <span className="min-w-0 flex-1 truncate">{h.summary}</span>
        {h.demo && <span className="text-[9px] text-[var(--si-amber)]">DEMO</span>}
        <span className="si-num">{fmtUsd(h.totalUsd)}</span>
      </button>
      <p className="mt-0.5 text-[10px] text-[var(--si-dim)]">
        {new Date(h.timestamp).toLocaleString()} · {ok}/{h.lines.length} ok · {h.batched ? "batched" : "sequential"}
      </p>
      <div className="mt-1 flex flex-wrap gap-1" aria-label="Per-chain status">
        {per.map((c) => (
          <span key={c.chain} className={`rounded-full border px-1.5 py-px text-[9px] font-bold uppercase ${STATE_TONE[c.state]}`}>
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
            <Btn size="sm" variant="ghost" onClick={async () => {
              try {
                const j = await api<{ path: string }>(me, "/api/receipts", { method: "POST", body: JSON.stringify({ id: h.id, names: true }) });
                const url = `${location.origin}${j.path}`;
                if (navigator.share) await navigator.share({ title: "Full Send receipt", url });
                else { await navigator.clipboard.writeText(url); alert("Receipt link copied"); }
              } catch (e) { alert(e instanceof Error ? e.message : "Receipt failed — sign in to sync first"); }
            }}><Share2 className="size-3.5" /> Share receipt</Btn>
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
  const [showFc, setShowFc] = useState(false);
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
        <form className="grid grid-cols-[1fr_1.4fr_auto] gap-2 p-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <input aria-label="Name" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="name" className="h-9 min-w-0 si-input px-2 text-sm" />
          <input aria-label="Address, ENS, Basename or @fname" value={target} onChange={(e) => { setTarget(e.target.value); setPreview(null); }} onBlur={() => target.trim() && !preview && lookup.mutate()} placeholder="0x / ens / .base / @fname" className="h-9 min-w-0 si-input px-2 font-mono text-sm" />
          <Btn type="submit" size="sm" className="h-9" loading={add.isPending || lookup.isPending}>{editId ? "Update" : "Save"}</Btn>
        </form>
        <div className="grid grid-cols-[1.2fr_1fr_.8fr] gap-2 px-3 pb-3" aria-label="Optional contact details">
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
            <span className="rounded border border-[var(--si-line)] px-1 text-[9px] uppercase">{preview.source}</span>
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
        <div className="px-3 pb-2">
          <button type="button" className="text-[11px] uppercase tracking-wide underline text-[var(--si-dim)]" onClick={() => setShowFc(!showFc)} aria-expanded={showFc}>{showFc ? "Hide" : "Import"} from Farcaster follows</button>
          {showFc && <FollowsImport />}
        </div>
        {book.length === 0 ? (
          <Empty title="No contacts" body='Save people once, then just say "send 10 USDC to mom".' />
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

function CrewsPanel({ assets }: { assets: TokenAsset[] }) {
  const book = useAtomValue(addressBookAtom);
  const [crews, setCrews] = useAtom(crewsAtom);
  const setScreen = useSetAtom(screenAtom);
  const setCsel = useSetAtom(contactSelectionAtom);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [assetId, setAssetId] = useState("");
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const held = assets.filter((a) => a.balanceNum > 0);
  const save = () => {
    const a = held.find((x) => x.id === assetId) ?? held[0];
    if (!a) return setErr("Load a wallet with a balance first");
    const members = Object.entries(amounts).filter(([, v]) => v.trim()).map(([contactId, amount]) => ({ contactId, amount: amount.trim() }));
    const e = crewError({ name, members }, book);
    if (e) return setErr(e);
    setCrews([...crews, { id: uid(), name: name.trim(), chainId: a.chainId, token: a.isNative ? null : (a.contractAddress as `0x${string}`), symbol: a.symbol, members, createdAt: Date.now() }]);
    setEditing(false); setName(""); setAmounts({}); setErr(null);
  };
  const repeat = (c: Crew) => {
    const { lines, errors } = crewToLines(c, book, assets);
    if (!lines.length) return setErr(errors[0] ?? "Nothing to send");
    setCrews(crews.map((x) => (x.id === c.id ? { ...x, lastRunAt: Date.now() } : x)));
    setScreen({ name: "send", prefill: lines, note: `Crew "${c.name}" · ${lines.length} payment${lines.length === 1 ? "" : "s"}${errors.length ? ` · ${errors.length} skipped` : ""}. Review before you sign.` });
  };
  return (
    <Panel title={`Crews · ${crews.length}`} action={book.length ? <Btn size="sm" variant="ghost" onClick={() => setEditing(!editing)}>{editing ? "Cancel" : "New crew"}</Btn> : null}>
      {editing && (
        <div className="space-y-2 p-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <input aria-label="Crew name" value={name} onChange={(e) => setName(e.target.value)} placeholder="crew name (e.g. rent)" className="h-9 si-input px-2 text-sm" />
            <select aria-label="Token" value={assetId} onChange={(e) => setAssetId(e.target.value)} className="h-9 si-input px-2 text-sm">
              {held.map((a) => <option key={a.id} value={a.id}>{a.symbol} · {CHAINS[a.chain]?.short}</option>)}
            </select>
          </div>
          {book.map((b) => (
            <label key={b.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{b.label} <span className="font-mono text-[var(--si-dim)]">{shortAddr(b.address)}</span></span>
              <input aria-label={`Amount for ${b.label}`} inputMode="decimal" value={amounts[b.id] ?? ""} onChange={(e) => setAmounts({ ...amounts, [b.id]: e.target.value })} placeholder="0" className="si-num h-8 w-24 si-input px-2 text-right" />
            </label>
          ))}
          <Btn size="sm" onClick={save}>Save crew</Btn>
        </div>
      )}
      {err && <div className="px-3 pb-2"><Notice tone="error">{err}</Notice></div>}
      {crews.length === 0 ? (
        <Empty title="No crews" body="Group contacts with set amounts, then repeat the whole batch in one tap (you still review & sign)." />
      ) : (
        <ul className="divide-y divide-[var(--si-line)]">
          {crews.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
              <Users className="size-3.5 text-[var(--si-cyan)]" />
              <span className="font-bold">{c.name}</span>
              <span className="text-[var(--si-dim)]">{c.members.length} · {c.symbol}{c.lastRunAt ? ` · last ${new Date(c.lastRunAt).toLocaleDateString()}` : ""}</span>
              <Btn size="sm" variant="ghost" className="ml-auto" aria-label={`Select the members of ${c.name} in Contacts`} title="Select these people in Contacts, then Send to N with your own amounts" onClick={() => setCsel(c.members.map((m) => m.contactId).filter((id) => book.some((b) => b.id === id)))}>Select</Btn>
              <Btn size="sm" onClick={() => repeat(c)}><Repeat className="size-3.5" /> Repeat</Btn>
              <button className="text-[var(--si-dim)] hover:text-[var(--si-red)]" aria-label={`Delete crew ${c.name}`} onClick={() => setCrews(crews.filter((x) => x.id !== c.id))}><X className="size-3.5" /></button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

type FollowUser = { fid: number; username: string; displayName: string; pfp: string | null; address: Address | null };
type FollowRes = { fid: number; username: string | null; users: FollowUser[]; next: string | null; error?: string };

/** Pick contacts from who an account follows on Farcaster (public data, no sign-in). Only adds names + wallets; nothing is sent. */
function FollowsImport() {
  const [book, setBook] = useAtom(addressBookAtom);
  const [q, setQ] = useState("");
  const [users, setUsers] = useState<FollowUser[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [pick, setPick] = useState<Record<number, boolean>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const load = useMutation({
    mutationFn: async (more: boolean) => {
      const r = await fetch(`/api/fc/following?q=${encodeURIComponent(q.trim())}${more && next ? `&cursor=${encodeURIComponent(next)}` : ""}`);
      const j = (await r.json()) as FollowRes;
      if (!r.ok) throw new Error(j.error ?? "Couldn't load follows");
      setUsers((u) => (more ? [...u, ...j.users] : j.users));
      setNext(j.next);
      if (!more) setPick({});
      setMsg(null);
    },
  });
  const have = new Set(book.map((b) => b.address.toLowerCase()));
  const chosen = users.filter((u) => pick[u.fid] && u.address && !have.has(u.address.toLowerCase()));
  const doImport = () => {
    const labels = new Set(book.map((b) => b.label.toLowerCase()));
    const add = chosen.map((u) => {
      let label = u.username.slice(0, 60);
      if (labels.has(label.toLowerCase())) label = `${label.slice(0, 50)}-fc${u.fid}`;
      labels.add(label.toLowerCase());
      return { id: uid(), label, address: u.address!, createdAt: Date.now(), name: `@${u.username}`, source: "farcaster" as const, fid: u.fid, tags: ["farcaster"] };
    });
    setBook([...book, ...add]);
    setPick({});
    setMsg(`Added ${add.length} contact${add.length === 1 ? "" : "s"} (tagged #farcaster).`);
  };
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-[var(--si-line)] p-2 text-xs">
      <p className="text-[11px] text-[var(--si-dim)]">Type a Farcaster name or FID (yours, or anyone you follow along with). We read their public follow list and each person&apos;s verified wallet — free, no sign-in.</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (q.trim()) load.mutate(false); }}>
        <input aria-label="Farcaster username or FID" value={q} onChange={(e) => setQ(e.target.value)} placeholder="@username or FID" className="h-8 min-w-0 flex-1 si-input px-2 text-xs" />
        <Btn type="submit" size="sm" loading={load.isPending}>Load</Btn>
      </form>
      {load.error && <Notice tone="error">{load.error.message}</Notice>}
      {msg && <p role="status" className="text-[var(--si-ok)]">{msg}</p>}
      {users.length > 0 && (
        <>
          <ul className="max-h-56 divide-y divide-[var(--si-line)] overflow-y-auto">
            {users.map((u) => {
              const dup = !!u.address && have.has(u.address.toLowerCase());
              const off = !u.address || dup;
              return (
                <li key={u.fid}>
                  <label className={cn("flex items-center gap-2 py-1.5", off && "opacity-50")}>
                    <input type="checkbox" disabled={off} checked={!!pick[u.fid] && !off} onChange={(e) => setPick((p) => ({ ...p, [u.fid]: e.target.checked }))} aria-label={`Import ${u.username}`} />
                    <span className="min-w-0 flex-1 truncate"><b>{u.displayName}</b> <span className="text-[var(--si-cyan)]">@{u.username}</span></span>
                    <span className="font-mono text-[10px] text-[var(--si-dim)]">{dup ? "saved" : u.address ? shortAddr(u.address) : "no wallet"}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center gap-2">
            <Btn size="sm" disabled={!chosen.length} onClick={doImport}>Add {chosen.length || ""} selected</Btn>
            {next && <Btn size="sm" variant="ghost" loading={load.isPending} onClick={() => load.mutate(true)}>Load more</Btn>}
          </div>
        </>
      )}
    </div>
  );
}
