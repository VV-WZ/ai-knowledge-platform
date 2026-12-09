from __future__ import annotations

import pytest
from sqlalchemy.engine import make_url

from app.core.config import settings

# Use NullPool + isolated loops for TestClient compatibility.
settings.app_env = "test"


def connect_kwargs(database_url: str) -> dict[str, object]:
    url = make_url(database_url)
    return {
        "host": url.host,
        "port": url.port,
        "dbname": url.database,
        "user": url.username,
        "password": url.password,
    }


def database_available() -> bool:
    try:
        import psycopg

        with psycopg.connect(**connect_kwargs(settings.database_url), connect_timeout=2) as conn:
            conn.execute("SELECT 1")
        return True
    except Exception:
        return False


DB_AVAILABLE = database_available()
requires_db = pytest.mark.skipif(
    not DB_AVAILABLE, reason="PostgreSQL 未启动或未执行迁移"
)
