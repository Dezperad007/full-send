import "server-only";
import { createPublicKey, verify } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "@/lib/zod";
import { parseAbi } from "viem";
import { fcNotify } from "@/db/schema";
import { serverClient } from "@/lib/server/chain-client";

/**
 * Farcaster mini app server events (miniapp_added / miniapp_removed / notifications_enabled /
 * notifications_disabled). Each POST body is a JSON Farcaster Signature signed by the user's app key
 * (Ed25519). We verify the signature locally and confirm onchain (Optimism KeyRegistry, free public
 * RPC) that the key is an active key of that FID — no paid verifier.
 */
export const jfsSchema = z.object({ header: z.string().min(1), payload: z.string().min(1), signature: z.string().min(1) });
const headerSchema = z.object({ fid: z.number().int().positive(), type: z.literal("app_key"), key: z.string().regex(/^0x[0-9a-fA-F]{64}$/) });
const detailsSchema = z.object({ url: z.url().startsWith("https://"), token: z.string().min(1).max(256) });
export const eventSchema = z.discriminatedUnion("event", [
  z.object({ event: z.literal("miniapp_added"), notificationDetails: detailsSchema.optional() }),
  z.object({ event: z.literal("miniapp_removed") }),
  z.object({ event: z.literal("notifications_enabled"), notificationDetails: detailsSchema }),
  z.object({ event: z.literal("notifications_disabled") }),
  // legacy names some clients still send
  z.object({ event: z.literal("frame_added"), notificationDetails: detailsSchema.optional() }),
  z.object({ event: z.literal("frame_removed") }),
]);
export type FcEvent = z.infer<typeof eventSchema>;
export type VerifiedEvent = { fid: number; appKey: `0x${string}`; event: FcEvent };

const b64url = (s: string) => Buffer.from(s, "base64url");
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

/** Decode + verify the Ed25519 signature over "header.payload". Pure (no network) — unit tested. */
export function verifyJfs(body: unknown): VerifiedEvent | { error: string } {
  const j = jfsSchema.safeParse(body);
  if (!j.success) return { error: "Not a signed event" };
  let header: z.infer<typeof headerSchema>;
  let event: FcEvent;
  try {
    const h = headerSchema.safeParse(JSON.parse(b64url(j.data.header).toString("utf8")));
    if (!h.success) return { error: "Bad header" };
    header = h.data;
    const e = eventSchema.safeParse(JSON.parse(b64url(j.data.payload).toString("utf8")));
    if (!e.success) return { error: "Unknown event" };
    event = e.data;
  } catch {
    return { error: "Malformed event" };
  }
  const sig = b64url(j.data.signature);
  if (sig.length !== 64) return { error: "Bad signature" };
  const pub = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(header.key.slice(2), "hex")]), format: "der", type: "spki" });
  const ok = verify(null, Buffer.from(`${j.data.header}.${j.data.payload}`, "utf8"), pub, sig);
  if (!ok) return { error: "Bad signature" };
  return { fid: header.fid, appKey: header.key.toLowerCase() as `0x${string}`, event };
}

const KEY_REGISTRY = "0x00000000Fc1237824fb747aBDE0FF18990E59b7e" as const;
const keyAbi = parseAbi(["function keyDataOf(uint256 fid, bytes key) view returns (uint8 state, uint32 keyType)"]);

/** True when the key is an ADDED (state 1) Ed25519 (type 1) key of this FID in the Optimism KeyRegistry. */
export async function isActiveAppKey(fid: number, key: `0x${string}`): Promise<boolean> {
  const c = serverClient(10);
  if (!c) return false;
  const [state, keyType] = await c.readContract({ address: KEY_REGISTRY, abi: keyAbi, functionName: "keyDataOf", args: [BigInt(fid), key] });
  return state === 1 && keyType === 1;
}

export interface FcNotifyStore {
  save(fid: number, appKey: string, url: string, token: string): Promise<void>;
  remove(fid: number, appKey: string): Promise<void>;
  list(fid: number): Promise<{ url: string; token: string }[]>;
  removeToken?(fid: number, token: string): Promise<void>;
}

export function memoryFcNotifyStore(): FcNotifyStore {
  const m = new Map<string, { fid: number; appKey: string; url: string; token: string }>();
  return {
    async save(fid, appKey, url, token) { m.set(`${fid}:${appKey}`, { fid, appKey, url, token }); },
    async remove(fid, appKey) { m.delete(`${fid}:${appKey}`); },
    async list(fid) { return [...m.values()].filter((r) => r.fid === fid).map(({ url, token }) => ({ url, token })); },
    async removeToken(fid, token) {
      for (const [k, r] of m) if (r.fid === fid && r.token === token) m.delete(k);
    },
  };
}

let _s: FcNotifyStore | null = null;
export async function getFcNotifyStore(): Promise<FcNotifyStore | null> {
  if (_s) return _s;
  // eslint-disable-next-line @neynar/no-process-env
  if (!process.env.DATABASE_URL) return null;
  const { db } = await import("@/neynar-db-sdk/db");
  _s = {
    async save(fid, appKey, url, token) {
      await db.insert(fcNotify).values({ fid, appKey, url, token }).onConflictDoUpdate({ target: [fcNotify.fid, fcNotify.appKey], set: { url, token, updatedAt: new Date() } });
    },
    async remove(fid, appKey) { await db.delete(fcNotify).where(and(eq(fcNotify.fid, fid), eq(fcNotify.appKey, appKey))); },
    async list(fid) { return db.select({ url: fcNotify.url, token: fcNotify.token }).from(fcNotify).where(eq(fcNotify.fid, fid)); },
    async removeToken(fid, token) { await db.delete(fcNotify).where(and(eq(fcNotify.fid, fid), eq(fcNotify.token, token))); },
  };
  return _s;
}
export function _setFcNotifyStore(s: FcNotifyStore | null) { _s = s; }

/** Apply a verified event to the store. Pure given the store — unit tested. */
export async function applyEvent(store: FcNotifyStore, v: VerifiedEvent): Promise<"saved" | "removed" | "ignored"> {
  const e = v.event;
  if ((e.event === "miniapp_added" || e.event === "frame_added" || e.event === "notifications_enabled") && e.notificationDetails) {
    await store.save(v.fid, v.appKey, e.notificationDetails.url, e.notificationDetails.token);
    return "saved";
  }
  if (e.event === "miniapp_removed" || e.event === "frame_removed" || e.event === "notifications_disabled") {
    await store.remove(v.fid, v.appKey);
    return "removed";
  }
  return "ignored";
}
