from __future__ import annotations

import uuid

import pytest

from app.core.config import Settings, settings
from app.core.errors import AppError
from app.workers.queue import enqueue_parse


def test_inline_parse_fallback_defaults_off_in_production() -> None:
    production = Settings(_env_file=None, app_env="production", parse_inline_fallback=None)
    development = Settings(_env_file=None, app_env="development", parse_inline_fallback=None)

    assert production.inline_parse_fallback_enabled is False
    assert development.inline_parse_fallback_enabled is True


def test_inline_parse_fallback_can_be_overridden() -> None:
    explicit = Settings(_env_file=None, app_env="production", parse_inline_fallback=True)

    assert explicit.inline_parse_fallback_enabled is True


def test_supabase_connection_defaults_are_pooler_safe() -> None:
    config = Settings(_env_file=None)

    assert config.app_db_statement_cache_size == 0
    assert config.app_db_ssl is False


@pytest.mark.asyncio
async def test_missing_worker_fails_loudly_when_inline_is_disabled(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "parse_inline_fallback", False)
    monkeypatch.setattr(settings, "redis_url", "redis://127.0.0.1:6399/0")

    with pytest.raises(AppError) as exc_info:
        await enqueue_parse(
            job_id=uuid.uuid4(),
            user_id=uuid.uuid4(),
            source_id=uuid.uuid4(),
            version_id=uuid.uuid4(),
        )

    assert exc_info.value.code == "worker_unavailable"
    assert exc_info.value.status_code == 503
