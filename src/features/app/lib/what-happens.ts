/** Plain-English "what will happen" line for the review step: send, batch, swap, bridge. Pure — unit tested. */
import { CHAINS, chainById } from "@/features/app/lib/chains";
import type { ChainBatch } from "@/features/app/lib/calls";
import { fmtUsd } from "@/features/app/lib/format";

type Mode = "send" | "swap";
const list = (xs: string[], max = 3) => (xs.length <= max ? xs : [...xs.slice(0, max), `${xs.length - max} more`]).reduce((s, x, i, a) => s + (i === 0 ? "" : i === a.length - 1 ? " and " : ", ") + x, "");

export function whatWillHappen(o: { mode: Mode; batches: ChainBatch[]; totalUsd: number; signatures?: number | null; recipientCount?: number }): string {
  const calls = o.batches.flatMap((b) => b.calls.filter((c) => c.kind !== "approve" && c.kind !== "fee").map((c) => ({ ...c, chain: chainById(b.chainId)?.name ?? CHAINS[b.chain]?.name ?? "that chain" })));
  if (!calls.length) return o.mode === "send" ? "Nothing to send yet." : "Nothing to swap yet.";
  const usd = o.totalUsd > 0 ? ` (about ${fmtUsd(o.totalUsd)})` : "";
  const chains = [...new Set(o.batches.map((b) => chainById(b.chainId)?.name ?? CHAINS[b.chain]?.name ?? "").filter(Boolean))];
  const where = chains.length === 1 ? ` on ${chains[0]}` : chains.length > 1 ? ` across ${list(chains)}` : "";
  const taps = o.signatures && o.signatures > 0 ? ` You'll approve ${o.signatures === 1 ? "once" : `${o.signatures} times`} in your wallet.` : "";
  const bridges = calls.filter((c) => c.kind === "bridge");
  if (o.mode === "send") {
    const parts = calls.map((c) => c.label.replace(/ → /, " to ").replace(/ \((\w+)\)$/, ""));
    const batch = calls.length > 1 ? `, as one batch of ${calls.length}` : "";
    const hop = bridges.length ? " Part of it is bridged to another chain on the way." : "";
    return `You're sending ${list(parts)}${usd}${where}${batch}.${hop}${taps} Transfers can't be undone.`;
  }
  const swaps = calls.filter((c) => c.kind === "swap" || c.kind === "bridge");
  const parts = swaps.map((c) => c.label.replace(/ → /, " into "));
  const onlyBridge = swaps.length > 0 && swaps.every((c) => c.kind === "bridge") && swaps.every((c) => /→\s*(\S+)/.test(c.label) && c.label.split("→")[0].trim().split(" ").pop() === c.label.split("→")[1].trim().split(" ")[0]);
  if (onlyBridge) {
    const dest = bridges[0]?.bridge ? chainById(bridges[0].bridge.toChainId)?.name : undefined;
    return `You're moving ${list(parts.map((p) => p.replace(/ into .*/, "")))}${usd}${dest ? ` to ${dest}` : " to another chain"}. It stays in your wallet; bridges can take a few minutes.${taps}`;
  }
  return `You're swapping ${list(parts.length ? parts : calls.map((c) => c.label))}${usd}${where}. What you get lands back in your own wallet — nobody else is paid.${bridges.length ? " Part of it crosses chains, which can take a few minutes." : ""}${taps}`;
}
