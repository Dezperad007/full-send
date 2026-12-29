import Link from "next/link";
import type { ReactNode } from "react";
import { LEGAL_CONTACT } from "@/config/legal";

export const LEGAL_UPDATED = "December 3, 2026";
export { LEGAL_CONTACT };

/** Shared Chrome Orbit shell for /terms and /privacy: readable width, large line height, mobile-first. */
export function LegalPage({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <main id="main" className="mx-auto min-h-dvh max-w-2xl px-5 pb-16 pt-8 text-[var(--si-text,#e6f1ff)]">
      <nav className="mb-6 flex items-center justify-between text-[11px] uppercase tracking-[0.2em]">
        <Link href="/" className="si-display si-metal font-bold">← Full Send</Link>
        <span className="flex gap-4 text-[var(--si-muted)]">
          <Link href="/terms" className="hover:text-[var(--si-text)]">Terms</Link>
          <Link href="/privacy" className="hover:text-[var(--si-text)]">Privacy</Link>
        </span>
      </nav>
      <article className="si-panel legal space-y-5 p-5 sm:p-8">
        <header>
          <h1 className="si-display si-metal text-2xl font-bold sm:text-3xl">{title}</h1>
          <p className="si-tele mt-2">Last updated: {LEGAL_UPDATED}</p>
          <div className="mt-4 text-[15px] leading-7 text-[var(--si-muted)]">{intro}</div>
        </header>
        {children}
        <footer className="border-t border-[var(--si-line)] pt-4 text-sm text-[var(--si-muted)]">
          Questions? Email <a className="text-[var(--si-cyan)] underline" href={`mailto:${LEGAL_CONTACT}`}>{LEGAL_CONTACT}</a>.
        </footer>
      </article>
    </main>
  );
}

export function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="space-y-2 text-[15px] leading-7">
      <h2 className="text-sm font-bold uppercase tracking-[0.15em] text-[var(--si-cyan)]">{n}. {title}</h2>
      <div className="space-y-2 [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-[var(--si-text,#e6f1ff)]">{children}</div>
    </section>
  );
}

/** Small "Terms · Privacy" links for footers and sheets. */
export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <p className={`text-[10px] uppercase tracking-wider text-[var(--si-dim)] ${className}`}>
      <Link prefetch={false} href="/terms" className="inline-flex min-h-10 items-center px-2 hover:text-[var(--si-text)]">Terms</Link> · <Link prefetch={false} href="/privacy" className="inline-flex min-h-10 items-center px-2 hover:text-[var(--si-text)]">Privacy</Link>
    </p>
  );
}
