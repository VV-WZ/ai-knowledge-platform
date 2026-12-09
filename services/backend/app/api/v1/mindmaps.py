from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.db import get_db
from app.core.errors import AppError, CapabilityUnavailable
from app.deps import get_current_user, require_workspace
from app.models import User
from app.schemas import (
    MindmapBatchIn,
    MindmapCreateIn,
    MindmapEdgeCreateIn,
    MindmapEdgePatchIn,
    MindmapGraphOut,
    MindmapNodeCreateIn,
    MindmapNodeMoveIn,
    MindmapNodePatchIn,
    MindmapOut,
    MindmapPatchIn,
    MindmapRevertIn,
    MindmapRevisionListOut,
)
from app.services import mindmaps as service

router = APIRouter(tags=["mindmaps"])


def _expected_version(request: Request, body_version: int | None) -> int | None:
    header = request.headers.get("if-match")
    if not header:
        return body_version
    raw = header.strip()
    raw = raw.removeprefix("W/")
    raw = raw.strip().strip('"')
    try:
        return int(raw)
    except ValueError as exc:
        raise AppError(
            "If-Match 必须是导图版本号",
            code="invalid_if_match",
            status_code=422,
        ) from exc


@router.get(
    "/workspaces/{workspace_id}/mindmaps",
    response_model=list[MindmapOut],
)
async def list_mindmaps(
    workspace_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[MindmapOut]:
    await require_workspace(db, user, workspace_id)
    return [MindmapOut.model_validate(item) for item in await service.list_maps(db, workspace_id)]


@router.post(
    "/workspaces/{workspace_id}/mindmaps",
    response_model=MindmapOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_mindmap(
    workspace_id: uuid.UUID,
    payload: MindmapCreateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MindmapOut:
    graph = await service.create_map(db, user, workspace_id, payload)
    return graph.map


@router.get("/mindmaps/{map_id}", response_model=MindmapOut)
async def get_mindmap(
    map_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MindmapOut:
    mindmap = await service.require_map(db, user, map_id)
    graph = await service.build_graph(db, mindmap)
    return graph.map


@router.get("/mindmaps/{map_id}/graph", response_model=MindmapGraphOut)
async def get_mindmap_graph(
    map_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MindmapGraphOut:
    mindmap = await service.require_map(db, user, map_id)
    return await service.build_graph(db, mindmap)


@router.patch("/mindmaps/{map_id}", response_model=MindmapGraphOut)
async def patch_mindmap(
    map_id: uuid.UUID,
    payload: MindmapPatchIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MindmapGraphOut:
    payload.version = _expected_version(request, payload.version)
    return await service.patch_map(db, user, map_id, payload)


@router.delete("/mindmaps/{map_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_mindmap(
    map_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    await service.delete_map(db, user, map_id)


@router.post("/mindmaps/{map_id}/generate", response_model=MindmapGraphOut)
async def generate_mindmap(
    map_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MindmapGraphOut:
    # 生成能力需要模型服务与生成编排，本轮不提供，明确返回不可用。
    await service.require_map(db, user, map_id)
    if not settings.llm_configured:
        raise CapabilityUnavailable(
            "llm",
            "模型服务未配置，导图自动生成暂不可用",
            details={"hint": "配置 LLM_BASE_URL / LLM_API_KEY / LLM_MODEL 后才可能启用"},
        )
    raise AppError(
        "导图自动生成尚未实现",
        code="not_implemented",
        status_code=501,
    )


@router.post("/mindmaps/{map_id}/nodes", response_model=MindmapGraphOut)
async def create_node(
    map_id: uuid.UUID,
    payload: MindmapNodeCreateIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MindmapGraphOut:
    payload.version = _expected_version(request, payload.version)
    return await service.add_node(db, user, map_id, payload)


@router.patch("/nodes/{node_id}", response_model=MindmapGraphOut)
async def patch_node(
    node_id: uuid.UUID,
    payload: MindmapNodePatchIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MindmapGraphOut:
    payload.version = _expected_version(request, payload.version)
    return await service.patch_node(db, user, node_id, payload)


@router.delete("/nodes/{node_id}", response_model=MindmapGraphOut)
async def delete_node(
    node_id: uuid.UUID,
    request: Request,
    reparent: bool = Query(default=False),
    version: int | None = Query(default=None, ge=1),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MindmapGraphOut:
    expected = _expected_version(request, version)
    return await service.delete_node(
        db, user, node_id, reparent=reparent, expected_version=expected
    )


@router.post("/nodes/{node_id}/move", response_model=MindmapGraphOut)
async def move_node(
    node_id: uuid.UUID,
    payload: MindmapNodeMoveIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MindmapGraphOut:
    payload.version = _expected_version(request, payload.version)
    return await service.move_node(db, user, node_id, payload)


@router.post("/mindmaps/{map_id}/edges", response_model=MindmapGraphOut)
async def create_edge(
    map_id: uuid.UUID,
    payload: MindmapEdgeCreateIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MindmapGraphOut:
    payload.version = _expected_version(request, payload.version)
    return await service.add_edge(db, user, map_id, payload)


@router.patch("/edges/{edge_id}", response_model=MindmapGraphOut)
async def patch_edge(
    edge_id: uuid.UUID,
    payload: MindmapEdgePatchIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MindmapGraphOut:
    payload.version = _expected_version(request, payload.version)
    return await service.patch_edge(db, user, edge_id, payload)


@router.delete("/edges/{edge_id}", response_model=MindmapGraphOut)
async def delete_edge(
    edge_id: uuid.UUID,
    request: Request,
    version: int | None = Query(default=None, ge=1),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MindmapGraphOut:
    expected = _expected_version(request, version)
    return await service.delete_edge(db, user, edge_id, expected_version=expected)


@router.post("/mindmaps/{map_id}/batch", response_model=MindmapGraphOut)
async def batch_mindmap(
    map_id: uuid.UUID,
    payload: MindmapBatchIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MindmapGraphOut:
    payload.version = _expected_version(request, payload.version)
    return await service.batch_apply(db, user, map_id, payload)


@router.get("/mindmaps/{map_id}/revisions", response_model=MindmapRevisionListOut)
async def list_mindmap_revisions(
    map_id: uuid.UUID,
    limit: int = Query(default=50, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MindmapRevisionListOut:
    return await service.list_revisions(db, user, map_id, limit=limit)


@router.post("/mindmaps/{map_id}/revert", response_model=MindmapGraphOut)
async def revert_mindmap(
    map_id: uuid.UUID,
    payload: MindmapRevertIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MindmapGraphOut:
    expected = _expected_version(request, payload.version)
    return await service.revert(db, user, map_id, payload.revision_no, expected_version=expected)


@router.post("/mindmaps/{map_id}/export")
async def export_mindmap(
    map_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    await service.require_map(db, user, map_id)
    raise AppError(
        "导图导出尚未实现（PNG/SVG/PDF/Markdown）",
        code="not_implemented",
        status_code=501,
    )


@router.get("/workspaces/{workspace_id}/proposals")
async def list_proposals(
    workspace_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    await require_workspace(db, user, workspace_id)
    raise AppError(
        "AI 变更提案尚未实现（需模型服务与提案队列）",
        code="not_implemented",
        status_code=501,
    )


@router.post("/proposals/{proposal_id}/accept")
async def accept_proposal(
    proposal_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    raise AppError(
        "AI 变更提案尚未实现（需模型服务与提案队列）",
        code="not_implemented",
        status_code=501,
    )


@router.post("/proposals/{proposal_id}/reject")
async def reject_proposal(
    proposal_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    raise AppError(
        "AI 变更提案尚未实现（需模型服务与提案队列）",
        code="not_implemented",
        status_code=501,
    )
