"use client";

import { isScam } from "@/features/app/lib/risk";
import { useCallback } from "react";
import { useSetAtom } from "jotai";
import { screenAtom, type SwapPrefill } from "@/features/app/state/atoms";
import { useResolver } from "@/features/app/hooks/use-resolve";
import { uid } from "@/features/app/lib/format";
import { resolveAmount } from "@/features/app/lib/amounts";
import type { Intent } from "@/features/app/lib/intent";
import type { TokenAsset, TransferLine } from "@/features/app/lib/types";

type Amount = Intent["transfers"][number]["amount"];

function pickAsset(assets: TokenAsset[], symbol: string, chain: string | null | undefined): TokenAsset | undefined {
  const s = symbol.toUpperCase();
  // Copilot never drafts with a flagged scam/impostor token, even if it shares the symbol.
  const c = assets.filter((a) => a.symbol.toUpperCase() === s && (!chain || a.chain === chain) && !isScam(a));
  return c.sort((a, b) => b.valueUsd - a.valueUsd || b.balanceNum - a.balanceNum)[0];
}

const toAmount = (a: TokenAsset, amt: Amount) => resolveAmount(a, amt);

/**
 * Turns a Grok/local intent into a PREFILLED form. It never executes —
 * the user still reviews, sees the signature count, ticks confirm, and signs.
 */
export function useIntentRunner(assets: TokenAsset[]) {
  const setScreen = useSetAtom(screenAtom);
  const resolve = useResolver();

  return useCallback(
    async (intent: Intent): Promise<string[]> => {
      const problems: string[] = [];
      if (intent.action === "send" && intent.transfers.length) {
        const lines: TransferLine[] = [];
        for (const t of intent.transfers) {
          const a = pickAsset(assets, t.token, t.chain);
          if (!a) {
            problems.push(`You don't hold ${t.token}${t.chain ? ` on ${t.chain}` : ""}`);
            continue;
          }
          try {
            const recipient = await resolve(t.recipient);
            lines.push({
              id: uid(),
              asset: a,
              recipient,
              amount: toAmount(a, t.amount),
              toChain: t.toChain && t.toChain !== a.chain ? t.toChain : undefined,
            });
          } catch (e) {
            problems.push((e as Error).message);
          }
        }
        if (lines.length) setScreen({ name: "send", prefill: lines, note: intent.summary, schedule: intent.schedule ?? null });
        return problems;
      }
      if (intent.action === "swap" || intent.swapDust) {
        const amounts: Record<string, string> = {};
        let toSymbol = "USDC";
        let toChain: SwapPrefill["toChain"] = "same";
        if (intent.swapDust) {
          toSymbol = intent.swapDust.toToken;
          if (intent.swapDust.chain) toChain = intent.swapDust.chain;
          assets
            .filter((a) => a.valueUsd > 0.05 && a.valueUsd <= intent.swapDust!.maxUsd && a.symbol.toUpperCase() !== toSymbol.toUpperCase())
            .forEach((a) => {
              const v = resolveAmount(a, { type: "all" });
              if (v) amounts[a.id] = v;
            });
        }
        for (const s of intent.swaps) {
          const a = pickAsset(assets, s.token, s.chain);
          if (!a) {
            problems.push(`You don't hold ${s.token}`);
            continue;
          }
          amounts[a.id] = toAmount(a, s.amount);
          toSymbol = s.toToken;
          if (s.toChain) toChain = s.toChain;
        }
        if (Object.keys(amounts).length) setScreen({ name: "swap", prefill: { amounts, toSymbol, toChain }, note: intent.summary });
        else problems.push("Nothing matched to swap");
        return problems;
      }
      problems.push(intent.summary || "I couldn't turn that into an action.");
      return problems;
    },
    [assets, resolve, setScreen],
  );
}
