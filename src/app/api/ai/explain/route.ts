import { NextResponse } from "next/server";
import { guard } from "@/lib/server/guard";
import { z } from "@/lib/zod";
import { AiUnavailableError, grokText } from "@/lib/server/xai";

export const dynamic = "force-dynamic";

const reqSchema = z.object({
  mode: z.enum(["send", "swap", "review"]),
  lines: z
    .array(z.object({ label: z.string().max(200), chain: z.string(), status: z.string().optional(), hash: z.string().optional(), kind: z.string().optional() }))
    .min(1)
    .max(60),
  signatures: z.number().int().min(0).max(100).optional(),
});

export async function POST(req: Request) {
  const blocked = await guard(req, "ai-explain", 15);
  if (blocked) return blocked;
  const parsed = reqSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const d = parsed.data;
  try {
    const text = await grokText({
      system:
        "Explain a batch of blockchain transactions to a non-expert in plain English: what each step does (transfer, token approval, swap, fee), which chain, what the user ends up with, and any risks (approvals, slippage, irreversible sends, wrong recipient). For a 'review' explain what WILL happen if they confirm. Max 120 words, short bullet points with '•'. No markdown headers.",
      user: JSON.stringify(d),
      maxOutputTokens: 500,
    });
    return NextResponse.json({ text, source: "grok" });
  } catch (e) {
    const fallback = [
      `• ${d.lines.length} ${d.mode === "swap" ? "swap step(s)" : "transfer(s)"} across ${new Set(d.lines.map((l) => l.chain)).size} chain(s).`,
      ...d.lines.slice(0, 8).map((l) => `• ${l.label} on ${l.chain}${l.status ? ` — ${l.status}` : ""}`),
      "• On-chain transfers are irreversible; double-check recipients.",
    ].join("\n");
    return NextResponse.json({
      text: fallback,
      source: "local",
      note: e instanceof AiUnavailableError ? "Add XAI_API_KEY for Grok explanations" : "Grok unavailable",
    });
  }
}
