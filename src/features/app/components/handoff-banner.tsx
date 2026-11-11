"use client";
import { useEffect, useState } from "react";
import { useAccount, useSignMessage } from "wagmi";
import { toast } from "sonner";
import { Btn } from "@/features/app/components/ui";
import { CANONICAL_HOST, LEGACY_HOSTS } from "@/config/domains";
import { api, sessionToken, signIn } from "@/features/app/lib/schedule-api";
import { collectHandoff, handoffSummary, mergeHandoff, HANDOFF_DONE_KEY, HANDOFF_SENT_KEY, type Handoff } from "@/features/app/lib/handoff";
import type { Address } from "@/features/app/lib/types";

const isLegacy = () => typeof location !== "undefined" && (LEGACY_HOSTS as readonly string[]).includes(location.hostname);
const isCanonical = () => typeof location !== "undefined" && location.hostname === CANONICAL_HOST;
const flag = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const setFlag = (k: string) => { try { localStorage.setItem(k, String(Date.now())); } catch { /* private mode */ } };

/**
 * v3.33: moves device-local data (history, scheduled-send reminders, contacts, crews, Earn receipt ledger) from
 * the legacy host (LEGACY_HOSTS) to the canonical one. Both ends need the same wallet's sign-in signature (no transaction, no gas).
 */
export function HandoffBanner({ account }: { account: Address | null | undefined }) {
  const { chainId } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [mode, setMode] = useState<"send" | "receive" | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!account) { setMode(null); return; }
    if (isLegacy()) {
      if (!flag(HANDOFF_SENT_KEY) && collectHandoff(localStorage)) setMode("send");
      return;
    }
    if (!isCanonical() || flag(HANDOFF_DONE_KEY)) return;
    let live = true;
    fetch(`/api/handoff?pending=1&address=${account}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { pending?: boolean } | null) => { if (live && j?.pending) setMode("receive"); })
      .catch(() => {});
    return () => { live = false; };
  }, [account]);

  if (!mode || !account) return null;
  const sign = async () => { if (!sessionToken(account)) await signIn(account, chainId ?? 8453, (m) => signMessageAsync({ message: m })); };

  async function send() {
    setBusy(true);
    try {
      const h = collectHandoff(localStorage);
      if (!h) { setMode(null); return; }
      await sign();
      await api(account!, "/api/handoff", { method: "POST", body: JSON.stringify(h) });
      setFlag(HANDOFF_SENT_KEY);
      toast.success("Ready on full-send.tech — opening it now");
      location.href = `https://${CANONICAL_HOST}/?handoff=1`;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't move your data");
    } finally { setBusy(false); }
  }

  async function receive() {
    setBusy(true);
    try {
      await sign();
      const { handoff } = await api<{ handoff: Handoff }>(account!, "/api/handoff");
      const added = mergeHandoff(localStorage, handoff);
      await api(account!, "/api/handoff", { method: "DELETE" }).catch(() => {});
      setFlag(HANDOFF_DONE_KEY);
      toast.success(handoffSummary(added));
      setTimeout(() => location.reload(), 900); // stored atoms re-read storage on load
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't import your data");
    } finally { setBusy(false); }
  }

  const dismiss = () => setMode(null); // just for now; it comes back next visit until the move is done
  return (
    <div role="region" aria-label="Move your data" className="si-panel mb-3 p-3 text-[12px]">
      <p className="font-semibold text-[var(--si-text)]">{mode === "send" ? `Full Send has moved to ${CANONICAL_HOST}` : `Bring over your data from ${LEGACY_HOSTS[0]}`}</p>
      <p className="mt-1 text-[var(--si-muted)]">
        {mode === "send"
          ? `Your history, scheduled sends, contacts and Earn record are saved in this browser. Move them to ${CANONICAL_HOST} with one wallet signature. It's not a transaction and costs no gas.`
          : "Your history, scheduled sends and contacts from the old address are waiting. Import them with one wallet signature. It's not a transaction and costs no gas."}
      </p>
      <div className="mt-2 flex gap-2">
        <Btn size="sm" loading={busy} onClick={() => void (mode === "send" ? send() : receive())}>{mode === "send" ? `Move to ${CANONICAL_HOST}` : "Import"}</Btn>
        <Btn size="sm" variant="ghost" onClick={dismiss}>Not now</Btn>
      </div>
    </div>
  );
}
