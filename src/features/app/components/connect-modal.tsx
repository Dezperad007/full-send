"use client";

import { X } from "lucide-react";

import { useEffect, useRef } from "react";
import { useConnect } from "wagmi";
import { toast } from "sonner";
import { Btn, Spinner } from "@/features/app/components/ui";
import { errMsg } from "@/features/app/lib/format";
import { useAtomValue } from "jotai";
import { environmentAtom } from "@/features/app/state/atoms";
import { isFramedHost } from "@/features/app/lib/fc-sdk";
import { orderConnectors } from "@/features/app/lib/connector-order";

const META: Record<string, { title: string; sub: string; glyph: string }> = {
  coinbaseWalletSDK: { title: "Coinbase / Smart Wallet", sub: "Passkey smart wallet · 1 confirmation per chain", glyph: "◆" },
  injected: { title: "Browser wallet", sub: "MetaMask, Rabby, Brave, Coinbase extension", glyph: "▣" },
  walletConnect: { title: "WalletConnect", sub: "Scan with any mobile wallet", glyph: "⌁" },
  farcaster: { title: "Farcaster wallet", sub: "Inside Farcaster clients", glyph: "▲" },
};

export function ConnectModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { connectors, connectAsync, isPending, variables } = useConnect();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  // Farcaster connector only works inside a mini app frame. When extensions announce themselves (EIP-6963),
  // the generic "Browser wallet" entry is the same window.ethereum again — hide it to avoid a duplicate row.
  const announced = connectors.some((c) => c.type === "injected" && c.id !== "injected");
  const env = useAtomValue(environmentAtom);
  const fcHost = env.isMiniApp || isFramedHost();
  const list = orderConnectors(connectors, { fcHost, announced });
  const fcUser = env.fcUser;
  const pendingId = isPending && variables && "id" in variables.connector ? variables.connector.id : null;

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby="connect-title"
      className="m-auto w-[min(92vw,400px)] bg-transparent p-0 text-white backdrop:bg-[rgba(3,6,15,.82)] backdrop:backdrop-blur-sm"
    >
      <div className="si-panel si-glow-box si-rise rounded-[var(--si-radius)] p-4">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="connect-title" className="si-display si-metal text-sm font-bold">
            Connect wallet
          </h2>
          <button onClick={onClose} aria-label="Close" className="px-2 text-[var(--si-muted)] hover:text-[var(--si-text)]"><X className="size-4" strokeWidth={1.75} /></button>
        </div>
        <ul className="flex flex-col gap-2">
          {list.map((c) => {
            const m = META[c.id] ?? { title: c.name, sub: "Browser extension", glyph: "▣" };
            const isFc = c.id === "farcaster";
            const sub = isFc
              ? fcUser?.username ? `@${fcUser.username} · Recommended in Farcaster` : env.isMiniApp ? "Recommended in Farcaster" : "Inside Farcaster clients"
              : m.sub;
            return (
              <li key={c.uid}>
                <button
                  disabled={isPending}
                  onClick={async () => {
                    try {
                      await connectAsync({ connector: c });
                      onClose();
                    } catch (e) {
                      toast.error(errMsg(e, "Connection failed"));
                    }
                  }}
                  className={`si-lift flex w-full items-center gap-3 si-input px-3 py-3 text-left transition-colors hover:border-[var(--si-accent)]/60 disabled:opacity-50 ${isFc && env.isMiniApp ? "border-[var(--si-accent)]/70 shadow-[0_0_12px_rgba(127,220,255,.25)]" : ""}`}
                >
                  <span className="flex size-9 items-center justify-center rounded-lg border border-[var(--si-line-strong)] bg-[rgba(127,220,255,.06)] text-[var(--si-accent)]">
                    {isFc && fcUser?.pfpUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- Farcaster avatar from the host context
                      <img src={fcUser.pfpUrl} alt="" className="size-7 rounded-full object-cover" />
                    ) : c.icon ? (
                      // eslint-disable-next-line @next/next/no-img-element -- connector-provided data URI icon
                      <img src={c.icon} alt="" className="size-5 rounded-[5px] object-contain bg-[rgba(6,14,36,.85)] ring-1 ring-[rgba(150,195,255,.35)]" />
                    ) : (
                      m.glyph
                    )}
                  </span>
                  <span className="flex-1">
                    <span className="block text-xs font-bold uppercase tracking-wider">{c.id === "injected" && c.name !== "Injected" ? c.name : m.title}</span>
                    <span className="block text-[10px] text-[var(--si-muted)]">{sub}</span>
                  </span>
                  {pendingId === c.id && <Spinner />}
                </button>
              </li>
            );
          })}
        </ul>
        {env.isMiniApp && <p className="mt-2 text-[10px] text-[var(--si-muted)]">Solana: your Farcaster Solana wallet is used automatically when the client provides one.</p>}
        {list.length === 0 && <p className="text-xs text-[var(--si-dim)]">No wallet found in this browser. Install a wallet extension, or open Full Send inside Farcaster or the Coinbase app.</p>}
        <Btn variant="ghost" size="sm" className="mt-3 w-full" onClick={onClose}>Cancel</Btn>
      </div>
    </dialog>
  );
}
