import { z } from "@/lib/zod";
import { isAddress } from "viem";
import { DCA_FREQS, MAX_DCA_RUNS } from "@/features/app/lib/dca";

const addr = z.string().refine((s) => isAddress(s), "Invalid address");
const rawAmount = z.string().regex(/^[1-9]\d{0,77}$/);

export const dcaCreateSchema = z.object({
  engine: z.enum(["cow", "privy"]),
  chainId: z.number().int().positive(),
  sellToken: addr,
  sellSymbol: z.string().min(1).max(20),
  sellDecimals: z.number().int().min(0).max(36),
  buyToken: addr,
  buySymbol: z.string().min(1).max(20),
  buyDecimals: z.number().int().min(0).max(36),
  amount: rawAmount,
  freq: z.enum(DCA_FREQS),
  maxRuns: z.number().int().min(1).max(MAX_DCA_RUNS),
  expiresAt: z.number().int().positive(),
  slippageBps: z.number().int().min(10).max(500),
  minBuyAmount: rawAmount.or(z.literal("0")).default("0"),
  capAmount: rawAmount,
  label: z.string().max(60).default(""),
  delegated: z.boolean().optional(),
  /** Fresh EIP-712 approval of the exact Fast DCA terms. Required when engine is privy. */
  planAuth: z.object({
    nonce: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
    signature: z.string().regex(/^0x[0-9a-fA-F]+$/).max(20_000),
  }).optional(),
  cow: z.object({
    salt: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
    shed: addr,
    orderHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
    setupTx: z.string().regex(/^0x[0-9a-fA-F]{64}$/).optional(),
  }).optional(),
});

export type DcaCreate = z.infer<typeof dcaCreateSchema>;

export const dcaPatchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["pause", "resume", "cancel", "revoke"]) }),
]);
