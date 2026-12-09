"""deck reader: source version, page comments, reading progress

Revision ID: 0003_deck_reader
Revises: 0002_dataset_catalog_indexes
Create Date: 2026-12-08
"""

from __future__ import annotations

from alembic import op

revision = "0003_deck_reader"
down_revision = "0002_dataset_catalog_indexes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Decks remember which parsed source version produced them, so re-generation is reproducible.
    op.execute(
        """
        ALTER TABLE decks
          ADD COLUMN IF NOT EXISTS source_version_id uuid
          REFERENCES source_versions(id) ON DELETE SET NULL
        """
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_decks_source_version ON decks (source_version_id)")

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS page_comments (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          page_id uuid NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
          workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          block_id uuid REFERENCES page_blocks(id) ON DELETE SET NULL,
          content text NOT NULL,
          anchor jsonb NOT NULL DEFAULT '{}'::jsonb,
          status text NOT NULL DEFAULT 'open'
            CHECK (status IN ('open', 'resolved')),
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_page_comments_page_created "
        "ON page_comments (page_id, created_at DESC)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_page_comments_ws_created "
        "ON page_comments (workspace_id, created_at DESC, id DESC)"
    )

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS deck_reading_progress (
          user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          deck_id uuid NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
          workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          page_id uuid REFERENCES pages(id) ON DELETE SET NULL,
          page_index integer NOT NULL DEFAULT 0,
          total_pages integer NOT NULL DEFAULT 0,
          percent integer NOT NULL DEFAULT 0,
          updated_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, deck_id)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_deck_progress_ws_created "
        "ON deck_reading_progress (workspace_id, updated_at DESC)"
    )

    # Tenant RLS for page comments (same membership rule as other workspace tables).
    op.execute("ALTER TABLE page_comments ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE page_comments FORCE ROW LEVEL SECURITY")
    op.execute("DROP POLICY IF EXISTS page_comments_tenant ON page_comments")
    op.execute(
        """
        CREATE POLICY page_comments_tenant ON page_comments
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

    # Reading progress is additionally scoped to the current user.
    op.execute("ALTER TABLE deck_reading_progress ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE deck_reading_progress FORCE ROW LEVEL SECURITY")
    op.execute("DROP POLICY IF EXISTS deck_reading_progress_self ON deck_reading_progress")
    op.execute(
        """
        CREATE POLICY deck_reading_progress_self ON deck_reading_progress
        USING (
          user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
          AND workspace_id IN (
            SELECT workspace_id FROM workspace_members
            WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
          )
        )
        WITH CHECK (
          user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
          AND workspace_id IN (
            SELECT workspace_id FROM workspace_members
            WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
          )
        )
        """
    )

    op.execute(
        "GRANT SELECT, INSERT, UPDATE, DELETE ON page_comments, deck_reading_progress TO app_rw"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS deck_reading_progress CASCADE")
    op.execute("DROP TABLE IF EXISTS page_comments CASCADE")
    op.execute("DROP INDEX IF EXISTS ix_decks_source_version")
    op.execute("ALTER TABLE decks DROP COLUMN IF EXISTS source_version_id")
