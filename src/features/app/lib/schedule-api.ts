"use client";

import type { Address } from "@/features/app/lib/types";

/** Thin client for /api/auth + /api/schedules. The session is a short-lived bearer token kept in sessionStorage. */
const key = (a: string) => `sendit:sess:${a.toLowerCase()}`;

export function sessionToken(address: string): string | null {
  try { return sessionStorage.getItem(key(address)); } catch { return null; }
}

export async function signIn(address: Address, chainId: number, signMessage: (m: string) => Promise<`0x${string}`>): Promise<string> {
  const n = await fetch("/api/auth/nonce", { cache: "no-store" });
  if (!n.ok) throw new Error(((await n.json().catch(() => ({}))) as { error?: string }).error ?? "Sign-in unavailable");
  const { nonce } = (await n.json()) as { nonce: string };
  const message = [
    `${location.host} wants you to sign in to Full Send with your wallet.`,
    `Address: ${address}`,
    `Purpose: sign in to manage scheduled sends and move your saved data. This is NOT a transaction and costs no gas.`,
    `Chain ID: ${chainId}`,
    `Nonce: ${nonce}`,
  ].join("\n");
  const signature = await signMessage(message);
  const r = await fetch("/api/auth/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address, chainId, nonce, signature }) });
  const j = (await r.json().catch(() => ({}))) as { token?: string; error?: string };
  if (!r.ok || !j.token) throw new Error(j.error ?? "Sign-in failed");
  try { sessionStorage.setItem(key(address), j.token); } catch { /* private mode */ }
  return j.token;
}

export async function api<T>(address: string, path: string, init?: RequestInit): Promise<T> {
  const t = sessionToken(address);
  const r = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(t ? { authorization: `Bearer ${t}` } : {}), ...init?.headers } });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (r.status === 401) { try { sessionStorage.removeItem(key(address)); } catch { /* */ } }
  if (!r.ok) throw Object.assign(new Error(j.error ?? `Request failed (${r.status})`), { status: r.status });
  return j;
}
