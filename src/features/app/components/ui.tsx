"use client";

import { cn } from "@/lib/cn";
import { useOrbEye } from "@/features/app/hooks/use-orb-eye";
import type { ButtonHTMLAttributes, PointerEvent as RPointerEvent, ReactNode } from "react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { haptic } from "@/features/app/lib/haptics";
import { CHAINS, type ChainKey } from "@/features/app/lib/chains";
import { logoFallbackUrl, type TradeChain } from "@/features/app/lib/market";
import { EmptyArt, type EmptyArtKind } from "@/features/app/components/empty-art";

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "outline" | "danger" | "cyan";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  /** When set, the button looks disabled but stays tappable: tapping explains why (never silently disabled). */
  reason?: string | null;
};

function magnet(e: RPointerEvent<HTMLButtonElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
}

export function Btn({ variant = "primary", size = "md", loading, className, children, disabled, onClick, reason, ...rest }: BtnProps) {
  const blocked = !!reason && !loading;
  return (
    <button
      {...rest}
      onPointerMove={magnet}
      onClick={(e) => {
        if (blocked) { haptic("light"); void import("sonner").then(({ toast }) => toast(reason, { id: "btn-reason" })); return; }
        haptic(variant === "primary" || variant === "cyan" ? "medium" : "light"); onClick?.(e);
      }}
      aria-disabled={blocked || undefined}
      title={blocked ? reason : rest.title}
      data-blocked={blocked || undefined}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "si-display si-magnet inline-flex min-w-0 items-center justify-center gap-2 rounded-[var(--si-radius-sm)] font-bold tracking-[0.1em] select-none",
        "disabled:opacity-40 disabled:cursor-not-allowed data-[blocked]:opacity-50 data-[blocked]:cursor-help active:scale-[0.97] hover:-translate-y-px",
        size === "sm" && "h-8 min-h-8 px-2.5 text-[10px] tracking-[0.06em] leading-tight",
        size === "md" && "h-11 px-4 text-xs",
        size === "lg" && "h-14 px-5 text-sm",
        variant === "primary" && "si-btn-chrome",
        variant === "cyan" && "bg-gradient-to-b from-[#7fdcff] to-[#38bdf8] text-[#04112a] hover:brightness-110 shadow-[0_8px_28px_-8px_rgba(56,189,248,.6)]",
        variant === "outline" && "si-btn-rim border-[length:var(--si-hair)] border-solid border-[var(--si-line-strong)] bg-[rgba(127,220,255,.04)] text-[var(--si-accent)] hover:bg-[rgba(127,220,255,.1)] hover:border-[var(--si-accent)]",
        variant === "ghost" && "si-btn-ghost text-[var(--si-muted)] hover:text-[var(--si-text)] hover:bg-white/5",
        variant === "danger" && "border border-[var(--si-red)]/60 text-[var(--si-red)] hover:bg-[var(--si-red)]/10",
        className,
      )}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cn("inline-block size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent", className)}
    />
  );
}

