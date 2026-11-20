"use client";

import { useEffect, useMemo, useState } from "react";
import { canNativeShare, shareOrigin, withReferral } from "@/features/app/lib/share-url";
import { createPortal } from "react-dom";
import { Check, Copy, Link2, RefreshCw, Share2, X } from "lucide-react";
import { useAccount } from "wagmi";
import { useAtomValue } from "jotai";
import { Btn } from "@/features/app/components/ui";
import { useShareResult } from "@/features/app/hooks/use-share-result";
import { useMyReferralCode } from "@/features/app/hooks/use-my-referral";
import { launchQuery, launchText, xIntent, type LaunchCard } from "@/features/app/lib/launch";
import { copyCount, INVITE_LINES, PITCH_LINES } from "@/features/app/lib/share-copy";
import { environmentAtom } from "@/features/app/state/atoms";
import { sfx } from "@/features/app/audio/sound-engine";
import { toast } from "sonner";

const KIND_LABEL: Record<LaunchCard["k"], string> = { send: "Batch send", swap: "Swap", trade: "Trade", bridge: "Cross-chain", plan: "Scheduled plan", milestone: "Milestone", earn: "Earn" };

export type ShareSheetTarget =
  | { kind: "launch"; card: LaunchCard }
  | { kind: "invite" }
  | { kind: "earn"; asset: string }
  | { kind: "link"; title: string; text: string; url: string; image?: string }
  | { kind: "pitch" };

function earnCard(asset: string): LaunchCard {
  return { k: "earn", count: 1, chains: ["base"], target: asset, usd: null };
}

