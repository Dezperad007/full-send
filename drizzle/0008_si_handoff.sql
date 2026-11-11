-- Full Send v3.33: one-time, wallet-bound device-data handoff (full-send.vercel.app -> full-send.tech). Rows expire after 14 days.
CREATE TABLE IF NOT EXISTS "si_handoff" (
  "owner" text PRIMARY KEY NOT NULL,
  "payload" jsonb NOT NULL,
  "expires_at" bigint NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
ALTER TABLE "si_handoff" ENABLE ROW LEVEL SECURITY;
revoke all on public.si_handoff from anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'fullsend_app') then
    grant select, insert, update, delete on public.si_handoff to fullsend_app;
    drop policy if exists fullsend_app_all on public.si_handoff;
    create policy fullsend_app_all on public.si_handoff for all to fullsend_app using (true) with check (true);
  end if;
end $$;
