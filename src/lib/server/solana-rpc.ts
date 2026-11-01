import "server-only";
import { privateConfig } from "@/config/private-config";
import { TOKEN_2022 } from "@/features/app/lib/solana";
import type { SolAsset } from "@/features/app/lib/solana";

const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const KNOWN_MINTS: Record<string, string> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "USDC",
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT",
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: "JUP",
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: "BONK",
};

export const solanaRpcUrl = () => privateConfig.solanaRpcUrl;

export async function solRpc<T>(method: string, params: unknown[], url = solanaRpcUrl()): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(10_000) });
  const b = (await r.json().catch(() => ({}))) as { result?: T; error?: { message?: string } };
  if (!r.ok || b.error || b.result === undefined) throw new Error(b.error?.message ?? `Solana RPC ${r.status}`);
  return b.result;
}

type ParsedAcct = { account: { data: { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number } } } } } };

export async function solanaBalances(owner: string): Promise<SolAsset[]> {
  const [bal, spl, t22] = await Promise.all([
    solRpc<{ value: number }>("getBalance", [owner, { commitment: "confirmed" }]),
    solRpc<{ value: ParsedAcct[] }>("getTokenAccountsByOwner", [owner, { programId: TOKEN }, { encoding: "jsonParsed", commitment: "confirmed" }]),
    solRpc<{ value: ParsedAcct[] }>("getTokenAccountsByOwner", [owner, { programId: TOKEN_2022 }, { encoding: "jsonParsed", commitment: "confirmed" }]).catch(() => ({ value: [] as ParsedAcct[] })),
  ]);
  const out: SolAsset[] = [{ mint: null, symbol: "SOL", decimals: 9, raw: String(bal.value), program: "native" }];
  const add = (list: ParsedAcct[], program: SolAsset["program"]) => {
    const by = new Map<string, SolAsset>();
    for (const a of list) {
      const i = a.account.data.parsed.info;
      if (i.tokenAmount.amount === "0") continue;
      const prev = by.get(i.mint);
      by.set(i.mint, { mint: i.mint, symbol: KNOWN_MINTS[i.mint] ?? `${i.mint.slice(0, 4)}…`, decimals: i.tokenAmount.decimals, raw: String(BigInt(prev?.raw ?? "0") + BigInt(i.tokenAmount.amount)), program });
    }
    out.push(...by.values());
  };
  add(spl.value, "spl");
  add(t22.value, "token2022");
  return out;
}

const WSOL = "So11111111111111111111111111111111111111112";
type JupToken = { id: string; symbol?: string; name?: string; icon?: string; usdPrice?: number };

/** Names, logos and USD prices from Jupiter's keyless token API (best effort — never throws). */
export async function enrichSolana(assets: SolAsset[]): Promise<SolAsset[]> {
  const ids = [...new Set(assets.map((a) => a.mint ?? WSOL))].slice(0, 100);
  let meta = new Map<string, JupToken>();
  try {
    const r = await fetch(`https://lite-api.jup.ag/tokens/v2/search?query=${ids.join(",")}`, { signal: AbortSignal.timeout(4_000) });
    if (r.ok) meta = new Map(((await r.json()) as JupToken[]).map((t) => [t.id, t]));
  } catch {
    /* unpriced is fine */
  }
  return assets.map((a) => {
    const m = meta.get(a.mint ?? WSOL);
    if (!m) return a;
    return { ...a, symbol: a.mint ? (m.symbol ?? a.symbol).slice(0, 16) : "SOL", name: a.mint ? m.name : "Solana", priceUsd: m.usdPrice ?? 0, logo: m.icon ?? null };
  });
}