/** One share sheet for sends, swaps, plans, Earn, invites, receipts and payment links. Ref is attached automatically. */
export function ShareSheet({ card, target, onClose }: { card?: LaunchCard; target?: ShareSheetTarget; onClose: () => void }) {
  const t: ShareSheetTarget = target ?? { kind: "launch", card: card! };
  const launch: LaunchCard | null = t.kind === "launch" ? t.card : t.kind === "earn" ? earnCard(t.asset) : null;
  const { address } = useAccount();
  const code = useMyReferralCode(address);
  const env = useAtomValue(environmentAtom);
  const share = useShareResult();
  const variants = launch ? copyCount(launch.k) : t.kind === "invite" ? INVITE_LINES.length : t.kind === "pitch" ? PITCH_LINES.length : 1;
  const [v, setV] = useState(() => Math.floor(Math.random() * Math.max(1, variants)));
  const [showAmt, setShowAmt] = useState(false);
  const [showNext, setShowNext] = useState(false);
  const [copied, setCopied] = useState<"link" | "text" | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [native, setNative] = useState(false);
  const c = useMemo(() => (launch ? { ...launch, v } : null), [launch, v]);
  const origin = shareOrigin();

  let rawUrl: string;
  let text: string;
  let img: string | null;
  let label: string;
  if (t.kind === "invite") {
    rawUrl = `${origin}/?ref=${code ?? ""}`.replace(/\?ref=$/, "");
    text = INVITE_LINES[Math.abs(v) % INVITE_LINES.length]!;
    img = "/api/share/image/invite";
    label = "Invite";
  } else if (t.kind === "pitch") {
    rawUrl = code ? `${origin}/?ref=${code}` : origin;
    text = PITCH_LINES[Math.abs(v) % PITCH_LINES.length]!;
    img = code ? "/api/share/image/invite" : "/api/share/image/og";
    label = "Full Send";
  } else if (t.kind === "link") {
    rawUrl = t.url;
    text = t.text;
    img = t.image ?? null;
    label = t.title;
  } else {
    const qs = launchQuery(c!, showAmt, showNext);
    rawUrl = `${origin}/launch?${qs}`;
    text = launchText(c!, showAmt);
    img = `/api/share/image/launch?${launchQuery({ ...c!, v: 0 }, showAmt, showNext)}`;
    label = KIND_LABEL[launch!.k];
  }
  // Invite already embeds the code when we have one; withReferral still fills it in for every other link.
  const url = (t.kind === "invite" || t.kind === "pitch") && code ? `${origin}/?ref=${code}` : withReferral(rawUrl, code);

  useEffect(() => { setNative(canNativeShare()); }, []);
  useEffect(() => { setLoaded(false); }, [img]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  function copy(what: "link" | "text", value: string) {
    const done = () => { setCopied(what); sfx("success"); setTimeout(() => setCopied(null), 1600); };
    const fail = () => toast.error("Couldn't copy here — press and hold the text above to copy it.");
    if (!navigator.clipboard?.writeText) return fail();
    navigator.clipboard.writeText(value).then(done, fail);
  }

  async function nativeShare() {
    try {
      await navigator.share({ title: "Full Send", text, url });
      sfx("success");
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return;
      toast.error("Share cancelled or unavailable on this device.");
    }
  }

  if (typeof document === "undefined") return null;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Share" className="fixed inset-0 z-[70] flex items-end justify-center bg-[rgba(2,5,13,.72)] backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div className="si-actionbar-glass si-rise w-full max-w-md space-y-3 rounded-t-3xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <p className="si-tele flex-1">SHARE · {label.toUpperCase()}</p>
          <button type="button" aria-label="Close" className="si-focus rounded-full p-1 text-[var(--si-dim)] hover:text-[var(--si-text)]" onClick={onClose}><X className="size-4" /></button>
        </div>
        {img && (
          <div className="relative aspect-[3/2] overflow-hidden rounded-2xl border border-[rgba(160,200,255,.25)] bg-[#02050D] shadow-[0_0_30px_rgba(76,141,255,.25)]">
            {!loaded && <div className="absolute inset-0 animate-pulse bg-[radial-gradient(circle_at_70%_30%,rgba(76,141,255,.25),transparent_60%)]" />}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img} alt={`${label} share card`} className="size-full object-cover" onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} />
          </div>
        )}
        <div className="rounded-xl border border-[rgba(160,200,255,.2)] bg-[rgba(4,10,24,.5)] p-3">
          <p className="text-sm leading-snug text-[var(--si-text)]">{text}</p>
          {variants > 1 && (
            <button type="button" className="si-focus mt-2 inline-flex items-center gap-1 text-[11px] text-[var(--si-accent)]" onClick={() => { sfx("tap"); setV((x) => (x + 1) % variants); }}>
              <RefreshCw className="size-3" aria-hidden /> Try another line
            </button>
          )}
        </div>
        {launch && launch.usd != null && (
          <label className="flex items-center gap-2 text-[11px] text-[var(--si-dim)]">
            <input type="checkbox" checked={showAmt} onChange={(e) => setShowAmt(e.target.checked)} /> Show the dollar amount (off by default)
          </label>
        )}
        {launch && launch.k === "plan" && launch.nx && (
          <label className="flex items-center gap-2 text-[11px] text-[var(--si-dim)]">
            <input type="checkbox" checked={showNext} onChange={(e) => setShowNext(e.target.checked)} /> Show the next run date (off by default)
          </label>
        )}
        <div className={`grid gap-2 ${native ? "grid-cols-2" : "grid-cols-1"}`}>
          <Btn variant="cyan" onClick={() => { sfx("tap"); window.open(xIntent(text, url), "_blank", "noopener,noreferrer"); }}>Post on X</Btn>
          {native && <Btn variant="outline" onClick={() => { sfx("tap"); void nativeShare(); }}><Share2 className="size-3.5" aria-hidden /> Share</Btn>}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Btn variant="outline" onClick={() => { sfx("tap"); copy("link", url); }}>
            {copied === "link" ? <><Check className="size-3.5" aria-hidden /> Copied</> : <><Link2 className="size-3.5" aria-hidden /> Copy link</>}
          </Btn>
          <Btn variant="outline" onClick={() => { sfx("tap"); copy("text", t.kind === "pitch" ? `${text} ${url}` : text); }}>
            {copied === "text" ? <><Check className="size-3.5" aria-hidden /> Copied</> : <><Copy className="size-3.5" aria-hidden /> Copy post text</>}
          </Btn>
        </div>
        {env.canCast && (
          <Btn variant="ghost" className="w-full" onClick={() => { sfx("tap"); void share(text, url); }}>Cast</Btn>
        )}
        <p className="text-center text-[10px] text-[var(--si-dim)]">Cards never show full addresses. You review the post before it goes out.</p>
      </div>
    </div>,
    document.body,
  );
}
