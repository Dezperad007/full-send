-- Push subscriptions for due-schedule notifications (Web Push / VAPID).
CREATE TABLE IF NOT EXISTS "si_push_subs" (
  "endpoint" text PRIMARY KEY NOT NULL,
  "owner" text NOT NULL,
  "p256dh" text NOT NULL,
  "auth" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "si_push_subs_owner" ON "si_push_subs" ("owner");

-- Referral codes (code → referrer address). Counts only; no PII.
CREATE TABLE IF NOT EXISTS "si_referrals" (
  "code" text PRIMARY KEY NOT NULL,
  "owner" text NOT NULL UNIQUE,
  "clicks" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);

-- Supabase hardening: these tables are only read/written by the server
-- (DATABASE_URL role, which bypasses RLS). Enabling RLS with no policies makes
-- them invisible to the public anon/authenticated PostgREST roles.
ALTER TABLE "si_schedules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_push_subs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_referrals" ENABLE ROW LEVEL SECURITY;
