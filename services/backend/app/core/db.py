from __future__ import annotations

import uuid
from collections.abc import AsyncIterator

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import settings


def _connect_args() -> dict[str, object]:
    """asyncpg options required by Supabase/Supavisor deployments."""
    args: dict[str, object] = {}
    if settings.app_db_statement_cache_size >= 0:
        args["statement_cache_size"] = settings.app_db_statement_cache_size
    if settings.app_db_ssl:
        args["ssl"] = True
    return args


if settings.app_env == "test":
    engine = create_async_engine(
        settings.app_database_url, poolclass=NullPool, connect_args=_connect_args()
    )
else:
    engine = create_async_engine(
        settings.app_database_url,
        pool_pre_ping=True,
        pool_size=5,
        max_overflow=10,
        connect_args=_connect_args(),
    )

SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


async def get_db() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        try:
            yield session
        finally:
            await session.rollback()


async def set_config(session: AsyncSession, key: str, value: str) -> None:
    """Set a transaction-local GUC used by RLS policies."""
    await session.execute(
        text("SELECT set_config(:key, :value, true)"), {"key": key, "value": value}
    )


async def set_current_user(session: AsyncSession, user_id: uuid.UUID | str) -> None:
    await set_config(session, "app.user_id", str(user_id))


async def set_auth_lookup_token(session: AsyncSession, token_hash_hex: str) -> None:
    await set_config(session, "app.session_token_hash", token_hash_hex)


async def set_api_token_lookup(session: AsyncSession, token_hash_hex: str) -> None:
    await set_config(session, "app.api_token_hash", token_hash_hex)


async def set_auth_lookup_email(session: AsyncSession, email: str) -> None:
    """Allow the login/register lookup policy to see exactly one email row.

    The users table no longer grants "read everything when app.user_id is unset";
    authentication sets this transaction-local GUC instead.
    """
    await set_config(session, "app.auth_email", email)
