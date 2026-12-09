from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.deps import get_current_user, require_workspace
from app.models import DeckTemplate, User
from app.schemas import DeckTemplateOut

router = APIRouter(prefix="/deck-templates", tags=["deck-templates"])


@router.get("", response_model=list[DeckTemplateOut])
async def list_deck_templates(
    workspace_id: uuid.UUID | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[DeckTemplateOut]:
    if workspace_id is not None:
        await require_workspace(db, user, workspace_id)
        condition = or_(
            DeckTemplate.workspace_id.is_(None),
            DeckTemplate.workspace_id == workspace_id,
        )
    else:
        condition = DeckTemplate.workspace_id.is_(None)
    rows = (
        await db.scalars(
            select(DeckTemplate)
            .where(condition)
            .order_by(DeckTemplate.is_builtin.desc(), DeckTemplate.name)
        )
    ).all()
    return [DeckTemplateOut.model_validate(row) for row in rows]
