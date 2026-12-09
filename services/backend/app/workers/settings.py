from __future__ import annotations

import logging
from typing import Any

from arq import cron
from arq.connections import RedisSettings

from app.core.config import settings
from app.core.logging import configure_logging
from app.workers.parse import parse_source_job
from app.workers.tasks import cleanup_expired_sessions, health_ping

logger = logging.getLogger("kb.worker")


async def on_startup(ctx: dict[str, Any]) -> None:
    configure_logging()
    logger.info("arq worker started", extra={"route": "worker.startup"})


async def on_shutdown(ctx: dict[str, Any]) -> None:
    logger.info("arq worker stopped", extra={"route": "worker.shutdown"})


class WorkerSettings:
    functions = [health_ping, parse_source_job]
    cron_jobs = [cron(cleanup_expired_sessions, hour=3, minute=10)]
    on_startup = on_startup
    on_shutdown = on_shutdown
    redis_settings = RedisSettings.from_dsn(settings.redis_url)
    max_jobs = 4
    job_timeout = 600
    keep_result = 3600
    # Short heartbeat so the API can detect "Redis up but no worker" and fall
    # back to in-process parsing instead of leaving jobs queued forever.
    health_check_interval = 30
