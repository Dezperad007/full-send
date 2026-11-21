"use client";

import { useCallback, useEffect, useState } from "react";
import { useAtomValue } from "jotai";
import { solanaSignerAtom } from "@/features/app/state/atoms";
import { Btn, Notice, Panel } from "@/features/app/components/ui";
import { fromBaseUnits, uid } from "@/features/app/lib/format";
import { ATA_RENT_LAMPORTS, BASE_FEE_LAMPORTS, buildSolanaBatch, keyOf, rowsToLines, type SolAsset, type SolLine, type SolRow as Row } from "@/features/app/lib/solana";

export function SolanaPanel() {
  const wallet = useAtomValue(solanaSignerAtom);
  const [assets, setAssets] = useState<SolAsset[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([{ id: uid(), to: "", mint: "SOL", amount: "" }]);
  const [review, setReview] = useState<SolLine[] | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sig, setSig] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!wallet) return;
    setErr(null);
    const r = await fetch(`/api/solana/balances?address=${wallet.address}`);
    const b = (await r.json().catch(() => ({}))) as { assets?: SolAsset[]; error?: string };
    if (!r.ok || !b.assets) setErr(b.error ?? "Couldn't load Solana balances");
    else setAssets(b.assets);
  }, [wallet]);
  useEffect(() => void load(), [load]);

  if (!wallet) return null;

  const lines = assets ? rowsToLines(rows, assets, wallet.address) : "Loading balances…";
  const newAtas = review?.filter((l) => l.asset.program !== "native").length ?? 0;
  const maxFee = BASE_FEE_LAMPORTS + BigInt(newAtas) * ATA_RENT_LAMPORTS;

  const send = async () => {
    if (!review || !confirmed) return; // never sign without explicit review
    setBusy(true);
    setErr(null);
    try {
      const bh = await fetch("/api/solana/blockhash").then((r) => r.json()) as { blockhash?: string; lastValidBlockHeight?: number };
      if (!bh.blockhash) throw new Error("Solana RPC unavailable");
      const built = await buildSolanaBatch(wallet.address, review, { blockhash: bh.blockhash, lastValidBlockHeight: BigInt(bh.lastValidBlockHeight ?? 0) });
      setSig(await wallet.signAndSend(built.base64));
      setReview(null);
      void load();
    } catch (e) {
      setErr(/reject|denied|cancel/i.test(String(e)) ? "Cancelled in wallet — nothing was sent" : String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title={wallet.kind === "farcaster" ? "Solana · Farcaster wallet" : "Solana"} action={<span className="font-mono text-xs opacity-60">{wallet.address.slice(0, 4)}…{wallet.address.slice(-4)}</span>}>
      <div className="space-y-3 p-4">
      {assets && (
        <div className="flex flex-wrap gap-2 text-xs">
          {assets.map((a) => <span key={keyOf(a)} className="rounded-full bg-white/5 px-2 py-1">{fromBaseUnits(a.raw, a.decimals)} {a.symbol}{a.program === "token2022" && " · 2022"}</span>)}
        </div>
      )}
      {sig && <Notice tone="ok">Sent in one transaction · <a className="underline" href={`https://solscan.io/tx/${sig}`} target="_blank" rel="noreferrer">view on Solscan</a></Notice>}
      {!review ? (
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={r.id} className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_6rem]">
              <input aria-label={`Recipient ${i + 1}`} className="si-input min-w-0 w-full" placeholder="Solana address" value={r.to} onChange={(e) => setRows(rows.map((x) => x.id === r.id ? { ...x, to: e.target.value } : x))} />
              <select aria-label="Asset" className="si-input" value={r.mint} onChange={(e) => setRows(rows.map((x) => x.id === r.id ? { ...x, mint: e.target.value } : x))}>
                {(assets ?? []).map((a) => <option key={keyOf(a)} value={keyOf(a)}>{a.symbol}{a.program === "token2022" ? " (2022)" : ""}</option>)}
              </select>
              <input aria-label="Amount" inputMode="decimal" className="si-input" placeholder="0.0" value={r.amount} onChange={(e) => setRows(rows.map((x) => x.id === r.id ? { ...x, amount: e.target.value } : x))} />
            </div>
          ))}
          <div className="flex gap-2">
            <Btn variant="ghost" size="sm" disabled={rows.length >= 8} onClick={() => setRows([...rows, { id: uid(), to: "", mint: "SOL", amount: "" }])}>+ Add recipient</Btn>
            <Btn size="sm" reason={typeof lines === "string" ? lines : null} onClick={() => { if (typeof lines !== "string") { setReview(lines); setConfirmed(false); setSig(null); } }}>Review</Btn>
          </div>
          {typeof lines === "string" && rows.some((r) => r.to || r.amount) && <p className="text-xs opacity-70">{lines}</p>}
        </div>
      ) : (
        <div className="space-y-2">
          <ul className="space-y-1 text-sm">
            {review.map((l, i) => <li key={i} className="flex justify-between gap-2"><span className="font-mono">{l.to.slice(0, 6)}…{l.to.slice(-4)}</span><span>{fromBaseUnits(l.raw, l.asset.decimals)} {l.asset.symbol}</span></li>)}
          </ul>
          <p className="text-xs opacity-70">One transaction · {review.length} transfer{review.length > 1 ? "s" : ""} · network fee ≤ {fromBaseUnits(maxFee, 9)} SOL{newAtas ? " (incl. rent if a recipient has no token account)" : ""}</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I checked the recipients and amounts</label>
          <div className="flex gap-2">
            <Btn variant="ghost" size="sm" onClick={() => setReview(null)}>Edit</Btn>
            <Btn size="sm" loading={busy} reason={confirmed ? null : "Tick the confirmation box above first."} onClick={send}>Sign in wallet & send</Btn>
          </div>
        </div>
      )}
      {err && <Notice tone="error">{err}</Notice>}
      </div>
    </Panel>
  );
}
