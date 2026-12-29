"use client";

import { hostLabel } from "@/features/app/lib/environment";
import Link from "next/link";
import { LegalLinks } from "@/features/legal/legal-page";
import { revokeSessions } from "@/features/app/lib/schedule-api";
import { usePrivyMethods } from "@/features/app/privy/use-privy-methods";
import { Network, ShieldCheck, Sparkles, X, Zap } from "lucide-react";

import { useEffect, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useAccount, useDisconnect } from "wagmi";
import { Btn, Notice, Spinner, Wordmark } from "@/features/app/components/ui";
import { AlertPrefsPanel } from "@/features/app/components/alert-prefs";
import { FundWalletButton } from "@/features/app/components/fund-wallet";
import { ReceiveCard } from "@/features/app/components/receive-card";
import { useActiveAddress } from "@/features/app/hooks/use-active-address";
import {
  demoModeAtom,
  environmentAtom,
  environmentReadyAtom,
  onboardedAtom,
  onboardingOpenAtom,
  onboardingStepAtom,
  privyBootAtom,
  privyAuthAtom,
} from "@/features/app/state/atoms";
import { shortAddr } from "@/features/app/lib/format";
import { ALL_CHAINS } from "@/features/app/lib/chains";



function Dialog({ open, suspended = false, onClose, label, children }: { open: boolean; suspended?: boolean; onClose: () => void; label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const quiet = useRef(false);
  // `suspended` steps out of the top layer (without "closing" the flow) so Privy's own modal is on top and clickable.
  const show = open && !suspended;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (show && !d.open) d.showModal();
    if (!show && d.open) { quiet.current = suspended; d.close(); }
  }, [show, suspended]);
  return (
    <dialog
      ref={ref}
      onClose={() => { if (quiet.current) { quiet.current = false; return; } onClose(); }}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-label={label}
      className="m-auto w-[min(94vw,420px)] bg-transparent p-0 text-white backdrop:bg-[rgba(4,10,24,.7)]/85 backdrop:backdrop-blur-sm"
    >
      <div className="si-panel si-glow-box si-rise rounded-[var(--si-radius)] relative p-5">
        <button onClick={onClose} aria-label="Close" className="si-close absolute right-2 top-2 grid size-9 place-items-center rounded-full text-[var(--si-muted)] transition-colors hover:bg-white/5 hover:text-[var(--si-text)]"><X className="size-4" strokeWidth={1.75} /></button>
        {children}
      </div>
    </dialog>
  );
}

type Step = "welcome" | "choose" | "ready";

function Dots({ step }: { step: Step }) {
  const all: Step[] = ["welcome", "choose", "ready"];
  return (
    <div className="mb-5 mr-9 flex gap-1.5" role="img" aria-label={`Step ${all.indexOf(step) + 1} of 3`}>
      {all.map((s) => (
        <span key={s} className={`h-1 flex-1 rounded-full ${all.indexOf(s) <= all.indexOf(step) ? "bg-gradient-to-r from-[var(--si-cyan)] to-[var(--si-accent)] shadow-[0_0_8px_var(--si-accent)]" : "bg-[var(--si-line)]"}`} />
      ))}
    </div>
  );
}

/**
 * First-run onboarding: welcome → sign in (email / Google / Apple via Privy, or any
 * existing wallet) → wallet ready + how to fund (QR + copy).
 * Falls back to the plain connect modal when Privy isn't configured.
 */
