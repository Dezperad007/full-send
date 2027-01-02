import "server-only";
import { createPrivateKey, sign } from "node:crypto";
import { privateConfig } from "@/config/private-config";
import { clientEnv } from "@/config/client-env";

export type PrivySendResult = { hash: `0x${string}` };

export type PrivySpendWallet = { walletId: string; address: string };

export type PrivyWalletClient = {
  configured: boolean;
  missing: string[];
  lookupWalletId(address: string): Promise<string | null>;
  /** Embedded Full Send wallet that Fast DCA spends from. Session owner may be an external wallet. */
  resolveSpendWallet?(sessionOwner: string): Promise<PrivySpendWallet | null>;
  sendTransaction(p: { walletId: string; chainId: number; to: `0x${string}`; data: `0x${string}`; value: bigint }): Promise<PrivySendResult>;
};

const ADDR = /^0x[0-9a-fA-F]{40}$/;

function isPrivyEmbedded(a: { type?: unknown; wallet_client?: unknown; wallet_client_type?: unknown; walletClientType?: unknown; chain_type?: unknown; chainType?: unknown }): boolean {
  if (a.type !== "wallet") return false;
  const client = String(a.wallet_client_type ?? a.walletClientType ?? a.wallet_client ?? "");
  if (client !== "privy" && client !== "privy-v2") return false;
  const chain = a.chain_type ?? a.chainType;
  return chain === undefined || chain === "ethereum";
}

/** Embedded Ethereum wallet on a Privy user object. Pure — unit tested. */
export function embeddedEthereumAddressFromPrivyUser(user: unknown): string | null {
  const u = user as { linked_accounts?: unknown; frozen_at?: unknown } | null;
  if (!u || typeof u !== "object" || !Array.isArray(u.linked_accounts) || (typeof u.frozen_at === "number" && u.frozen_at > 0)) return null;
  for (const raw of u.linked_accounts) {
    const a = raw as { type?: unknown; address?: unknown; wallet_client?: unknown; wallet_client_type?: unknown; walletClientType?: unknown; chain_type?: unknown; chainType?: unknown };
    if (!a || typeof a.address !== "string" || !ADDR.test(a.address) || !isPrivyEmbedded(a)) continue;
    return a.address.toLowerCase();
  }
  return null;
}

export async function resolveFastDcaSpend(
  privy: PrivyWalletClient,
  sessionOwner: string,
): Promise<PrivySpendWallet | null> {
  if (privy.resolveSpendWallet) return privy.resolveSpendWallet(sessionOwner);
  const walletId = await privy.lookupWalletId(sessionOwner);
  return walletId ? { walletId, address: sessionOwner.toLowerCase() } : null;
}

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

async function lookupWalletIdLive(address: string, missing: string[]): Promise<string | null> {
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
}

export function livePrivyWallet(): PrivyWalletClient {
  if (injected) return injected;
  const missing = privyFastMissing();
  return {
    configured: missing.length === 0,
    missing,
    lookupWalletId: (address) => lookupWalletIdLive(address, missing),
    async resolveSpendWallet(sessionOwner) {
      if (missing.length) return null;
      const owner = sessionOwner.toLowerCase();
      const direct = await lookupWalletIdLive(owner, missing);
      if (direct) return { walletId: direct, address: owner };
      const r = await fetch("https://api.privy.io/v1/users/wallet/address", {
        method: "POST",
        headers: { authorization: basicAuth(), "privy-app-id": clientEnv.privyAppId, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ address: owner }),
        signal: AbortSignal.timeout(8_000),
      }).catch(() => null);
      if (!r?.ok) return null;
      const embedded = embeddedEthereumAddressFromPrivyUser(await r.json().catch(() => null));
      if (!embedded) return null;
      const walletId = await lookupWalletIdLive(embedded, missing);
      return walletId ? { walletId, address: embedded } : null;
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
