import { ImageResponse } from "next/og";
import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { formatUnits } from "viem";
import { privateConfig } from "@/config/private-config";
import { publicConfig } from "@/config/public-config";
import { chainById, type ChainKey } from "@/features/app/lib/chains";
import { parseLaunch } from "@/features/app/lib/launch";
import { clientIp, rateLimited } from "@/lib/server/guard";
import { verifyLink } from "@/lib/server/links";
import { cardFonts, localLogo, localAsset, resolveLogos, ShareCard, type CardData } from "@/lib/server/share-card";

export const runtime = "nodejs";

/** Short, non-reversible reference shown on receipt cards ("7F3A-91C2"): a hash of owner+id, never the id itself. */
const receiptRef = (o: string, id: string) => { const h = createHash("sha256").update(`${o}:${id}`).digest("hex").slice(0, 8).toUpperCase(); return `${h.slice(0, 4)}-${h.slice(4)}`; };

// Warm the instance on import: fonts + bundled logos are read once and memoised.
cardFonts();
for (const c of ["base", "ethereum", "arbitrum", "optimism", "polygon"]) localLogo(`chain-${c}`);
for (const k of ["send", "swap", "trade", "bridge", "plan", "milestone", "request", "brand"]) localAsset("bg", `bg-${k}-800`, "jpeg");
localLogo("orb-brand"); localLogo("orb-zora");

/** Deterministic from the (strictly-shaped) query → cache hard at the CDN. */
const CACHE = { "cache-control": "public, max-age=3600", "cdn-cache-control": "public, s-maxage=2592000, stale-while-revalidate=604800" };

export async function GET(request: NextRequest, { params }: { params: Promise<{ type: string }> }) {
  const { type } = await params;
  // Rendering is CPU-heavy; CDN hits never reach here, so this only caps cache-busting floods.
  if (await rateLimited(`og:${clientIp(request)}`, 120)) return new Response(null, { status: 429, headers: { "retry-after": "60" } });
  const sp = request.nextUrl.searchParams;
  const host = new URL(publicConfig.homeUrl).host;
  const origin = publicConfig.homeUrl;

  let base: Omit<CardData, "logos" | "host"> = { kind: "brand", count: 1, chains: ["base", "ethereum", "arbitrum"] as ChainKey[], target: null, from: [], dest: null, cad: null, usd: null, nx: null, ref: null };
  let ta: { c: string; a: string } | null = null;
  let cacheable = true;

  if (type === "launch") {
    const c = parseLaunch(sp);
    base = { kind: c.k, count: c.count, chains: c.chains, target: c.target, from: c.from, dest: c.dest, cad: c.cad, usd: c.usd, nx: c.nx, sg: c.sg, ref: null };
    ta = c.ta;
  } else if (type === "send" || type === "swap") {
    // Legacy params (old casts). Strictly shaped; recipient is never drawn.
    const n = parseInt(sp.get("count") ?? "1", 10);
    const t = (sp.get("target") ?? "").toUpperCase();
    base = { ...base, kind: type, count: Number.isFinite(n) ? Math.min(Math.max(1, n), 999) : 1, chains: [], target: /^[A-Z0-9]{1,10}$/.test(t) ? t : type === "swap" ? "ETH" : null };
  } else if (type === "invite") {
    base = { ...base, kind: "invite" };
  } else if (type === "request") {
    cacheable = false;
    const chk = verifyLink(privateConfig.linkSecret, sp.get("t") ?? "");
    if (chk.ok) {
      const p = chk.payload;
      const amt = Number(formatUnits(BigInt(p.amt), p.dec));
      const amount = amt >= 1000 ? amt.toLocaleString("en-US", { maximumFractionDigits: 0 }) : String(Number(amt.toPrecision(6)));
      const ck = chainById(p.chainId)?.key as ChainKey | undefined;
      base = { ...base, kind: "request", chains: ck ? [ck] : [], amount: amount.slice(0, 12), sym: /^[A-Za-z0-9.]{1,10}$/.test(p.sym) ? p.sym.toUpperCase() : "TOKEN", payee: `${p.to.slice(0, 6)}…${p.to.slice(-4)}`, split: p.n };
    }
  } else if (type === "receipt") {
    cacheable = false;
    const { verifyReceipt } = await import("@/lib/server/receipts");
    const chk = verifyReceipt(privateConfig.linkSecret, sp.get("t") ?? "");
    if (chk.ok) {
      const { getWalletDataStore } = await import("@/lib/server/wallet-data-store");
      const store = await getWalletDataStore();
      const hit = store ? await store.get(chk.payload.o, "history", chk.payload.id) : null;
      const h = hit?.data as { mode?: string; totalUsd?: number; confirmations?: number; lines?: { chain?: string }[] } | undefined;
      if (h) {
        const chains = [...new Set((h.lines ?? []).map((l) => l.chain).filter(Boolean))] as ChainKey[];
        base = { ...base, kind: h.mode === "swap" ? "swap" : "send", count: Math.min((h.lines ?? []).length || 1, 99), chains: chains.length ? chains : ["base"], usd: typeof h.totalUsd === "number" ? h.totalUsd : null, sg: Number.isInteger(h.confirmations) && h.confirmations! >= 1 && h.confirmations! <= 99 ? h.confirmations! : null, ref: receiptRef(chk.payload.o, chk.payload.id) };
      }
    }
  }

  const logos = await resolveLogos(base, origin, ta);
  const h = sp.get("ar") === "og" || type === "og" ? 630 : 800; // 3:2 by default (Farcaster embeds); ?ar=og → 1.91:1
  return new ImageResponse(<ShareCard d={{ ...base, logos, host }} w={1200} h={h} />, {
    width: 1200,
    height: h,
    fonts: cardFonts(),
    headers: cacheable ? CACHE : { "cache-control": "private, max-age=300" },
  });
}