export function Panel({ className, children, title, action, titleClassName }: { className?: string; children: ReactNode; title?: ReactNode; action?: ReactNode; titleClassName?: string }) {
  return (
    <section className={cn("si-panel min-w-0 max-w-full", className)}>
      {(title || action) && (
        <header className="flex min-h-11 min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 sm:gap-x-3 border-b-[length:var(--si-hair)] border-solid border-[var(--si-line)] px-4 py-2">
          <h2 className={cn("si-label flex shrink-0 items-center gap-2 whitespace-nowrap", titleClassName)}><OrbDot />{title}</h2>
          {action && <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/** In-card list scroller: caps height, contains overscroll so the page still moves on mobile, fades the bottom edge while more remains. */
export function ScrollFade({ children, label, className }: { children: ReactNode; label: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState(false);
  const update = () => {
    const el = ref.current;
    if (!el) return;
    const overflow = el.scrollHeight - el.clientHeight > 4;
    el.style.overflowY = overflow ? "auto" : "visible";
    setFade(overflow && el.scrollHeight - el.scrollTop - el.clientHeight > 8);
  };
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  });
  return (
    <div className="relative min-w-0">
      <div ref={ref} tabIndex={0} aria-label={label} onScroll={update} className={cn("si-card-scroll max-h-[min(22rem,55vh)] overscroll-contain", className)}>
        {children}
      </div>
      {fade && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#08101c] via-[#08101c]/85 to-transparent" aria-hidden />}
    </div>
  );
}

/** Official chain mark with a colored initial if the PNG is missing — never a broken-image icon. */
export function ChainMark({ src, color, label, size = 16, className }: { src?: string; color?: string; label?: string; size?: number; className?: string }) {
  const [ok, setOk] = useState(!!src);
  if (src && ok) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- first-party /chains/icons marks
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        onError={() => setOk(false)}
        className={cn("shrink-0 rounded-[5px] bg-[rgba(6,14,36,.85)] object-contain ring-1 ring-[rgba(150,195,255,.35)]", className)}
        style={{ width: size, height: size }}
      />
    );
  }
  const letter = (label ?? "?").replace(/[^A-Za-z0-9]/g, "").slice(0, 1).toUpperCase() || "?";
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-[5px] text-[8px] font-bold leading-none text-white ring-1 ring-[rgba(150,195,255,.35)]", className)}
      style={{ width: size, height: size, background: color || "var(--si-accent)", boxShadow: color ? `0 0 6px ${color}` : undefined }}
      aria-hidden
    >
      {letter}
    </span>
  );
}

export function ChainBadge({ chain, className }: { chain: ChainKey; className?: string }) {
  const c = CHAINS[chain];
  return (
    <span
      className={cn("si-holo inline-flex items-center gap-1 rounded-full border px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider text-[var(--si-text)]", className)}
      style={{ borderColor: `${c.color}66`, boxShadow: `0 0 10px -2px ${c.color}55` }}
    >
      {chain === "zora" ? <span className="si-zora-orb size-1.5 rounded-full" aria-hidden /> : <span className="size-1.5 rounded-full" style={{ background: c.color, boxShadow: `0 0 6px ${c.color}` }} aria-hidden />}
      {c.short}
    </span>
  );
}

export function TokenLogo({ src, symbol, chain, size = 32, address, logoChain, badge = true }: { src: string | null | undefined; symbol: string; chain?: ChainKey; size?: number; address?: string | null; logoChain?: TradeChain; badge?: boolean }) {
  // Fallback chain: list logo (LI.FI / CoinGecko) → /api/logo (CoinGecko by contract → TrustWallet) → monogram.
  const sources = useMemo(() => [...new Set([src, logoFallbackUrl(logoChain ?? chain, address)].filter((x): x is string => !!x))], [src, logoChain, chain, address]);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const cur = sources.find((x) => !failed.has(x));
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      {cur ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote token logos from many hosts
        <img
          key={cur}
          src={cur}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          onError={() => setFailed((f) => new Set(f).add(cur))}
          className="size-full rounded-full bg-[var(--si-bg-2)] object-cover ring-1 ring-[var(--si-line)]"
        />
      ) : (
        <TokenGlyph symbol={symbol} size={size} />
      )}
      {chain && badge && (
        <span
          className={cn("absolute -bottom-0.5 -right-0.5 size-3 rounded-full", chain === "zora" && "si-zora-orb")}
          style={chain === "zora" ? { boxShadow: "0 0 0 2px var(--si-bg), 0 0 6px rgba(65,120,241,.65)" } : { background: CHAINS[chain].color, boxShadow: `0 0 0 2px var(--si-bg), 0 0 6px ${CHAINS[chain].color}` }}
          aria-hidden
        />
      )}
    </span>
  );
}

/** Crisp vector fallback for tokens without a logo: hue derived from the symbol, chrome ring, monogram. */
export function TokenGlyph({ symbol, size = 32 }: { symbol: string; size?: number }) {
  let h = 0;
  for (const ch of symbol) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const hue = 190 + (h % 90); // keep within blue → violet
  const id = `tg-${symbol.replace(/[^a-z0-9]/gi, "")}-${size}`;
  const label = symbol.slice(0, 3).toUpperCase();
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="block">
      <defs>
        <radialGradient id={`${id}-f`} cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor={`hsl(${hue} 70% 62%)`} />
          <stop offset="1" stopColor={`hsl(${hue} 60% 18%)`} />
        </radialGradient>
        <linearGradient id={`${id}-r`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#eaf4ff" /><stop offset=".5" stopColor="#5b7aa3" /><stop offset="1" stopColor="#c9dcf3" />
        </linearGradient>
      </defs>
      <circle cx="16" cy="16" r="15.25" fill={`url(#${id}-f)`} stroke={`url(#${id}-r)`} strokeWidth="1.2" />
      <text x="16" y="16" dy=".36em" textAnchor="middle" fontSize={label.length > 2 ? 9 : 11} fontWeight="700" fill="#f2f8ff" fontFamily="var(--font-display)" letterSpacing=".04em">{label}</text>
    </svg>
  );
}

