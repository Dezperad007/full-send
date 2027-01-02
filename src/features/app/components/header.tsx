"use client";

import { useConfirm } from "@/features/app/components/confirm-dialog";
import { Wordmark } from "@/features/app/components/ui";
import dynamic from "next/dynamic";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import Link from "next/link";
import { useActiveAddress } from "@/features/app/hooks/use-active-address";
import { cn } from "@/lib/cn";
import { Share2, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSoundSettings } from "@/features/app/audio/sound-layer";
import { sfx } from "@/features/app/audio/sound-engine";
import { demoModeAtom, environmentAtom, screenAtom, selectionAtom, tabAtom } from "@/features/app/state/atoms";
import { hostLabel } from "@/features/app/lib/environment";
import { shortAddr } from "@/features/app/lib/format";
import { useFarcasterUser } from "@/neynar-farcaster-sdk/src/mini/app/farcaster-app-atoms";

const ShareSheet = dynamic(() => import("@/features/app/components/share-sheet").then((m) => m.ShareSheet), { ssr: false }); // v3.63: only when opened

const WeeklyQuote = dynamic(() => import("@/features/app/components/weekly-quote").then((m) => m.WeeklyQuote), { ssr: false });

export function Header({ onConnect, onAccount, wide }: { onConnect: () => void; onAccount: () => void; wide: boolean }) {
  const env = useAtomValue(environmentAtom);
  const [demo, setDemo] = useAtom(demoModeAtom);
  const { address, isConnected, isSmart } = useActiveAddress();
  const fc = useFarcasterUser();

  return (
    <header className={cn("sticky top-0 z-30 border-b border-[var(--si-line)] bg-[rgba(3,6,15,.72)] backdrop-blur-xl", wide ? "px-6" : "px-3")}>
      <div className="flex h-14 items-center gap-1.5 min-[400px]:gap-3">
        <HomeLink>
          <Wordmark className="text-[15px] min-[400px]:text-lg" streak={false} />
        </HomeLink>
        <span
          className="si-holo shrink-0 whitespace-nowrap rounded-full border border-[var(--si-line-strong)] px-2 py-px text-[10px] font-semibold uppercase tracking-wider text-[var(--si-accent)]"
          title={env.fcUser?.username ? `Farcaster · @${env.fcUser.username}` : "Detected environment"}
        >
          {env.fcUser?.pfpUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- Farcaster avatar from the host context
            <img src={env.fcUser.pfpUrl} alt="" className="mr-1 inline size-3 rounded-full align-[-2px]" />
          )}
          {hostLabel(env.kind)}
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-1.5 min-[400px]:gap-2">
          <span className="contents max-[339px]:hidden"><PitchShareButton /></span>
          <MuteButton />
          {isConnected && address ? (
            <button
              onClick={onAccount}
              title={isSmart ? `Smart wallet ${address}` : address}
              aria-label="Wallet: receive and account"
              className="si-lift flex items-center gap-2 rounded-full border border-[var(--si-line)] bg-[rgba(10,20,42,.6)] px-2.5 py-1 text-[11px] text-[var(--si-text)] hover:border-[var(--si-line-strong)]"
            >
              {fc.data?.pfpUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- Farcaster pfp
                <img src={fc.data.pfpUrl} alt="" className="size-5 rounded-full" />
              ) : (
                <span className="size-2 rounded-full bg-[var(--si-accent)] shadow-[0_0_8px_var(--si-accent)]" aria-hidden />
              )}
              <span className="si-num">{fc.data?.username ? `@${fc.data.username}` : shortAddr(address)}</span>
              {isSmart && <span className="text-[10px] font-bold text-[var(--si-cyan)]">4337</span>}
            </button>
          ) : demo ? (
            <button
              onClick={() => setDemo(false)}
              className="si-display min-h-10 whitespace-nowrap rounded-full border border-[var(--si-amber)]/50 px-2.5 py-2 text-[10px] min-[400px]:px-3 font-bold text-[var(--si-amber)]"
            >
              Demo · exit
            </button>
          ) : (
            <button
              onClick={onConnect}
              className="si-btn-chrome si-display min-h-10 rounded-full px-3.5 py-2 text-[10px] font-bold"
            >
              Connect
            </button>
          )}
        </div>
      </div>
      <WeeklyQuote />
    </header>
  );
}

