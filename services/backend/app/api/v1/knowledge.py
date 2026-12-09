from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.deps import get_current_user
from app.models import User
from app.schemas import (
    KnowledgeDuplicateGroupOut,
    KnowledgeGraphOut,
    KnowledgeSearchOut,
    KnowledgeStatusOut,
    KnowledgeSummaryOut,
)
from app.services import knowledge as service

router = APIRouter(tags=["knowledge"])


@router.get("/knowledge", response_model=KnowledgeSearchOut)
async def search_knowledge(
    workspace_id: uuid.UUID | None = Query(default=None),
    q: str = Query(default="", max_length=200),
    limit: int = Query(default=100, ge=1, le=300),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeSearchOut:
    return await service.search(
        db, user, workspace_id=workspace_id, query=q, limit=limit
    )


@router.get("/knowledge/status", response_model=KnowledgeStatusOut)
async def knowledge_status_global(
    workspace_id: uuid.UUID | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeStatusOut:
    if workspace_id is None:
        result = await service.search(db, user, query="", limit=1)
        return result.status
    return await service.status(db, user, workspace_id)


@router.get("/knowledge/graph", response_model=KnowledgeGraphOut)
async def knowledge_graph_global(
    workspace_id: uuid.UUID | None = Query(default=None),
    q: str = Query(default="", max_length=200),
    limit: int = Query(default=120, ge=1, le=300),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeGraphOut:
    return await service.graph(
        db, user, workspace_id=workspace_id, query=q, limit=limit
    )


@router.get(
    "/workspaces/{workspace_id}/knowledge", response_model=KnowledgeSearchOut
)
async def search_workspace_knowledge(
    workspace_id: uuid.UUID,
    q: str = Query(default="", max_length=200),
    limit: int = Query(default=100, ge=1, le=300),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeSearchOut:
    return await service.search(
        db, user, workspace_id=workspace_id, query=q, limit=limit
    )


@router.get(
    "/workspaces/{workspace_id}/knowledge/status",
    response_model=KnowledgeStatusOut,
)
async def knowledge_status(
    workspace_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeStatusOut:
    return await service.status(db, user, workspace_id)


@router.get(
    "/workspaces/{workspace_id}/knowledge/duplicates",
    response_model=list[KnowledgeDuplicateGroupOut],
)
async def knowledge_duplicates(
    workspace_id: uuid.UUID,
    q: str = Query(default="", max_length=200),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[KnowledgeDuplicateGroupOut]:
    return await service.duplicates(db, user, workspace_id=workspace_id, query=q)


@router.get(
    "/workspaces/{workspace_id}/knowledge/graph", response_model=KnowledgeGraphOut
)
async def knowledge_graph(
    workspace_id: uuid.UUID,
    q: str = Query(default="", max_length=200),
    limit: int = Query(default=120, ge=1, le=300),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeGraphOut:
    return await service.graph(
        db, user, workspace_id=workspace_id, query=q, limit=limit
    )


@router.post(
    "/workspaces/{workspace_id}/knowledge/summary",
    response_model=KnowledgeSummaryOut,
)
async def summarize_knowledge(
    workspace_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeSummaryOut:
    return await service.summarize(db, user, workspace_id)
