import { NextResponse } from "next/server";
import { guard } from "@/lib/server/guard";
import { z } from "@/lib/zod";
import { AiUnavailableError, extractJson, grokText } from "@/lib/server/xai";

export const dynamic = "force-dynamic";

const reqSchema = z.object({
  portfolio: z
    .array(z.object({ symbol: z.string(), chain: z.string(), balance: z.number(), valueUsd: z.number() }))
    .max(200),
});

const outSchema = z.object({
  headline: z.string().max(140),
  insights: z
    .array(z.object({ title: z.string().max(60), body: z.string().max(260), command: z.string().max(160).nullable().optional() }))
    .max(4),
});

export type InsightsResponse = z.infer<typeof outSchema> & { source: "grok" | "local" };

function local(p: z.infer<typeof reqSchema>["portfolio"]): InsightsResponse {
  const total = p.reduce((s, a) => s + a.valueUsd, 0);
  const dust = p.filter((a) => a.valueUsd > 0 && a.valueUsd < 5);
  const byChain = new Map<string, number>();
  p.forEach((a) => byChain.set(a.chain, (byChain.get(a.chain) ?? 0) + a.valueUsd));
  const top = [...byChain.entries()].sort((a, b) => b[1] - a[1])[0];
  const stable = p.filter((a) => /USD|DAI/i.test(a.symbol)).reduce((s, a) => s + a.valueUsd, 0);
  const insights: InsightsResponse["insights"] = [];
  if (top && total > 0)
    insights.push({ title: "Chain mix", body: `${Math.round((top[1] / total) * 100)}% of your value sits on ${top[0]}.` });
  if (total > 0)
    insights.push({ title: "Stablecoins", body: `${Math.round((stable / total) * 100)}% of the portfolio is in stablecoins.` });
  if (dust.length)
    insights.push({
      title: "Dust",
      body: `${dust.length} small balances under $5 could be swept into one token.`,
      command: "swap all dust under $5 to USDC on base",
    });
  return { headline: `Tracking ${p.length} assets across ${byChain.size} chains.`, insights, source: "local" };
}

export async function POST(req: Request) {
  const blocked = await guard(req, "ai-insights", 10);
  if (blocked) return blocked;
  const parsed = reqSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  try {
    const text = await grokText({
      system: `You are a sharp, concise on-chain portfolio analyst inside the Full Send app. Given holdings (symbol, chain, balance, USD value), return JSON {"headline": string, "insights": [{"title": string, "body": string, "command": string|null}]} with at most 4 insights covering concentration, chain spread, dust/cleanup, stablecoin ratio, or gas efficiency. "command" is an optional natural-language command the user could run in the app (e.g. "swap all dust under $3 to USDC on base"). No financial advice disclaimers beyond one short clause; never tell the user to buy a specific asset.`,
      user: JSON.stringify(parsed.data.portfolio.slice(0, 80)),
      json: true,
      maxOutputTokens: 900,
    });
    const out = outSchema.parse(extractJson(text));
    return NextResponse.json({ ...out, source: "grok" } satisfies InsightsResponse);
  } catch (e) {
    const res = local(parsed.data.portfolio);
    if (!(e instanceof AiUnavailableError)) res.headline += " (Grok unavailable — basic view)";
    return NextResponse.json(res);
  }
}
