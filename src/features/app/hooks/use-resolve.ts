"use client";

import { useAtomValue } from "jotai";
import { useCallback } from "react";
import { addressBookAtom } from "@/features/app/state/atoms";
import type { ResolvedRecipient } from "@/features/app/lib/types";

export function useResolver() {
  const book = useAtomValue(addressBookAtom);
  return useCallback(
    async (raw: string): Promise<ResolvedRecipient> => {
      const input = raw.trim();
      const contact = book.find((c) => c.label.toLowerCase() === input.toLowerCase());
      if (contact) return { input, address: contact.address, label: contact.label, source: "addressBook" };
      const res = await fetch(`/api/resolve?q=${encodeURIComponent(input)}`);
      const body = (await res.json().catch(() => ({}))) as Partial<ResolvedRecipient> & { error?: string };
      if (!res.ok || !body.address) throw new Error(body.error ?? `Couldn't resolve ${input}`);
      return body as ResolvedRecipient;
    },
    [book],
  );
}
