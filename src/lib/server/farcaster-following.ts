import "server-only";
import { farcasterAddresses } from "@/lib/server/farcaster-addresses";

export type FollowUser = { fid: number; username: string; displayName: string; pfp: string | null; address: `0x${string}` | null };
export type FollowPage = { fid: number; username: string | null; users: FollowUser[]; next: string | null };

const API = "https://api.farcaster.xyz/v2";
const get = async (path: string) => {
  const r = await fetch(`${API}${path}`, { signal: AbortSignal.timeout(6_000), headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`farcaster ${r.status}`);
  return r.json() as Promise<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any -- public API JSON, fields picked below
};

/** "@dwr", "dwr", "dwr.eth" or "3" → fid. Public Farcaster client API: no key, no cost. */
export async function resolveFid(q: string): Promise<{ fid: number; username: string | null }> {
  const t = q.trim().replace(/^@/, "");
  if (/^\d{1,10}$/.test(t)) return { fid: Number(t), username: null };
  if (!/^[a-z0-9][a-z0-9.-]{0,31}$/i.test(t)) throw new Error("Enter a Farcaster username or FID");
  const j = await get(`/user-by-username?username=${encodeURIComponent(t)}`);
  const u = j.result?.user;
  if (!u?.fid) throw new Error("No Farcaster account with that name");
  return { fid: Number(u.fid), username: String(u.username ?? t) };
}

/** One page (≤ 25) of who an account follows, each with their primary verified Ethereum address when they have one. */
export async function followingPage(q: string, cursor?: string | null): Promise<FollowPage> {
  const { fid, username } = await resolveFid(q);
  const j = await get(`/following?fid=${fid}&limit=25${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
  const raw = (j.result?.users ?? []) as { fid: number; username?: string; displayName?: string; pfp?: { url?: string } }[];
  const users: FollowUser[] = new Array(raw.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(5, raw.length) }, async () => {
    while (i < raw.length) {
      const k = i++;
      const u = raw[k];
      let address: FollowUser["address"] = null;
      try { address = (await farcasterAddresses({ fid: u.fid })).evm[0] ?? null; } catch { /* leave null: shown as "no wallet" */ }
      users[k] = { fid: u.fid, username: u.username ?? `fid${u.fid}`, displayName: u.displayName ?? u.username ?? `fid${u.fid}`, pfp: u.pfp?.url ?? null, address };
    }
  }));
  const next = typeof j.next?.cursor === "string" && j.next.cursor.length < 400 ? j.next.cursor : null;
  return { fid, username, users, next };
}
