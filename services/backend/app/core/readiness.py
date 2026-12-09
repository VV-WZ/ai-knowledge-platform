from __future__ import annotations

import shutil

from sqlalchemy import text

from app.core.config import settings
from app.core.db import engine
from app.storage.factory import get_storage


async def check_database() -> tuple[str, str]:
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        return "database", "ok"
    except Exception:
        return "database", "error"


async def check_vector() -> tuple[str, str]:
    try:
        async with engine.connect() as conn:
            version = await conn.scalar(
                text("SELECT extversion FROM pg_extension WHERE extname = 'vector'")
            )
        return "vector", f"ok:{version}" if version else "missing"
    except Exception:
        return "vector", "error"


async def check_redis() -> tuple[str, str]:
    try:
        from redis.asyncio import Redis

        client = Redis.from_url(settings.redis_url, socket_connect_timeout=1, socket_timeout=1)
        try:
            await client.ping()
            return "redis", "ok"
        finally:
            await client.aclose()
    except Exception:
        return "redis", "error"


async def check_storage() -> tuple[str, str]:
    try:
        return "storage", await get_storage().health()
    except Exception:
        return "storage", "error"


def check_llm() -> tuple[str, str]:
    return "llm", "configured" if settings.llm_configured else "not_configured"


def check_embedding() -> tuple[str, str]:
    return "embedding", "configured" if settings.embedding_configured else "not_configured"


def check_search() -> tuple[str, str]:
    return "search", "configured" if settings.search_configured else "not_configured"


def check_sandbox() -> tuple[str, str]:
    if not settings.sandbox_enabled:
        return "sandbox", "unavailable"
    if settings.sandbox_runtime == "docker" and shutil.which("docker") is None:
        return "sandbox", "unavailable"
    return "sandbox", "ok"


async def collect_components() -> dict[str, str]:
    results = [
        await check_database(),
        await check_vector(),
        await check_redis(),
        await check_storage(),
        check_llm(),
        check_embedding(),
        check_search(),
        check_sandbox(),
    ]
    return dict(results)


def summarize(components: dict[str, str]) -> str:
    critical = ("database", "vector", "redis", "storage")
    if components.get("database") == "error":
        return "error"
    if any(components.get(name, "error") != "ok" for name in critical):
        return "degraded"
    optional = ("llm", "embedding", "search")
    if any(components.get(name) != "configured" for name in optional):
        return "degraded"
    return "ok"
