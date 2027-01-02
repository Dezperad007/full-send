/** zod schema for request/split links — server/API only, kept out of the client bundle. */
import { z } from "@/lib/zod";

const addr = z.string().regex(/^0x[0-9a-fA-F]{40}$/);

export const linkPayloadSchema = z.object({
  v: z.literal(1),
  k: z.enum(["request", "split"]),
  /** payee (signed) */
  to: addr,
  chainId: z.number().int().positive(),
  /** token contract or null for native */
  token: addr.nullable(),
  sym: z.string().regex(/^[A-Za-z0-9.$_-]{1,16}$/),
  dec: z.number().int().min(0).max(36),
  /** base units each payer sends */
  amt: z.string().regex(/^[1-9]\d{0,40}$/),
  /** split: number of people (incl. payee) and total */
  n: z.number().int().min(2).max(50).nullable(),
  memo: z.string().max(80),
  iat: z.number().int(),
  exp: z.number().int(),
});
export type LinkPayload = z.infer<typeof linkPayloadSchema>;
