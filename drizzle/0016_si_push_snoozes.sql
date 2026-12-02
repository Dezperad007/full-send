-- Full Send v3.64: "Snooze 1h" on push notifications. One pending nudge per device endpoint; the schedules cron sends it when due.
-- Server-only (fullsend_app); no amounts, names or addresses besides the owner key.
CREATE TABLE IF NOT EXISTS "si_push_snoozes" (
  "endpoint" text PRIMARY KEY NOT NULL,
  "owner" text NOT NULL,
  "due_at" bigint NOT NULL,
  "kind" text NOT NULL,
  CONSTRAINT "si_push_snoozes_endpoint_chk" CHECK (char_length("endpoint") <= 1000),
  CONSTRAINT "si_push_snoozes_kind_chk" CHECK ("kind" in ('due', 'ahead', 'result', 'received', 'test'))
);
CREATE INDEX IF NOT EXISTS "si_push_snoozes_due" ON "si_push_snoozes" ("due_at");
ALTER TABLE "si_push_snoozes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_push_snoozes" FORCE ROW LEVEL SECURITY;
revoke all on public.si_push_snoozes from anon, authenticated, public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'fullsend_app') then
    grant select, insert, update, delete on public.si_push_snoozes to fullsend_app;
    drop policy if exists fullsend_app_all on public.si_push_snoozes;
    create policy fullsend_app_all on public.si_push_snoozes for all to fullsend_app using (true) with check (true);
  end if;
end $$;
