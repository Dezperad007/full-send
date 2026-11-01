"use client";

import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { InviteButton } from "@/features/app/components/invite";
import { Btn } from "@/features/app/components/ui";
import { ALL_CHAINS } from "@/features/app/lib/chains";

/** QR + copyable address + funding tips. Same address on every EVM chain. */
export function ReceiveCard({ address, smart }: { address: string; smart: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      toast.success("Address copied");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Copy failed — long-press the address to copy");
    }
  };
  return (
    <div className="space-y-3">
      <div className="mx-auto w-fit bg-white p-3" aria-label="Wallet address QR code" role="img">
        <QRCodeSVG value={address} size={168} bgColor="#ffffff" fgColor="#000000" level="M" />
      </div>
      <button
        onClick={copy}
        className="si-num block w-full break-all si-input p-2 text-center text-[11px] text-[var(--si-text)] hover:border-[var(--si-accent)]/60"
        aria-label="Copy wallet address"
      >
        {address}
      </button>
      <Btn className="w-full" variant="outline" onClick={copy}>{copied ? "Copied ✓" : "Copy address"}</Btn>
      <InviteButton address={address} />
      <ul className="space-y-1.5 text-[11px] text-[var(--si-muted)]">
        <li>• Same address on all {ALL_CHAINS.length} chains — Base is cheapest to start.</li>
        <li>• Send USDC or ETH from an exchange (Coinbase, Kraken…) or another wallet.</li>
        {smart && (
          <li className="text-[var(--si-amber)]">
            • This is your smart wallet. On chains not enabled for smart wallets, ask before sending there.
          </li>
        )}
        <li>• Only send EVM assets — never BTC, SOL or other non-EVM coins.</li>
      </ul>
    </div>
  );
}
