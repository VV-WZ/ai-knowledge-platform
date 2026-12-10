"""allow browser/manual source parse states

Revision ID: 0008_source_manual_status
Revises: 0006_supabase_compat
Create Date: 2026-12-10

The contest build has no Python parser. Uploaded sources start in
``pending_manual`` and become ``parsed_browser`` after pdf.js extracts text in
the browser and posts it back. Both states are real, persisted states; neither
pretends the document is ``ready``.
"""

from __future__ import annotations

from alembic import op

revision = "0008_source_manual_status"
down_revision = "0006_supabase_compat"
branch_labels = None
depends_on = None

STATUSES = (
    "draft",
    "uploading",
    "parsing",
    "ready",
    "partial",
    "failed",
    "unsupported",
    "pending_manual",
    "parsed_browser",
)


def upgrade() -> None:
    op.execute("ALTER TABLE sources DROP CONSTRAINT IF EXISTS sources_status_check")
    values = ", ".join(f"'{status}'" for status in STATUSES)
    op.execute(
        f"ALTER TABLE sources ADD CONSTRAINT sources_status_check "
        f"CHECK (status IN ({values}))"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE sources DROP CONSTRAINT IF EXISTS sources_status_check")
    legacy = ", ".join(
        f"'{status}'"
        for status in STATUSES
        if status not in {"pending_manual", "parsed_browser"}
    )
    op.execute(
        f"ALTER TABLE sources ADD CONSTRAINT sources_status_check "
        f"CHECK (status IN ({legacy}))"
    )
