import type { SolSigner } from "@/features/app/state/atoms";

const b64ToBytes = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
const bytesToB64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));

/** Broadcast a tx the user already signed (server cannot alter it). */
export async function broadcastSigned(signed: Uint8Array): Promise<string> {
  const r = await fetch("/api/solana/send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tx: bytesToB64(signed) }) });
  const b = (await r.json().catch(() => ({}))) as { signature?: string; error?: string };
  if (!r.ok || !b.signature) throw new Error(b.error ?? "Send failed");
  return b.signature;
}

export function privySigner(address: string, sign: (wire: Uint8Array) => Promise<Uint8Array>): SolSigner {
  return { address, kind: "privy", signAndSend: async (b64) => broadcastSigned(await sign(b64ToBytes(b64))) };
}

/** Farcaster host Solana wallet (Warpcast). Returns null outside a mini app or when the host has no Solana wallet. */
export async function farcasterSigner(): Promise<SolSigner | null> {
  try {
    const { sdk } = await import("@farcaster/miniapp-sdk");
    const provider = await sdk.wallet.getSolanaProvider();
    if (!provider) return null;
    const { publicKey } = await provider.request({ method: "connect" });
    if (!publicKey) return null;
    return {
      address: publicKey,
      kind: "farcaster",
      // The SDK only calls .serialize() on the tx; passing wire bytes avoids bundling @solana/web3.js.
      signAndSend: async (b64) => {
        const tx = { serialize: () => b64ToBytes(b64) } as unknown as Parameters<typeof provider.signAndSendTransaction>[0]["transaction"];
        return (await provider.signAndSendTransaction({ transaction: tx })).signature;
      },
    };
  } catch {
    return null;
  }
}
