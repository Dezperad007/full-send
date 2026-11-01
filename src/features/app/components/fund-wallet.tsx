"use client";

import { useEffect, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { CreditCard, X } from "lucide-react";
import { toast } from "sonner";
import { Btn } from "@/features/app/components/ui";
import { ReceiveCard } from "@/features/app/components/receive-card";
import { useActiveAddress } from "@/features/app/hooks/use-active-address";
import { errMsg } from "@/features/app/lib/format";
import { fundSheetAtom, fundWalletAtom } from "@/features/app/state/atoms";

/** "Fund wallet" button. Opens the fund sheet (card / Apple Pay when enabled, plus free Receive). */
export function FundWalletButton({ size = "md", variant = "primary", className, onBeforeOpen }: { size?: "sm" | "md" | "lg"; variant?: "primary" | "outline" | "cyan"; className?: string; onBeforeOpen?: () => void }) {
  const open = useSetAtom(fundSheetAtom);
  const { address } = useActiveAddress();
  if (!address) return null;
  return (
    <Btn size={size} variant={variant} className={className} onClick={() => { onBeforeOpen?.(); open(true); }}>
      <CreditCard className="size-4" strokeWidth={1.75} aria-hidden /> Fund wallet
    </Btn>
  );
}

/** Mount once. Card/Apple Pay through Privy's on-ramp; always offers the free Receive (QR + copy) fallback. */
export function FundSheet() {
  const [open, setOpen] = useAtom(fundSheetAtom);
  const fund = useAtomValue(fundWalletAtom);
  const { address, isSmart } = useActiveAddress();
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && address && !d.open) d.showModal();
    if ((!open || !address) && d.open) d.close();
  }, [open, address]);

  const buy = async (asset: "USDC" | "native-currency") => {
    if (!fund || !address) return;
    // Step out of the top layer first so Privy's funding modal is on top and clickable.
    setOpen(false);
    setBusy(true);
    try {
      await fund(address, asset);
    } catch (e) {
      const m = errMsg(e, "");
      if (!/exit|clos|cancel/i.test(m)) toast.error("Card funding isn't available right now — you can still receive for free.", { description: m || undefined });
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      onClose={() => setOpen(false)}
      onClick={(e) => e.target === ref.current && setOpen(false)}
      aria-labelledby="fund-title"
      className="m-auto w-[min(94vw,420px)] bg-transparent p-0 text-white backdrop:bg-[rgba(3,6,15,.82)] backdrop:backdrop-blur-sm"
    >
      {open && address && (
        <div className="si-panel si-glow-box si-rise relative rounded-[var(--si-radius)] p-5">
          <button onClick={() => setOpen(false)} aria-label="Close" className="absolute right-3 top-3 px-2 text-[var(--si-muted)] hover:text-[var(--si-text)]"><X className="size-4" strokeWidth={1.75} /></button>
          <h2 id="fund-title" className="si-display si-metal text-sm font-bold">Fund wallet</h2>
          {fund ? (
            <>
              <p className="mt-1 text-xs text-[var(--si-muted)]">Buy with card or Apple Pay. Lands on Base, ready to send. The provider shows any fee before you pay.</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Btn disabled={busy} onClick={() => void buy("USDC")}>Buy USDC</Btn>
                <Btn variant="outline" disabled={busy} onClick={() => void buy("native-currency")}>Buy ETH</Btn>
              </div>
            </>
          ) : (
            <p className="mt-2 rounded-[var(--si-radius-sm)] border-[length:var(--si-hair)] border-solid border-[var(--si-line)] p-3 text-xs text-[var(--si-muted)]" role="status">
              Card and Apple Pay top-ups aren&apos;t switched on here yet. No problem: receiving is free. Send USDC or ETH on <b className="text-[var(--si-text)]">Base</b> to the address below from an exchange or another wallet.
            </p>
          )}
          <h3 className="si-label mb-2 mt-4 text-[var(--si-accent)]">Receive · free</h3>
          <ReceiveCard address={address} smart={isSmart} />
        </div>
      )}
    </dialog>
  );
}
