import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getAddress } from "viem";
import { b64urlDecode, b64urlEncode, canonical, type LinkPayload } from "@/features/app/lib/links";
import { linkPayloadSchema } from "@/features/app/lib/links-schema";

const mac = (secret: string, body: string) => createHmac("sha256", secret).update("link:" + body).digest("base64url");

export function signLink(secret: string, p: LinkPayload): string {
  const body = b64urlEncode(canonical(p));
  return `${body}.${mac(secret, body)}`;
}

export type LinkCheck = { ok: true; payload: LinkPayload } | { ok: false; reason: "malformed" | "tampered" | "expired" | "disabled" };

export function verifyLink(secret: string, token: string, nowSec = Math.floor(Date.now() / 1000)): LinkCheck {
  if (secret.length < 32) return { ok: false, reason: "disabled" };
  if (!/^[A-Za-z0-9_-]{10,2000}\.[A-Za-z0-9_-]{43}$/.test(token)) return { ok: false, reason: "malformed" };
  const [body, sig] = token.split(".");
  const want = Buffer.from(mac(secret, body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return { ok: false, reason: "tampered" };
  let parsed: unknown;
  try { parsed = JSON.parse(b64urlDecode(body)); } catch { return { ok: false, reason: "malformed" }; }
  const p = linkPayloadSchema.safeParse(parsed);
  if (!p.success) return { ok: false, reason: "malformed" };
  if (p.data.exp < nowSec) return { ok: false, reason: "expired" };
  return { ok: true, payload: { ...p.data, to: getAddress(p.data.to), token: p.data.token ? getAddress(p.data.token) : null } };
}
