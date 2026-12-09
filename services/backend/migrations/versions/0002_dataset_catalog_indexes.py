"""dataset catalog indexes for Hugging Face metadata sync

Revision ID: 0002_dataset_catalog_indexes
Revises: 0001_initial
Create Date: 2026-12-08
"""

from __future__ import annotations

from alembic import op

revision = "0002_dataset_catalog_indexes"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 同一 Hugging Face 数据集只允许一条索引记录；同步脚本按该键幂等更新。
    op.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS ux_datasets_hub_id
        ON datasets ((meta->>'hub_id'))
        WHERE (meta->>'hub_id') IS NOT NULL
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_datasets_modalities "
        "ON datasets USING gin (modalities)"
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_datasets_license ON datasets (license)")
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_datasets_updated_at ON datasets (updated_at DESC)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_datasets_updated_at")
    op.execute("DROP INDEX IF EXISTS ix_datasets_license")
    op.execute("DROP INDEX IF EXISTS ix_datasets_modalities")
    op.execute("DROP INDEX IF EXISTS ux_datasets_hub_id")
