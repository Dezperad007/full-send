-- Schedules v2: multi-recipient groups (one row per leg, shared group_id + cadence).
-- Cadence v2 (timezone, once/biweekly/custom) lives in the existing jsonb "cadence" column — no change needed.
ALTER TABLE "si_schedules" ADD COLUMN IF NOT EXISTS "group_id" text;
ALTER TABLE "si_schedules" ADD COLUMN IF NOT EXISTS "group_label" text;
ALTER TABLE "si_schedules" ADD COLUMN IF NOT EXISTS "updated_at" timestamp DEFAULT now() NOT NULL;
CREATE INDEX IF NOT EXISTS "si_schedules_group" ON "si_schedules" ("group_id");
-- Due scan: only active rows matter.
CREATE INDEX IF NOT EXISTS "si_schedules_due" ON "si_schedules" ("next_run_at") WHERE "status" = 'active';
