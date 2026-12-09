from __future__ import annotations

import logging
from typing import Any

logger = logging.getLogger("kb.worker")


async def health_ping(ctx: dict[str, Any], payload: dict[str, Any] | None = None) -> dict[str, Any]:
    """Cheap queue round-trip used by smoke checks."""
    logger.info("worker health ping", extra={"route": "worker.health_ping"})
    return {"ok": True, "payload": payload or {}}


async def cleanup_expired_sessions(ctx: dict[str, Any]) -> int:
    """Placeholder cron job; implementation lands with the auth maintenance module."""
    logger.info("cleanup_expired_sessions tick", extra={"route": "worker.cron"})
    return 0
