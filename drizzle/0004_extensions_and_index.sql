-- Full Send: pg_cron + pg_net for the 5-minute schedule trigger; drop an index made redundant by si_schedules_due.
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
create extension if not exists pg_net with schema extensions;
drop index if exists public.si_schedules_next;