/** Animated count-up for live numbers (eases from previous value). Reduced motion → instant. */
export function CountUp({ value, format, className, duration = 900 }: { value: number; format: (n: number) => string; className?: string; duration?: number }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = from.current, delta = value - start;
    if (reduce || !delta) { from.current = value; setShown(value); return; }
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const e = 1 - Math.pow(1 - p, 4);
      const v = start + delta * e;
      from.current = v; setShown(v);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <span className={className}>{format(shown)}</span>;
}

export function Empty({ icon, art, title, body, action }: { icon?: ReactNode; art?: EmptyArtKind; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-8 text-center">
      {art ? <EmptyArt kind={art} /> : icon && <div className="text-2xl text-[var(--si-accent)]">{icon}</div>}
      <p className="si-display text-xs font-bold text-[var(--si-text)]">{title}</p>
      {body && <p className="max-w-xs text-xs leading-relaxed text-[var(--si-muted)]">{body}</p>}
      {action}
    </div>
  );
}

/** Animated check (ring + stroke-drawn tick) for "it worked" moments. Fixed size; static under reduced motion. */
export function SuccessMark({ size = 44, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" fill="none" role="img" aria-label="Success" className={cn("si-success-mark mx-auto mb-1 block", className)}>
      <circle cx="22" cy="22" r="19" stroke="rgba(94,234,212,.28)" strokeWidth="2" />
      <circle className="si-success-ring" cx="22" cy="22" r="19" stroke="var(--si-ok)" strokeWidth="2.4" strokeLinecap="round" pathLength="1" transform="rotate(-90 22 22)" />
      <path className="si-success-tick" d="M13.5 22.5l6 6 11-12.5" stroke="var(--si-ok)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" pathLength="1" />
    </svg>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("si-scan rounded-md", className)} aria-hidden />;
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "error" | "ok"; children: ReactNode }) {
  const color = { info: "var(--si-cyan)", warn: "var(--si-amber)", error: "var(--si-red)", ok: "var(--si-ok)" }[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "note"}
      className="rounded-r-md border-l-2 px-3 py-2 text-[11px] leading-relaxed"
      style={{ borderColor: color, background: `color-mix(in srgb, ${color} 8%, transparent)`, color }}
    >
      {children}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label, dense }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string; dense?: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [ind, setInd] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const root = wrap.current;
    if (!root) return;
    const measure = () => {
      const el = root.querySelector<HTMLButtonElement>(`[data-v="${value}"]`);
      if (el) setInd({ x: el.offsetLeft, w: el.offsetWidth });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    void document.fonts?.ready.then(measure);
    return () => ro.disconnect();
  }, [value]);
  return (
    <div ref={wrap} role="radiogroup" aria-label={label} className="relative flex gap-1 rounded-[var(--si-radius-sm)] border-[length:var(--si-hair)] border-solid border-[var(--si-line)] bg-[rgba(4,10,24,.6)] p-1 backdrop-blur">
      {ind && <span className="si-seg-ind si-btn-chrome left-0" style={{ width: ind.w, transform: `translateX(${ind.x}px)` }} aria-hidden />}
      {options.map((o) => (
        <button
          key={o.value}
          data-v={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => { haptic("select"); onChange(o.value); }}
          className={cn(
            "si-display relative z-[1] flex min-h-10 flex-1 items-center justify-center whitespace-nowrap rounded-md py-2 font-bold transition-colors duration-300",
            dense ? "px-0.5 text-[10px] tracking-normal" : "px-3 text-[10px]",
            value === o.value ? "text-[#06122a]" : "text-[var(--si-muted)] hover:text-[var(--si-text)]",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Full Send wordmark — chrome FULL + electric-blue slanted SEND with an orbit streak. */
export function Wordmark({ className = "", streak = true, as: Tag = "span" }: { className?: string; streak?: boolean; as?: "span" | "h1" | "h2" | "p" }) {
  return (
    <Tag className={`si-display si-wordmark font-black ${className}`} aria-label="Full Send">
      <span className="si-metal" aria-hidden>FULL</span>
      <span className="si-metal-blue si-wordmark-send" aria-hidden>SEND</span>
      {streak && <span className="si-wordmark-streak" aria-hidden />}
    </Tag>
  );
}

/** Plain-language explanations of the crypto words the app can't avoid. */
export const TERMS = {
  gas: "Gas is the small network fee every blockchain charges to process a transaction. It's paid to the network, not to Full Send.",
  slippage: "Slippage is how much the price may move while your swap is processed. If it would move more than this, the swap cancels and your tokens stay put.",
  approval: "An approval lets the swap/bridge contract move one specific token for you. We only ever ask for the exact amount, never unlimited.",
  chain: "A chain (Base, Ethereum, Arbitrum…) is a separate blockchain network. The same coin can live on several; moving it between them is called bridging.",
  bridge: "Bridging moves a token from one chain to another. It can take a few seconds to a few minutes and has a small fee.",
  viewOnly: "View only means we can see a wallet's balances, but it can't sign here — so nothing can be sent from it in this app.",
  signature: "Each confirmation is one pop-up in your wallet. Nothing moves until you approve it there.",
} as const;
export type Term = keyof typeof TERMS;

/** Inline "?" explainer: a tap-to-open plain-language definition (works with touch, keyboard and screen readers). */
export function Hint({ term, children }: { term: Term; children?: ReactNode }) {
  return (
    <details className="si-hint group inline-block align-middle">
      <summary className="si-focus inline-flex cursor-help list-none items-center gap-1 text-[var(--si-cyan)] [&::-webkit-details-marker]:hidden">
        {children}
        <span aria-hidden className="inline-flex size-3.5 items-center justify-center rounded-full border border-[var(--si-cyan)]/60 text-[10px] font-bold leading-none">?</span>
        <span className="sr-only">What is this?</span>
      </summary>
      <span className="mt-1 block max-w-xs rounded-lg border-[length:var(--si-hair)] border-solid border-[var(--si-cyan)]/40 bg-[rgba(4,10,24,.92)] p-2 text-[11px] font-normal normal-case leading-snug tracking-normal text-[var(--si-text)]">{TERMS[term]}</span>
    </details>
  );
}

/** A short step-by-step strip at the top of each flow so first-timers know where they are. */
export function Steps({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex flex-nowrap items-center gap-x-1 overflow-hidden px-1 text-[10px] uppercase tracking-wider max-[339px]:text-[9px] max-[339px]:tracking-wide" aria-label="Progress">
      {steps.map((s, i) => (
        <li key={s} aria-current={i === current ? "step" : undefined} className={cn("flex min-w-0 items-center gap-1 whitespace-nowrap", i === current ? "font-bold text-[var(--si-accent)]" : i < current ? "text-[var(--si-muted)]" : "text-[var(--si-dim)]")}>
          <span className={cn("flex size-4 shrink-0 items-center justify-center rounded-full border text-[10px]", i <= current ? "border-[var(--si-accent)]" : "border-[var(--si-line)]")}>{i + 1}</span>
          <span className="max-[339px]:hidden">{s}</span>
          <span className="hidden max-[339px]:inline">{s === "Who & how much" ? "Who" : s === "Confirm in wallet" ? "Confirm" : s}</span>
          {i < steps.length - 1 && <span aria-hidden className="h-px w-2 shrink-0 bg-[var(--si-line)] min-[340px]:w-3" />}
        </li>
      ))}
    </ol>
  );
}

/** Tiny black orb panel-title marker; its highlight is a "living eye" that looks toward interactions. */
export function OrbDot() {
  const ref = useOrbEye<HTMLSpanElement>("follow");
  return <span ref={ref} className="si-orb-dot si-eye" aria-hidden />;
}

/** Black planet orb (Trade card, hero, add-app prompt) whose specular spot acts like an eye. */
export function PlanetEye({ className }: { className?: string }) {
  const ref = useOrbEye<HTMLSpanElement>("follow");
  return <span ref={ref} className={cn("si-planet si-eye", className)} aria-hidden />;
}
