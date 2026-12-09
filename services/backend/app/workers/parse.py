"""arq entrypoint for source parsing."""

from __future__ import annotations

from typing import Any

from app.services.parsing import run_parse_job


async def parse_source_job(
    ctx: dict[str, Any],
    user_id: str,
    source_id: str,
    version_id: str,
    job_id: str,
) -> dict[str, Any]:
    return await run_parse_job(
        user_id=user_id, source_id=source_id, version_id=version_id, job_id=job_id
    )
