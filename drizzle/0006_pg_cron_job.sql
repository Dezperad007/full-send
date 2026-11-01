-- Full Send: every 5 min, pg_net calls /api/cron/schedules. URL, CRON_SECRET and the Vercel bypass token live in Vault:
--   select vault.create_secret('<https://…/api/cron/schedules>', 'fullsend_cron_url');
--   select vault.create_secret('<CRON_SECRET>', 'cron_secret');
--   select vault.create_secret('<protection bypass token>', 'vercel_bypass');   -- previews only
-- After a redeploy: select vault.update_secret((select id from vault.secrets where name='fullsend_cron_url'), '<new url>');
select cron.schedule('fullsend-schedules', '*/5 * * * *', $$
  select net.http_get(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'fullsend_cron_url'),
    headers := jsonb_strip_nulls(jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'),
      'x-vercel-protection-bypass', (select decrypted_secret from vault.decrypted_secrets where name = 'vercel_bypass'))),
    timeout_milliseconds := 20000);
$$);
