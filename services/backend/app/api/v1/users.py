from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.deps import get_current_user
from app.models import User
from app.schemas import ActivityItem, RecentActivityOut, UserOut

router = APIRouter(prefix="/users", tags=["users"])

RECENT_ACTIVITY_SQL = text(
    """
    SELECT 'page' AS kind, p.id AS id, p.title AS title,
           p.updated_at AS occurred_at, p.workspace_id AS workspace_id, w.name AS workspace_name
    FROM pages p
    JOIN workspaces w ON w.id = p.workspace_id
    UNION ALL
    SELECT 'qa_thread', t.id, COALESCE(NULLIF(t.title, ''), '问答线程'),
           COALESCE(t.last_message_at, t.created_at), t.workspace_id, w.name
    FROM qa_threads t
    JOIN workspaces w ON w.id = t.workspace_id
    UNION ALL
    SELECT 'mindmap', m.id, m.title, m.updated_at, m.workspace_id, w.name
    FROM mindmaps m
    JOIN workspaces w ON w.id = m.workspace_id
    UNION ALL
    SELECT 'notebook', n.id, n.title, n.updated_at, n.workspace_id, w.name
    FROM notebooks n
    JOIN workspaces w ON w.id = n.workspace_id
    ORDER BY occurred_at DESC, id DESC
    LIMIT :limit
    """
)


@router.get("/me", response_model=UserOut)
async def get_me(user: User = Depends(get_current_user)) -> UserOut:
    return UserOut.model_validate(user)


@router.get("/me/recent-activity", response_model=RecentActivityOut)
async def recent_activity(
    limit: int = 12,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> RecentActivityOut:
    safe_limit = max(1, min(limit, 50))
    rows = (await db.execute(RECENT_ACTIVITY_SQL, {"limit": safe_limit})).mappings().all()
    return RecentActivityOut(
        items=[
            ActivityItem(
                kind=row["kind"],
                id=row["id"],
                title=row["title"],
                occurred_at=row["occurred_at"],
                workspace_id=row["workspace_id"],
                workspace_name=row["workspace_name"],
            )
            for row in rows
        ]
    )
