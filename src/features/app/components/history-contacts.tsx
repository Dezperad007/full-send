"use client";

import { useConfirm } from "@/features/app/components/confirm-dialog";
import { Check, Download, Pencil, Repeat, Users, X } from "lucide-react";

import { useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useMutation } from "@tanstack/react-query";
import { isAddress } from "viem";
import { CHAINS, txUrl } from "@/features/app/lib/chains";
import { fmtUsd, shortAddr, uid } from "@/features/app/lib/format";
import type { Address, HistoryEntry, ResolvedRecipient, TokenAsset } from "@/features/app/lib/types";
import { chainStatuses, historyToCsv } from "@/features/app/lib/history-export";
import { crewError, crewToLines, type Crew } from "@/features/app/lib/crews";
import { addressBookAtom, crewsAtom, historyAtom, screenAtom } from "@/features/app/state/atoms";
import { useResolver } from "@/features/app/hooks/use-resolve";
import { Btn, Empty, Notice, Panel } from "@/features/app/components/ui";

export function HistoryPanel() {
  const ask = useConfirm();
  const [history, setHistory] = useAtom(historyAtom);
  return (
    <Panel title={`History · ${history.length}`} action={history.length ? <span className="flex gap-1"><Btn size="sm" variant="ghost" onClick={() => downloadCsv(history)}><Download className="size-3.5" /> CSV</Btn><Btn size="sm" variant="ghost" onClick={async () => (await ask({ title: "Clear local history?", body: "Removes the send history saved in this browser. Onchain records are unaffected.", confirm: "Clear", danger: true })) && setHistory([])}>Clear</Btn></span> : null}>
      {history.length === 0 ? (
        <Empty title="No launches yet" body="Your sends and swaps show up here (stored on this device)." />
      ) : (
        <ol className="si-timeline relative ml-3 border-l border-[var(--si-line)]">{history.map((h) => <HistoryRow key={h.id} h={h} />)}</ol>
      )}
    </Panel>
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

function HistoryRow({ h }: { h: HistoryEntry }) {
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
      const entry = { label: name, address: r.address, name: src === "address" ? undefined : r.label, source: src };
      // Editing keeps the id so crews that include this contact stay intact.
      setBook(editId ? book.map((b) => (b.id === editId ? { ...b, ...entry } : b)) : [...book, { id: uid(), createdAt: Date.now(), ...entry }]);
      setEditId(null);
      setLabel("");
      setTarget("");
      setPreview(null);
    },
  });
  return (
    <>
      <Panel title={`Contacts · ${book.length}`}>
        <form className="grid grid-cols-[1fr_1.4fr_auto] gap-2 p-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <input aria-label="Name" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="name" className="h-9 min-w-0 si-input px-2 text-sm" />
          <input aria-label="Address, ENS, Basename or @fname" value={target} onChange={(e) => { setTarget(e.target.value); setPreview(null); }} onBlur={() => target.trim() && !preview && lookup.mutate()} placeholder="0x / ens / .base / @fname" className="h-9 min-w-0 si-input px-2 font-mono text-sm" />
          <Btn type="submit" size="sm" className="h-9" loading={add.isPending || lookup.isPending}>{editId ? "Update" : "Save"}</Btn>
        </form>
        {editId && (
          <p className="flex items-center gap-2 px-3 pb-2 text-[11px] text-[var(--si-dim)]">
            Editing a contact
            <button type="button" className="ml-auto underline" onClick={() => { setEditId(null); setLabel(""); setTarget(""); setPreview(null); add.reset(); lookup.reset(); }}>Cancel edit</button>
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
        {book.length === 0 ? (
          <Empty title="No contacts" body='Save people once, then just say "send 10 USDC to mom".' />
        ) : (
          <ul className="divide-y divide-[var(--si-line)]">
            {book.map((c) => (
              <li key={c.id} className="flex items-center gap-2 px-3 py-2 text-xs">
                <span className="font-bold">{c.label}</span>
                {c.name && <span className="truncate text-[10px] text-[var(--si-cyan)]">{c.name}</span>}
                <span className="font-mono text-[var(--si-dim)]">{shortAddr(c.address)}</span>
                <button className="ml-auto text-[var(--si-dim)] hover:text-[var(--si-cyan)]" aria-label={`Edit ${c.label}`} onClick={() => { setEditId(c.id); setLabel(c.label); setTarget(c.name ?? c.address); setPreview(null); add.reset(); lookup.reset(); }}><Pencil className="size-3.5" /></button>
                <button className="text-[var(--si-dim)] hover:text-[var(--si-red)]" aria-label={`Delete ${c.label}`} onClick={() => { setBook(book.filter((b) => b.id !== c.id)); if (editId === c.id) { setEditId(null); setLabel(""); setTarget(""); } add.reset(); }}><X className="size-3.5" /></button>
              </li>
            ))}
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
            <li key={c.id} className="flex items-center gap-2 px-3 py-2 text-xs">
              <Users className="size-3.5 text-[var(--si-cyan)]" />
              <span className="font-bold">{c.name}</span>
              <span className="text-[var(--si-dim)]">{c.members.length} · {c.symbol}{c.lastRunAt ? ` · last ${new Date(c.lastRunAt).toLocaleDateString()}` : ""}</span>
              <Btn size="sm" className="ml-auto" onClick={() => repeat(c)}><Repeat className="size-3.5" /> Repeat</Btn>
              <button className="text-[var(--si-dim)] hover:text-[var(--si-red)]" aria-label={`Delete crew ${c.name}`} onClick={() => setCrews(crews.filter((x) => x.id !== c.id))}><X className="size-3.5" /></button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
