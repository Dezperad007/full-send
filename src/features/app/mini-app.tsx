"use client";

import { LegalLinks } from "@/features/legal/legal-page";
import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { createPortal } from "react-dom";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { cn } from "@/lib/cn";
import { contactSelectionAtom, addressBookAtom, demoModeAtom, environmentAtom, guideSeenAtom, onboardingOpenAtom, privyAuthAtom, privyBootAtom, screenAtom, selectionAtom, solanaReadyAtom, tabAtom } from "@/features/app/state/atoms";
import { useWalletAssets, type WalletAssets } from "@/features/app/hooks/use-wallet-assets";
import { Header } from "@/features/app/components/header";
import { AssetList, PortfolioSummary, ScanErrors } from "@/features/app/components/portfolio";
import { CommandBar, InsightsCard } from "@/features/app/components/grok";
import { useAccountSwitchWatcher } from "@/features/app/hooks/use-account-switch";
import { Btn, PlanetEye, Segmented, Wordmark } from "@/features/app/components/ui";
import { BootSequence } from "@/features/app/components/hud";
import { fmtUsd } from "@/features/app/lib/format";
import { contactsToDraft } from "@/features/app/lib/contacts-smart";
import { hostLabel } from "@/features/app/lib/environment";
import { ALL_CHAINS } from "@/features/app/lib/chains";
import { usePayLink, useCastTip } from "@/features/app/components/request-links";
import { useAppStatus } from "@/features/app/hooks/use-app-status";
import { DueBanner, useAttentionCount } from "@/features/app/components/due-banner";
import { SyncManager } from "@/features/app/components/sync-manager";

const AddAppPrompt = dynamic(() => import("@/features/app/components/add-app-prompt").then((m) => m.AddAppPrompt), { ssr: false });
const ConnectModal = dynamic(() => import("@/features/app/components/connect-modal").then((m) => m.ConnectModal), { ssr: false });
const AccountSheet = dynamic(() => import("@/features/app/components/onboarding").then((m) => m.AccountSheet), { ssr: false });
const Onboarding = dynamic(() => import("@/features/app/components/onboarding").then((m) => m.Onboarding), { ssr: false });
const SendFlow = dynamic(() => import("@/features/app/components/send-flow").then((m) => m.SendFlow), { ssr: false });
const SwapFlow = dynamic(() => import("@/features/app/components/swap-flow").then((m) => m.SwapFlow), { ssr: false });
const InstallPrompt = dynamic(() => import("@/features/app/components/install-prompt").then((m) => m.InstallPrompt), { ssr: false });
const DeepLinks = dynamic(() => import("@/features/app/components/install-prompt").then((m) => m.DeepLinks), { ssr: false });
const ContactsPanel = dynamic(() => import("@/features/app/components/history-contacts").then((m) => m.ContactsPanel), { ssr: false });
const SchedulesPanel = dynamic(() => import("@/features/app/components/schedules").then((m) => m.SchedulesPanel), { ssr: false });
const PrivySolanaSigner = dynamic(() => import("@/features/app/components/solana-wallet").then((m) => m.PrivySolanaSigner), { ssr: false });
const FarcasterSolanaSigner = dynamic(() => import("@/features/app/components/solana-wallet").then((m) => m.FarcasterSolanaSigner), { ssr: false });
const SolanaPanel = dynamic(() => import("@/features/app/components/solana-panel").then((m) => m.SolanaPanel), { ssr: false });
const RequestComposer = dynamic(() => import("@/features/app/components/request-links").then((m) => m.RequestComposer), { ssr: false });
const HistoryPanel = dynamic(() => import("@/features/app/components/history-contacts").then((m) => m.HistoryPanel), { ssr: false });
const TradePage = dynamic(() => import("@/features/app/components/trade-page").then((m) => m.TradePage), { ssr: false });
const DcaScreen = dynamic(() => import("@/features/app/components/dca-panel").then((m) => m.DcaScreen), { ssr: false });
const EarnPanel = dynamic(() => import("@/features/app/components/earn-panel").then((m) => m.EarnPanel), { ssr: false });
const AnimatedBg = dynamic(() => import("@/features/app/components/animated-bg").then((m) => m.AnimatedBg), { ssr: false });

