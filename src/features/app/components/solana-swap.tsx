"use client";

import { explainLine } from "@/features/app/lib/tx-errors";

import { useEffect, useState } from "react";
import { useAtomValue } from "jotai";
import { solanaSignerAtom } from "@/features/app/state/atoms";
import { Btn, Notice, Panel } from "@/features/app/components/ui";
import { fromBaseUnits, toBaseUnits } from "@/features/app/lib/format";
import { CHAINS, type ChainKey } from "@/features/app/lib/chains";
import { createTargetResolver } from "@/features/app/lib/plan";
import { keyOf, LIFI_SOL_TOKEN, LIFI_SOLANA_CHAIN_ID, type SolAsset, type SolBridgeQuote } from "@/features/app/lib/solana";
import type { Address } from "@/features/app/lib/types";
import { trackSubmitted } from "@/features/app/lib/track-submitted";

/**
 * SOL / SPL → any EVM chain via LI.FI, or (when `toMint` is set) SOL / SPL → a Solana mint such as a tokenized stock.
 * Unsigned tx is shown for review; the Solana wallet signs only after Confirm.
 */
export function SolanaSwapCard({ evmAccount, dest, toSymbol, toMint, blocked }: { evmAccount: Address | null | undefined; dest: ChainKey; toSymbol: string; toMint?: { mint: string; symbol: string }; blocked?: string | null }) {
  const wallet = useAtomValue(solanaSignerAtom);
  const [assets, setAssets] = useState<SolAsset[] | null>(null);
  const [mint, setMint] = useState("SOL");
  const [amount, setAmount] = useState("");
  const [quote, setQuote] = useState<SolBridgeQuote | null>(null);
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sig, setSig] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!wallet) return;
    void fetch(`/api/solana/balances?address=${wallet.address}`).then((r) => r.json()).then((b: { assets?: SolAsset[] }) => setAssets(b.assets ?? []), () => setAssets([]));
  }, [wallet]);
  useEffect(() => {
    if (!quote) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [quote]);

  if (!wallet || (!evmAccount && !toMint)) return null;
  const asset = assets?.find((a) => keyOf(a) === mint);
  const raw = asset ? toBaseUnits(amount, asset.decimals) : null;
  const tooMuch = !!asset && !!raw && raw > BigInt(asset.raw);
  const left = quote ? Math.max(0, Math.round((quote.expiresAt - now) / 1000)) : 0;

  const getQuote = async () => {
    if (!asset || !raw) return;
    setBusy(true); setErr(null); setQuote(null); setOk(false); setSig(null);
    try {
      let to: { toChainId: number; toToken: string; toAddress: string };
      if (toMint) to = { toChainId: LIFI_SOLANA_CHAIN_ID, toToken: toMint.mint, toAddress: wallet.address };
      else {
        const target = await createTargetResolver()(CHAINS[dest].id, toSymbol.toUpperCase() === "NATIVE" ? CHAINS[dest].native.symbol : toSymbol);
        if (!target || !evmAccount) throw new Error(`${toSymbol} not found on ${CHAINS[dest].name}`);
        to = { toChainId: CHAINS[dest].id, toToken: target.address, toAddress: evmAccount };
      }
      const r = await fetch("/api/solana/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fromAddress: wallet.address, fromToken: asset.mint ?? LIFI_SOL_TOKEN, fromAmount: raw.toString(), ...to }) });
      const b = (await r.json()) as SolBridgeQuote & { error?: string };
      if (!r.ok) throw new Error(b.error ?? "No route");
      setQuote(b); setNow(Date.now());
    } catch (e) { setErr(explainLine(e)); } finally { setBusy(false); }
  };

  const send = async () => {
    if (!quote || !ok || left <= 0 || blocked) return; // never sign without explicit review
    setBusy(true); setErr(null);
    try {
      const sig = await wallet.signAndSend(quote.tx);
      setSig(sig);
      if (evmAccount) trackSubmitted(evmAccount, {
        hash: sig, kind: toMint ? "swap" : "bridge", chainId: LIFI_SOLANA_CHAIN_ID,
        toChainId: toMint ? LIFI_SOLANA_CHAIN_ID : CHAINS[dest].id, toSymbol: toMint?.symbol ?? toSymbol,
        etaMs: quote.durationSec ? Math.round(quote.durationSec * 1000) : null,
      });
      setQuote(null);
    }
    catch (e) { setErr(explainLine(e)); }
    finally { setBusy(false); }
  };

  return (
    <Panel title={toMint ? `Solana → ${toMint.symbol} (Solana)` : `From Solana → ${toSymbol} on ${CHAINS[dest].name}`}>
      <div className="space-y-2 p-3 text-sm">
        {sig && <Notice tone="ok">Submitted · <a className="underline" href={`https://scan.li.fi/tx/${sig}`} target="_blank" rel="noreferrer">track on LI.FI</a> · <a className="underline" href={`https://solscan.io/tx/${sig}`} target="_blank" rel="noreferrer">Solscan</a></Notice>}
        {!quote ? (
          <>
            <div className="grid grid-cols-[auto_1fr_auto] gap-2">
              <select aria-label="Solana asset" className="si-input" value={mint} onChange={(e) => setMint(e.target.value)}>
                {(assets ?? [{ mint: null, symbol: "SOL", decimals: 9, raw: "0", program: "native" } as SolAsset]).filter((a) => a.program !== "token2022").map((a) => <option key={keyOf(a)} value={keyOf(a)}>{a.symbol}</option>)}
              </select>
              <input aria-label="Solana amount" inputMode="decimal" className="si-input" placeholder="0.0" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <Btn size="sm" loading={busy} reason={blocked ? blocked : !raw ? "Enter an amount first." : tooMuch ? "That is more than you have." : null} onClick={getQuote}>Quote</Btn>
            </div>
            {asset && <p className="text-[11px] text-[var(--si-dim)]">Balance {fromBaseUnits(asset.raw, asset.decimals)} {asset.symbol}{tooMuch ? " · not enough" : ""} · arrives at {toMint ? `${wallet.address.slice(0, 4)}…${wallet.address.slice(-4)} (you, Solana)` : `${evmAccount?.slice(0, 6)}…${evmAccount?.slice(-4)}`}</p>}
            {blocked && <Notice tone="warn">{blocked}</Notice>}
          </>
        ) : (
          <>
            <ul className="space-y-1">
              <li className="flex justify-between"><span>You send</span><span>{amount} {asset?.symbol}</span></li>
              <li className="flex justify-between"><span>You get ≈</span><span>{fromBaseUnits(quote.toAmount, quote.toDecimals)} {quote.toSymbol}</span></li>
              <li className="flex justify-between"><span>Minimum</span><span>{fromBaseUnits(quote.toAmountMin, quote.toDecimals)} {quote.toSymbol}</span></li>
              <li className="flex justify-between text-[var(--si-dim)]"><span>Route · fees</span><span>{quote.tool} · ~${quote.gasUsd.toFixed(2)} · ~{Math.ceil(quote.durationSec / 60)} min</span></li>
            </ul>
            {quote.fromAmountUsd > 0 && quote.toAmountUsd / quote.fromAmountUsd < (toMint ? 0.98 : 0.95) && <Notice tone="warn">You lose {(100 - (quote.toAmountUsd / quote.fromAmountUsd) * 100).toFixed(1)}% to price impact and fees.</Notice>}
            <label className="flex items-center gap-2"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> I checked the amount and destination</label>
            <div className="flex gap-2">
              <Btn variant="ghost" size="sm" onClick={() => setQuote(null)}>Edit</Btn>
              {left > 0 ? <Btn size="sm" loading={busy} reason={blocked ? blocked : !ok ? "Tick the confirmation box above first." : null} onClick={send}>Sign in wallet ({left}s)</Btn> : <Btn size="sm" loading={busy} onClick={getQuote}>Quote expired — refresh</Btn>}
            </div>
          </>
        )}
        {err && <Notice tone="error">{err}</Notice>}
      </div>
    </Panel>
  );
}