export function Onboarding({ onFallbackConnect }: { onFallbackConnect: () => void }) {
  const [open, setOpen] = useAtom(onboardingOpenAtom);
  const [onboarded, setOnboarded] = useAtom(onboardedAtom);
  const env = useAtomValue(environmentAtom);
  const envReady = useAtomValue(environmentReadyAtom);
  const demo = useAtomValue(demoModeAtom);
  const setDemo = useSetAtom(demoModeAtom);
  const privy = useAtomValue(privyAuthAtom);
  const { address, isSmart } = useActiveAddress();
  const [step, setStep] = useAtom(onboardingStepAtom);
  const boot = useAtomValue(privyBootAtom);
  const [waiting, setWaiting] = useState(false);
  const [suspended, setSuspended] = useState(false);
  const autoShown = useRef(false);

  // First visit in a normal browser: show welcome once.
  useEffect(() => {
    if (autoShown.current || !envReady || boot === "pending" || env.isMiniApp || onboarded || demo || address) return;
    if (boot === "on" && (!privy?.ready || privy.authenticated)) return;
    autoShown.current = true;
    const t = setTimeout(() => setOpen(true), 600);
    return () => clearTimeout(t);
  }, [envReady, boot, env.isMiniApp, onboarded, demo, address, setOpen, privy?.ready, privy?.authenticated]);

  // Wallet appeared while onboarding → show "ready + fund".
  const showReady = open && Boolean(address) && step !== "welcome";
  const current: typeof step = showReady ? "ready" : step;

  const close = () => {
    setOpen(false);
    setWaiting(false);
    setOnboarded(true);
    setTimeout(() => setStep("welcome"), 300);
  };

  const methods = usePrivyMethods();
  type Method = "email" | "sms" | "google" | "twitter" | "apple" | "farcaster" | "passkey" | "wallet";
  const [err, setErr] = useState<string | null>(null);
  const inApp = typeof navigator !== "undefined" && /FBAN|FBAV|Instagram|Line\/|Twitter|Telegram|; wv\)|WebView|Warpcast|Farcaster|CoinbaseWallet/i.test(navigator.userAgent);
  const signIn = async (m: Method | Method[]) => {
    if (!privy) return;
    setErr(null);
    try {
      // Already signed in (restored session)? Sign out first so Privy actually opens its modal / Google chooser
      // instead of silently no-op'ing and leaving us on a fake "Creating your wallet…".
      if (privy.authenticated) await privy.logout();
    } catch { /* ignore */ }
    setWaiting(true);
    setSuspended(true);
    privy.login(Array.isArray(m) ? m : [m]);
  };
  // Never get stuck: if the wallet hasn't appeared 25 s after sign-in, show a retry instead of an endless spinner.
  useEffect(() => {
    if (!waiting || !privy?.authenticated || address) return;
    const t = window.setTimeout(() => { setWaiting(false); setErr("Your wallet is taking longer than usual. Try again, or sign out and back in."); }, 25000);
    return () => clearTimeout(t);
  }, [waiting, privy?.authenticated, address]);
  // Privy modal closed without signing in → clear the waiting state.
  useEffect(() => {
    if (!suspended && waiting && privy && !privy.authenticated) setWaiting(false);
  }, [suspended, waiting, privy]);

  // Come back once Privy's modal has opened and closed again (or after a timeout if it never appeared).
  useEffect(() => {
    if (!suspended) return;
    let seen = false;
    const started = Date.now();
    const t = window.setInterval(() => {
      const up = Boolean(document.getElementById("privy-modal-content"));
      if (up) seen = true;
      if ((seen && !up) || (!seen && Date.now() - started > 8000)) setSuspended(false);
    }, 300);
    return () => clearInterval(t);
  }, [suspended]);

  return (
    <Dialog open={open} suspended={suspended} onClose={close} label="Get started with Full Send">
      <Dots step={current} />
      {current === "welcome" && (
        <div className="text-center">
          <Wordmark as="h2" className="text-4xl" />
          <p className="si-display mt-3 text-[10px] tracking-[0.3em] text-[var(--si-accent)]">One tap. Every chain. Full Send.</p>
          <ul className="mt-5 space-y-2 text-left text-xs text-[var(--si-text)]">
            <li className="flex gap-2.5"><Zap className="mt-0.5 size-4 shrink-0 text-[var(--si-accent)]" strokeWidth={1.75} aria-hidden /><span>Send to many people, many tokens — one review.</span></li>
            <li className="flex gap-2.5"><Network className="mt-0.5 size-4 shrink-0 text-[var(--si-accent)]" strokeWidth={1.75} aria-hidden /><span>See and move assets across {ALL_CHAINS.length} chains.</span></li>
            <li className="flex gap-2.5"><Sparkles className="mt-0.5 size-4 shrink-0 text-[var(--si-accent)]" strokeWidth={1.75} aria-hidden /><span>Type what you want, review the draft, then approve it.</span></li>
            <li className="flex gap-2.5"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-[var(--si-accent)]" strokeWidth={1.75} aria-hidden /><span>Nothing is ever signed without your confirm.</span></li>
          </ul>
          <div className="mt-6 flex flex-col gap-2">
            <Btn size="lg" onClick={() => setStep("choose")}>Get started</Btn>
            <Btn variant="ghost" onClick={() => { setDemo(true); close(); }}>Look around first (demo)</Btn>
          </div>
        </div>
      )}

      {current === "choose" && (
        <div>
          <h2 className="si-display si-metal text-sm font-bold">Sign in</h2>
          {privy && !privy.ready ? (
            <p className="mt-6 flex items-center justify-center gap-2 text-xs text-[var(--si-muted)]"><Spinner /> Loading secure sign-in…</p>
          ) : privy && privy.authenticated && !waiting ? (
            <>
              <p className="mt-1 text-xs text-[var(--si-muted)]">You&apos;re signed in{privy.identity ? <> as <span className="text-[var(--si-text)]">{privy.identity}</span></> : null}.</p>
              <div className="mt-4 flex flex-col gap-2">
                <Btn size="lg" onClick={() => setWaiting(true)}>{address ? "Continue" : "Continue — load my wallet"}</Btn>
                <Btn variant="outline" onClick={async () => { setErr(null); try { await privy.logout(); } catch { /* ignore */ } }}>Use a different account</Btn>
              </div>
              {err && <Notice tone="info">{err}</Notice>}
            </>
          ) : privy ? (
            <>
              <p className="mt-1 text-xs text-[var(--si-muted)]">New here? We&apos;ll create a wallet for you — no seed phrase. Signed in before? Use the same method to get your existing wallet back.</p>
              {inApp && <p className="mt-2 text-[11px] text-[var(--si-muted)]">In-app browser detected: Google sign-in may be blocked here — use email, or open this page in Safari/Chrome.</p>}
              {err && <div className="mt-2"><Notice tone="info">{err}</Notice></div>}
              <div className="mt-4 flex flex-col gap-2">
                <Btn size="lg" disabled={!privy.ready} onClick={() => void signIn(methods.sms ? ["email", "sms"] : "email")}>✉ Continue with {methods.sms ? "email or phone" : "email"}</Btn>
                {(methods.google || methods.apple) && (
                  <div className={`grid gap-2 ${methods.google && methods.apple ? "grid-cols-2" : "grid-cols-1"}`}>
                    {methods.google && <Btn variant="outline" disabled={!privy.ready} onClick={() => void signIn("google")}>G · Google</Btn>}
                    {methods.apple && <Btn variant="outline" disabled={!privy.ready} onClick={() => void signIn("apple")}> Apple</Btn>}
                  </div>
                )}
                {(methods.twitter || methods.farcaster || methods.passkey) && (
                  <div className="flex gap-2">
                    {methods.twitter && <Btn variant="outline" className="flex-1" disabled={!privy.ready} onClick={() => void signIn("twitter")}>𝕏</Btn>}
                    {methods.farcaster && <Btn variant="outline" className="flex-1" disabled={!privy.ready} onClick={() => void signIn("farcaster")}>Farcaster</Btn>}
                    {methods.passkey && <Btn variant="outline" className="flex-1" disabled={!privy.ready} onClick={() => void signIn("passkey")}>Passkey</Btn>}
                  </div>
                )}
                <div className="my-2 flex items-center gap-2 text-[10px] uppercase tracking-wider text-[var(--si-dim)]">
                  <span className="h-px flex-1 bg-[var(--si-line)]" />have a wallet?<span className="h-px flex-1 bg-[var(--si-line)]" />
                </div>
                <Btn variant="cyan" disabled={!privy.ready} onClick={() => void signIn("wallet")}>Connect existing wallet</Btn>
                <p className="text-center text-[10px] text-[var(--si-dim)]">Coinbase · MetaMask · Rabby · Rainbow · WalletConnect</p>
              </div>
              <p className="mt-3 text-center text-[11px] text-[var(--si-muted)]">By continuing you agree to the <Link prefetch={false} href="/terms" target="_blank" className="text-[var(--si-cyan)] underline">Terms</Link> &amp; <Link prefetch={false} href="/privacy" target="_blank" className="text-[var(--si-cyan)] underline">Privacy Policy</Link>.</p>
              {waiting && privy.authenticated && !address && (
                <p className="mt-3 flex items-center justify-center gap-2 text-xs text-[var(--si-muted)]"><Spinner /> {privy.hasWallet ? "Loading your wallet…" : "Creating your wallet…"}</p>
              )}
            </>
          ) : boot !== "off" ? (
            <p className="mt-6 flex items-center justify-center gap-2 text-xs text-[var(--si-muted)]"><Spinner /> Loading secure sign-in…</p>
          ) : (
            <>
              <Notice tone="info">Email / Google / Apple sign-in isn&apos;t enabled on this deployment. Connect any wallet to continue.</Notice>
              <Btn size="lg" className="mt-4 w-full" onClick={() => { setOpen(false); onFallbackConnect(); }}>Connect wallet</Btn>
            </>
          )}
          <button className="mt-4 text-[10px] uppercase tracking-wider text-[var(--si-dim)] hover:text-[var(--si-text)]" onClick={() => setStep("welcome")}>← Back</button>
        </div>
      )}

      {current === "ready" && address && (
        <div>
          <h2 className="si-display si-metal text-sm font-bold">
            {isSmart ? "Smart wallet ready ✓" : "Wallet connected ✓"}
          </h2>
          <p className="mt-1 text-xs text-[var(--si-muted)]">
            {privy?.identity ? `${privy.identity} · ` : ""}{shortAddr(address)}
            {isSmart ? " · one signature per chain" : ""}
          </p>
          <h3 className="mb-2 mt-4 text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--si-cyan)]">Fund / receive</h3>
          <FundWalletButton size="lg" className="mb-3 w-full" onBeforeOpen={close} />
          <ReceiveCard address={address} smart={isSmart} />
          <Btn size="lg" className="mt-4 w-full" onClick={close}>Start sending</Btn>
        </div>
      )}
    </Dialog>
  );
}

