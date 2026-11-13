"use client";

import { useEffect, useMemo, useState } from "react";
import { shareOrigin } from "@/features/app/lib/share-url";
import { createPortal } from "react-dom";
import { Check, Copy, RefreshCw, X } from "lucide-react";
import { Btn } from "@/features/app/components/ui";
import { useShareResult } from "@/features/app/hooks/use-share-result";
import { launchQuery, launchText, xIntent, type LaunchCard } from "@/features/app/lib/launch";
import { copyCount } from "@/features/app/lib/share-copy";
import { sfx } from "@/features/app/audio/sound-engine";
import { toast } from "sonner";

const KIND_LABEL: Record<LaunchCard["k"], string> = { send: "Batch send", swap: "Swap", trade: "Trade", bridge: "Cross-chain", plan: "Scheduled plan", milestone: "Milestone" };

/** Share sheet: live card preview, rotating copy, Cast / Post on X / Copy link. Amount stays off unless opted in. */
export function ShareSheet({ card, onClose }: { card: LaunchCard; onClose: () => void }) {
  const share = useShareResult();
  const [v, setV] = useState(() => Math.floor(Math.random() * copyCount(card.k)));
  const [showAmt, setShowAmt] = useState(false);
  const [showNext, setShowNext] = useState(false);
  const [copied, setCopied] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const c = useMemo(() => ({ ...card, v }), [card, v]);
  const origin = shareOrigin();
  const qs = launchQuery(c, showAmt, showNext);
  const url = `${origin}/launch?${qs}`;
  const text = launchText(c, showAmt);
  const imgQs = launchQuery({ ...c, v: 0 }, showAmt, showNext);

  useEffect(() => { setLoaded(false); }, [imgQs]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Share" className="fixed inset-0 z-[70] flex items-end justify-center bg-[rgba(2,5,13,.72)] backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div className="si-actionbar-glass si-rise w-full max-w-md space-y-3 rounded-t-3xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <p className="si-tele flex-1">SHARE · {KIND_LABEL[card.k].toUpperCase()}</p>
          <button type="button" aria-label="Close" className="si-focus rounded-full p-1 text-[var(--si-dim)] hover:text-[var(--si-text)]" onClick={onClose}><X className="size-4" /></button>
        </div>
        <div className="relative aspect-[3/2] overflow-hidden rounded-2xl border border-[rgba(160,200,255,.25)] bg-[#02050D] shadow-[0_0_30px_rgba(76,141,255,.25)]">
          {!loaded && <div className="absolute inset-0 animate-pulse bg-[radial-gradient(circle_at_70%_30%,rgba(76,141,255,.25),transparent_60%)]" />}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/share/image/launch?${imgQs}`} alt={`${KIND_LABEL[card.k]} share card`} className="size-full object-cover" onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} />
        </div>
        <div className="rounded-xl border border-[rgba(160,200,255,.2)] bg-[rgba(4,10,24,.5)] p-3">
          <p className="text-sm leading-snug text-[var(--si-text)]">{text}</p>
          <button type="button" className="si-focus mt-2 inline-flex items-center gap-1 text-[11px] text-[var(--si-accent)]" onClick={() => { sfx("tap"); setV((x) => (x + 1) % copyCount(card.k)); }}>
            <RefreshCw className="size-3" aria-hidden /> Try another line
          </button>
        </div>
        {card.usd != null && (
          <label className="flex items-center gap-2 text-[11px] text-[var(--si-dim)]">
            <input type="checkbox" checked={showAmt} onChange={(e) => setShowAmt(e.target.checked)} /> Show the dollar amount (off by default)
          </label>
        )}
        {card.k === "plan" && card.nx && (
          <label className="flex items-center gap-2 text-[11px] text-[var(--si-dim)]">
            <input type="checkbox" checked={showNext} onChange={(e) => setShowNext(e.target.checked)} /> Show the next run date (off by default)
          </label>
        )}
        <div className="grid grid-cols-3 gap-2">
          <Btn variant="cyan" onClick={() => { sfx("tap"); void share(text, url); }}>Cast</Btn>
          <Btn variant="outline" onClick={() => { sfx("tap"); window.open(xIntent(text, url), "_blank", "noopener,noreferrer"); }}>Post on X</Btn>
          <Btn variant="outline" onClick={() => {
              const done = () => { setCopied(true); sfx("success"); setTimeout(() => setCopied(false), 1600); };
              // Clipboard can be blocked (iframes, permissions) — say so instead of failing silently.
              const fail = () => toast.error("Couldn't copy here — press and hold the text above to copy it.");
              if (!navigator.clipboard?.writeText) return fail();
              navigator.clipboard.writeText(`${text} ${url}`).then(done, fail);
            }}>
            {copied ? <><Check className="size-3.5" aria-hidden /> Copied</> : <><Copy className="size-3.5" aria-hidden /> Copy</>}
          </Btn>
        </div>
        <p className="text-center text-[10px] text-[var(--si-dim)]">Cards never show full addresses. You review the post before it goes out.</p>
      </div>
    </div>,
    document.body,
  );
}
