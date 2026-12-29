-- Privy Auto-send for scheduled sends. Hard caps only: total_cap, spent, delegated.
-- Reminder and Coinbase Auto-pay rows stay unchanged (total_cap null, delegated false).
-- si_schedules already has FORCE RLS; this only adds columns. No anon/authenticated grants.
ALTER TABLE "si_schedules" ADD COLUMN IF NOT EXISTS "total_cap" text;
ALTER TABLE "si_schedules" ADD COLUMN IF NOT EXISTS "spent" text DEFAULT '0' NOT NULL;
ALTER TABLE "si_schedules" ADD COLUMN IF NOT EXISTS "delegated" boolean DEFAULT false NOT NULL;

ALTER TABLE "si_schedules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_schedules" FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fullsend_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.si_schedules TO fullsend_app;
  END IF;
END $$;

-- Auto-send uses the same 1-minute Supabase pg_cron job as Fast DCA (/api/cron/dca).
-- Do NOT add a sub-daily cron to vercel.json (Hobby allows daily only).
-- See drizzle/0020_si_dca.sql for the pg_cron snippet.
