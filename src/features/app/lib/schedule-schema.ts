/** zod schemas for schedules — server/API only, kept out of the client bundle. */
import { z } from "@/lib/zod";
import { FREQS, isValidTimeZone } from "@/features/app/lib/schedule";

export const cadenceSchema = z
  .object({
    freq: z.enum(FREQS),
    weekday: z.coerce.number().int().min(0).max(6).nullable().optional(),
    /** 1–31; months without that day run on their last day. */
    dayOfMonth: z.coerce.number().int().min(1).max(31).nullable().optional(),
    /** v1: hour in UTC (used when `tz` is not set). */
    hourUtc: z.coerce.number().int().min(0).max(23).default(15),
    /** v2: IANA time zone + local wall-clock time. DST-safe. */
    tz: z.string().max(64).refine(isValidTimeZone, "Unknown time zone").optional(),
    hour: z.coerce.number().int().min(0).max(23).optional(),
    minute: z.coerce.number().int().min(0).max(59).optional(),
    /** First allowed run (ms epoch). Required for one-time; anchors biweekly/custom. */
    startAt: z.coerce.number().int().nonnegative().optional(),
    /** custom: every N days/weeks */
    every: z.coerce.number().int().min(1).max(365).optional(),
    unit: z.enum(["day", "week"]).optional(),
    /** Stop after N runs (null = until expiry) */
    count: z.coerce.number().int().min(1).max(366).nullable().optional(),
  })
  .refine((c) => !["weekly", "biweekly"].includes(c.freq) || c.weekday != null, { message: "weekly needs a weekday" })
  .refine((c) => c.freq !== "once" || c.startAt != null, { message: "one-time needs a date" })
  .refine((c) => c.freq !== "custom" || (c.every != null && (c.unit !== "week" || c.every <= 52)), { message: "custom needs an interval" });

export type Cadence = z.infer<typeof cadenceSchema>;

const addr = z.string().regex(/^0x[0-9a-fA-F]{40}$/);

export const scheduleCreateSchema = z.object({
  mode: z.enum(["reminder", "permission", "delegated"]),
  label: z.string().max(60).default(""),
  /** Multi-recipient schedule: every leg shares a groupId + cadence; due legs are surfaced as ONE batch. */
  groupId: z.string().regex(/^[A-Za-z0-9_-]{4,40}$/).nullable().optional(),
  groupLabel: z.string().max(60).nullable().optional(),
  chainId: z.coerce.number().int().positive(),
  token: addr,
  tokenSymbol: z.string().min(1).max(20),
  decimals: z.coerce.number().int().min(0).max(36),
  /** Base units per run, as decimal string */
  amount: z.string().regex(/^[1-9]\d{0,40}$/),
  recipient: addr,
  recipientLabel: z.string().max(80).default(""),
  cadence: cadenceSchema,
  /** Unix seconds. Hard cap 1 year. */
  expiresAt: z.coerce.number().int().positive(),
  /** Smart-wallet mode: the signed spend permission (validated server side). */
  /** Privy Auto-send: finite max runs and a hard total cap. Required when mode is delegated. */
  maxRuns: z.coerce.number().int().min(1).max(366).nullable().optional(),
  totalCap: z.string().regex(/^[1-9]\d{0,40}$/).nullable().optional(),
  delegated: z.boolean().optional(),
  /** Fresh EIP-712 approval of the exact Auto-send terms. Required when mode is delegated. */
  planAuth: z.object({
    nonce: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
    signature: z.string().regex(/^0x[0-9a-fA-F]+$/).max(20_000),
    recipients: z.array(addr).min(1).max(50).optional(),
    amounts: z.array(z.string().regex(/^[1-9]\d{0,40}$/)).min(1).max(50).optional(),
    totalCap: z.string().regex(/^[1-9]\d{0,40}$/).optional(),
    maxRuns: z.coerce.number().int().min(1).max(366).optional(),
  }).optional(),
  permission: z
    .object({
      signature: z.string().regex(/^0x[0-9a-fA-F]+$/).max(20_000),
      data: z.object({
        account: addr,
        spender: addr,
        token: addr,
        allowance: z.string().regex(/^\d{1,78}$/),
        period: z.coerce.number().int().positive(),
        start: z.coerce.number().int().nonnegative(),
        end: z.coerce.number().int().positive(),
        salt: z.string().regex(/^\d{1,78}$/),
        extraData: z.string().regex(/^0x[0-9a-fA-F]*$/).max(2000),
      }),
    })
    .nullable()
    .optional(),
});
export type ScheduleCreate = z.infer<typeof scheduleCreateSchema>;
