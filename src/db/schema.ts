import { pgTable, text , bigint, boolean, date, index, integer, jsonb, numeric, primaryKey, timestamp } from "drizzle-orm/pg-core";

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
    mode: text("mode").notNull(), // reminder | permission | delegated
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
    /** Privy Auto-send: hard total cap in base units. Null for reminder / Coinbase Auto-pay. */
    totalCap: text("total_cap"),
    spent: text("spent").notNull().default("0"),
    delegated: boolean("delegated").notNull().default(false),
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
  lastOkAt: bigint("last_ok_at", { mode: "number" }),
  lastErrorStatus: integer("last_error_status"),
  lastErrorAt: bigint("last_error_at", { mode: "number" }),
}, (t) => [index("si_push_subs_owner").on(t.owner)]);

/** Referral codes → referrer address; click counter only. */
export const referrals = pgTable("si_referrals", {
  code: text("code").primaryKey(),
  owner: text("owner").notNull().unique(),
  clicks: integer("clicks").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/** v3.46 referral attribution + points (server-only, invisible in the UI; see drizzle/0012). */
export const walletSeen = pgTable("si_wallet_seen", {
  owner: text("owner").primaryKey(),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).defaultNow().notNull(),
});
export const referralAttributions = pgTable("si_referral_attributions", {
  referred: text("referred").primaryKey(),
  referrer: text("referrer").notNull(),
  code: text("code").notNull(),
  status: text("status").notNull().default("active"), // active | held
  attributedAt: timestamp("attributed_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("si_ref_attr_referrer_at").on(t.referrer, t.attributedAt)]);
export const referralEvents = pgTable("si_referral_events", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  referred: text("referred").notNull(),
  referrer: text("referrer").notNull(),
  kind: text("kind").notNull(), // signup | tx
  txKind: text("tx_kind"), // send | batch_send | swap | bridge | sweep | scheduled
  points: integer("points").notNull(),
  basePoints: integer("base_points").notNull().default(0),
  volPoints: integer("vol_points").notNull().default(0),
  bonusPoints: integer("bonus_points").notNull().default(0),
  isFirst: boolean("is_first").notNull().default(false),
  ruleV: integer("rule_v").notNull().default(1),
  dedupeKey: text("dedupe_key").notNull().default("once"),
  tx: text("tx"),
  chainId: integer("chain_id"),
  usdEst: numeric("usd_est", { precision: 18, scale: 2 }), // estimate
  usdBasis: text("usd_basis"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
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
  /** v3.65: notify when a submitted bridge lands (default on). */
  bridgeLanded: boolean("bridge_landed").notNull().default(true),
  /** v3.65: notify if a send/swap/bridge fails or sits pending too long (default on). */
  failedStuck: boolean("failed_stuck").notNull().default(true),
  /** v3.65: optional USD floor for a distinct "big payment" notice; null = off. */
  bigIncoming: text("big_incoming"),
  dca: boolean("dca").notNull().default(true),
  autoSend: boolean("auto_send").notNull().default(true),
  txConfirmed: boolean("tx_confirmed").notNull().default(false),
  earnConfirmed: boolean("earn_confirmed").notNull().default(false),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/** Rate-limit / one-shot marks for notification digests and 24h waiting nudges. Server-only. */
export const alertMarks = pgTable("si_alert_marks", {
  owner: text("owner").notNull(),
  kind: text("kind").notNull(),
  key: text("key").notNull(),
  at: bigint("at", { mode: "number" }).notNull(),
}, (t) => [primaryKey({ name: "si_alert_marks_pk", columns: [t.owner, t.kind, t.key] })]);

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

/** v3.58: nightly stock-route health (one row per stock deployment, key = "chain:address"). Server-only. */
export const stockHealth = pgTable("si_stock_health", {
  key: text("key").primaryKey(),
  symbol: text("symbol").notNull(),
  fails: integer("fails").notNull().default(0),
  hidden: boolean("hidden").notNull().default(false),
  retained: numeric("retained"),
  lastOkAt: bigint("last_ok_at", { mode: "number" }),
  checkedAt: bigint("checked_at", { mode: "number" }).notNull(),
});

/** v3.63 durable Earn history: per-vault scan cursor + every Deposit/Withdraw (public onchain data). */
export const earnCursor = pgTable("si_earn_cursor", {
  vault: text("vault").primaryKey(),
  startBlock: bigint("start_block", { mode: "number" }).notNull(),
  head: bigint("head", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});
export const earnEvents = pgTable("si_earn_events", {
  vault: text("vault").notNull(),
  block: bigint("block", { mode: "number" }).notNull(),
  logIndex: integer("log_index").notNull(),
  kind: text("kind").notNull(),
  owner: text("owner").notNull(),
  assets: numeric("assets").notNull(),
  shares: numeric("shares").notNull(),
}, (t) => [primaryKey({ name: "si_earn_events_pk", columns: [t.vault, t.block, t.logIndex] }), index("si_earn_events_owner_idx").on(t.vault, t.owner)]);

/** v3.64 "Snooze 1h" on a push notification: one pending nudge per device endpoint (server-only, no amounts or addresses). */
export const pushSnoozes = pgTable("si_push_snoozes", {
  endpoint: text("endpoint").primaryKey(),
  owner: text("owner").notNull(),
  dueAt: bigint("due_at", { mode: "number" }).notNull(),
  kind: text("kind").notNull(),
}, (t) => [index("si_push_snoozes_due").on(t.dueAt)]);

/** v3.65 submitted send/swap/bridge the server watches so a push can fire after the owner leaves. Server-only; no amounts or counterparty addresses. */
export const txTracks = pgTable("si_tx_tracks", {
  owner: text("owner").notNull(),
  hash: text("hash").notNull(),
  kind: text("kind").notNull(), // send | swap | bridge | earn_deposit | earn_withdraw
  chainId: integer("chain_id").notNull(),
  toChainId: integer("to_chain_id"),
  symbol: text("symbol"),
  toSymbol: text("to_symbol"),
  bridge: text("bridge"),
  etaMs: bigint("eta_ms", { mode: "number" }),
  submittedAt: bigint("submitted_at", { mode: "number" }).notNull(),
  status: text("status").notNull().default("pending"),
  stuckAt: bigint("stuck_at", { mode: "number" }),
  notifiedAt: bigint("notified_at", { mode: "number" }),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, (t) => [primaryKey({ name: "si_tx_tracks_pk", columns: [t.owner, t.hash] }), index("si_tx_tracks_pending").on(t.status, t.submittedAt)]);

/** v3.66 anonymous usage totals (no addresses or IPs). day is America/New_York. */
export const usageDaily = pgTable("si_usage_daily", {
  day: date("day").notNull(),
  metric: text("metric").notNull(),
  count: integer("count").notNull().default(0),
}, (t) => [primaryKey({ name: "si_usage_daily_pk", columns: [t.day, t.metric] })]);

/** v3.66 hash-only dedupe for once-per-wallet / once-per-tx / once-per-day-signin. */
export const usageSeen = pgTable("si_usage_seen", {
  kind: text("kind").notNull(),
  day: date("day").notNull().default("1970-01-01"),
  hash: text("hash").notNull(),
}, (t) => [primaryKey({ name: "si_usage_seen_pk", columns: [t.kind, t.day, t.hash] })]);

/**
 * Unified Auto-DCA plans. CoW TWAP rows are a tracker (execution stays on CoW).
 * Privy Fast rows are executed by /api/cron/dca. Never holds keys.
 */
export const dcaPlans = pgTable(
  "si_dca_plans",
  {
    id: text("id").primaryKey(),
    owner: text("owner").notNull(),
    engine: text("engine").notNull(), // cow | privy
    label: text("label").notNull().default(""),
    chainId: integer("chain_id").notNull(),
    sellToken: text("sell_token").notNull(),
    sellSymbol: text("sell_symbol").notNull(),
    sellDecimals: integer("sell_decimals").notNull(),
    buyToken: text("buy_token").notNull(),
    buySymbol: text("buy_symbol").notNull(),
    buyDecimals: integer("buy_decimals").notNull(),
    amount: text("amount").notNull(),
    freq: text("freq").notNull(),
    maxRuns: integer("max_runs").notNull(),
    runs: integer("runs").notNull().default(0),
    spent: text("spent").notNull().default("0"),
    capAmount: text("cap_amount").notNull(),
    slippageBps: integer("slippage_bps").notNull().default(50),
    minBuyAmount: text("min_buy_amount").notNull().default("0"),
    status: text("status").notNull().default("active"), // active | paused | cancelled | done | revoked
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    nextRunAt: bigint("next_run_at", { mode: "number" }).notNull(),
    lastTx: text("last_tx"),
    lastError: text("last_error"),
    delegated: boolean("delegated").notNull().default(false),
    cowSalt: text("cow_salt"),
    cowShed: text("cow_shed"),
    cowOrderHash: text("cow_order_hash"),
    cowSetupTx: text("cow_setup_tx"),
    cowSeenParts: integer("cow_seen_parts").notNull().default(0),
    lastDigestAt: bigint("last_digest_at", { mode: "number" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("si_dca_plans_owner").on(t.owner), index("si_dca_plans_next").on(t.nextRunAt), index("si_dca_plans_status").on(t.status)],
);

/** v3.69 single-use SIWE and plan-approval nonces. Server-only. */
export const authNonces = pgTable("si_auth_nonces", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  owner: text("owner"),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  consumedAt: bigint("consumed_at", { mode: "number" }),
  payloadHash: text("payload_hash"),
  usedKeys: text("used_keys"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [index("si_auth_nonces_exp").on(t.expiresAt)]);

/** v3.69 per-wallet session version. Bumping it revokes every outstanding bearer token. */
export const sessionState = pgTable("si_session_state", {
  owner: text("owner").primaryKey(),
  version: integer("version").notNull().default(0),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/** One Fast DCA (or recorded CoW) execution attempt. Server-only. */
export const dcaRuns = pgTable(
  "si_dca_runs",
  {
    id: text("id").primaryKey(),
    planId: text("plan_id").notNull(),
    owner: text("owner").notNull(),
    status: text("status").notNull(), // claimed | executed | failed | skipped
    sellAmount: text("sell_amount").notNull(),
    buyAmount: text("buy_amount"),
    tx: text("tx"),
    error: text("error"),
    at: bigint("at", { mode: "number" }).notNull(),
  },
  (t) => [index("si_dca_runs_plan").on(t.planId), index("si_dca_runs_owner").on(t.owner)],
);
