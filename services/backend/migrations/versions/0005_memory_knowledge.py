"""memory system: categories, indexes and one profile per user

Revision ID: 0005_memory_knowledge
Revises: 0004_research_workbench
Create Date: 2026-12-08
"""

from __future__ import annotations

from alembic import op

revision = "0005_memory_knowledge"
down_revision = "0004_research_workbench"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE memory_facts ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'note'"
    )
    op.execute(
        """
        DO $$
        BEGIN
          ALTER TABLE memory_facts
            ADD CONSTRAINT ck_memory_facts_category
            CHECK (category IN (
              'preference', 'goal', 'workspace_knowledge', 'learning_history',
              'common_error', 'resolved_issue', 'unresolved_issue',
              'saved_highlight', 'ai_knowledge', 'note'
            ));
        EXCEPTION WHEN duplicate_object THEN NULL;
        END
        $$;
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_memory_facts_user_scope_time "
        "ON memory_facts (user_id, scope, status, created_at DESC, id DESC)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_memory_facts_user_ws_category "
        "ON memory_facts (user_id, workspace_id, category) WHERE status = 'active'"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_memory_facts_content_trgm "
        "ON memory_facts USING gin (content gin_trgm_ops)"
    )
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_memory_profiles_user "
        "ON memory_profiles (user_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_memory_events_user_ws_time "
        "ON memory_events (user_id, workspace_id, occurred_at DESC)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_memory_events_user_ws_time")
    op.execute("DROP INDEX IF EXISTS uq_memory_profiles_user")
    op.execute("DROP INDEX IF EXISTS ix_memory_facts_content_trgm")
    op.execute("DROP INDEX IF EXISTS ix_memory_facts_user_ws_category")
    op.execute("DROP INDEX IF EXISTS ix_memory_facts_user_scope_time")
    op.execute("ALTER TABLE memory_facts DROP CONSTRAINT IF EXISTS ck_memory_facts_category")
    op.execute("ALTER TABLE memory_facts DROP COLUMN IF EXISTS category")
