from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, status
from sqlalchemy import desc, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.deps import get_current_user, require_workspace
from app.models import User, Workspace, WorkspaceMember
from app.schemas import WorkspaceCreateIn, WorkspaceOut, WorkspaceStatsOut

router = APIRouter(prefix="/workspaces", tags=["workspaces"])

COUNT_SQL = text(
    """
    SELECT
      (SELECT count(*) FROM sources WHERE workspace_id = :wid) AS sources,
      (SELECT count(*) FROM decks WHERE workspace_id = :wid) AS decks,
      (SELECT count(*) FROM pages WHERE workspace_id = :wid) AS pages,
      (SELECT count(*) FROM mindmap_nodes WHERE workspace_id = :wid) AS mindmap_nodes,
      (SELECT count(*) FROM qa_threads WHERE workspace_id = :wid) AS qa_threads,
      (SELECT count(*) FROM research_issues WHERE workspace_id = :wid) AS research_issues,
      (SELECT count(*) FROM notebooks WHERE workspace_id = :wid) AS notebooks
    """
)

PIPELINE_SQL = text(
    """
    SELECT
      COALESCE((
        SELECT CASE
          WHEN bool_or(status = 'failed') THEN 'failed'
          WHEN bool_or(status IN ('draft', 'uploading', 'parsing')) THEN 'parsing'
          WHEN bool_or(status = 'partial') THEN 'partial'
          WHEN count(*) > 0 THEN 'ready'
          ELSE 'none'
        END
        FROM sources WHERE workspace_id = :wid
      ), 'none') AS parse,
      COALESCE((
        SELECT CASE
          WHEN bool_or(index_status = 'failed') THEN 'failed'
          WHEN bool_or(index_status IN ('pending', 'indexing')) THEN 'indexing'
          WHEN count(*) > 0 THEN 'ready'
          ELSE 'none'
        END
        FROM sources WHERE workspace_id = :wid
      ), 'none') AS index,
      COALESCE((
        SELECT CASE
          WHEN bool_or(status = 'failed') THEN 'failed'
          WHEN bool_or(status = 'generating') THEN 'generating'
          WHEN count(*) > 0 THEN 'ready'
          ELSE 'none'
        END
        FROM decks WHERE workspace_id = :wid
      ), 'none') AS deck
    """
)


@router.get("", response_model=list[WorkspaceOut])
async def list_workspaces(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[WorkspaceOut]:
    rows = (
        await db.scalars(
            select(Workspace)
            .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
            .where(
                WorkspaceMember.user_id == user.id,
                Workspace.deleted_at.is_(None),
            )
            .order_by(desc(Workspace.last_activity_at), desc(Workspace.created_at))
        )
    ).all()
    return [WorkspaceOut.model_validate(row) for row in rows]


@router.post("", response_model=WorkspaceOut, status_code=status.HTTP_201_CREATED)
async def create_workspace(
    payload: WorkspaceCreateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> WorkspaceOut:
    workspace = Workspace(
        owner_id=user.id,
        name=payload.name,
        template=payload.template,
        settings=payload.settings,
        last_activity_at=datetime.now(UTC),
    )
    db.add(workspace)
    await db.flush()
    db.add(WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role="owner"))
    await db.commit()
    return WorkspaceOut.model_validate(workspace)


@router.get("/{workspace_id}", response_model=WorkspaceOut)
async def get_workspace(
    workspace_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> WorkspaceOut:
    workspace = await require_workspace(db, user, workspace_id)
    return WorkspaceOut.model_validate(workspace)


@router.get("/{workspace_id}/stats", response_model=WorkspaceStatsOut)
async def workspace_stats(
    workspace_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> WorkspaceStatsOut:
    workspace = await require_workspace(db, user, workspace_id)
    counts = (await db.execute(COUNT_SQL, {"wid": workspace_id})).mappings().one()
    pipeline = (await db.execute(PIPELINE_SQL, {"wid": workspace_id})).mappings().one()
    return WorkspaceStatsOut(
        workspace_id=workspace_id,
        counts={key: int(counts[key]) for key in counts.keys()},
        pipeline={key: str(pipeline[key]) for key in pipeline.keys()},
        last_activity_at=workspace.last_activity_at,
    )
