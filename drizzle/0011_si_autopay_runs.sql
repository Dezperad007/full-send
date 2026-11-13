-- Full Send v3.42: Auto-pay execution history (one row per executor attempt: executed / failed / revoked).
-- Server-only (fullsend_app), same pattern as si_schedules. FORCE RLS so PostgREST anon/authenticated see nothing.
-- Holds no keys/signatures; amounts/recipients are what the user already approved. Trimmed to the newest 200 rows/wallet.
CREATE TABLE IF NOT EXISTS "si_autopay_runs" (
  "id" text PRIMARY KEY NOT NULL,
  "owner" text NOT NULL,
  "schedule_id" text NOT NULL,
  "label" text DEFAULT '' NOT NULL,
  "chain_id" integer NOT NULL,
  "symbol" text DEFAULT '' NOT NULL,
  "decimals" integer DEFAULT 18 NOT NULL,
  "amount" text NOT NULL,
  "recipient" text NOT NULL,
  "status" text NOT NULL,
  "tx" text,
  "spend_tx" text,
  "error" text,
  "at" bigint NOT NULL,
  CONSTRAINT "si_autopay_runs_owner_chk" CHECK ("owner" ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT "si_autopay_runs_status_chk" CHECK ("status" IN ('executed','failed','revoked')),
  CONSTRAINT "si_autopay_runs_amount_chk" CHECK ("amount" ~ '^\d{1,40}$'),
  CONSTRAINT "si_autopay_runs_error_chk" CHECK ("error" IS NULL OR char_length("error") <= 300)
);
CREATE INDEX IF NOT EXISTS "si_autopay_runs_owner_at" ON "si_autopay_runs" ("owner", "at" DESC);
ALTER TABLE "si_autopay_runs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_autopay_runs" FORCE ROW LEVEL SECURITY;
revoke all on public.si_autopay_runs from anon, authenticated, public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'fullsend_app') then
    grant select, insert, update, delete on public.si_autopay_runs to fullsend_app;
    drop policy if exists fullsend_app_all on public.si_autopay_runs;
    create policy fullsend_app_all on public.si_autopay_runs for all to fullsend_app using (true) with check (true);
  end if;
end $$;
