-- Full Send v3.35: server-side source of truth for per-wallet app data (history, scheduled sends, contacts, crews).
-- Devices only cache it. One row per (wallet, kind, id); deletes are tombstones so every device converges.
-- Access model: the app server connects as fullsend_app and, inside each transaction, sets app.wallet to the wallet whose
-- signed session it just verified. The RLS policy only lets that role see/write rows where owner = app.wallet, so even a
-- bug in app code cannot cross wallets. anon/authenticated (the Supabase Data API roles) get nothing; RLS is forced.
CREATE TABLE IF NOT EXISTS "si_wallet_data" (
  "owner" text NOT NULL,
  "kind" text NOT NULL,
  "id" text NOT NULL,
  "data" jsonb,
  "updated_at" bigint NOT NULL,
  "synced_at" bigint NOT NULL,
  "deleted" boolean DEFAULT false NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "si_wallet_data_pk" PRIMARY KEY ("owner", "kind", "id"),
  CONSTRAINT "si_wallet_data_owner_chk" CHECK ("owner" ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT "si_wallet_data_kind_chk" CHECK ("kind" IN ('history','schedule','contact','crew')),
  CONSTRAINT "si_wallet_data_id_chk" CHECK (char_length("id") BETWEEN 1 AND 160),
  CONSTRAINT "si_wallet_data_size_chk" CHECK ("data" IS NULL OR pg_column_size("data") <= 60000),
  CONSTRAINT "si_wallet_data_tomb_chk" CHECK (("deleted" AND "data" IS NULL) OR (NOT "deleted" AND "data" IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS "si_wallet_data_owner_synced" ON "si_wallet_data" ("owner", "synced_at");
ALTER TABLE "si_wallet_data" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_wallet_data" FORCE ROW LEVEL SECURITY;
revoke all on public.si_wallet_data from anon, authenticated, public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'fullsend_app') then
    grant select, insert, update, delete on public.si_wallet_data to fullsend_app;
    drop policy if exists fullsend_app_owner on public.si_wallet_data;
    create policy fullsend_app_owner on public.si_wallet_data for all to fullsend_app
      using ("owner" = (select current_setting('app.wallet', true)))
      with check ("owner" = (select current_setting('app.wallet', true)));
  end if;
end $$;
