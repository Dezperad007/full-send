-- Full Send v3.41: opt-in alert preferences (received funds + due plans).
-- Server-only (fullsend_app). FORCE RLS so PostgREST anon/authenticated see nothing.
-- Policy is open to the app role (same as si_push_subs / si_schedules) so the cron can scan
-- opted-in wallets; the HTTP API still only ever reads/writes the signed-in owner's row.
CREATE TABLE IF NOT EXISTS "si_alert_prefs" (
  "owner" text PRIMARY KEY NOT NULL,
  "received" boolean DEFAULT false NOT NULL,
  "due" boolean DEFAULT true NOT NULL,
  "tz" text DEFAULT 'America/New_York' NOT NULL,
  "quiet_start" integer,
  "quiet_end" integer,
  "min_amount" text DEFAULT '1' NOT NULL,
  "cursor_ms" bigint DEFAULT 0 NOT NULL,
  "fid" integer,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "si_alert_prefs_owner_chk" CHECK ("owner" ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT "si_alert_prefs_tz_chk" CHECK (char_length("tz") BETWEEN 1 AND 64),
  CONSTRAINT "si_alert_prefs_quiet_chk" CHECK (
    ("quiet_start" IS NULL AND "quiet_end" IS NULL)
    OR ("quiet_start" BETWEEN 0 AND 23 AND "quiet_end" BETWEEN 0 AND 23)
  ),
  CONSTRAINT "si_alert_prefs_min_chk" CHECK ("min_amount" ~ '^\d+(\.\d+)?$' AND char_length("min_amount") <= 20)
);
CREATE INDEX IF NOT EXISTS "si_alert_prefs_received" ON "si_alert_prefs" ("received") WHERE "received" = true;
ALTER TABLE "si_alert_prefs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_alert_prefs" FORCE ROW LEVEL SECURITY;
revoke all on public.si_alert_prefs from anon, authenticated, public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'fullsend_app') then
    grant select, insert, update, delete on public.si_alert_prefs to fullsend_app;
    drop policy if exists fullsend_app_all on public.si_alert_prefs;
    create policy fullsend_app_all on public.si_alert_prefs for all to fullsend_app using (true) with check (true);
  end if;
end $$;
