-- Full Send Auto-DCA: CoW TWAP tracker + Privy Fast DCA plans and run history.
-- Server-only (fullsend_app). FORCE RLS so PostgREST anon/authenticated see nothing.
-- Never stores private keys. CoW execution stays on CoW Protocol; Fast DCA uses a
-- user-granted, revocable Privy delegated signer.

CREATE TABLE IF NOT EXISTS "si_dca_plans" (
  "id" text PRIMARY KEY NOT NULL,
  "owner" text NOT NULL,
  "engine" text NOT NULL,
  "label" text DEFAULT '' NOT NULL,
  "chain_id" integer NOT NULL,
  "sell_token" text NOT NULL,
  "sell_symbol" text NOT NULL,
  "sell_decimals" integer NOT NULL,
  "buy_token" text NOT NULL,
  "buy_symbol" text NOT NULL,
  "buy_decimals" integer NOT NULL,
  "amount" text NOT NULL,
  "freq" text NOT NULL,
  "max_runs" integer NOT NULL,
  "runs" integer DEFAULT 0 NOT NULL,
  "spent" text DEFAULT '0' NOT NULL,
  "cap_amount" text NOT NULL,
  "slippage_bps" integer DEFAULT 50 NOT NULL,
  "min_buy_amount" text DEFAULT '0' NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "expires_at" bigint NOT NULL,
  "next_run_at" bigint NOT NULL,
  "last_tx" text,
  "last_error" text,
  "delegated" boolean DEFAULT false NOT NULL,
  "cow_salt" text,
  "cow_shed" text,
  "cow_order_hash" text,
  "cow_setup_tx" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "si_dca_plans_engine_chk" CHECK ("engine" in ('cow', 'privy')),
  CONSTRAINT "si_dca_plans_status_chk" CHECK ("status" in ('active', 'paused', 'cancelled', 'done', 'revoked')),
  CONSTRAINT "si_dca_plans_freq_chk" CHECK ("freq" in ('1m', '5m', '15m', '1h', 'daily', 'weekly'))
);
CREATE INDEX IF NOT EXISTS "si_dca_plans_owner" ON "si_dca_plans" ("owner");
CREATE INDEX IF NOT EXISTS "si_dca_plans_next" ON "si_dca_plans" ("next_run_at");
CREATE INDEX IF NOT EXISTS "si_dca_plans_status" ON "si_dca_plans" ("status");

CREATE TABLE IF NOT EXISTS "si_dca_runs" (
  "id" text PRIMARY KEY NOT NULL,
  "plan_id" text NOT NULL,
  "owner" text NOT NULL,
  "status" text NOT NULL,
  "sell_amount" text NOT NULL,
  "buy_amount" text,
  "tx" text,
  "error" text,
  "at" bigint NOT NULL,
  CONSTRAINT "si_dca_runs_status_chk" CHECK ("status" in ('claimed', 'executed', 'failed', 'skipped'))
);
CREATE INDEX IF NOT EXISTS "si_dca_runs_plan" ON "si_dca_runs" ("plan_id");
CREATE INDEX IF NOT EXISTS "si_dca_runs_owner" ON "si_dca_runs" ("owner");

ALTER TABLE "si_dca_plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_dca_plans" FORCE ROW LEVEL SECURITY;
ALTER TABLE "si_dca_runs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_dca_runs" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.si_dca_plans, public.si_dca_runs FROM anon, authenticated, public;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fullsend_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.si_dca_plans, public.si_dca_runs TO fullsend_app;
    DROP POLICY IF EXISTS fullsend_app_all ON public.si_dca_plans;
    CREATE POLICY fullsend_app_all ON public.si_dca_plans FOR ALL TO fullsend_app USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS fullsend_app_all ON public.si_dca_runs;
    CREATE POLICY fullsend_app_all ON public.si_dca_runs FOR ALL TO fullsend_app USING (true) WITH CHECK (true);
  END IF;
END $$;

-- Fast DCA needs a 1-minute tick. Vercel Hobby only allows daily crons, so do NOT add
-- /api/cron/dca to vercel.json. After this migration, schedule it from Supabase pg_cron
-- (Vault must already hold fullsend_cron_url, cron_secret, and optionally vercel_bypass
-- from drizzle/0006). Point the URL at /api/cron/dca:
--
--   select vault.update_secret(
--     (select id from vault.secrets where name = 'fullsend_cron_url'),
--     'https://full-send.tech/api/cron/dca'
--   );
--
-- If schedules still need their own 5-minute job, keep that URL on /api/cron/schedules
-- and create a second Vault secret, e.g. fullsend_dca_cron_url, then:
--
--   select cron.schedule('fullsend-dca', '* * * * *', $$
--     select net.http_get(
--       url := (select decrypted_secret from vault.decrypted_secrets where name = 'fullsend_dca_cron_url'),
--       headers := jsonb_strip_nulls(jsonb_build_object(
--         'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'),
--         'x-vercel-protection-bypass', (select decrypted_secret from vault.decrypted_secrets where name = 'vercel_bypass'))),
--       timeout_milliseconds := 55000);
--   $$);
--
-- Create the Vault secret first (once):
--   select vault.create_secret('https://full-send.tech/api/cron/dca', 'fullsend_dca_cron_url');
