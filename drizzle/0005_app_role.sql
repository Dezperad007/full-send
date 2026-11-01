-- Full Send: least-privilege LOGIN role for the server (DATABASE_URL user). Set the password out of band:
--   alter role fullsend_app password '<generated>';   -- never commit it
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'fullsend_app') then create role fullsend_app login noinherit; end if;
end $$;
grant usage on schema public to fullsend_app;
grant select, insert, update, delete on public.si_schedules, public.si_push_subs, public.si_referrals to fullsend_app;
revoke all on public.si_schedules, public.si_push_subs, public.si_referrals from anon, authenticated;
drop policy if exists fullsend_app_all on public.si_schedules;
create policy fullsend_app_all on public.si_schedules for all to fullsend_app using (true) with check (true);
drop policy if exists fullsend_app_all on public.si_push_subs;
create policy fullsend_app_all on public.si_push_subs for all to fullsend_app using (true) with check (true);
drop policy if exists fullsend_app_all on public.si_referrals;
create policy fullsend_app_all on public.si_referrals for all to fullsend_app using (true) with check (true);
