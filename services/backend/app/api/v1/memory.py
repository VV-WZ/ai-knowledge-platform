from __future__ import annotations

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.deps import get_current_user
from app.models import User
from app.schemas import (
    MemoryClearOut,
    MemoryConsolidateApplyIn,
    MemoryConsolidateApplyOut,
    MemoryConsolidatePreviewIn,
    MemoryConsolidatePreviewOut,
    MemoryConsolidateRevertIn,
    MemoryConsolidateRevertOut,
    MemoryEventListOut,
    MemoryExportOut,
    MemoryFactCreateIn,
    MemoryFactListOut,
    MemoryFactOut,
    MemoryFactPatchIn,
    MemoryIngestIn,
    MemoryIngestOut,
    MemoryOverviewOut,
    MemoryProfileOut,
    MemoryProfilePatchIn,
    MemorySessionOut,
    MemorySummarizeIn,
    MemorySummarizeOut,
)
from app.services import memory as service

router = APIRouter(prefix="/memory", tags=["memory"])


@router.get("/overview", response_model=MemoryOverviewOut)
async def memory_overview(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryOverviewOut:
    return await service.overview(db, user)


@router.get("/events", response_model=MemoryEventListOut)
async def list_memory_events(
    workspace_id: uuid.UUID | None = Query(default=None),
    surface: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryEventListOut:
    items, total = await service.list_events(
        db, user, workspace_id=workspace_id, surface=surface, limit=limit, offset=offset
    )
    return MemoryEventListOut(items=items, total=total)


@router.get("/session", response_model=MemorySessionOut)
async def memory_session(
    workspace_id: uuid.UUID | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemorySessionOut:
    return await service.session_context(db, user, workspace_id=workspace_id)


@router.get("/facts", response_model=MemoryFactListOut)
async def list_memory_facts(
    scope: Literal["account", "workspace"] | None = Query(default=None),
    workspace_id: uuid.UUID | None = Query(default=None),
    category: str | None = Query(default=None),
    q: str | None = Query(default=None, max_length=200),
    status_filter: Literal["active", "superseded", "deleted"] = Query(
        default="active", alias="status"
    ),
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryFactListOut:
    return await service.list_facts(
        db,
        user,
        scope=scope,
        workspace_id=workspace_id,
        category=category,
        query=q,
        status=status_filter,
        limit=limit,
        offset=offset,
    )


@router.post(
    "/facts", response_model=MemoryFactOut, status_code=status.HTTP_201_CREATED
)
async def create_memory_fact(
    payload: MemoryFactCreateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryFactOut:
    return await service.create_fact(db, user, payload)


@router.get("/facts/{fact_id}", response_model=MemoryFactOut)
async def get_memory_fact(
    fact_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryFactOut:
    return await service.get_fact(db, user, fact_id)


@router.patch("/facts/{fact_id}", response_model=MemoryFactOut)
async def patch_memory_fact(
    fact_id: uuid.UUID,
    payload: MemoryFactPatchIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryFactOut:
    return await service.patch_fact(db, user, fact_id, payload)


@router.delete("/facts/{fact_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_memory_fact(
    fact_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    await service.delete_fact(db, user, fact_id)


@router.post("/facts/{fact_id}/restore", response_model=MemoryFactOut)
async def restore_memory_fact(
    fact_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryFactOut:
    return await service.restore_fact(db, user, fact_id)


@router.post("/facts/{fact_id}/lock", response_model=MemoryFactOut)
async def lock_memory_fact(
    fact_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryFactOut:
    return await service.set_locked(db, user, fact_id, True)


@router.post("/facts/{fact_id}/unlock", response_model=MemoryFactOut)
async def unlock_memory_fact(
    fact_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryFactOut:
    return await service.set_locked(db, user, fact_id, False)


@router.get("/profile", response_model=MemoryProfileOut)
async def get_memory_profile(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryProfileOut:
    return await service.get_profile(db, user)


@router.patch("/profile", response_model=MemoryProfileOut)
async def patch_memory_profile(
    payload: MemoryProfilePatchIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryProfileOut:
    return await service.patch_profile(db, user, payload)


@router.post("/ingest", response_model=MemoryIngestOut)
async def ingest_workspace_memory(
    payload: MemoryIngestIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryIngestOut:
    return await service.ingest_workspace(db, user, payload)


@router.post("/consolidate/preview", response_model=MemoryConsolidatePreviewOut)
async def consolidate_preview(
    payload: MemoryConsolidatePreviewIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryConsolidatePreviewOut:
    return await service.consolidate_preview(
        db,
        user,
        workspace_id=payload.workspace_id,
        scope=payload.scope,
        threshold=payload.similarity_threshold,
    )


@router.post("/consolidate/apply", response_model=MemoryConsolidateApplyOut)
async def consolidate_apply(
    payload: MemoryConsolidateApplyIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryConsolidateApplyOut:
    return await service.consolidate_apply(db, user, payload.preview_id)


@router.post("/consolidate/revert", response_model=MemoryConsolidateRevertOut)
async def consolidate_revert(
    payload: MemoryConsolidateRevertIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryConsolidateRevertOut:
    return await service.consolidate_revert(db, user, payload.preview_id)


@router.get("/export", response_model=MemoryExportOut)
async def export_memory(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryExportOut:
    filename, content, fact_count, event_count = await service.export_memory(db, user)
    return MemoryExportOut(
        filename=filename,
        content=content,
        fact_count=fact_count,
        event_count=event_count,
    )


@router.post("/summarize", response_model=MemorySummarizeOut)
async def summarize_memory(
    payload: MemorySummarizeIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemorySummarizeOut:
    return await service.summarize(db, user, payload)


@router.delete("/workspaces/{workspace_id}", response_model=MemoryClearOut)
async def clear_workspace_memory(
    workspace_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MemoryClearOut:
    deleted_facts, deleted_events = await service.clear_workspace(db, user, workspace_id)
    return MemoryClearOut(
        workspace_id=workspace_id,
        deleted_facts=deleted_facts,
        deleted_events=deleted_events,
    )


@router.get("/export/download", include_in_schema=False)
async def download_memory_export(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    filename, content, _, _ = await service.export_memory(db, user)
    return Response(
        content=content,
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
