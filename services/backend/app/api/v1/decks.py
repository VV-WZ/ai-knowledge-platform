from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db, set_current_user
from app.core.errors import AppError, NotFound
from app.deps import get_current_user, require_workspace
from app.models import Deck, Page, User
from app.schemas import (
    DeckCreateIn,
    DeckGenerateIn,
    DeckGenerateOut,
    DeckOut,
    DeckPagesOut,
    DeckPatchIn,
    ReadingProgressIn,
    ReadingProgressOut,
)
from app.services import decks as service

router = APIRouter(tags=["decks"])


def _expected_version(request: Request, body_version: int | None) -> int | None:
    header = request.headers.get("if-match")
    if not header:
        return body_version
    raw = header.strip().removeprefix("W/").strip().strip('"')
    try:
        return int(raw)
    except ValueError as exc:
        raise AppError("If-Match 必须是解读版本号", code="invalid_if_match", status_code=422) from exc


@router.get("/workspaces/{workspace_id}/decks", response_model=list[DeckOut])
async def list_decks(
    workspace_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[DeckOut]:
    await require_workspace(db, user, workspace_id)
    rows = (
        await db.scalars(
            select(Deck)
            .where(Deck.workspace_id == workspace_id, Deck.deleted_at.is_(None))
            .order_by(Deck.created_at.desc())
        )
    ).all()
    return [await service.deck_out(db, deck) for deck in rows]


@router.post(
    "/workspaces/{workspace_id}/decks",
    response_model=DeckOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_deck(
    workspace_id: uuid.UUID,
    payload: DeckCreateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DeckOut:
    deck = await service.create_deck(
        db,
        user,
        workspace_id,
        title=payload.title,
        template=payload.template,
        source_id=payload.source_id,
        source_version_id=payload.source_version_id,
        auto_generate=payload.auto_generate,
    )
    await db.commit()
    await set_current_user(db, user.id)
    await db.refresh(deck)
    return await service.deck_out(db, deck)


async def _require_deck(db: AsyncSession, user: User, deck_id: uuid.UUID) -> Deck:
    return await service.require_deck(db, user, deck_id)


@router.get("/decks/{deck_id}", response_model=DeckOut)
async def get_deck(
    deck_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DeckOut:
    return await service.deck_out(db, await _require_deck(db, user, deck_id))


@router.get("/decks/{deck_id}/pages", response_model=DeckPagesOut)
async def get_deck_pages(
    deck_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DeckPagesOut:
    deck = await _require_deck(db, user, deck_id)
    return await service.pages_detail(db, user, deck)


@router.patch("/decks/{deck_id}", response_model=DeckOut)
async def patch_deck(
    deck_id: uuid.UUID,
    payload: DeckPatchIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DeckOut:
    deck = await _require_deck(db, user, deck_id)
    service.ensure_version(deck, _expected_version(request, payload.version))
    if payload.title is not None:
        deck.title = payload.title
    if payload.template is not None:
        deck.template = payload.template
    deck.version += 1
    await db.commit()
    await set_current_user(db, user.id)
    await db.refresh(deck)
    return await service.deck_out(db, deck)


@router.delete("/decks/{deck_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_deck(
    deck_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    deck = await _require_deck(db, user, deck_id)
    deck.deleted_at = datetime.now(UTC)
    await db.commit()


@router.post("/decks/{deck_id}/generate", response_model=DeckGenerateOut)
async def generate_deck(
    deck_id: uuid.UUID,
    payload: DeckGenerateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DeckGenerateOut:
    deck = await _require_deck(db, user, deck_id)
    deck = await service.regenerate_deck(
        db,
        user,
        deck,
        source_id=payload.source_id,
        source_version_id=payload.source_version_id,
        title=payload.title,
        template=payload.template,
    )
    await db.commit()
    await set_current_user(db, user.id)
    await db.refresh(deck)
    output = await service.deck_out(db, deck)
    return DeckGenerateOut(
        deck=output, page_count=output.page_count, source_version_id=deck.source_version_id
    )


@router.get("/decks/{deck_id}/progress", response_model=ReadingProgressOut | None)
async def get_deck_progress(
    deck_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReadingProgressOut | None:
    deck = await _require_deck(db, user, deck_id)
    return await service.get_progress(db, user, deck)


@router.post("/decks/{deck_id}/progress", response_model=ReadingProgressOut)
async def save_deck_progress(
    deck_id: uuid.UUID,
    payload: ReadingProgressIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReadingProgressOut:
    deck = await _require_deck(db, user, deck_id)
    page = await db.scalar(select(Page).where(Page.id == payload.page_id, Page.deck_id == deck.id))
    if page is None:
        raise NotFound("页面不存在或不属于当前解读", code="page_not_found")
    progress = await service.save_progress(db, user, deck, page)
    await db.commit()
    return progress
