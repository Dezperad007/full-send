"use client";
import { useEffect, useRef } from "react";
import { useSetAtom } from "jotai";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useActiveAddress } from "@/features/app/hooks/use-active-address";
import { shortAddr } from "@/features/app/lib/format";
import { screenAtom, selectionAtom } from "@/features/app/state/atoms";

/**
 * React to the wallet switching accounts (extension `accountsChanged` → wagmi → here) right away:
 * drop any half-built send/swap (its quotes were made for the OLD address — e.g. LI.FI routes pay out to it),
 * clear picked coins and refetch balances, then say so.
 */
export function useAccountSwitchWatcher() {
  const { address } = useActiveAddress();
  const prev = useRef<string | undefined>(address);
  const setScreen = useSetAtom(screenAtom);
  const setSel = useSetAtom(selectionAtom);
  const qc = useQueryClient();
  useEffect(() => {
    const before = prev.current;
    prev.current = address;
    if (!before || !address || before.toLowerCase() === address.toLowerCase()) return;
    setSel({});
    setScreen({ name: "home" });
    void qc.invalidateQueries({ predicate: (q) => ["balances", "sol-balances", "fc-addresses", "history"].includes(String(q.queryKey[0])) });
    toast.success(`Switched to ${shortAddr(address)}`, { description: "Balances refreshed. Anything you were in the middle of was cleared." });
  }, [address, qc, setScreen, setSel]);
}
