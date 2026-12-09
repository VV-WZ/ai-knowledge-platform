"""Dispatch parse work to the arq worker.

In development, a missing Worker/Redis degrades to an in-process task. In
production ``PARSE_INLINE_FALLBACK=false`` turns that into a 503 so the API
never silently parses large files itself.
"""

from __future__ import annotations

import logging
import uuid

from arq.connections import RedisSettings, create_pool
from arq.constants import health_check_key_suffix

from app.core.config import settings
from app.core.errors import AppError

logger = logging.getLogger("kb.queue")


def _health_key(pool) -> str:
    return f"{pool.default_queue_name}{health_check_key_suffix}"


def _worker_unavailable(job_id: uuid.UUID) -> AppError:
    return AppError(
        "解析服务不可用：未检测到在线的 Worker，请稍后重试",
        code="worker_unavailable",
        status_code=503,
        details={"job_id": str(job_id)},
    )


async def enqueue_parse(
    *, job_id: uuid.UUID, user_id: uuid.UUID, source_id: uuid.UUID, version_id: uuid.UUID
) -> str:
    """Return 'queued', or 'inline' when the fallback is enabled and no Worker
    is consuming the queue.

    Redis being reachable is not enough: without a worker the job would stay
    queued forever. arq writes a short-lived health key while its worker loop is
    alive, so a missing key means "no consumer". When inline fallback is
    disabled this raises a 503 ``worker_unavailable`` instead.
    """
    if settings.app_env == "test":
        # Tests must not depend on a running worker or Redis.
        return "inline"
    pool = None
    try:
        redis_settings = RedisSettings.from_dsn(settings.redis_url)
        redis_settings.conn_timeout = 1
        redis_settings.conn_retries = 0
        pool = await create_pool(redis_settings)
        if not await pool.get(_health_key(pool)):
            if not settings.inline_parse_fallback_enabled:
                logger.error(
                    "no live arq worker heartbeat, inline fallback disabled",
                    extra={"job_id": str(job_id)},
                )
                raise _worker_unavailable(job_id)
            logger.warning(
                "no live arq worker heartbeat, running parse inline",
                extra={"job_id": str(job_id)},
            )
            return "inline"
        await pool.enqueue_job(
            "parse_source_job",
            str(user_id),
            str(source_id),
            str(version_id),
            str(job_id),
            _job_id=str(job_id),
        )
        return "queued"
    except AppError:
        raise
    except Exception as exc:
        if not settings.inline_parse_fallback_enabled:
            logger.error(
                "redis unavailable, inline fallback disabled: %s",
                type(exc).__name__,
                extra={"job_id": str(job_id)},
            )
            raise _worker_unavailable(job_id) from exc
        logger.warning(
            "redis unavailable, running parse inline: %s", type(exc).__name__, extra={"job_id": str(job_id)}
        )
        return "inline"
    finally:
        if pool is not None:
            await pool.aclose()
