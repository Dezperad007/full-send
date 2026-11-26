-- Full Send v3.58: nightly stock route check. Deploys are preview+alias, so Vercel Cron doesn't fire;
-- like fullsend-alerts, pg_cron calls the app (URL + secrets come from Supabase Vault, never stored here).
select cron.schedule('fullsend-stocks', '45 9 * * *',
  replace(replace((select command from cron.job where jobname = 'fullsend-alerts'), '/api/cron/alerts', '/api/cron/stocks'),
          'timeout_milliseconds := 20000', 'timeout_milliseconds := 60000'));
