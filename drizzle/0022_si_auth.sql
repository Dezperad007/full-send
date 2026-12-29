-- v3.69: single-use sign-in / plan nonces and per-wallet session versions.
-- Additive only: live v3.68 code does not read these tables.
-- Server-only (fullsend_app). FORCE RLS so PostgREST anon/authenticated see nothing.

CREATE TABLE IF NOT EXISTS "si_auth_nonces" (
  "id" text PRIMARY KEY NOT NULL,
  "kind" text NOT NULL,
  "owner" text,
  "expires_at" bigint NOT NULL,
  "consumed_at" bigint,
  "payload_hash" text,
  "used_keys" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "si_auth_nonces_kind_chk" CHECK ("kind" in ('siwe', 'plan'))
);
CREATE INDEX IF NOT EXISTS "si_auth_nonces_exp" ON "si_auth_nonces" ("expires_at");

CREATE TABLE IF NOT EXISTS "si_session_state" (
  "owner" text PRIMARY KEY NOT NULL,
  "version" integer DEFAULT 0 NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);

ALTER TABLE "si_auth_nonces" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_auth_nonces" FORCE ROW LEVEL SECURITY;
ALTER TABLE "si_session_state" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "si_session_state" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.si_auth_nonces, public.si_session_state FROM anon, authenticated, public;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fullsend_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.si_auth_nonces, public.si_session_state TO fullsend_app;
    DROP POLICY IF EXISTS fullsend_app_all ON public.si_auth_nonces;
    CREATE POLICY fullsend_app_all ON public.si_auth_nonces FOR ALL TO fullsend_app USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS fullsend_app_all ON public.si_session_state;
    CREATE POLICY fullsend_app_all ON public.si_session_state FOR ALL TO fullsend_app USING (true) WITH CHECK (true);
  END IF;
END $$;
