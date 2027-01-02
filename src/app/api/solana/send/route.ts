import { NextResponse } from "next/server";
import { z } from "@/lib/zod";
import { guard } from "@/lib/server/guard";
import { solRpc } from "@/lib/server/solana-rpc";

export const dynamic = "force-dynamic";

const body = z.object({ tx: z.string().regex(/^[A-Za-z0-9+/=]{100,2000}$/) });

/**
 * Broadcasts a transaction the USER already signed in their wallet after reviewing it.
 * The server holds no Solana keys and cannot alter a signed tx (any change breaks the signature).
 */
export async function POST(req: Request) {
  const blocked = await guard(req, "sol-send", 10);
  if (blocked) return blocked;
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid transaction" }, { status: 400 });
  try {
    const sig = await solRpc<string>("sendTransaction", [p.data.tx, { encoding: "base64", preflightCommitment: "confirmed", maxRetries: 3 }]);
    return NextResponse.json({ signature: sig });
  } catch (e) {
    return NextResponse.json({ error: `Solana rejected the transaction: ${String((e as Error).message).slice(0, 140)}` }, { status: 422 });
  }
}
