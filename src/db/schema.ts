import { pgTable, text , bigint, boolean, index, integer, jsonb, primaryKey, timestamp } from "drizzle-orm/pg-core";

/**
 * Key-Value Store Table
 *
 * Built-in table for simple key-value storage.
 * Available immediately without schema changes.
 *
 * ⚠️ CRITICAL: DO NOT DELETE OR EDIT THIS TABLE DEFINITION ⚠️
 * This table is required for the app to function properly.
 * DO NOT delete, modify, rename, or change any part of this table.
 * Removing or editing it will cause database schema conflicts and prevent
 * the app from starting.
 *
 * Use for:
 * - User preferences/settings
 * - App configuration
 * - Simple counters
 * - Temporary data
 */
export const kv = pgTable("kv", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/**
 * Add your custom tables below this line
 *
 * Example:
 *
 * export const gameScores = pgTable("game_scores", {
 *   id: uuid("id").primaryKey().defaultRandom(),
 *   fid: integer("fid").notNull(),
 *   score: integer("score").notNull(),
 *   username: text("username").notNull(),
 *   createdAt: timestamp("created_at").defaultNow().notNull()
 * });
 */


/**
 * Scheduled / recurring sends. Never holds keys. `permission` is the user's
 * signed, capped, expiring Coinbase SpendPermission (smart wallets only).
 */
export const schedules = pgTable(
  "si_schedules",
  {
    id: text("id").primaryKey(),
    owner: text("owner").notNull(),
    mode: text("mode").notNull(), // reminder | permission
    label: text("label").notNull().default(""),
    chainId: integer("chain_id").notNull(),
    token: text("token").notNull(),
    tokenSymbol: text("token_symbol").notNull(),
    decimals: integer("decimals").notNull(),
    amount: text("amount").notNull(),
    recipient: text("recipient").notNull(),
    recipientLabel: text("recipient_label").notNull().default(""),
    /** Multi-recipient schedules: legs share group_id + cadence (migration 0003). */
    groupId: text("group_id"),
    groupLabel: text("group_label"),
    cadence: jsonb("cadence").notNull(),
    permission: jsonb("permission"),
    status: text("status").notNull().default("active"), // active | paused | revoked | done
    runs: integer("runs").notNull().default(0),
    maxRuns: integer("max_runs"),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    nextRunAt: bigint("next_run_at", { mode: "number" }).notNull(),
    dueSince: bigint("due_since", { mode: "number" }),
    lastTx: text("last_tx"),
    lastError: text("last_error"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("si_schedules_owner").on(t.owner), index("si_schedules_next").on(t.nextRunAt), index("si_schedules_group").on(t.groupId)],
);

/** Web Push subscriptions (due-schedule reminders). Endpoint is the provider URL; keys are public subscription keys. */
export const pushSubs = pgTable("si_push_subs", {
  endpoint: text("endpoint").primaryKey(),
  owner: text("owner").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [index("si_push_subs_owner").on(t.owner)]);

/** Referral codes → referrer address; click counter only. */
export const referrals = pgTable("si_referrals", {
  code: text("code").primaryKey(),
  owner: text("owner").notNull().unique(),
  clicks: integer("clicks").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/** Farcaster mini app notification tokens, one per (fid, client app key). Written only by the verified webhook. */
export const fcNotify = pgTable("si_fc_notify", {
  fid: integer("fid").notNull(),
  appKey: text("app_key").notNull(),
  url: text("url").notNull(),
  token: text("token").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.fid, t.appKey] })]);

/** v3.33 one-time device-data handoff between our two origins; wallet-session bound, deleted after import, 14-day expiry. */
export const handoff = pgTable("si_handoff", {
  owner: text("owner").primaryKey(),
  payload: jsonb("payload").notNull(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/** v3.35 per-wallet app data (history, scheduled sends, contacts, crews). Source of truth; devices only cache it.
 *  RLS: fullsend_app can only touch rows where owner = current_setting('app.wallet') (set per transaction by the server after it verifies the wallet session). */
export const walletData = pgTable("si_wallet_data", {
  owner: text("owner").notNull(),
  kind: text("kind").notNull(),
  id: text("id").notNull(),
  data: jsonb("data"),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
  deleted: boolean("deleted").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.owner, t.kind, t.id] }), index("si_wallet_data_owner_synced").on(t.owner, t.syncedAt)]);

/** v3.41 opt-in alert preferences (received funds + due plans). RLS: owner = app.wallet. */
export const alertPrefs = pgTable("si_alert_prefs", {
  owner: text("owner").primaryKey(),
  received: boolean("received").notNull().default(false),
  due: boolean("due").notNull().default(true),
  tz: text("tz").notNull().default("America/New_York"),
  quietStart: integer("quiet_start"),
  quietEnd: integer("quiet_end"),
  minAmount: text("min_amount").notNull().default("1"),
  cursorMs: bigint("cursor_ms", { mode: "number" }).notNull().default(0),
  fid: integer("fid"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/** v3.42 Auto-pay execution history. Server-only (fullsend_app), FORCE RLS. */
export const autopayRuns = pgTable("si_autopay_runs", {
  id: text("id").primaryKey(),
  owner: text("owner").notNull(),
  scheduleId: text("schedule_id").notNull(),
  label: text("label").notNull().default(""),
  chainId: integer("chain_id").notNull(),
  symbol: text("symbol").notNull().default(""),
  decimals: integer("decimals").notNull().default(18),
  amount: text("amount").notNull(),
  recipient: text("recipient").notNull(),
  status: text("status").notNull(),
  tx: text("tx"),
  spendTx: text("spend_tx"),
  error: text("error"),
  at: bigint("at", { mode: "number" }).notNull(),
});
