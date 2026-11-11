import type { Address, TokenAsset, TransferLine } from "@/features/app/lib/types";

/** Validate the share-extension params Farcaster appends to castShareUrl. Pure — unit tested. */
export function parseCastShare(sp: URLSearchParams | Record<string, string | string[] | undefined>): { castFid: number; castHash: string | null } | null {
  const get = (k: string) => (sp instanceof URLSearchParams ? sp.get(k) : (Array.isArray(sp[k]) ? sp[k]?.[0] : sp[k])) ?? null;
  const fid = Number(get("castFid") ?? get("tip"));
  if (!Number.isInteger(fid) || fid <= 0 || fid > 2 ** 32) return null;
  const hash = get("castHash") ?? get("cast");
  return { castFid: fid, castHash: hash && /^0x[0-9a-fA-F]{40}$/.test(hash) ? hash.toLowerCase() : null };
}

/** Where /share sends people: the app with the tip prefill (never sends anything by itself). */
export function shareTarget(sp: URLSearchParams | Record<string, string | string[] | undefined>): string {
  const p = parseCastShare(sp);
  if (!p) return "/";
  return `/?tip=${p.castFid}${p.castHash ? `&cast=${p.castHash}` : ""}`;
}

/** Best asset to tip with: USDC on Base, then any USDC, then ETH on Base, then the biggest spendable holding. */
export function pickTipAsset(assets: TokenAsset[]): TokenAsset | null {
  const ok = assets.filter((a) => !a.viewOnly && !a.spam && a.balanceNum > 0);
  return (
    ok.find((a) => a.symbol === "USDC" && a.chainId === 8453) ??
    ok.find((a) => a.symbol === "USDC") ??
    ok.find((a) => a.isNative && a.chainId === 8453) ??
    [...ok].sort((a, b) => b.valueUsd - a.valueUsd)[0] ??
    null
  );
}

export function tipLine(fid: number, to: Address, asset: TokenAsset, id: string): TransferLine {
  return { id, asset, amount: "", recipient: { input: `fid:${fid}`, address: to, label: `FID ${fid} (${to.slice(0, 6)}…${to.slice(-4)})`, source: "farcaster", fid } };
}
