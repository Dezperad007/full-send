"use client";

/** A screen that throws shows this instead of the host's blank "This page couldn't load" page, and offers a way back that keeps the saved plans. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-lg font-bold">Something went wrong</h1>
      <p className="text-sm opacity-70">Nothing was sent. Your wallet, contacts and plans are safe on this device.</p>
      {error?.digest ? <p className="text-[10px] opacity-50">Ref {error.digest}</p> : null}
      <div className="flex gap-2">
        <button type="button" className="rounded-lg border px-4 py-2 text-sm font-bold" onClick={() => reset()}>Try again</button>
        <button type="button" className="rounded-lg border px-4 py-2 text-sm" onClick={() => window.location.assign("/")}>Back to home</button>
      </div>
    </main>
  );
}
