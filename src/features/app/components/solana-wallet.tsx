"use client";

import { useEffect } from "react";
import { useSetAtom } from "jotai";
import { useSignTransaction, useWallets } from "@privy-io/react-auth/solana";
import { solanaSignerAtom } from "@/features/app/state/atoms";
import { farcasterSigner, privySigner } from "@/features/app/lib/solana-signer";

/** Publishes the Privy/Phantom Solana wallet as the app's Solana signer (needs PrivyProvider). */
export function PrivySolanaSigner() {
  const { wallets, ready } = useWallets();
  const { signTransaction } = useSignTransaction();
  const set = useSetAtom(solanaSignerAtom);
  const wallet = ready ? wallets[0] : undefined;
  useEffect(() => {
    if (!wallet) return void set(null);
    set(privySigner(wallet.address, async (wire) => (await signTransaction({ transaction: wire, wallet, chain: "solana:mainnet" })).signedTransaction));
    return () => set(null);
  }, [wallet, signTransaction, set]);
  return null;
}

/** Publishes the Farcaster host's Solana wallet (Warpcast mini app). */
export function FarcasterSolanaSigner() {
  const set = useSetAtom(solanaSignerAtom);
  useEffect(() => {
    let live = true;
    void farcasterSigner().then((s) => live && set(s));
    return () => { live = false; set(null); };
  }, [set]);
  return null;
}
