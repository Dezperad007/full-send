import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found · Full Send", robots: { index: false } };

/** v3.62: dark, on-brand 404 (the default Next 404 is a bright white page that flashes against the app's dark theme). */
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="si-display si-metal text-5xl font-black">404</p>
      <h1 className="text-lg font-bold">That page isn&apos;t here</h1>
      <p className="text-sm text-[var(--si-muted)]">The link may be old or mistyped. Nothing was sent, and your wallet is untouched.</p>
      <Link href="/" className="si-btn-chrome si-display mt-2 inline-flex h-11 items-center justify-center rounded-[var(--si-radius-sm)] px-5 text-xs font-bold tracking-[0.1em]">Back to Full Send</Link>
    </main>
  );
}
