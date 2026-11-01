CREATE TABLE IF NOT EXISTS "si_schedules" (
  "id" text PRIMARY KEY NOT NULL,
  "owner" text NOT NULL,
  "mode" text NOT NULL,
  "label" text DEFAULT '' NOT NULL,
  "chain_id" integer NOT NULL,
  "token" text NOT NULL,
  "token_symbol" text NOT NULL,
  "decimals" integer NOT NULL,
  "amount" text NOT NULL,
  "recipient" text NOT NULL,
  "recipient_label" text DEFAULT '' NOT NULL,
  "cadence" jsonb NOT NULL,
  "permission" jsonb,
  "status" text DEFAULT 'active' NOT NULL,
  "runs" integer DEFAULT 0 NOT NULL,
  "max_runs" integer,
  "expires_at" bigint NOT NULL,
  "next_run_at" bigint NOT NULL,
  "due_since" bigint,
  "last_tx" text,
  "last_error" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "si_schedules_owner" ON "si_schedules" ("owner");
CREATE INDEX IF NOT EXISTS "si_schedules_next" ON "si_schedules" ("next_run_at");
