"use client";

import { useAtomValue } from "jotai";
import { useCallback } from "react";
import { loadFcSdk } from "@/features/app/lib/fc-sdk";
import { environmentAtom } from "@/features/app/state/atoms";

/** Share: Farcaster composeCast inside mini apps; Web Share / compose links elsewhere. */
export function useShareResult() {
  const env = useAtomValue(environmentAtom);
  return useCallback(
    async (text: string, embedUrl: string) => {
      if (env.canCast) {
        try {
          await (await loadFcSdk()).actions.composeCast({ text, embeds: [embedUrl] });
          return "cast" as const;
        } catch {
          /* fall through */
        }
      }
      if (typeof navigator !== "undefined" && navigator.share) {
        try {
          await navigator.share({ text, url: embedUrl });
          return "native" as const;
        } catch {
          return "cancelled" as const;
        }
      }
      const url = `https://farcaster.xyz/~/compose?text=${encodeURIComponent(text)}&embeds[]=${encodeURIComponent(embedUrl)}`;
      window.open(url, "_blank", "noopener,noreferrer");
      return "web" as const;
    },
    [env.canCast],
  );
}
