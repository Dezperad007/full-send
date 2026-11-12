"use client";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { syncActionsAtom, syncStateAtom } from "@/features/app/state/atoms";

/**
 * v3.38: not a card. Only shown for a wallet that has no silent route (an external wallet with no Privy / Farcaster login) AND whose
 * one automatic signature was declined or didn't finish. One line of text; everyone else never sees it.
 */
export function SyncHint() {
  const sync = useAtomValue(syncStateAtom);
  const actions = useAtomValue(syncActionsAtom);
  const [busy, setBusy] = useState(false);
  if (sync.state !== "needs-signin" || !actions) return null;
  return (
    <p className="px-3 pt-2 text-[11px] text-[var(--si-dim)]" role="status">
      Not synced on this device yet.{" "}
      <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await actions.enable(); } finally { setBusy(false); } }} className="font-semibold text-[var(--si-accent)] underline underline-offset-2 disabled:opacity-60">
        {busy ? "Waiting for your wallet…" : "Sync this wallet"}
      </button>{" "}
      <span>(one signature, no gas — then it follows you everywhere).</span>
    </p>
  );
}
