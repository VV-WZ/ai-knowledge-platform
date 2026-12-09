from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db, set_current_user
from app.core.errors import AppError
from app.deps import get_current_user
from app.models import User
from app.schemas import (
    NoteBlockCreateIn,
    NoteBlockOut,
    NoteBlockPatchIn,
    NoteBlockReorderIn,
    NotebookCollectIn,
    NotebookCollectOut,
    NotebookCreateIn,
    NotebookDetailOut,
    NotebookExportIn,
    NotebookExportOut,
    NotebookOut,
    NotebookPageCreateIn,
    NotebookPageOut,
    NotebookPagePatchIn,
    NotebookPatchIn,
    NotebookSearchOut,
)
from app.services import notebooks as service

router = APIRouter(tags=["notebooks"])


def _expected_version(request: Request, body_version: int | None) -> int | None:
    header = request.headers.get("if-match")
    if not header:
        return body_version
    raw = header.strip().removeprefix("W/").strip().strip('"')
    try:
        return int(raw)
    except ValueError as exc:
        raise AppError(
            "If-Match 必须是笔记本版本号", code="invalid_if_match", status_code=422
        ) from exc


@router.get("/notebooks", response_model=list[NotebookOut])
async def list_all_notebooks(
    workspace_id: uuid.UUID | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[NotebookOut]:
    return await service.list_notebooks(db, user, workspace_id)


@router.get(
    "/workspaces/{workspace_id}/notebooks",
    response_model=list[NotebookOut],
)
async def list_notebooks(
    workspace_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[NotebookOut]:
    return await service.list_notebooks(db, user, workspace_id)


@router.post(
    "/workspaces/{workspace_id}/notebooks",
    response_model=NotebookOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_notebook(
    workspace_id: uuid.UUID,
    payload: NotebookCreateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NotebookOut:
    notebook = await service.create_notebook(db, user, workspace_id, payload)
    await set_current_user(db, user.id)
    return await service.notebook_out(db, notebook)


@router.get("/notebooks/{notebook_id}", response_model=NotebookDetailOut)
async def get_notebook(
    notebook_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NotebookDetailOut:
    notebook = await service.require_notebook(db, user, notebook_id)
    return await service.detail_out(db, notebook)


@router.patch("/notebooks/{notebook_id}", response_model=NotebookOut)
async def patch_notebook(
    notebook_id: uuid.UUID,
    payload: NotebookPatchIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NotebookOut:
    payload.version = _expected_version(request, payload.version)
    notebook = await service.patch_notebook(db, user, notebook_id, payload)
    return await service.notebook_out(db, notebook)


@router.delete("/notebooks/{notebook_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_notebook(
    notebook_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    await service.delete_notebook(db, user, notebook_id)


@router.get("/notebooks/{notebook_id}/pages", response_model=list[NotebookPageOut])
async def list_notebook_pages(
    notebook_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[NotebookPageOut]:
    return await service.list_pages(db, user, notebook_id)


@router.post(
    "/notebooks/{notebook_id}/pages",
    response_model=list[NotebookPageOut],
    status_code=status.HTTP_201_CREATED,
)
async def create_notebook_page(
    notebook_id: uuid.UUID,
    payload: NotebookPageCreateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[NotebookPageOut]:
    return await service.create_page(db, user, notebook_id, payload)


@router.patch("/notebook-pages/{page_id}", response_model=list[NotebookPageOut])
async def patch_notebook_page(
    page_id: uuid.UUID,
    payload: NotebookPagePatchIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[NotebookPageOut]:
    return await service.patch_page(db, user, page_id, payload)


@router.delete("/notebook-pages/{page_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_notebook_page(
    page_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    await service.delete_page(db, user, page_id)


@router.post(
    "/notebooks/{notebook_id}/collect",
    response_model=NotebookCollectOut,
)
async def collect_into_notebook(
    notebook_id: uuid.UUID,
    payload: NotebookCollectIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NotebookCollectOut:
    return await service.collect(db, user, notebook_id, payload)


@router.post(
    "/notebook-pages/{page_id}/blocks",
    response_model=NoteBlockOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_note_block(
    page_id: uuid.UUID,
    payload: NoteBlockCreateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NoteBlockOut:
    return await service.create_block(db, user, page_id, payload)


@router.post(
    "/notebook-pages/{page_id}/blocks/reorder",
    response_model=list[NoteBlockOut],
)
async def reorder_note_blocks(
    page_id: uuid.UUID,
    payload: NoteBlockReorderIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[NoteBlockOut]:
    return await service.reorder_blocks(db, user, page_id, payload.block_ids)


@router.patch("/note-blocks/{block_id}", response_model=NoteBlockOut)
async def patch_note_block(
    block_id: uuid.UUID,
    payload: NoteBlockPatchIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NoteBlockOut:
    return await service.patch_block(db, user, block_id, payload)


@router.delete("/note-blocks/{block_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_note_block(
    block_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    await service.delete_block(db, user, block_id)


@router.get("/notebooks/{notebook_id}/search", response_model=NotebookSearchOut)
async def search_notebook(
    notebook_id: uuid.UUID,
    q: str = Query(default="", max_length=200),
    limit: int = Query(default=50, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NotebookSearchOut:
    return await service.search(db, user, notebook_id, q, limit=limit)


@router.post("/notebooks/{notebook_id}/export", response_model=NotebookExportOut)
async def export_notebook(
    notebook_id: uuid.UUID,
    payload: NotebookExportIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NotebookExportOut:
    return await service.export_markdown(db, user, notebook_id)


@router.get("/notebooks/{notebook_id}/backlinks")
async def notebook_backlinks(
    notebook_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    notebook = await service.require_notebook(db, user, notebook_id)
    raise AppError(
        "笔记本反向链接尚未实现：需要问答/研究模块主动写入 notebook 引用关系",
        code="not_implemented",
        status_code=501,
        details={"notebook_id": str(notebook.id)},
    )
