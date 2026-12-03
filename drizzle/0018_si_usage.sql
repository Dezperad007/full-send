-- Full Send v3.66: privacy-safe usage counters. Stores counts and HMAC digests only — never wallets, IPs, or transaction hashes.
-- Daily totals + a hash-only dedupe table (HMAC of a wallet or tx id with a server secret).
-- Server-only (fullsend_app). FORCE RLS so PostgREST anon/authenticated see nothing.
CREATE TABLE IF NOT EXISTS "si_usage_daily" (
  "day" date NOT NULL,
  "metric" text NOT NULL,
  "count" integer NOT NULL DEFAULT 0,
  CONSTRAINT "si_usage_daily_pk" PRIMARY KEY ("day", "metric"),
  CONSTRAINT "si_usage_daily_metric_chk" CHECK ("metric" in (
    'pwa_install', 'app_open_standalone', 'first_send', 'sends_success', 'bridges_landed', 'signins_daily_unique'
  )),
  CONSTRAINT "si_usage_daily_count_chk" CHECK ("count" >= 0)
);
CREATE TABLE IF NOT EXISTS "si_usage_seen" (
  "kind" text NOT NULL,
  "day" date NOT NULL DEFAULT '1970-01-01',
  "hash" text NOT NULL,
  CONSTRAINT "si_usage_seen_pk" PRIMARY KEY ("kind", "day", "hash"),
  CONSTRAINT "si_usage_seen_kind_chk" CHECK ("kind" in ('first_send', 'signin', 'send_tx', 'bridge_tx')),
  CONSTRAINT "si_usage_seen_hash_chk" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
ALTER TABLE "si_usage_daily" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_usage_daily" FORCE ROW LEVEL SECURITY;
ALTER TABLE "si_usage_seen" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_usage_seen" FORCE ROW LEVEL SECURITY;
revoke all on public.si_usage_daily, public.si_usage_seen from anon, authenticated, public;

CREATE OR REPLACE VIEW public.si_usage_totals AS
  SELECT metric, sum(count)::integer AS total
  FROM public.si_usage_daily
  GROUP BY metric;

CREATE OR REPLACE VIEW public.si_usage_last_30 AS
  SELECT day, metric, count
  FROM public.si_usage_daily
  WHERE day >= ((timezone('America/New_York', now()))::date - 30)
  ORDER BY day DESC, metric;

revoke all on public.si_usage_totals, public.si_usage_last_30 from anon, authenticated, public;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'fullsend_app') then
    grant select, insert, update, delete on public.si_usage_daily, public.si_usage_seen to fullsend_app;
    grant select on public.si_usage_totals, public.si_usage_last_30 to fullsend_app;
    drop policy if exists fullsend_app_all on public.si_usage_daily;
    create policy fullsend_app_all on public.si_usage_daily for all to fullsend_app using (true) with check (true);
    drop policy if exists fullsend_app_all on public.si_usage_seen;
    create policy fullsend_app_all on public.si_usage_seen for all to fullsend_app using (true) with check (true);
  end if;
end $$;
