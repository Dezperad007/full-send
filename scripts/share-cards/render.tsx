/**
 * Renders every share-card variant with sample data to PNG (no server, no DB, no network).
 * Run: npx tsx scripts/share-cards/render.tsx [outDir]   (default /workspace/share-cards-v345)
 */
import fs from "node:fs";
import path from "node:path";
import { ImageResponse } from "next/og";
import { cardFonts, localLogo, ShareCard, type CardData } from "@/lib/server/share-card";
import type { ChainKey } from "@/features/app/lib/chains";

const out = process.argv[2] ?? "/workspace/share-cards-v345";
fs.mkdirSync(out, { recursive: true });
const chainLogos = (cs: ChainKey[]) => Object.fromEntries(cs.map((c) => [c, localLogo(`chain-${c}`) ?? undefined])) as CardData["logos"]["chain"];
const tok = (s: string) => localLogo(`token-${s}`) ?? undefined;
const base: Omit<CardData, "logos" | "kind"> = { count: 1, chains: ["base"], target: null, from: [], dest: null, cad: null, usd: null, host: "full-send.tech" };
const mk = (kind: CardData["kind"], o: Partial<CardData>, from: string[] = [], target?: string): CardData => {
  const d = { ...base, kind, from, ...o } as CardData;
  const cs = [...new Set([...d.chains, ...(d.dest ? [d.dest] : [])])];
  return { ...d, logos: { chain: chainLogos(cs), target: target ? tok(target) : undefined, from: Object.fromEntries(from.map((s) => [s, tok(s)!]).filter((x) => x[1])) } };
};

export const VARIANTS: { name: string; label: string; d: CardData }[] = [
  { name: "01-home-default", label: "Home / default OG", d: mk("brand", { chains: ["base", "ethereum", "arbitrum"] }) },
  { name: "02-send-single", label: "Send · 1 recipient", d: mk("send", { count: 1, chains: ["base"] }) },
  { name: "03-send-batch", label: "Batch send · 3 recipients · 2 chains", d: mk("send", { count: 3, chains: ["base", "ethereum"] }) },
  { name: "04-send-batch-amount", label: "Batch send · 12 recipients · amount opt-in", d: mk("send", { count: 12, chains: ["base", "arbitrum", "optimism"], usd: 1240 }) },
  { name: "05-send-many", label: "Multi-wallet send · 28 recipients · 5 chains", d: mk("send", { count: 28, chains: ["base", "ethereum", "arbitrum", "optimism", "polygon"] }) },
  { name: "06-send-zora", label: "Send on Zora (Zora orb)", d: mk("send", { count: 4, chains: ["zora"] }) },
  { name: "07-sweep-swap", label: "Sweep / swap · 4 tokens → ETH", d: mk("swap", { count: 4, chains: ["base"], target: "ETH" }, ["USDC", "DAI", "USDT", "WBTC"], "ETH") },
  { name: "08-swap-amount", label: "Swap · 2 tokens → USDC · amount", d: mk("swap", { count: 2, chains: ["base", "arbitrum"], target: "USDC", usd: 312.4 }, ["ETH", "DAI"], "USDC") },
  { name: "09-trade", label: "Trade / buy", d: mk("trade", { chains: ["base"], target: "ETH" }, [], "ETH") },
  { name: "10-bridge", label: "Bridge · Base → Arbitrum", d: mk("bridge", { chains: ["base"], dest: "arbitrum", target: "USDC" }, [], "USDC") },
  { name: "11-plan-weekly", label: "Scheduled send · weekly · 2 recipients · next run", d: mk("plan", { count: 2, chains: ["base"], cad: "weekly", nx: "2026-11-19" }) },
  { name: "12-plan-monthly", label: "Scheduled send · monthly · 6 recipients · amount", d: mk("plan", { count: 6, chains: ["base", "optimism"], cad: "monthly", usd: 2400, nx: "2026-12-01" }) },
  { name: "13-plan-daily", label: "Scheduled send · daily (no date)", d: mk("plan", { count: 1, chains: ["base"], cad: "daily" }) },
  { name: "14-plan-once", label: "Scheduled send · one date", d: mk("plan", { count: 3, chains: ["ethereum"], cad: "once", nx: "2026-12-24" }) },
  { name: "15-receipt-send", label: "Public receipt · send", d: mk("send", { count: 3, chains: ["base", "ethereum"], ref: "7F3A-91C2" }) },
  { name: "16-receipt-swap", label: "Public receipt · swap · amount shown", d: mk("swap", { count: 2, chains: ["base"], target: "ETH", usd: 85.5, ref: "B04E-5D17" }, ["USDC", "DAI"], "ETH") },
  { name: "17-request", label: "Payment request", d: mk("request", { chains: ["base"], amount: "25", sym: "USDC", payee: "0x6593…c700" }, [], "USDC") },
  { name: "18-request-split", label: "Split request · your share 1 of 4", d: mk("request", { chains: ["base"], amount: "12.5", sym: "USDC", payee: "0x3da5…df16", split: 4 }, [], "USDC") },
  { name: "19-milestone", label: "Milestone · 100 sends", d: mk("milestone", { count: 100, chains: ["base", "ethereum", "arbitrum", "optimism"] }) },
  { name: "20-invite", label: "Invite / referral (proposed)", d: mk("invite", { chains: ["base", "ethereum", "arbitrum"] }) },
];

async function render(d: CardData, w: number, h: number) {
  const res = new ImageResponse(<ShareCard d={d} w={w} h={h} />, { width: w, height: h, fonts: cardFonts() });
  return Buffer.from(await res.arrayBuffer());
}

(async () => {
  const only = process.argv[3];
  for (const v of VARIANTS) {
    if (only && !v.name.startsWith(only)) continue;
    for (const [tag, h] of [["og", 630], ["embed", 800]] as const) {
      fs.writeFileSync(path.join(out, `${v.name}.${tag}.png`), await render(v.d, 1200, h));
    }
    console.log("ok", v.name);
  }
  fs.writeFileSync(path.join(out, "variants.json"), JSON.stringify(VARIANTS.map((v) => ({ name: v.name, label: v.label })), null, 1));
})();