export function MiniApp() {
  const env = useAtomValue(environmentAtom);
  const w = useWalletAssets();
  const screen = useAtomValue(screenAtom);
  const [connectOpen, setConnectOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [onboardingOpen, setOnboarding] = useAtom(onboardingOpenAtom);
  const [connectUsed, setConnectUsed] = useState(false);
  const [accountUsed, setAccountUsed] = useState(false);
  useEffect(() => { if (connectOpen) setConnectUsed(true); }, [connectOpen]);
  useEffect(() => { if (accountOpen) setAccountUsed(true); }, [accountOpen]);
  const privy = useAtomValue(privyAuthAtom);
  // Privy configured → friendly onboarding (email/Google/Apple/wallet). Else the plain connect modal.
  const boot = useAtomValue(privyBootAtom);
  const connect = () => (privy || boot !== "off" ? setOnboarding(true) : setConnectOpen(true));
  // Desktop multi-column layout only outside a mini app frame
  const wide = !env.isMiniApp;
  const ws = useSpendable(w);
  // Start the canvas backdrop after the first paint + idle, so it never competes with content/data on cold load.
  const [bgReady, setBgReady] = useState(false);
  useEffect(() => {
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const id = ric ? ric(() => setBgReady(true), { timeout: 1500 }) : window.setTimeout(() => setBgReady(true), 600);
    return () => { if (!ric) clearTimeout(id); };
  }, []);
  useAccountSwitchWatcher();
  usePayLink(w.isDemo ? undefined : w.account ?? undefined, w.assets, !w.isLoading);
  useCastTip(w.isDemo ? undefined : w.account ?? undefined, w.assets, !w.isLoading);

  return (
    <div className="relative min-h-dvh bg-[rgba(4,10,24,.7)] text-white">
      {bgReady && <AnimatedBg />}
      <BootSequence />
      <div className="relative z-10">
        <Header onConnect={connect} onAccount={() => setAccountOpen(true)} wide={wide} />
        <main id="main" className={cn("mx-auto w-full px-3 pb-28 pt-3", wide ? "max-w-[424px] lg:max-w-6xl lg:px-6" : "max-w-[424px]")}>
          <h1 className="sr-only">Full Send: batch send and swap across 16 chains</h1>
          {!w.isDemo && !w.isWatch && <SyncManager account={w.account} />}
          {!w.account && !w.isWatch ? (
            <Landing onConnect={connect} signIn={Boolean(privy)} />
          ) : screen.name === "send" ? (
            <Focus wide={wide} k="send"><SendFlow key="send" w={ws} prefill={screen.prefill} recipients={screen.recipients} note={screen.note} schedule={screen.schedule} fromSchedule={screen.fromSchedule} /></Focus>
          ) : screen.name === "swap" ? (
            <Focus wide={wide} k="swap"><SwapFlow key="swap" w={ws} prefill={screen.prefill} note={screen.note} /></Focus>
          ) : screen.name === "trade" ? (
            <Focus wide={wide} k="trade"><TradePage w={ws} /></Focus>
          ) : screen.name === "dca" ? (
            <Focus wide={wide} k="dca"><DcaScreen w={ws} /></Focus>
          ) : (
            <Home w={w} wide={wide} />
          )}
        </main>
      </div>
      {/* Sheets mount on first use only — keeps their JS off the critical path (mobile TBT). */}
      {(connectOpen || connectUsed) && <ConnectModal open={connectOpen} onClose={() => setConnectOpen(false)} />}
      {!env.isMiniApp && (privy || onboardingOpen || boot !== "off") && <Onboarding onFallbackConnect={() => setConnectOpen(true)} />}
      {(accountOpen || accountUsed) && <AccountSheet open={accountOpen} onClose={() => setAccountOpen(false)} onSwitch={connect} />}
    </div>
  );
}

/** Flows only ever see coins the connected wallet can actually sign for. */
function useSpendable(w: WalletAssets): WalletAssets {
  return useMemo(() => ({ ...w, assets: w.assets.filter((a) => !a.viewOnly) }), [w]);
}

function Focus({ children, wide, k }: { children: React.ReactNode; wide: boolean; k: string }) {
  return <div key={k} className={cn("si-view mx-auto min-w-0", wide && "lg:max-w-2xl")}>{children}</div>;
}

function Home({ w, wide }: { w: WalletAssets; wide: boolean }) {
  const ws = useSpendable(w);
  const [tab, setTab] = useAtom(tabAtom);
  const due = useAttentionCount(w.account).total;
  const solanaReady = useAtomValue(solanaReadyAtom);
  const env = useAtomValue(environmentAtom);
  return (
    <div className={cn("si-view grid grid-cols-[minmax(0,1fr)] gap-4", wide && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start")}>
      {solanaReady ? <PrivySolanaSigner /> : env.isMiniApp && !w.isDemo ? <FarcasterSolanaSigner /> : null}
      <DeepLinks />
      <div className="min-w-0 space-y-4">
        {!w.isDemo && <DueBanner account={w.account} />}
        <FirstRunGuide w={w} />
        {!env.isMiniApp && <InstallPrompt />}
        <PortfolioSummary w={w} />
        <ScanErrors w={w} />
        <div className={cn(wide && "hidden lg:block")}>
          <InsightsCard w={w} />
        </div>
      </div>
      <div className="min-w-0 space-y-4">
        {!w.isWatch && <CommandBar w={ws} />}
        {!w.isWatch && <TradeEntry />}
        {!w.isWatch && <DcaEntry />}
        <div className={cn(wide && "lg:hidden")}>
          <Segmented label="Section" value={tab} onChange={setTab} options={[{ value: "portfolio", label: "Assets" }, { value: "scheduled", label: due ? `Plans · ${due}` : "Plans" }, { value: "history", label: "History" }, { value: "contacts", label: "Contacts" }]} />
        </div>
        <div className={cn(tab !== "portfolio" ? "hidden" : "si-view", wide && "lg:block")}>
          <AssetList w={w} />
          {!w.isWatch && !w.isDemo && <div className="mt-4"><EarnPanel /></div>}
        </div>
        <div data-plans-anchor className={cn("scroll-mt-16", tab !== "scheduled" ? "hidden" : "si-view", wide && "lg:hidden")}><SchedulesPanel assets={ws.assets} account={w.account ?? undefined} /></div>
        <div className={cn(tab !== "scheduled" && "hidden", wide && "lg:hidden")}>{w.account && <RequestComposer account={w.account} assets={ws.assets} isDemo={w.isDemo} />}<SolanaPanel /></div>
        <div className={cn(tab !== "history" ? "hidden" : "si-view", wide && "lg:hidden")}><HistoryPanel assets={ws.assets} /></div>
        <div className={cn(tab !== "contacts" ? "hidden" : "si-view", wide && "lg:hidden")}><ContactsPanel assets={ws.assets} /></div>
        <div className={cn(wide ? "lg:hidden" : "")}><InsightsCard w={w} /></div>
      </div>
      {wide && (
        <div className="hidden min-w-0 space-y-3 lg:block">
          <div data-plans-anchor className="scroll-mt-16"><SchedulesPanel assets={ws.assets} account={w.account ?? undefined} /></div>
          {w.account && <RequestComposer account={w.account} assets={ws.assets} isDemo={w.isDemo} />}
          <SolanaPanel />
          <HistoryPanel assets={ws.assets} />
          <ContactsPanel assets={ws.assets} />
        </div>
      )}
      <LegalLinks className={cn("mt-8 pt-4 text-center", wide && "lg:col-span-3")} />
      <ActionBar contactsVisible={tab === "contacts" || wide} />
      <AddAppPrompt />
    </div>
  );
}

function FirstRunGuide({ w }: { w: WalletAssets }) {
  const [seen, setSeen] = useAtom(guideSeenAtom);
  const ai = useAppStatus().data?.ai;
  if (seen || w.isWatch) return null;
  const steps = [
    ["See everything", "All your coins across many chains, in one place."],
    ["Pick coins or trade", "Tap coins in “Your coins” and press Send or Swap — or open Trade to browse crypto, stocks, DeFi, memes and more."],
    ["Or just say it", ai ? "Type something like “send $5 of USDC to @alice” in the Grok bar." : "Type something like “send $5 of USDC to @alice” in the command bar."],
    ["You stay in control", "Every send, swap, plan or request shows a review screen first. Nothing moves until you approve it in your wallet."],
  ];
  return (
    <section className="si-panel si-settle p-4" aria-label="How Full Send works">
      <div className="mb-3 flex items-center justify-between">
        <p className="si-label text-[var(--si-accent)]">How it works</p>
        <button className="si-tele min-h-10 px-2 text-[var(--si-muted)] hover:text-[var(--si-text)]" onClick={() => setSeen(true)}>Got it</button>
      </div>
      <ol className="space-y-2.5">
        {steps.map(([t, b], i) => (
          <li key={t} className="flex gap-3 text-xs leading-relaxed">
            <span className="si-num si-display flex size-5 shrink-0 items-center justify-center rounded-full border-[length:var(--si-hair)] border-solid border-[var(--si-line-strong)] text-[10px] text-[var(--si-accent)]">{i + 1}</span>
            <span><b className="text-[var(--si-text)]">{t}.</b> <span className="text-[var(--si-muted)]">{b}</span></span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function TradeEntry() {
  const setScreen = useSetAtom(screenAtom);
  return (
    <button onClick={() => setScreen({ name: "trade" })} className="si-panel si-lift si-focus flex w-full items-center gap-3 p-3 text-left">
      <PlanetEye className="si-planet-icon size-8 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="si-display si-metal block text-xs font-bold tracking-[0.2em]">TRADE</span>
        <span className="block text-[11px] text-[var(--si-muted)]">Crypto, stocks, and more</span>
      </span>
      <span className="text-[var(--si-accent)]" aria-hidden>→</span>
    </button>
  );
}

function DcaEntry() {
  const setScreen = useSetAtom(screenAtom);
  return (
    <button onClick={() => setScreen({ name: "dca" })} className="si-panel si-lift si-focus flex w-full items-center gap-3 p-3 text-left">
      <PlanetEye className="si-planet-icon size-8 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="si-display si-metal block text-xs font-bold tracking-[0.2em]">AUTO DCA</span>
        <span className="block text-[11px] text-[var(--si-muted)]">Recurring buys on a schedule</span>
      </span>
      <span className="text-[var(--si-accent)]" aria-hidden>→</span>
    </button>
  );
}

/**
 * Selection action bar. Portaled to <body> because the Home view animates with a
 * transform, which turns `position: fixed` into "fixed to the list" in some webviews
 * (Farcaster / Coinbase), leaving the bar cut off at the end of hundreds of coins.
 */
function ActionBar({ contactsVisible }: { contactsVisible: boolean }) {
  const [sel, setSel] = useAtom(selectionAtom);
  const [csel, setCsel] = useAtom(contactSelectionAtom);
  const book = useAtomValue(addressBookAtom);
  const setScreen = useSetAtom(screenAtom);
  const w = useWalletAssets();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const ids = Object.keys(sel);
  // Contacts ticked on the Contacts tab take the bar over (they need to go to the composer; picked coins come along).
  const picked = useMemo(() => contactsToDraft(book, csel, w.assets), [book, csel, w.assets]);
  const useDefaults = ids.length === 0 && !!picked.lines;
  const showContacts = contactsVisible && picked.recipients.length > 0;
  const open = showContacts || ids.length > 0;
  useEffect(() => {
    document.body.classList.toggle("si-has-actionbar", open);
    return () => document.body.classList.remove("si-has-actionbar");
  }, [open]);
  if (!open || !mounted) return null;
  const usd = w.assets.filter((a) => a.id in sel).reduce((s, a) => s + a.valueUsd, 0);
  const n = picked.recipients.length;
  return createPortal(
    <div role="region" aria-label={showContacts ? "Selected contacts" : "Selected coins"} className="si-actionbar si-sheet fixed inset-x-0 bottom-0 z-[60] px-3 pt-2">
      <div className="si-actionbar-glass mx-auto flex max-w-[424px] items-center gap-2 rounded-2xl px-3 py-2.5 lg:max-w-2xl">
        {showContacts ? (
          <>
            <span className="min-w-0 flex-1">
              <span className="si-tele block truncate" aria-live="polite">{n} contact{n === 1 ? "" : "s"} selected{picked.capped ? " (max 50)" : ""}{ids.length ? ` · ${ids.length} coin${ids.length === 1 ? "" : "s"} ready` : ""}</span>
              <button className="text-[10px] uppercase tracking-wider text-[var(--si-dim)] underline-offset-2 hover:text-[var(--si-text)] hover:underline" onClick={() => setCsel([])}>Clear selection</button>
            </span>
            <Btn onClick={() => { setScreen(useDefaults && picked.lines ? { name: "send", prefill: picked.lines, note: `Quick send to ${n} contact${n === 1 ? "" : "s"} using their saved coin and amount. Review before you sign.` } : { name: "send", recipients: picked.recipients }); setCsel([]); }}>Send to {n}{useDefaults ? " · defaults" : ""}</Btn>
          </>
        ) : (
          <>
            <span className="min-w-0 flex-1">
              <span className="si-tele block truncate" aria-live="polite">{ids.length} coin{ids.length === 1 ? "" : "s"} selected · {fmtUsd(usd)}</span>
              <button className="text-[10px] uppercase tracking-wider text-[var(--si-dim)] underline-offset-2 hover:text-[var(--si-text)] hover:underline" onClick={() => setSel({})}>Clear selection</button>
            </span>
            <Btn onClick={() => setScreen({ name: "send" })}>Send</Btn>
            <Btn onClick={() => setScreen({ name: "swap" })}>Swap</Btn>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Landing({ onConnect, signIn }: { onConnect: () => void; signIn: boolean }) {
  const env = useAtomValue(environmentAtom);
  const setDemo = useSetAtom(demoModeAtom);
  return (
    <section className="si-settle mx-auto flex max-w-xl flex-col items-center py-14 text-center lg:py-24">
      <div className="relative mb-2 flex h-40 w-full items-center justify-center lg:h-52" aria-hidden>
        <div className="si-orbit si-spin size-36 lg:size-48" style={{ transform: "rotateX(70deg)" }} />
        <div className="si-orbit si-spin size-52 opacity-60 lg:size-72" style={{ animationDuration: "40s", animationDirection: "reverse" }} />
        <PlanetEye className="block size-16 lg:size-20" />
      </div>
      <p className="si-label mb-3 text-[var(--si-accent)]">Multichain launch control</p>
      <Wordmark as="h1" className="text-[2.6rem] sm:text-6xl lg:text-8xl" />
      <p className="si-display mt-4 text-[11px] tracking-[0.32em] text-[var(--si-accent)] lg:text-sm">One tap. Every chain. Full Send.</p>
      <ul className="mt-8 grid w-full gap-2 text-left text-xs text-[var(--si-text)] sm:grid-cols-3">
        <li className="si-panel si-lift p-4 leading-relaxed"><b className="si-display text-[11px] text-[var(--si-accent)]">{ALL_CHAINS.length} chains</b><br />One portfolio, every EVM L1 & L2.</li>
        <li className="si-panel si-lift p-4 leading-relaxed"><b className="si-display text-[11px] text-[var(--si-accent)]">1 review</b><br />As few signatures as your wallet allows: 1 per chain on smart wallets (EIP-5792 / ERC-4337).</li>
        <li className="si-panel si-lift p-4 leading-relaxed"><b className="si-display text-[11px] text-[var(--si-violet)]">Type a command</b><br />Say it, review it, sign it.</li>
      </ul>
      <div className="mt-8 flex w-full flex-col gap-3 sm:flex-row">
        <Btn size="lg" className="w-full sm:flex-1" onClick={onConnect}>{env.isMiniApp ? "Connecting wallet…" : signIn ? "Sign in / create wallet" : "Connect wallet"}</Btn>
        <Btn size="lg" variant="outline" className="w-full sm:flex-1" onClick={() => setDemo(true)}>Try demo</Btn>
      </div>
      <p className="mt-4 text-[10px] uppercase tracking-wider text-[var(--si-dim)]">Running in: {hostLabel(env.kind)} · demo never signs</p>
      <LegalLinks className="mt-8 pt-2" />
    </section>
  );
}
