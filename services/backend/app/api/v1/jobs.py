from __future__ import annotations

import asyncio
import json
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import SessionLocal, get_db, set_current_user
from app.core.errors import NotFound
from app.core.pagination import clamp_limit, decode_cursor, encode_cursor
from app.deps import get_current_user, require_workspace
from app.models import Job, User
from app.schemas import JobListOut, JobOut

router = APIRouter(tags=["jobs"])
TERMINAL = {"succeeded", "failed", "canceled"}


@router.get("/workspaces/{workspace_id}/jobs", response_model=JobListOut)
async def list_jobs(
    workspace_id: uuid.UUID,
    cursor: str | None = None,
    limit: int = 50,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> JobListOut:
    await require_workspace(db, user, workspace_id)
    safe_limit = clamp_limit(limit)
    stmt = select(Job).where(Job.workspace_id == workspace_id)
    if cursor:
        created_at, item_id = decode_cursor(cursor)
        stmt = stmt.where(tuple_(Job.created_at, Job.id) < tuple_(created_at, item_id))
    rows = list(
        (
            await db.scalars(
                stmt.order_by(Job.created_at.desc(), Job.id.desc()).limit(safe_limit + 1)
            )
        ).all()
    )
    has_more = len(rows) > safe_limit
    items = rows[:safe_limit]
    next_cursor = encode_cursor(items[-1].created_at, items[-1].id) if has_more and items else None
    return JobListOut(
        items=[JobOut.model_validate(item) for item in items],
        next_cursor=next_cursor,
        has_more=has_more,
    )


@router.get("/jobs/{job_id}", response_model=JobOut)
async def get_job(
    job_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> JobOut:
    job = await db.get(Job, job_id)
    if job is None:
        raise NotFound("任务不存在或无权访问", code="job_not_found")
    return JobOut.model_validate(job)


@router.post("/jobs/{job_id}/cancel", response_model=JobOut)
async def cancel_job(
    job_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> JobOut:
    job = await db.get(Job, job_id)
    if job is None:
        raise NotFound("任务不存在或无权访问", code="job_not_found")
    if job.status not in TERMINAL:
        job.status = "canceled"
        job.stage = "canceled"
        job.progress = 100
        job.finished_at = datetime.now(UTC)
        await db.commit()
    return JobOut.model_validate(job)


def _event_for(job: Job) -> tuple[str, dict]:
    payload = {
        "job_id": str(job.id),
        "type": job.type,
        "status": job.status,
        "stage": job.stage,
        "progress": job.progress,
    }
    if job.status == "queued":
        return "job.queued", payload
    if job.status == "running":
        return "job.progress", payload
    if job.status == "succeeded":
        payload["result"] = job.result or {}
        return "job.succeeded", payload
    if job.status == "failed":
        payload["error"] = job.error or {}
        return "job.failed", payload
    return "job.canceled", payload


async def _job_stream(job_id: uuid.UUID, user_id: uuid.UUID, request: Request):
    seq = 0
    last_snapshot: tuple[str, str | None, int] | None = None
    waited = 0.0
    while True:
        if await request.is_disconnected():
            break
        async with SessionLocal() as db:
            await set_current_user(db, user_id)
            job = await db.get(Job, job_id)
            if job is None:
                yield "event: job.failed\ndata: {\"error\":{\"code\":\"job_not_found\"}}\n\n"
                break
            snapshot = (job.status, job.stage, job.progress)
            if snapshot != last_snapshot:
                event, payload = _event_for(job)
                seq += 1
                yield f"id: {seq}\nevent: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
                last_snapshot = snapshot
                waited = 0.0
            terminal = job.status in TERMINAL
        if terminal:
            break
        await asyncio.sleep(1)
        waited += 1
        if waited >= 10:
            seq += 1
            yield f"id: {seq}\nevent: heartbeat\ndata: {json.dumps({'ts': datetime.now(UTC).isoformat()})}\n\n"
            waited = 0


@router.get("/jobs/{job_id}/events")
async def job_events(
    job_id: uuid.UUID,
    request: Request,
    user: User = Depends(get_current_user),
):
    return StreamingResponse(
        _job_stream(job_id, user.id, request),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
