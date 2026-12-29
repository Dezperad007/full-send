import { sessionToken } from "@/features/app/lib/schedule-api";
import { CHAINS, type ChainKey } from "@/features/app/lib/chains";
import type { ExecLine } from "@/features/app/lib/types";

export type TrackSubmit = {
  hash: string;
  kind: "send" | "swap" | "bridge" | "earn_deposit" | "earn_withdraw";
  chainId: number;
  toChainId?: number | null;
  symbol?: string | null;
  toSymbol?: string | null;
  bridge?: string | null;
  etaMs?: number | null;
};

/** Fire-and-forget: tell the server a tx was just submitted so it can watch after this tab is gone. Never throws. */
export function trackSubmitted(account: string | undefined, rec: TrackSubmit) {
  if (!account || !rec.hash) return;
  const t = sessionToken(account);
  if (!t) return;
  void fetch("/api/tx/track", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${t}` },
    body: JSON.stringify(rec),
    keepalive: true,
  }).catch(() => undefined);
}

/** Map a finished exec line onto a track record (skips approvals and fee legs). */
export function trackFromLine(account: string | undefined, line: ExecLine, mode: "send" | "swap") {
  if (!line.hash || line.kind === "approve" || line.kind === "fee") return;
  const chainId = CHAINS[line.chain as ChainKey]?.id;
  if (!chainId && !line.bridge) return;
  const kind: TrackSubmit["kind"] = line.bridge || line.kind === "bridge" ? "bridge" : line.kind === "swap" || mode === "swap" ? "swap" : "send";
  const fromId = line.bridge?.fromChainId ?? chainId;
  if (!fromId) return;
  trackSubmitted(account, {
    hash: line.hash,
    kind,
    chainId: fromId,
    toChainId: line.bridge?.toChainId ?? null,
    symbol: line.trade?.inSymbol ?? null,
    toSymbol: line.trade?.outSymbol ?? null,
    bridge: line.bridge?.bridge ?? null,
    etaMs: line.bridge?.etaSec ? Math.round(line.bridge.etaSec * 1000) : null,
  });
}
