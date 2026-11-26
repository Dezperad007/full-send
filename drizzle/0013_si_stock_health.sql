-- Full Send v3.58: nightly stock-route health. Server-only (fullsend_app); no user data.
CREATE TABLE IF NOT EXISTS "si_stock_health" (
  "key" text PRIMARY KEY NOT NULL,
  "symbol" text NOT NULL,
  "fails" integer DEFAULT 0 NOT NULL,
  "hidden" boolean DEFAULT false NOT NULL,
  "retained" numeric,
  "last_ok_at" bigint,
  "checked_at" bigint NOT NULL,
  CONSTRAINT "si_stock_health_key_chk" CHECK (char_length("key") <= 120)
);
ALTER TABLE "si_stock_health" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_stock_health" FORCE ROW LEVEL SECURITY;
revoke all on public.si_stock_health from anon, authenticated, public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'fullsend_app') then
    grant select, insert, update, delete on public.si_stock_health to fullsend_app;
    drop policy if exists fullsend_app_all on public.si_stock_health;
    create policy fullsend_app_all on public.si_stock_health for all to fullsend_app using (true) with check (true);
  end if;
end $$;
