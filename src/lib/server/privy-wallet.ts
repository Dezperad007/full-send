import "server-only";
import { createPrivateKey, sign } from "node:crypto";
import { privateConfig } from "@/config/private-config";
import { clientEnv } from "@/config/client-env";

export type PrivySendResult = { hash: `0x${string}` };

export type PrivyWalletClient = {
  configured: boolean;
  missing: string[];
  lookupWalletId(address: string): Promise<string | null>;
  sendTransaction(p: { walletId: string; chainId: number; to: `0x${string}`; data: `0x${string}`; value: bigint }): Promise<PrivySendResult>;
};

/** RFC 8785 JSON canonicalization for the Privy authorization payload (plain objects/arrays only). */
export function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalize(v)).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(obj[k])}`).join(",")}}`;
}

export function privyFastMissing(): string[] {
  const missing: string[] = [];
  if (!clientEnv.privyAppId) missing.push("NEXT_PUBLIC_PRIVY_APP_ID");
  if (!privateConfig.privyAppSecret) missing.push("PRIVY_APP_SECRET");
  if (!privateConfig.privyAuthorizationKey) missing.push("PRIVY_AUTHORIZATION_KEY");
  return missing;
}

export function privyFastConfigured(): boolean {
  return privyFastMissing().length === 0;
}

function pemFromAuthorizationKey(raw: string): string {
  const body = raw.replace(/^wallet-auth:/, "").replace(/\s+/g, "");
  if (body.includes("BEGIN")) return raw;
  return `-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----`;
}

export function signPrivyPayload(payload: unknown, authorizationKey: string): string {
  const key = createPrivateKey({ key: pemFromAuthorizationKey(authorizationKey), format: "pem" });
  return sign("sha256", Buffer.from(canonicalize(payload)), key).toString("base64");
}

function basicAuth(): string {
  return `Basic ${Buffer.from(`${clientEnv.privyAppId}:${privateConfig.privyAppSecret}`).toString("base64")}`;
}

let injected: PrivyWalletClient | null = null;
export function _setPrivyWalletClient(c: PrivyWalletClient | null) { injected = c; }

export function livePrivyWallet(): PrivyWalletClient {
  if (injected) return injected;
  const missing = privyFastMissing();
  return {
    configured: missing.length === 0,
    missing,
    async lookupWalletId(address) {
      if (missing.length) return null;
      const r = await fetch("https://api.privy.io/v1/wallets/address", {
        method: "POST",
        headers: { authorization: basicAuth(), "privy-app-id": clientEnv.privyAppId, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ address }),
        signal: AbortSignal.timeout(8_000),
      }).catch(() => null);
      if (!r?.ok) return null;
      const j = (await r.json().catch(() => null)) as { id?: string } | null;
      return typeof j?.id === "string" && j.id ? j.id : null;
    },
    async sendTransaction({ walletId, chainId, to, data, value }) {
      if (missing.length) throw new Error("Privy Fast DCA is not configured");
      const url = `https://api.privy.io/v1/wallets/${encodeURIComponent(walletId)}/rpc`;
      const expiry = String(Date.now() + 60_000);
      const body = {
        method: "eth_sendTransaction",
        caip2: `eip155:${chainId}`,
        chain_type: "ethereum",
        params: {
          transaction: {
            to,
            data,
            value: `0x${value.toString(16)}`,
            chain_id: chainId,
          },
        },
      };
      const payload = {
        version: 1,
        method: "POST",
        url,
        body,
        headers: { "privy-app-id": clientEnv.privyAppId, "privy-request-expiry": expiry },
      };
      const signature = signPrivyPayload(payload, privateConfig.privyAuthorizationKey);
      const r = await fetch(url, {
        method: "POST",
        headers: {
          authorization: basicAuth(),
          "privy-app-id": clientEnv.privyAppId,
          "privy-authorization-signature": signature,
          "privy-request-expiry": expiry,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(25_000),
      });
      const j = (await r.json().catch(() => ({}))) as { data?: { hash?: string }; error?: string; message?: string };
      const hash = j.data?.hash;
      if (!r.ok || !hash || !/^0x[0-9a-fA-F]{64}$/.test(hash)) {
        throw new Error((j.error || j.message || "Privy could not send the transaction").slice(0, 180));
      }
      return { hash: hash as `0x${string}` };
    },
  };
}
