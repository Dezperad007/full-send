-- Full Send v3.63: durable Earn history. Per-vault scan cursor + every Deposit/Withdraw on that vault,
-- so /api/earn/history only scans blocks after the cursor. Public onchain data; server-only (fullsend_app writes).
CREATE TABLE IF NOT EXISTS "si_earn_cursor" (
  "vault" text PRIMARY KEY NOT NULL,
  "start_block" bigint NOT NULL,
  "head" bigint NOT NULL,
  "updated_at" bigint NOT NULL,
  CONSTRAINT "si_earn_cursor_vault_chk" CHECK ("vault" ~ '^0x[0-9a-f]{40}$')
);
CREATE TABLE IF NOT EXISTS "si_earn_events" (
  "vault" text NOT NULL,
  "block" bigint NOT NULL,
  "log_index" integer NOT NULL,
  "kind" text NOT NULL,
  "owner" text NOT NULL,
  "assets" numeric(78,0) NOT NULL,
  "shares" numeric(78,0) NOT NULL,
  CONSTRAINT "si_earn_events_pk" PRIMARY KEY ("vault", "block", "log_index"),
  CONSTRAINT "si_earn_events_kind_chk" CHECK ("kind" in ('deposit', 'withdraw')),
  CONSTRAINT "si_earn_events_owner_chk" CHECK ("owner" ~ '^0x[0-9a-f]{40}$')
);
CREATE INDEX IF NOT EXISTS "si_earn_events_owner_idx" ON "si_earn_events" ("vault", "owner");
ALTER TABLE "si_earn_cursor" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_earn_cursor" FORCE ROW LEVEL SECURITY;
ALTER TABLE "si_earn_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_earn_events" FORCE ROW LEVEL SECURITY;
revoke all on public.si_earn_cursor from anon, authenticated, public;
revoke all on public.si_earn_events from anon, authenticated, public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'fullsend_app') then
    grant select, insert, update on public.si_earn_cursor to fullsend_app;
    grant select, insert on public.si_earn_events to fullsend_app;
    drop policy if exists fullsend_app_all on public.si_earn_cursor;
    create policy fullsend_app_all on public.si_earn_cursor for all to fullsend_app using (true) with check (true);
    drop policy if exists fullsend_app_all on public.si_earn_events;
    create policy fullsend_app_all on public.si_earn_events for all to fullsend_app using (true) with check (true);
  end if;
end $$;
