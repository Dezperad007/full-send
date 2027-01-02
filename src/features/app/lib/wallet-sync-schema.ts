/** zod validation for /api/sync records — server and tests only (kept out of the client bundle). */
import { z } from "@/lib/zod";
import { cadenceSchema } from "@/features/app/lib/schedule-schema";
import { SYNC_KINDS, type SyncKind } from "@/features/app/lib/wallet-sync";

const addr = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const ts = z.number().int().nonnegative().max(4_102_444_800_000);
const hex = z.string().regex(/^0x[0-9a-fA-F]*$/).max(200);

const recipient = z.object({
  input: z.string().max(200), address: addr, label: z.string().max(120),
  source: z.enum(["address", "ens", "basename", "farcaster", "addressBook"]),
  pfpUrl: z.string().max(500).nullable().optional(), fid: z.number().int().nonnegative().optional(),
});

const line = z.object({
  id: z.string().max(80), label: z.string().max(300), chain: z.string().max(30),
  status: z.enum(["queued", "signing", "pending", "success", "error"]),
  to: addr.optional(), hash: hex.optional(), error: z.string().max(300).optional(), valueUsd: z.number().finite(),
  bridge: z.object({ fromChainId: z.number().int(), toChainId: z.number().int(), bridge: z.string().max(60).nullable(), etaSec: z.number().finite().nonnegative().max(86_400).optional() }).optional(),
  bridgeStatus: z.string().max(40).optional(), receivingTx: z.string().max(200).optional(),
  kind: z.enum(["transfer", "approve", "swap", "bridge", "fee", "deposit", "withdraw"]).optional(),
  trade: z.object({ inSymbol: z.string().max(40), inAmount: z.string().max(80), outSymbol: z.string().max(40).optional(), outAmount: z.string().max(80).optional(), feeUsd: z.number().finite().min(0).optional() }).optional(),
  errorHint: z.string().max(300).optional(),
});

/** Per-kind shape. History must belong to the signed-in wallet; everything is size-bounded and unknown keys are dropped. */
export function dataSchema(kind: SyncKind, owner: string) {
  switch (kind) {
    case "history":
      return z.object({
        id: z.string().min(1).max(80), timestamp: ts, mode: z.enum(["send", "swap", "earn"]),
        account: addr.refine((a) => a.toLowerCase() === owner, "history belongs to another wallet"),
        lines: z.array(line).max(60), totalUsd: z.number().finite(), summary: z.string().max(400), batched: z.boolean(), confirmations: z.number().int().min(0).max(500).optional(),
        demo: z.literal(false).optional(),
        // app metadata: free-form labels/notes the app may attach later (bounded)
        note: z.string().max(500).optional(), label: z.string().max(120).optional(), groupId: z.string().max(60).optional(),
      });
    case "schedule":
      return z.object({
        id: z.string().min(1).max(80), mode: z.enum(["reminder", "permission"]), remoteId: z.string().max(80).optional(),
        owner: addr.refine((a) => a.toLowerCase() === owner, "schedule belongs to another wallet").optional(),
        chain: z.string().max(30), chainId: z.number().int().positive(), token: addr.nullable(), symbol: z.string().min(1).max(20),
        decimals: z.number().int().min(0).max(36), amount: z.string().regex(/^\d{1,41}$/), recipient, cadence: cadenceSchema,
        createdAt: ts, expiresAt: ts, nextRunAt: z.number().finite(), runs: z.number().int().min(0).max(100_000),
        status: z.enum(["active", "paused", "done", "revoked"]), lastTx: z.string().max(100).optional(),
        groupId: z.string().regex(/^[A-Za-z0-9_-]{4,40}$/).optional(), groupLabel: z.string().max(60).optional(), updatedAt: ts.optional(),
      });
    case "contact":
      return z.object({
        id: z.string().min(1).max(80), label: z.string().min(1).max(80), address: addr, createdAt: ts,
        name: z.string().max(120).optional(), source: z.enum(["address", "ens", "basename", "farcaster"]).optional(), updatedAt: ts.optional(),
        tags: z.array(z.string().min(1).max(24)).max(8).optional(),
        defaultChainId: z.number().int().positive().optional(), defaultToken: addr.nullable().optional(),
        defaultSymbol: z.string().min(1).max(20).optional(), defaultAmount: z.string().regex(/^\d+(\.\d+)?$/).max(40).optional(),
        fid: z.number().int().positive().optional(),
      });
    case "crew":
      return z.object({
        id: z.string().min(1).max(80), name: z.string().min(1).max(80), chainId: z.number().int().positive(), token: addr.nullable(),
        symbol: z.string().min(1).max(20), createdAt: ts, lastRunAt: ts.optional(), updatedAt: ts.optional(),
        members: z.array(z.object({ contactId: z.string().max(80), amount: z.string().regex(/^\d+(\.\d+)?$/).max(40) })).max(50),
      });
  }
}

export const MAX_PUSH_RECORDS = 300;
export const MAX_PUSH_BYTES = 900_000;
export const MAX_ROWS_PER_KIND: Record<SyncKind, number> = { history: 1000, schedule: 400, contact: 500, crew: 100 };

export const pushSchema = z.object({
  records: z.array(z.object({
    kind: z.enum(SYNC_KINDS), id: z.string().min(1).max(160), u: ts, data: z.unknown().nullable(),
  })).max(MAX_PUSH_RECORDS),
});

export type CleanRecord = { kind: SyncKind; id: string; u: number; data: Record<string, unknown> | null };

/** Validates one pushed record for `owner`. Returns the cleaned record or an error string. The id inside data must equal the record id. */
export function cleanRecord(r: { kind: SyncKind; id: string; u: number; data: unknown }, owner: string, now: number): CleanRecord | string {
  const u = Math.min(r.u, now + 5 * 60_000);
  if (r.data === null) return { kind: r.kind, id: r.id, u, data: null };
  const p = dataSchema(r.kind, owner).safeParse(r.data);
  if (!p.success) return `${r.kind} ${r.id}: ${p.error.issues[0]?.message ?? "invalid"}`;
  if ((p.data as { id: string }).id !== r.id) return `${r.kind} ${r.id}: id mismatch`;
  return { kind: r.kind, id: r.id, u, data: p.data as Record<string, unknown> };
}
