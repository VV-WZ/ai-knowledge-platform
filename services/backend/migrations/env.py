from __future__ import annotations

import os
from logging.config import fileConfig
from pathlib import Path

from alembic import context
from sqlalchemy import create_engine, pool

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

repo_root = Path(__file__).resolve().parents[3]
env_file = repo_root / ".env"
if env_file.exists():
    for raw_line in env_file.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())

database_url = os.getenv("DATABASE_URL")
if not database_url:
    raise RuntimeError(
        "DATABASE_URL is not set; refusing to fall back to alembic.ini. "
        "Migrations must use the Supavisor session-pooler DSN "
        "(postgresql+psycopg://postgres.<project-ref>:<password>@"
        "<region>.pooler.supabase.com:5432/<database>)."
    )
# Keep the URL only in memory: writing it into the Alembic config would make
# ConfigParser interpolate percent-escaped password characters.

target_metadata = None


def run_migrations_offline() -> None:
    context.configure(
        url=database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    # Supabase installs citext/pg_trgm/vector in the ``extensions`` schema. The
    # migration role must be able to resolve those types without schema-
    # qualifying every column. A non-existent schema in search_path is ignored.
    # libpq options are space-separated, so the schema list must not contain
    # spaces ("public,extensions", not "public, extensions").
    search_path = os.getenv("DB_SEARCH_PATH", "public,extensions").replace(" ", "")
    connectable = create_engine(
        database_url,
        poolclass=pool.NullPool,
        future=True,
        connect_args={"options": f"-csearch_path={search_path}"},
    )
    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
