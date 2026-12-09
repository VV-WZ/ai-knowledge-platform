"""notebook module: version, tags, per-user isolation

Revision ID: 0004_notebook_module
Revises: 0003_deck_reader
Create Date: 2026-12-08
"""

from __future__ import annotations

from alembic import op

revision = "0004_notebook_module"
down_revision = "0003_deck_reader"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE notebooks ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1"
    )
    op.execute(
        "ALTER TABLE note_blocks ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}'"
    )

    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_notebooks_user_updated "
        "ON notebooks (user_id, updated_at DESC)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_notebook_pages_notebook_order "
        "ON notebook_pages (notebook_id, order_index, created_at)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_note_blocks_ws_created "
        "ON note_blocks (workspace_id, created_at DESC, id DESC)"
    )

    # Notebooks are private to their creator even when users share a workspace.
    op.execute("ALTER TABLE notebooks ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE notebooks FORCE ROW LEVEL SECURITY")
    op.execute("DROP POLICY IF EXISTS notebooks_tenant ON notebooks")
    op.execute("DROP POLICY IF EXISTS notebooks_self ON notebooks")
    op.execute(
        """
        CREATE POLICY notebooks_self ON notebooks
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

    op.execute("ALTER TABLE notebook_pages ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE notebook_pages FORCE ROW LEVEL SECURITY")
    op.execute("DROP POLICY IF EXISTS notebook_pages_tenant ON notebook_pages")
    op.execute("DROP POLICY IF EXISTS notebook_pages_self ON notebook_pages")
    op.execute(
        """
        CREATE POLICY notebook_pages_self ON notebook_pages
        USING (
          notebook_id IN (
            SELECT id FROM notebooks
            WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
          )
          AND workspace_id IN (
            SELECT workspace_id FROM workspace_members
            WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
          )
        )
        WITH CHECK (
          notebook_id IN (
            SELECT id FROM notebooks
            WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
          )
          AND workspace_id IN (
            SELECT workspace_id FROM workspace_members
            WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
          )
        )
        """
    )

    op.execute("ALTER TABLE note_blocks ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE note_blocks FORCE ROW LEVEL SECURITY")
    op.execute("DROP POLICY IF EXISTS note_blocks_tenant ON note_blocks")
    op.execute("DROP POLICY IF EXISTS note_blocks_self ON note_blocks")
    op.execute(
        """
        CREATE POLICY note_blocks_self ON note_blocks
        USING (
          notebook_page_id IN (
            SELECT p.id FROM notebook_pages p
            JOIN notebooks n ON n.id = p.notebook_id
            WHERE n.user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
          )
          AND workspace_id IN (
            SELECT workspace_id FROM workspace_members
            WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
          )
        )
        WITH CHECK (
          notebook_page_id IN (
            SELECT p.id FROM notebook_pages p
            JOIN notebooks n ON n.id = p.notebook_id
            WHERE n.user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
          )
          AND workspace_id IN (
            SELECT workspace_id FROM workspace_members
            WHERE user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
          )
        )
        """
    )

    op.execute(
        "GRANT SELECT, INSERT, UPDATE, DELETE ON notebooks, notebook_pages, note_blocks TO app_rw"
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS note_blocks_self ON note_blocks")
    op.execute("DROP POLICY IF EXISTS notebook_pages_self ON notebook_pages")
    op.execute("DROP POLICY IF EXISTS notebooks_self ON notebooks")
    op.execute("DROP INDEX IF EXISTS ix_note_blocks_ws_created")
    op.execute("DROP INDEX IF EXISTS ix_notebook_pages_notebook_order")
    op.execute("DROP INDEX IF EXISTS ix_notebooks_user_updated")
    op.execute("ALTER TABLE note_blocks DROP COLUMN IF EXISTS tags")
    op.execute("ALTER TABLE notebooks DROP COLUMN IF EXISTS version")
