-- Full Send v3.46: server-side referral attribution + points ledger. Invisible in the UI; server-only (fullsend_app).
-- si_wallet_seen          first time a wallet verified a session (decides "new to the app"; backfilled below)
-- si_referral_attributions referred wallet -> referrer, first-touch and immutable (PK = referred wallet)
-- si_referral_events      points ledger: one `signup` row + one `tx` row per verified successful in-app transaction (deduped by chain+hash)
-- The points schedule lives in code (src/lib/server/referral-attribution.ts, REFERRAL_RULES); `points` here is what was awarded at the time.
CREATE TABLE IF NOT EXISTS "si_wallet_seen" (
  "owner" text PRIMARY KEY NOT NULL,
  "first_seen_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "si_wallet_seen_owner_chk" CHECK ("owner" ~ '^0x[0-9a-f]{40}$')
);

CREATE TABLE IF NOT EXISTS "si_referral_attributions" (
  "referred" text PRIMARY KEY NOT NULL,
  "referrer" text NOT NULL,
  "code" text NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "attributed_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "si_ref_attr_referred_chk" CHECK ("referred" ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT "si_ref_attr_referrer_chk" CHECK ("referrer" ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT "si_ref_attr_self_chk" CHECK ("referred" <> "referrer"),
  CONSTRAINT "si_ref_attr_status_chk" CHECK ("status" IN ('active','held'))
);
CREATE INDEX IF NOT EXISTS "si_ref_attr_referrer_at" ON "si_referral_attributions" ("referrer", "attributed_at" DESC);

CREATE TABLE IF NOT EXISTS "si_referral_events" (
  "id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "referred" text NOT NULL REFERENCES "si_referral_attributions" ("referred") ON DELETE CASCADE,
  "referrer" text NOT NULL,
  "kind" text NOT NULL,                       -- signup | tx   (one row per qualifying thing; every successful in-app tx is a 'tx' row)
  "tx_kind" text,                             -- send | batch_send | swap | bridge | sweep | scheduled   (tx rows only)
  "points" integer NOT NULL,                  -- total awarded = base + vol + bonus, after daily caps (authoritative for the leaderboard)
  "base_points" integer DEFAULT 0 NOT NULL,
  "vol_points" integer DEFAULT 0 NOT NULL,
  "bonus_points" integer DEFAULT 0 NOT NULL,  -- first-transaction bonus
  "is_first" boolean DEFAULT false NOT NULL,  -- the referred wallet's first points-earning tx
  "rule_v" smallint DEFAULT 1 NOT NULL,       -- points schedule version used (see REFERRAL_RULES in code)
  "dedupe_key" text DEFAULT 'once' NOT NULL,  -- 'once' for signup; '<chainId>:<txhash>' for tx
  "tx" text,
  "chain_id" integer,
  "usd_est" numeric(18,2),                    -- ESTIMATE: the app's own USD value at the time (client history) or a stablecoin amount; NULL if unknown
  "usd_basis" text,                           -- app_history | stable_amount
  "occurred_at" timestamptz DEFAULT now() NOT NULL,   -- block time for tx rows
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "si_ref_ev_kind_chk" CHECK ("kind" IN ('signup','tx')),
  CONSTRAINT "si_ref_ev_txkind_chk" CHECK ("tx_kind" IS NULL OR "tx_kind" IN ('send','batch_send','swap','bridge','sweep','scheduled')),
  CONSTRAINT "si_ref_ev_points_chk" CHECK ("points" >= 0 AND "base_points" >= 0 AND "vol_points" >= 0 AND "bonus_points" >= 0),
  CONSTRAINT "si_ref_ev_tx_chk" CHECK ("tx" IS NULL OR "tx" ~ '^0x[0-9a-f]{64}$'),
  CONSTRAINT "si_ref_ev_txrow_chk" CHECK (("kind" = 'tx') = ("tx" IS NOT NULL AND "chain_id" IS NOT NULL AND "tx_kind" IS NOT NULL)),
  CONSTRAINT "si_ref_ev_once" UNIQUE ("referred", "kind", "dedupe_key")
);
CREATE INDEX IF NOT EXISTS "si_ref_ev_referrer" ON "si_referral_events" ("referrer");
CREATE INDEX IF NOT EXISTS "si_ref_ev_referred_at" ON "si_referral_events" ("referred", "occurred_at");
-- A transaction can credit only one referred wallet, once (dedupe by chain + hash across the whole ledger).
CREATE UNIQUE INDEX IF NOT EXISTS "si_ref_ev_tx_uniq" ON "si_referral_events" ("chain_id", "tx") WHERE "tx" IS NOT NULL;

-- Everyone already using the app is "seen", so only genuinely new wallets can ever be attributed.
-- (Runs as the migration role, which bypasses RLS, so si_wallet_data is fully visible here.)
INSERT INTO "si_wallet_seen" ("owner")
  SELECT DISTINCT lower(o) FROM (
    SELECT "owner" AS o FROM "si_wallet_data"
    UNION SELECT "owner" FROM "si_schedules"
    UNION SELECT "owner" FROM "si_autopay_runs"
    UNION SELECT "owner" FROM "si_push_subs"
    UNION SELECT "owner" FROM "si_referrals"
    UNION SELECT "owner" FROM "si_alert_prefs"
  ) t WHERE lower(o) ~ '^0x[0-9a-f]{40}$'
ON CONFLICT DO NOTHING;

-- Server-only: forced RLS, nothing for anon/authenticated/public, full access for the app role. No views (PostgREST would expose them).
ALTER TABLE "si_wallet_seen" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_wallet_seen" FORCE ROW LEVEL SECURITY;
ALTER TABLE "si_referral_attributions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_referral_attributions" FORCE ROW LEVEL SECURITY;
ALTER TABLE "si_referral_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_referral_events" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.si_wallet_seen, public.si_referral_attributions, public.si_referral_events FROM anon, authenticated, public;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fullsend_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.si_wallet_seen, public.si_referral_attributions, public.si_referral_events TO fullsend_app;
    DROP POLICY IF EXISTS fullsend_app_all ON public.si_wallet_seen;
    CREATE POLICY fullsend_app_all ON public.si_wallet_seen FOR ALL TO fullsend_app USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS fullsend_app_all ON public.si_referral_attributions;
    CREATE POLICY fullsend_app_all ON public.si_referral_attributions FOR ALL TO fullsend_app USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS fullsend_app_all ON public.si_referral_events;
    CREATE POLICY fullsend_app_all ON public.si_referral_events FOR ALL TO fullsend_app USING (true) WITH CHECK (true);
  END IF;
END $$;