/** Account sheet from the header: receive QR, identity, switch wallet / account, sign out. */
export function AccountSheet({ open, onClose, onSwitch }: { open: boolean; onClose: () => void; onSwitch?: () => void }) {
  const { address, isSmart } = useActiveAddress();
  const privy = useAtomValue(privyAuthAtom);
  const env = useAtomValue(environmentAtom);
  const { disconnect } = useDisconnect();
  const { connector } = useAccount();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!address) return null;
  const injectedLike = !!connector && (connector.type === "injected" || connector.id === "io.metamask" || connector.id === "io.rabby");

  /** Same extension, different account: ask it for its account picker (MetaMask / Rabby support this). */
  const switchAccount = async () => {
    if (!connector) return;
    setBusy(true);
    setMsg(null);
    try {
      const provider = (await connector.getProvider()) as { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> } | undefined;
      await provider?.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
      setMsg("Done — if you picked a different account, the app has already switched to it.");
    } catch (e) {
      const code = (e as { code?: number }).code;
      setMsg(code === 4001 ? "Cancelled in your wallet." : "This wallet can't show an account picker here — switch the account inside the extension, or use “Use a different wallet” below.");
    } finally {
      setBusy(false);
    }
  };
  /** Different wallet app: fully disconnect, then reopen the wallet picker. */
  const switchWallet = async () => {
    disconnect();
    if (privy?.authenticated) await privy.logout();
    onClose();
    onSwitch?.();
  };

  return (
    <Dialog open={open} onClose={onClose} label="Your wallet">
      <h2 className="si-display si-metal text-sm font-bold">Receive</h2>
      <p className="mb-3 mt-1 text-xs text-[var(--si-muted)]">
        {privy?.identity ?? (isSmart ? "Smart wallet" : `Connected wallet${connector?.name ? ` · ${connector.name}` : ""}`)}
      </p>
      <FundWalletButton size="lg" className="mb-3 w-full" onBeforeOpen={onClose} />
      <ReceiveCard address={address} smart={isSmart} />
      <AlertPrefsPanel />
      {env.isMiniApp && (
        <p className="mt-3 text-[11px] text-[var(--si-dim)]">Inside {hostLabel(env.kind)}: the Farcaster wallet is recommended — or pick another below.</p>
      )}
      {(
        <section className="mt-3 space-y-2 rounded-[var(--si-radius-sm)] border-[length:var(--si-hair)] border-solid border-[var(--si-line)] p-3" aria-label="Switch wallet">
          <h3 className="si-label text-[var(--si-accent)]">Switch wallet</h3>
          {injectedLike && !isSmart && (
            <Btn variant="outline" className="w-full" disabled={busy} onClick={() => void switchAccount()}>
              {busy ? "Waiting for your wallet…" : `Switch account in ${!connector?.name || connector.name === "Injected" ? "your browser wallet" : connector.name}`}
            </Btn>
          )}
          <Btn variant="outline" className="w-full" onClick={() => void switchWallet()}>Use a different wallet</Btn>
          {msg && <p className="text-[11px] text-[var(--si-muted)]" role="status">{msg}</p>}
          <p className="text-[10px] leading-relaxed text-[var(--si-dim)]">
            Tip: some extensions (MetaMask, Rabby, Coinbase Wallet) only switch from inside the extension — open it, pick another account, and Full Send updates automatically. If nothing changes, that account may not be connected to this site yet: connect it in the extension first.
          </p>
          <Btn
            variant="ghost"
            className="w-full"
            onClick={async () => {
              disconnect();
              if (privy?.authenticated) await privy.logout();
              onClose();
            }}
          >
            {privy?.authenticated ? "Sign out" : "Disconnect"}
          </Btn>
          <Btn
            variant="outline"
            className="w-full"
            onClick={async () => {
              await revokeSessions(address);
              disconnect();
              if (privy?.authenticated) await privy.logout();
              onClose();
            }}
          >
            Sign out on all devices
          </Btn>
          <LegalLinks className="pt-2 text-center" />
        </section>
      )}
    </Dialog>
  );
}
