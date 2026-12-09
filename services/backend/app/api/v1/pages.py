from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db, set_current_user
from app.core.errors import AppError, NotFound
from app.deps import get_current_user
from app.models import Page, PageComment, User
from app.schemas import (
    BlockPatchIn,
    BlocksReplaceIn,
    PageCommentCreateIn,
    PageCommentOut,
    PageCommentPatchIn,
    PageCreateIn,
    PageDetailOut,
    PageFavoriteOut,
    PageOut,
    PagePatchIn,
    PageRegenerateOut,
    PageReorderIn,
    PageRevertIn,
    PageRevisionListOut,
)
from app.services import decks as service

router = APIRouter(tags=["pages"])


def _expected_version(request: Request, body_version: int | None) -> int | None:
    header = request.headers.get("if-match")
    if not header:
        return body_version
    raw = header.strip().removeprefix("W/").strip().strip('"')
    try:
        return int(raw)
    except ValueError as exc:
        raise AppError("If-Match 必须是页面版本号", code="invalid_if_match", status_code=422) from exc


def _to_page_out(page: Page) -> dict:
    return service._page_out(page)


@router.get("/decks/{deck_id}/pages", response_model=list[PageDetailOut])
async def list_deck_pages(
    deck_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[PageDetailOut]:
    deck = await service.require_deck(db, user, deck_id)
    pages = (
        await db.scalars(
            select(Page).where(Page.deck_id == deck.id).order_by(Page.order_index, Page.created_at)
        )
    ).all()
    return [await service.page_detail(db, page) for page in pages]


@router.post(
    "/decks/{deck_id}/pages",
    response_model=PageDetailOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_page(
    deck_id: uuid.UUID,
    payload: PageCreateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PageDetailOut:
    deck = await service.require_deck(db, user, deck_id)
    page = await service.create_page(db, user, deck, payload)
    await db.commit()
    await set_current_user(db, user.id)
    return await service.page_detail(db, page)


@router.patch("/decks/{deck_id}/reorder", response_model=list[PageDetailOut])
async def reorder_pages(
    deck_id: uuid.UUID,
    payload: PageReorderIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[PageDetailOut]:
    deck = await service.require_deck(db, user, deck_id)
    service.ensure_version(deck, _expected_version(request, payload.version))
    pages = await service.reorder_pages(db, deck, payload)
    await db.commit()
    await set_current_user(db, user.id)
    return [await service.page_detail(db, page) for page in pages]


@router.get("/pages/{page_id}", response_model=PageDetailOut)
async def get_page(
    page_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PageDetailOut:
    page = await service.require_page(db, user, page_id)
    return await service.page_detail(db, page)


@router.get("/pages/{page_id}/summary", response_model=PageOut)
async def get_page_summary(
    page_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PageOut:
    page = await service.require_page(db, user, page_id)
    return PageOut.model_validate(_to_page_out(page))


@router.patch("/pages/{page_id}", response_model=PageDetailOut)
async def patch_page(
    page_id: uuid.UUID,
    payload: PagePatchIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PageDetailOut:
    page = await service.require_page(db, user, page_id)
    payload.version = _expected_version(request, payload.version)
    page = await service.patch_page(db, user, page, payload)
    await db.commit()
    await set_current_user(db, user.id)
    return await service.page_detail(db, page)


@router.delete("/pages/{page_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_page(
    page_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    page = await service.require_page(db, user, page_id)
    await service.delete_page(db, user, page)
    await db.commit()


@router.put("/pages/{page_id}/blocks", response_model=PageDetailOut)
async def replace_blocks(
    page_id: uuid.UUID,
    payload: BlocksReplaceIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PageDetailOut:
    page = await service.require_page(db, user, page_id)
    payload.version = _expected_version(request, payload.version)
    page = await service.replace_blocks(db, user, page, payload)
    await db.commit()
    await set_current_user(db, user.id)
    return await service.page_detail(db, page)


@router.post("/pages/{page_id}/blocks", response_model=PageDetailOut)
async def add_block(
    page_id: uuid.UUID,
    payload: BlocksReplaceIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PageDetailOut:
    """Append/replace convenience endpoint: same semantics as PUT for the first version."""
    return await replace_blocks(page_id, payload, request, user, db)


@router.patch("/blocks/{block_id}", response_model=PageDetailOut)
async def patch_block(
    block_id: uuid.UUID,
    payload: BlockPatchIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PageDetailOut:
    block, page = await service._require_block(db, user, block_id)
    payload.version = _expected_version(request, payload.version)
    page = await service.patch_block(db, user, block, page, payload)
    await db.commit()
    await set_current_user(db, user.id)
    return await service.page_detail(db, page)


@router.delete("/blocks/{block_id}", response_model=PageDetailOut)
async def delete_block(
    block_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PageDetailOut:
    block, page = await service._require_block(db, user, block_id)
    page = await service.delete_block(db, user, block, page)
    await db.commit()
    await set_current_user(db, user.id)
    return await service.page_detail(db, page)


@router.post("/pages/{page_id}/regenerate", response_model=PageRegenerateOut)
async def regenerate_page(
    page_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PageRegenerateOut:
    page = await service.require_page(db, user, page_id)
    page = await service.regenerate_page(db, user, page)
    revisions = await service.list_revisions(db, page)
    await db.commit()
    await set_current_user(db, user.id)
    return PageRegenerateOut(
        page=await service.page_detail(db, page),
        revision_no=revisions[0].revision_no if revisions else page.version,
    )


@router.get("/pages/{page_id}/revisions", response_model=PageRevisionListOut)
async def list_page_revisions(
    page_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PageRevisionListOut:
    page = await service.require_page(db, user, page_id)
    return PageRevisionListOut(items=await service.list_revisions(db, page))


@router.post("/pages/{page_id}/revert", response_model=PageDetailOut)
async def revert_page(
    page_id: uuid.UUID,
    payload: PageRevertIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PageDetailOut:
    page = await service.require_page(db, user, page_id)
    page = await service.revert_page(
        db, user, page, payload.revision_no, _expected_version(request, payload.version)
    )
    await db.commit()
    await set_current_user(db, user.id)
    return await service.page_detail(db, page)


@router.get("/pages/{page_id}/comments", response_model=list[PageCommentOut])
async def list_comments(
    page_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[PageCommentOut]:
    page = await service.require_page(db, user, page_id)
    return await service.list_comments(db, page)


@router.post(
    "/pages/{page_id}/comments",
    response_model=PageCommentOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_comment(
    page_id: uuid.UUID,
    payload: PageCommentCreateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PageCommentOut:
    page = await service.require_page(db, user, page_id)
    comment = await service.create_comment(
        db, user, page, payload.content, payload.block_id, payload.anchor
    )
    comment_id = comment.id
    await db.commit()
    await set_current_user(db, user.id)
    comments = await service.list_comments(db, page)
    return next(item for item in comments if item.id == comment_id)


async def _comment_page(db: AsyncSession, user: User, comment_id: uuid.UUID) -> tuple[PageComment, Page]:
    comment = await db.get(PageComment, comment_id)
    if comment is None:
        raise NotFound("批注不存在", code="comment_not_found")
    page = await service.require_page(db, user, comment.page_id)
    return comment, page


@router.patch("/comments/{comment_id}", response_model=PageCommentOut)
async def patch_comment(
    comment_id: uuid.UUID,
    payload: PageCommentPatchIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PageCommentOut:
    _, page = await _comment_page(db, user, comment_id)
    await service.update_comment(db, user, page, comment_id, payload.content, payload.status)
    await db.commit()
    await set_current_user(db, user.id)
    comments = await service.list_comments(db, page)
    return next(item for item in comments if item.id == comment_id)


@router.delete("/comments/{comment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_comment(
    comment_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    _, page = await _comment_page(db, user, comment_id)
    await service.delete_comment(db, user, page, comment_id)
    await db.commit()


@router.post("/pages/{page_id}/favorite", response_model=PageFavoriteOut)
async def favorite_page(
    page_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PageFavoriteOut:
    page = await service.require_page(db, user, page_id)
    page.meta = {**(page.meta or {}), "favorite": True}
    await db.commit()
    return PageFavoriteOut(page_id=page.id, favorite=True)


@router.delete("/pages/{page_id}/favorite", response_model=PageFavoriteOut)
async def unfavorite_page(
    page_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PageFavoriteOut:
    page = await service.require_page(db, user, page_id)
    page.meta = {**(page.meta or {}), "favorite": False}
    await db.commit()
    return PageFavoriteOut(page_id=page.id, favorite=False)
