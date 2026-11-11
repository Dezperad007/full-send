"use client";

import { useAtomValue } from "jotai";
import { useCallback } from "react";
import { loadFcSdk } from "@/features/app/lib/fc-sdk";
import { environmentAtom } from "@/features/app/state/atoms";
import { castUrl } from "@/features/app/lib/share-url";

/** Share: Farcaster composeCast inside mini apps; Web Share / compose links elsewhere. */
export function useShareResult() {
  const env = useAtomValue(environmentAtom);
  return useCallback(
    async (text: string, embedUrl: string) => {
      if (env.canCast) {
        try {
          await (await loadFcSdk()).actions.composeCast({ text, embeds: [castUrl(embedUrl)] });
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
      const url = `https://farcaster.xyz/~/compose?text=${encodeURIComponent(text)}&embeds[]=${encodeURIComponent(castUrl(embedUrl))}`;
      window.open(url, "_blank", "noopener,noreferrer");
      return "web" as const;
    },
    [env.canCast],
  );
}
