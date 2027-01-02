import "server-only";
import { z } from "@/lib/zod";
import { GAS_TOKENS } from "@/features/app/lib/gas";

/**
 * ERC-7677 paymaster proxy. Wallets call this (from their own backend/extension,
 * so no same-origin check is possible); it keeps the provider URL/API key secret
 * and pins what may be requested:
 *  - only pm_getPaymasterStubData / pm_getPaymasterData
 *  - only allowlisted chains and the canonical EntryPoints
 *  - Pimlico: context is replaced with { token: USDC } (user pays gas in USDC)
 *  - CDP: client context is dropped; sponsorship limits live in the CDP policy
 */
const METHODS = new Set(["pm_getPaymasterStubData", "pm_getPaymasterData"]);
const ENTRYPOINTS = new Set(["0x5ff137d4b0fdcd49dca30c7cf57e578a026d2789", "0x0000000071727de22e5e9d8baf0edac6f37da032"]);
export const paymasterRpc = z.object({ jsonrpc: z.literal("2.0"), id: z.union([z.number(), z.string()]), method: z.string(), params: z.tuple([z.record(z.string(), z.unknown()), z.string(), z.string()]).rest(z.unknown()) });


export function buildUpstream(body: z.infer<typeof paymasterRpc>, provider: string, allowedChains: number[]): { ok: true; body: unknown } | { ok: false; code: number; message: string } {
  if (!METHODS.has(body.method)) return { ok: false, code: -32601, message: "Method not allowed" };
  const [op, entryPoint, chainHex] = body.params;
  const chainId = Number.parseInt(chainHex, 16);
  if (!allowedChains.includes(chainId)) return { ok: false, code: -32602, message: "Chain not enabled for paymaster" };
  if (!ENTRYPOINTS.has(entryPoint.toLowerCase())) return { ok: false, code: -32602, message: "Unknown EntryPoint" };
  if (typeof op.sender !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(op.sender)) return { ok: false, code: -32602, message: "Bad sender" };
  let context: Record<string, unknown> = {};
  if (provider === "pimlico") {
    const token = GAS_TOKENS[chainId];
    if (!token) return { ok: false, code: -32602, message: "No gas token on this chain" };
    context = { token };
  }
  return { ok: true, body: { jsonrpc: "2.0", id: body.id, method: body.method, params: [op, entryPoint, chainHex, context] } };
}

