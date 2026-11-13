import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

export type ReceiptPayload = {
  v: 1;
  o: string;
  id: string;
  names: boolean;
  exp: number;
};

const b64 = (s: string) => Buffer.from(s).toString("base64url");
const unb64 = (s: string) => Buffer.from(s, "base64url").toString("utf8");
const mac = (secret: string, body: string) => createHmac("sha256", secret).update("receipt:" + body).digest("base64url");

export function signReceipt(secret: string, p: ReceiptPayload): string {
  const body = b64(JSON.stringify(p));
  return `${body}.${mac(secret, body)}`;
}

export type ReceiptCheck = { ok: true; payload: ReceiptPayload } | { ok: false; reason: "malformed" | "tampered" | "expired" | "disabled" };

export function verifyReceipt(secret: string, token: string, nowSec = Math.floor(Date.now() / 1000)): ReceiptCheck {
  if (secret.length < 32) return { ok: false, reason: "disabled" };
  if (!/^[A-Za-z0-9_-]{10,2000}\.[A-Za-z0-9_-]{43}$/.test(token)) return { ok: false, reason: "malformed" };
  const [body, sig] = token.split(".");
  const want = Buffer.from(mac(secret, body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return { ok: false, reason: "tampered" };
  let parsed: unknown;
  try { parsed = JSON.parse(unb64(body)); } catch { return { ok: false, reason: "malformed" }; }
  const p = parsed as ReceiptPayload;
  if (!p || p.v !== 1 || typeof p.o !== "string" || !/^0x[0-9a-f]{40}$/.test(p.o) || typeof p.id !== "string" || p.id.length < 1 || p.id.length > 80 || typeof p.names !== "boolean" || typeof p.exp !== "number") return { ok: false, reason: "malformed" };
  if (p.exp < nowSec) return { ok: false, reason: "expired" };
  return { ok: true, payload: p };
}
