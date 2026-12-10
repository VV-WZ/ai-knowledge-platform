"""initial schema, RLS policies, and contract-alignment items

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-07
"""

from __future__ import annotations

import os
from pathlib import Path

from alembic import op

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None

SQL_PATH = Path(__file__).resolve().parents[1] / "sql" / "0001_initial.sql"

DROP_ORDER = (
    "audit_logs",
    "notifications",
    "dataset_bookmarks",
    "datasets",
    "channel_bindings",
    "job_events",
    "research_update_candidates",
    "research_search_runs",
    "research_evidence",
    "research_issues",
    "deck_templates",
    "run_logs",
    "run_artifacts",
    "run_metrics",
    "simulation_engine_capabilities",
    "simulation_runs",
    "note_blocks",
    "notebook_pages",
    "notebooks",
    "memory_profiles",
    "memory_facts",
    "memory_events",
    "embedding_chunks",
    "citations",
    "qa_messages",
    "qa_threads",
    "change_proposals",
    "mindmap_revisions",
    "mindmap_edges",
    "mindmap_nodes",
    "mindmaps",
    "page_revisions",
    "page_blocks",
    "pages",
    "deck_sources",
    "decks",
    "source_spans",
    "parse_artifacts",
    "source_versions",
    "sources",
    "jobs",
    "files",
    "workspace_members",
    "workspaces",
    "api_tokens",
    "sessions",
    "users",
)


def upgrade() -> None:
    password = os.getenv("APP_DB_PASSWORD")
    if not password:
        raise RuntimeError(
            "APP_DB_PASSWORD is required to create/rotate the app_rw role; "
            "refusing to use the development fallback password."
        )
    sql = SQL_PATH.read_text(encoding="utf-8")
    sql = sql.replace("__APP_DB_PASSWORD__", password.replace("'", "''"))
    # psycopg treats "%" as a placeholder marker even with no parameters.
    sql = sql.replace("%", "%%")
    op.get_bind().exec_driver_sql(sql)


def downgrade() -> None:
    op.get_bind().exec_driver_sql(
        "DROP TABLE IF EXISTS " + ", ".join(DROP_ORDER) + " CASCADE"
    )
