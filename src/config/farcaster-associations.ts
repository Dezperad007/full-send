/**
 * Farcaster accountAssociation per host. A signature is bound to ONE domain (its payload is
 * {"domain":"<host>"}), so each host serves its own manifest. Signatures are public (they're served
 * at /.well-known/farcaster.json), not secrets.
 *
 * To add full-send.tech: sign it with FID 901823 at https://farcaster.xyz/~/developers/mini-apps/manifest
 * (domain: full-send.tech) and paste the {header,payload,signature} JSON into
 * src/config/account-association.full-send.tech.json — or set FARCASTER_ASSOCIATION_FULL_SEND_TECH to it
 * on Vercel — then redeploy. Embeds switch to full-send.tech automatically once it's valid.
 */
// Relative imports: next.config.ts loads this file, and tsconfig path aliases aren't guaranteed there.
/* eslint-disable no-restricted-imports */
import vercelApp from "./account-association.json";
import tech from "./account-association.full-send.tech.json";
import { CANONICAL_HOST, hostOf, LEGACY_HOSTS } from "./domains";
/* eslint-enable no-restricted-imports */

export type AccountAssociation = { header: string; payload: string; signature: string };

function b64urlJson(s: string): unknown {
  try {
    const b = s.replace(/-/g, "+").replace(/_/g, "/");
    const txt = typeof atob === "function" ? atob(b + "=".repeat((4 - (b.length % 4)) % 4)) : Buffer.from(b, "base64").toString("utf8");
    return JSON.parse(txt);
  } catch {
    return null;
  }
}

/** The domain an association was signed for, or null when it's malformed. */
export function associationDomain(a: unknown): string | null {
  const x = a as Partial<AccountAssociation> | null;
  if (!x || typeof x.header !== "string" || typeof x.payload !== "string" || typeof x.signature !== "string" || !x.signature) return null;
  const p = b64urlJson(x.payload) as { domain?: unknown } | null;
  return typeof p?.domain === "string" ? hostOf(p.domain) : null;
}

function parseEnv(raw: string | undefined): unknown {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as { accountAssociation?: unknown };
    return j.accountAssociation ?? j;
  } catch {
    return null;
  }
}

/** Every association we hold, keyed by the domain inside its signed payload (so a mislabelled one can't be served). */
export function associations(env: Record<string, string | undefined> = {}): Record<string, AccountAssociation> {
  const out: Record<string, AccountAssociation> = {};
  for (const a of [vercelApp, tech, parseEnv(env.FARCASTER_ASSOCIATION_FULL_SEND_TECH)]) {
    const d = associationDomain(a);
    if (d) out[d] = a as AccountAssociation;
  }
  return out;
}

export function associationFor(host: string, env: Record<string, string | undefined> = {}): AccountAssociation | null {
  return associations(env)[hostOf(host)] ?? null;
}

/** Host Farcaster embeds launch on: the canonical one once it's signed, else the signed legacy host. */
export function miniappHost(canonical: string = CANONICAL_HOST, env: Record<string, string | undefined> = {}): string {
  const all = associations(env);
  if (all[hostOf(canonical)]) return hostOf(canonical);
  return LEGACY_HOSTS.find((h) => all[h]) ?? hostOf(canonical);
}
