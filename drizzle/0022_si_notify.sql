-- Full Send notifications: extra alert prefs, push delivery status, digest/wait marks,
-- CoW fill tracking. Additive only — live v3.68 code ignores the new columns/tables.
-- FORCE RLS on every new/changed table. No anon/authenticated grants.

ALTER TABLE "si_alert_prefs"
  ADD COLUMN IF NOT EXISTS "dca" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "auto_send" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "tx_confirmed" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "earn_confirmed" boolean NOT NULL DEFAULT false;

ALTER TABLE "si_push_subs"
  ADD COLUMN IF NOT EXISTS "last_ok_at" bigint,
  ADD COLUMN IF NOT EXISTS "last_error_status" integer,
  ADD COLUMN IF NOT EXISTS "last_error_at" bigint;

ALTER TABLE "si_dca_plans"
  ADD COLUMN IF NOT EXISTS "cow_seen_parts" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "last_digest_at" bigint;

ALTER TABLE "si_tx_tracks" DROP CONSTRAINT IF EXISTS "si_tx_tracks_kind_chk";
ALTER TABLE "si_tx_tracks" ADD CONSTRAINT "si_tx_tracks_kind_chk"
  CHECK ("kind" in ('send', 'swap', 'bridge', 'earn_deposit', 'earn_withdraw'));

CREATE TABLE IF NOT EXISTS "si_alert_marks" (
  "owner" text NOT NULL,
  "kind" text NOT NULL,
  "key" text NOT NULL,
  "at" bigint NOT NULL,
  CONSTRAINT "si_alert_marks_pk" PRIMARY KEY ("owner", "kind", "key"),
  CONSTRAINT "si_alert_marks_owner_chk" CHECK ("owner" ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT "si_alert_marks_kind_chk" CHECK (char_length("kind") BETWEEN 1 AND 32),
  CONSTRAINT "si_alert_marks_key_chk" CHECK (char_length("key") BETWEEN 1 AND 80)
);
ALTER TABLE "si_alert_marks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_alert_marks" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.si_alert_marks FROM anon, authenticated, public;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fullsend_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.si_alert_marks TO fullsend_app;
    DROP POLICY IF EXISTS fullsend_app_all ON public.si_alert_marks;
    CREATE POLICY fullsend_app_all ON public.si_alert_marks FOR ALL TO fullsend_app USING (true) WITH CHECK (true);
  END IF;
END $$;

ALTER TABLE "si_alert_prefs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_alert_prefs" FORCE ROW LEVEL SECURITY;
ALTER TABLE "si_push_subs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_push_subs" FORCE ROW LEVEL SECURITY;
ALTER TABLE "si_dca_plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_dca_plans" FORCE ROW LEVEL SECURITY;
ALTER TABLE "si_tx_tracks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_tx_tracks" FORCE ROW LEVEL SECURITY;
