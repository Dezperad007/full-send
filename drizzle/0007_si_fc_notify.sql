-- Full Send v3.31: Farcaster mini app notification tokens (from verified webhook events).
-- One row per (fid, app_key): each Farcaster client signs events with its own app key for the user.
CREATE TABLE IF NOT EXISTS "si_fc_notify" (
  "fid" integer NOT NULL,
  "app_key" text NOT NULL,
  "url" text NOT NULL,
  "token" text NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("fid", "app_key")
);
ALTER TABLE "si_fc_notify" ENABLE ROW LEVEL SECURITY;
revoke all on public.si_fc_notify from anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'fullsend_app') then
    grant select, insert, update, delete on public.si_fc_notify to fullsend_app;
    drop policy if exists fullsend_app_all on public.si_fc_notify;
    create policy fullsend_app_all on public.si_fc_notify for all to fullsend_app using (true) with check (true);
  end if;
end $$;
