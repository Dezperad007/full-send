-- v3.67: FORCE ROW LEVEL SECURITY on the five older si_* tables that only had ENABLE (newer tables already force it).
-- The server role (fullsend_app, not the table owner, no BYPASSRLS) keeps access through its existing `fullsend_app_all`
-- policy on each table; FORCE only additionally subjects the owner role to RLS. No anon/authenticated/public grants. Idempotent.
ALTER TABLE "si_fc_notify" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_fc_notify" FORCE ROW LEVEL SECURITY;
ALTER TABLE "si_handoff" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_handoff" FORCE ROW LEVEL SECURITY;
ALTER TABLE "si_push_subs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_push_subs" FORCE ROW LEVEL SECURITY;
ALTER TABLE "si_referrals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_referrals" FORCE ROW LEVEL SECURITY;
ALTER TABLE "si_schedules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_schedules" FORCE ROW LEVEL SECURITY;
