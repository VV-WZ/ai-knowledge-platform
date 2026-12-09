"""Supabase compatibility: search_path, RLS hardening, Data API lockdown

Revision ID: 0006_supabase_compat
Revises: 0005_memory_knowledge
Create Date: 2026-12-08

The original ``users_self`` policy allowed every row when ``app.user_id`` was
unset. Supabase exposes ``public`` to its Data API by default, so that branch
was a cross-user data leak. This revision:

* removes the NULL branch and adds a narrow email lookup policy used only by
  login/register;
* keeps co-member profile visibility (comment author names) behind a
  SECURITY DEFINER helper owned by the migration role;
* points ``app_rw`` at ``public, extensions`` so citext/vector resolve on
  Supabase;
* revokes Data API roles from the business schema.
"""

from __future__ import annotations

from alembic import op

revision = "0006_supabase_compat"
down_revision = "0005_memory_knowledge"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. Extension and role search_path (Supabase installs citext/vector in the
    #    ``extensions`` schema). Missing role/schema is tolerated so the same
    #    migration can also run on a plain Postgres instance.
    op.execute(
        """
        DO $path$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions')
             AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
            EXECUTE 'GRANT USAGE ON SCHEMA extensions TO app_rw';
          END IF;
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
            EXECUTE 'ALTER ROLE app_rw SET search_path = public, extensions';
          END IF;
        EXCEPTION WHEN insufficient_privilege THEN
          RAISE NOTICE 'skip app_rw search_path update: insufficient privilege';
        END
        $path$;
        """
    )

    # 2. Harden users: only the current user, a login email lookup, or a
    #    visible co-member profile.
    op.execute("DROP POLICY IF EXISTS users_self ON users")
    op.execute(
        """
        CREATE POLICY users_self ON users
          USING (id = NULLIF(current_setting('app.user_id', true), '')::uuid)
          WITH CHECK (true)
        """
    )
    op.execute("DROP POLICY IF EXISTS users_auth_email ON users")
    op.execute(
        """
        CREATE POLICY users_auth_email ON users FOR SELECT
          USING (email = NULLIF(current_setting('app.auth_email', true), '')::citext)
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION app_visible_user_ids()
        RETURNS SETOF uuid
        LANGUAGE sql
        STABLE
        SECURITY DEFINER
        SET search_path = pg_catalog, public
        AS $fn$
          SELECT DISTINCT member.user_id
          FROM public.workspace_members member
          WHERE member.workspace_id IN (
            SELECT own.workspace_id
            FROM public.workspace_members own
            WHERE own.user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
          )
        $fn$
        """
    )
    op.execute("REVOKE ALL ON FUNCTION app_visible_user_ids() FROM PUBLIC")
    op.execute(
        """
        DO $grant$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
            EXECUTE 'GRANT EXECUTE ON FUNCTION app_visible_user_ids() TO app_rw';
          END IF;
        END
        $grant$;
        """
    )
    op.execute("DROP POLICY IF EXISTS users_visible_profiles ON users")
    op.execute(
        """
        CREATE POLICY users_visible_profiles ON users FOR SELECT
          USING (id IN (SELECT app_visible_user_ids()))
        """
    )

    # 3. Close the Supabase Data API surface for business tables. The FastAPI
    #    app connects as app_rw and keeps working; anon/authenticated lose all
    #    privileges on public tables, sequences and functions.
    op.execute(
        """
        DO $revoke$
        DECLARE
          role_name text;
        BEGIN
          FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
              EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM '
                || quote_ident(role_name);
              EXECUTE 'REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM '
                || quote_ident(role_name);
              EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM '
                || quote_ident(role_name);
              EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public '
                || 'REVOKE ALL ON TABLES FROM ' || quote_ident(role_name);
              EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public '
                || 'REVOKE ALL ON SEQUENCES FROM ' || quote_ident(role_name);
            END IF;
          END LOOP;
        EXCEPTION WHEN insufficient_privilege THEN
          RAISE NOTICE 'skip Data API revoke: insufficient privilege';
        END
        $revoke$;
        """
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS users_visible_profiles ON users")
    op.execute("DROP FUNCTION IF EXISTS app_visible_user_ids()")
    op.execute("DROP POLICY IF EXISTS users_auth_email ON users")
    op.execute("DROP POLICY IF EXISTS users_self ON users")
    op.execute(
        """
        CREATE POLICY users_self ON users
          USING (
            id = NULLIF(current_setting('app.user_id', true), '')::uuid
            OR NULLIF(current_setting('app.user_id', true), '') IS NULL
          )
          WITH CHECK (true)
        """
    )