/**
 * Logo = home. A real link (works from /launch, /r/… and with JS off); in the app it switches back to the
 * home screen without a reload. Leaving a send/swap mid-way asks first — nothing is signed by leaving,
 * and anything already confirmed in the wallet keeps going.
 */
function HomeLink({ children }: { children: React.ReactNode }) {
  const [screen, setScreen] = useAtom(screenAtom);
  const setSel = useSetAtom(selectionAtom);
  const setTab = useSetAtom(tabAtom);
  const ask = useConfirm();
  return (
    <Link
      href="/"
      className="flex items-baseline gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--si-accent)]"
      onClick={async (e) => {
        if (window.location.pathname !== "/" || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // normal navigation
        e.preventDefault();
        if ((screen.name === "send" || screen.name === "swap") && !(await ask({ title: "Leave this and go home?", body: "Nothing gets signed by leaving.", confirm: "Go home", cancel: "Stay" }))) return;
        setScreen({ name: "home" });
        setSel({});
        setTab("portfolio");
        window.scrollTo({ top: 0, behavior: "smooth" });
      }}
    >
      {children}
    </Link>
  );
}

/** HUD sound control: tap the speaker to open a small panel (on/off, volume, ambient). Persisted. */
function MuteButton() {
  const [s, set] = useSoundSettings();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const muted = !s.on || s.volume === 0;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        data-sfx="tapSoft"
        onClick={() => setOpen((o) => !o)}
        aria-label="Sound settings"
        aria-expanded={open}
        className="inline-flex size-10 items-center justify-center rounded-md border border-[var(--si-line)] bg-[rgba(10,20,42,.4)] text-[var(--si-text)] transition-colors hover:border-[var(--si-line-strong)] hover:text-white"
      >
        {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
      </button>
      {open && (
        <div data-sfx="off" className="si-panel si-sound-pop absolute right-0 top-11 z-50 space-y-3 p-3">
          <label className="flex items-center justify-between gap-2">
            <span className="si-tele">Sounds</span>
            <button type="button" role="switch" aria-checked={s.on} data-sfx={s.on ? "toggleOff" : "toggleOn"} onClick={() => set({ on: !s.on })} className={cn("si-tele rounded-full border px-2.5 py-1", s.on ? "border-[var(--si-accent)] text-[var(--si-accent)]" : "border-[var(--si-line)]")}>{s.on ? "On" : "Off"}</button>
          </label>
          <label className="block space-y-1.5">
            <span className="si-tele flex justify-between"><span>Volume</span><span>{Math.round(s.volume * 100)}%</span></span>
            <input type="range" min={0} max={1} step={0.05} value={s.volume} aria-label="Sound volume" onChange={(e) => set({ volume: Number(e.target.value), on: Number(e.target.value) > 0 ? true : s.on })} onPointerUp={() => sfx("tap")} className="w-full accent-[var(--si-accent)]" />
          </label>
          <label className="flex items-center justify-between gap-2">
            <span className="si-tele">Ambient hum</span>
            <button type="button" role="switch" aria-checked={s.ambient} data-sfx={s.ambient ? "toggleOff" : "toggleOn"} onClick={() => set({ ambient: !s.ambient })} className={cn("si-tele rounded-full border px-2.5 py-1", s.ambient ? "border-[var(--si-accent)] text-[var(--si-accent)]" : "border-[var(--si-line)]")}>{s.ambient ? "On" : "Off"}</button>
          </label>
        </div>
      )}
    </div>
  );
}


/** Compact, always-on share control. Opens the v3.49 sheet on the app-pitch preset. */
function PitchShareButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => { sfx("tap"); setOpen(true); }}
        aria-label="Share Full Send"
        title="Share Full Send"
        className="inline-flex size-10 items-center justify-center rounded-md border border-[var(--si-line)] bg-[rgba(10,20,42,.4)] text-[var(--si-accent)] transition-colors hover:border-[var(--si-line-strong)] hover:text-white"
      >
        <Share2 className="size-4" aria-hidden />
      </button>
      {open && <ShareSheet target={{ kind: "pitch" }} onClose={() => setOpen(false)} />}
    </>
  );
}
