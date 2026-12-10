"""lock down Data API roles: schema USAGE and service_role table privileges

Revision ID: 0007_privilege_lockdown
Revises: 0006_supabase_compat
Create Date: 2026-12-09

0006 removed table/sequence/function privileges from ``anon`` and
``authenticated`` but left schema ``USAGE`` intact. Because both roles are
members of ``PUBLIC`` and ``public`` granted ``USAGE`` to ``PUBLIC``, they
still had effective access to the schema. This revision:

* revokes ``USAGE`` on ``public`` (including the inherited PUBLIC grant) and
  ``extensions`` from ``anon``/``authenticated``;
* revokes ``TRUNCATE``, ``REFERENCES`` and ``TRIGGER`` from ``service_role``
  on business tables, including future tables created by the migration role;
* leaves ``app_rw`` grants and every RLS policy untouched.
"""

from __future__ import annotations

from alembic import op

revision = "0007_privilege_lockdown"
down_revision = "0006_supabase_compat"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        DO $lock_usage$
        DECLARE
          role_name text;
        BEGIN
          IF EXISTS (
            SELECT 1 FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
          ) THEN
            -- Revoke the PUBLIC grant too: anon/authenticated inherit it, so
            -- revoking only their direct grants would not remove access.
            EXECUTE 'REVOKE USAGE ON SCHEMA public FROM PUBLIC';
            FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
              IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
                EXECUTE format('REVOKE USAGE ON SCHEMA public FROM %I', role_name);
              END IF;
            END LOOP;
          END IF;

          IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
            FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
              IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
                EXECUTE format('REVOKE USAGE ON SCHEMA extensions FROM %I', role_name);
              END IF;
            END LOOP;
          END IF;
        END
        $lock_usage$;
        """
    )

    op.execute(
        """
        DO $lock_service_role$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
            EXECUTE 'REVOKE TRUNCATE, REFERENCES, TRIGGER '
              'ON ALL TABLES IN SCHEMA public FROM service_role';
            EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public '
              'REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM service_role';
          END IF;
        END
        $lock_service_role$;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DO $restore_service_role$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
            EXECUTE 'GRANT TRUNCATE, REFERENCES, TRIGGER '
              'ON ALL TABLES IN SCHEMA public TO service_role';
            EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public '
              'GRANT TRUNCATE, REFERENCES, TRIGGER ON TABLES TO service_role';
          END IF;
        END
        $restore_service_role$;
        """
    )

    op.execute(
        """
        DO $restore_usage$
        DECLARE
          role_name text;
        BEGIN
          IF EXISTS (
            SELECT 1 FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
          ) THEN
            EXECUTE 'GRANT USAGE ON SCHEMA public TO PUBLIC';
            FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
              IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
                EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', role_name);
              END IF;
            END LOOP;
          END IF;

          IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
            FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
              IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
                EXECUTE format('GRANT USAGE ON SCHEMA extensions TO %I', role_name);
              END IF;
            END LOOP;
          END IF;
        END
        $restore_usage$;
        """
    )
