import { serverRpcOverride, privateConfig } from "@/config/private-config";
import { RPC_OVERRIDES } from "@/config/client-env";
import { NextResponse } from "next/server";
import { guard } from "@/lib/server/guard";
import { createPublicClient, fallback, getAddress, http, isAddress } from "viem";
import { mainnet } from "viem/chains";
import { normalize } from "viem/ens";

export const dynamic = "force-dynamic";

const client = createPublicClient({
  chain: mainnet,
  transport: fallback(
    [serverRpcOverride("ethereum"), RPC_OVERRIDES.ethereum, "https://ethereum-rpc.publicnode.com", "https://eth.llamarpc.com", "https://cloudflare-eth.com"]
      .filter((u): u is string => !!u)
      .map((u) => http(u, { timeout: 8_000 })),
  ),
});

export type ResolveResult = {
  input: string;
  address: `0x${string}`;
  label: string;
  source: "address" | "ens" | "basename" | "farcaster";
  pfpUrl?: string | null;
  fid?: number;
};

type NeynarUser = {
  fid: number;
  username: string;
  display_name?: string;
  pfp_url?: string;
  custody_address?: string;
  verified_addresses?: { eth_addresses?: string[]; primary?: { eth_address?: string | null } };
};

async function resolveFarcaster(handle: string): Promise<ResolveResult | null> {
  if (!privateConfig.neynarApiKey) return null;
  const res = await fetch(
    `https://api.neynar.com/v2/farcaster/user/by_username?username=${encodeURIComponent(handle)}`,
    { headers: { "x-api-key": privateConfig.neynarApiKey }, signal: AbortSignal.timeout(8000) },
  );
  if (!res.ok) return null;
  const { user } = (await res.json()) as { user?: NeynarUser };
  if (!user) return null;
  const addr =
    user.verified_addresses?.primary?.eth_address ??
    user.verified_addresses?.eth_addresses?.[0] ??
    user.custody_address;
  if (!addr || !isAddress(addr)) return null;
  return {
    input: `@${handle}`,
    address: getAddress(addr),
    label: `@${user.username}`,
    source: "farcaster",
    pfpUrl: user.pfp_url ?? null,
    fid: user.fid,
  };
}

export async function GET(req: Request) {
  const blocked = await guard(req, "resolve", 90);
  if (blocked) return blocked;
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (!q || q.length > 100) return NextResponse.json({ error: "Missing query" }, { status: 400 });

  try {
    if (isAddress(q)) {
      const a = getAddress(q);
      return NextResponse.json({ input: q, address: a, label: `${a.slice(0, 6)}…${a.slice(-4)}`, source: "address" } satisfies ResolveResult);
    }
    if (/\.[a-z]{2,}$/i.test(q) && !q.startsWith("@")) {
      let name: string;
      // "jesse.base" shorthand → jesse.base.eth (Basenames resolve via ENS CCIP-read on mainnet).
      const full = /\.base$/i.test(q) ? `${q}.eth` : q;
      try {
        name = normalize(full);
      } catch {
        return NextResponse.json({ error: "Invalid ENS name" }, { status: 400 });
      }
      const addr = await client.getEnsAddress({ name });
      if (!addr) return NextResponse.json({ error: `${q} has no address` }, { status: 404 });
      return NextResponse.json({ input: q, address: addr, label: name, source: name.endsWith(".base.eth") ? "basename" : "ens" } satisfies ResolveResult);
    }
    const handle = q.replace(/^@/, "").toLowerCase();
    if (/^[a-z0-9][a-z0-9-.]{0,30}$/.test(handle)) {
      if (!privateConfig.neynarApiKey) {
        return NextResponse.json({ error: "Farcaster lookup needs NEYNAR_API_KEY" }, { status: 503 });
      }
      const r = await resolveFarcaster(handle);
      if (r) return NextResponse.json(r);
      return NextResponse.json({ error: `@${handle} not found or has no wallet` }, { status: 404 });
    }
    return NextResponse.json({ error: "Not an address, ENS, or Farcaster name" }, { status: 400 });
  } catch (err) {
    console.warn("[resolve]", q, err instanceof Error ? err.message.slice(0, 300) : err);
    return NextResponse.json({ error: "Lookup failed" }, { status: 502 });
  }
}
