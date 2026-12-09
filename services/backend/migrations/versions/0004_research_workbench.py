"""research workbench: issue extraction, search runs, evidence matrix, revisions

Revision ID: 0004_research_workbench
Revises: 0003_deck_reader
Create Date: 2026-12-08
"""

from __future__ import annotations

from alembic import op

revision = "0004_research_workbench"
# Linearized after the notebook migration to keep a single alembic head.
down_revision = "0004_notebook_module"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # --- issues: rule extraction provenance, suggestions and optimistic versioning
    op.execute(
        """
        ALTER TABLE research_issues
          ADD COLUMN IF NOT EXISTS extraction_method text NOT NULL DEFAULT 'manual',
          ADD COLUMN IF NOT EXISTS extraction_note text,
          ADD COLUMN IF NOT EXISTS status_rationale text,
          ADD COLUMN IF NOT EXISTS suggested_status text,
          ADD COLUMN IF NOT EXISTS suggested_conclusion text,
          ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1,
          ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users(id) ON DELETE SET NULL,
          ADD COLUMN IF NOT EXISTS source_span_id uuid REFERENCES source_spans(id) ON DELETE SET NULL
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_research_issues_ws_created "
        "ON research_issues (workspace_id, created_at DESC, id DESC)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_research_issues_source "
        "ON research_issues (source_id, created_at DESC)"
    )

    # --- immutable snapshots for every issue mutation
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS research_issue_revisions (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          issue_id uuid NOT NULL REFERENCES research_issues(id) ON DELETE CASCADE,
          workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          revision_no integer NOT NULL,
          snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_by uuid REFERENCES users(id) ON DELETE SET NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          UNIQUE (issue_id, revision_no)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_research_issue_revisions_issue "
        "ON research_issue_revisions (issue_id, revision_no DESC)"
    )

    # --- search runs: real keywords, request URLs, per-channel stats
    op.execute(
        """
        ALTER TABLE research_search_runs
          ADD COLUMN IF NOT EXISTS keywords text[] NOT NULL DEFAULT '{}',
          ADD COLUMN IF NOT EXISTS requests jsonb NOT NULL DEFAULT '[]'::jsonb,
          ADD COLUMN IF NOT EXISTS channel_stats jsonb NOT NULL DEFAULT '{}'::jsonb,
          ADD COLUMN IF NOT EXISTS triggered_by uuid REFERENCES users(id) ON DELETE SET NULL
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_research_search_runs_issue_created "
        "ON research_search_runs (issue_id, created_at DESC)"
    )

    # --- evidence: literature metadata as returned by the public APIs
    op.execute(
        """
        ALTER TABLE research_evidence
          ADD COLUMN IF NOT EXISTS provider text,
          ADD COLUMN IF NOT EXISTS external_id text,
          ADD COLUMN IF NOT EXISTS venue text,
          ADD COLUMN IF NOT EXISTS abstract text,
          ADD COLUMN IF NOT EXISTS citations_count integer,
          ADD COLUMN IF NOT EXISTS open_access boolean,
          ADD COLUMN IF NOT EXISTS search_run_id uuid REFERENCES research_search_runs(id) ON DELETE SET NULL,
          ADD COLUMN IF NOT EXISTS keywords_matched text[],
          ADD COLUMN IF NOT EXISTS raw jsonb,
          ADD COLUMN IF NOT EXISTS fetched_at timestamptz
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_research_evidence_issue_created "
        "ON research_evidence (issue_id, created_at DESC)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_research_evidence_issue_doi "
        "ON research_evidence (issue_id, lower(doi))"
    )

    # Tenant RLS for the new revision table (same membership rule as other workspace tables).
    op.execute("ALTER TABLE research_issue_revisions ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE research_issue_revisions FORCE ROW LEVEL SECURITY")
    op.execute("DROP POLICY IF EXISTS research_issue_revisions_tenant ON research_issue_revisions")
    op.execute(
        """
        CREATE POLICY research_issue_revisions_tenant ON research_issue_revisions
        USING (
          workspace_id IN (
            SELECT workspace_id FROM workspace_members
            WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
          )
        )
        WITH CHECK (
          workspace_id IN (
            SELECT workspace_id FROM workspace_members
            WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
          )
        )
        """
    )
    op.execute(
        "GRANT SELECT, INSERT, UPDATE, DELETE ON research_issue_revisions TO app_rw"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS research_issue_revisions CASCADE")
    op.execute(
        "ALTER TABLE research_evidence "
        "DROP COLUMN IF EXISTS fetched_at, "
        "DROP COLUMN IF EXISTS raw, "
        "DROP COLUMN IF EXISTS keywords_matched, "
        "DROP COLUMN IF EXISTS search_run_id, "
        "DROP COLUMN IF EXISTS open_access, "
        "DROP COLUMN IF EXISTS citations_count, "
        "DROP COLUMN IF EXISTS abstract, "
        "DROP COLUMN IF EXISTS venue, "
        "DROP COLUMN IF EXISTS external_id, "
        "DROP COLUMN IF EXISTS provider"
    )
    op.execute(
        "ALTER TABLE research_search_runs "
        "DROP COLUMN IF EXISTS triggered_by, "
        "DROP COLUMN IF EXISTS channel_stats, "
        "DROP COLUMN IF EXISTS requests, "
        "DROP COLUMN IF EXISTS keywords"
    )
    op.execute(
        "ALTER TABLE research_issues "
        "DROP COLUMN IF EXISTS source_span_id, "
        "DROP COLUMN IF EXISTS created_by, "
        "DROP COLUMN IF EXISTS version, "
        "DROP COLUMN IF EXISTS suggested_conclusion, "
        "DROP COLUMN IF EXISTS suggested_status, "
        "DROP COLUMN IF EXISTS status_rationale, "
        "DROP COLUMN IF EXISTS extraction_note, "
        "DROP COLUMN IF EXISTS extraction_method"
    )
    op.execute("DROP INDEX IF EXISTS ix_research_issues_ws_created")
    op.execute("DROP INDEX IF EXISTS ix_research_issues_source")
    op.execute("DROP INDEX IF EXISTS ix_research_search_runs_issue_created")
    op.execute("DROP INDEX IF EXISTS ix_research_evidence_issue_created")
    op.execute("DROP INDEX IF EXISTS ix_research_evidence_issue_doi")
