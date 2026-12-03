-- Full Send v3.65: watch submitted sends/swaps/bridges for landed / failed / stuck pushes,
-- plus per-category alert prefs (bridge landed, failed/stuck, optional big-incoming USD floor).
-- Server-only (fullsend_app). No amounts or counterparty addresses are stored.
ALTER TABLE "si_alert_prefs"
  ADD COLUMN IF NOT EXISTS "bridge_landed" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "failed_stuck" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "big_incoming" text;
ALTER TABLE "si_alert_prefs" DROP CONSTRAINT IF EXISTS "si_alert_prefs_big_chk";
ALTER TABLE "si_alert_prefs" ADD CONSTRAINT "si_alert_prefs_big_chk"
  CHECK ("big_incoming" IS NULL OR ("big_incoming" ~ '^\d+(\.\d+)?$' AND char_length("big_incoming") <= 12));

CREATE TABLE IF NOT EXISTS "si_tx_tracks" (
  "owner" text NOT NULL,
  "hash" text NOT NULL,
  "kind" text NOT NULL,
  "chain_id" integer NOT NULL,
  "to_chain_id" integer,
  "symbol" text,
  "to_symbol" text,
  "bridge" text,
  "eta_ms" bigint,
  "submitted_at" bigint NOT NULL,
  "status" text NOT NULL DEFAULT 'pending',
  "stuck_at" bigint,
  "notified_at" bigint,
  "updated_at" bigint NOT NULL,
  CONSTRAINT "si_tx_tracks_pk" PRIMARY KEY ("owner", "hash"),
  CONSTRAINT "si_tx_tracks_owner_chk" CHECK ("owner" ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT "si_tx_tracks_hash_chk" CHECK (char_length("hash") <= 88),
  CONSTRAINT "si_tx_tracks_kind_chk" CHECK ("kind" in ('send', 'swap', 'bridge')),
  CONSTRAINT "si_tx_tracks_status_chk" CHECK ("status" in ('pending', 'done', 'landed', 'failed', 'refunded', 'expired')),
  CONSTRAINT "si_tx_tracks_sym_chk" CHECK ("symbol" IS NULL OR char_length("symbol") <= 12),
  CONSTRAINT "si_tx_tracks_tosym_chk" CHECK ("to_symbol" IS NULL OR char_length("to_symbol") <= 12),
  CONSTRAINT "si_tx_tracks_bridge_chk" CHECK ("bridge" IS NULL OR char_length("bridge") <= 60)
);
CREATE INDEX IF NOT EXISTS "si_tx_tracks_pending" ON "si_tx_tracks" ("status", "submitted_at");
ALTER TABLE "si_tx_tracks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_tx_tracks" FORCE ROW LEVEL SECURITY;
revoke all on public.si_tx_tracks from anon, authenticated, public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'fullsend_app') then
    grant select, insert, update, delete on public.si_tx_tracks to fullsend_app;
    drop policy if exists fullsend_app_all on public.si_tx_tracks;
    create policy fullsend_app_all on public.si_tx_tracks for all to fullsend_app using (true) with check (true);
  end if;
end $$;
