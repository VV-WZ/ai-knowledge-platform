from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import Integer, cast, exists, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.errors import AppError, Forbidden, NotFound
from app.deps import get_current_user
from app.models import Dataset, DatasetBookmark, User
from app.schemas import (
    AdminDatasetCreateIn,
    AdminDatasetPatchIn,
    DatasetBookmarkOut,
    DatasetOut,
)
from app.services.datasets import dataset_to_out
from app.services.huggingface import MODALITY_ORDER

router = APIRouter(prefix="/datasets", tags=["datasets"])
admin_router = APIRouter(prefix="/admin/datasets", tags=["admin-datasets"])


def _require_modality(modality: str) -> None:
    if modality not in MODALITY_ORDER:
        raise AppError(
            "不支持的数据模态",
            code="invalid_request",
            status_code=422,
            details={"allowed": list(MODALITY_ORDER)},
        )


async def _get_dataset(db: AsyncSession, dataset_id: uuid.UUID) -> Dataset:
    dataset = await db.get(Dataset, dataset_id)
    if dataset is None:
        raise NotFound("数据集不存在", code="dataset_not_found")
    return dataset


async def _is_bookmarked(db: AsyncSession, user: User, dataset_id: uuid.UUID) -> bool:
    row = await db.scalar(
        select(DatasetBookmark.dataset_id).where(
            DatasetBookmark.user_id == user.id,
            DatasetBookmark.dataset_id == dataset_id,
        )
    )
    return row is not None


@router.get("", response_model=list[DatasetOut])
async def list_datasets(
    q: str | None = None,
    modality: str | None = None,
    task: str | None = None,
    license: str | None = None,
    quick_experiment: bool | None = None,
    is_custom: bool | None = None,
    bookmarked: bool | None = None,
    updated_since_days: int | None = Query(default=None, ge=1, le=3650),
    sort: Literal["updated", "name", "downloads"] = "updated",
    limit: int = Query(default=50, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[DatasetOut]:
    stmt = select(Dataset)
    if q:
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Dataset.name.ilike(pattern),
                Dataset.task.ilike(pattern),
                Dataset.license.ilike(pattern),
                Dataset.meta["description"].astext.ilike(pattern),
            )
        )
    if modality:
        _require_modality(modality)
        stmt = stmt.where(Dataset.modalities.contains([modality]))
    if task:
        stmt = stmt.where(Dataset.task.ilike(f"%{task.strip()}%"))
    if license:
        stmt = stmt.where(Dataset.license.ilike(f"%{license.strip()}%"))
    if quick_experiment is not None:
        stmt = stmt.where(Dataset.quick_experiment.is_(quick_experiment))
    if is_custom is not None:
        stmt = stmt.where(Dataset.is_custom.is_(is_custom))
    if updated_since_days is not None:
        cutoff = datetime.now(UTC) - timedelta(days=updated_since_days)
        stmt = stmt.where(Dataset.updated_at >= cutoff)
    if bookmarked is not None:
        bookmark_exists = exists().where(
            DatasetBookmark.dataset_id == Dataset.id,
            DatasetBookmark.user_id == user.id,
        )
        stmt = stmt.where(bookmark_exists if bookmarked else ~bookmark_exists)

    if sort == "name":
        stmt = stmt.order_by(Dataset.name.asc())
    elif sort == "downloads":
        downloads = cast(Dataset.meta["downloads"].astext, Integer)
        stmt = stmt.order_by(downloads.desc().nulls_last(), Dataset.name.asc())
    else:
        stmt = stmt.order_by(Dataset.updated_at.desc(), Dataset.name.asc())

    rows = (await db.scalars(stmt.limit(limit))).all()
    dataset_ids = [row.id for row in rows]
    bookmarked_ids: set[uuid.UUID] = set()
    if dataset_ids:
        bookmarked_ids = set(
            (
                await db.scalars(
                    select(DatasetBookmark.dataset_id).where(
                        DatasetBookmark.user_id == user.id,
                        DatasetBookmark.dataset_id.in_(dataset_ids),
                    )
                )
            ).all()
        )
    return [
        dataset_to_out(row, bookmarked=row.id in bookmarked_ids)
        for row in rows
    ]


@router.get("/{dataset_id}", response_model=DatasetOut)
async def get_dataset(
    dataset_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DatasetOut:
    dataset = await _get_dataset(db, dataset_id)
    bookmarked = await _is_bookmarked(db, user, dataset.id)
    return dataset_to_out(dataset, bookmarked=bookmarked)


@router.post("/{dataset_id}/bookmark", response_model=DatasetBookmarkOut)
async def bookmark_dataset(
    dataset_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DatasetBookmarkOut:
    dataset = await _get_dataset(db, dataset_id)
    if not await _is_bookmarked(db, user, dataset.id):
        db.add(DatasetBookmark(user_id=user.id, dataset_id=dataset.id))
        await db.commit()
    return DatasetBookmarkOut(dataset_id=dataset.id, bookmarked=True)


@router.delete("/{dataset_id}/bookmark", response_model=DatasetBookmarkOut)
async def unbookmark_dataset(
    dataset_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DatasetBookmarkOut:
    dataset = await _get_dataset(db, dataset_id)
    row = await db.scalar(
        select(DatasetBookmark).where(
            DatasetBookmark.user_id == user.id,
            DatasetBookmark.dataset_id == dataset.id,
        )
    )
    if row is not None:
        await db.delete(row)
        await db.commit()
    return DatasetBookmarkOut(dataset_id=dataset.id, bookmarked=False)


def _require_admin(user: User) -> None:
    if not user.is_admin:
        raise Forbidden("仅管理员可操作", code="forbidden")


@admin_router.post("", response_model=DatasetOut, status_code=201)
async def admin_create_dataset(
    payload: AdminDatasetCreateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DatasetOut:
    _require_admin(user)
    data = payload.model_dump(exclude={"meta"})
    dataset = Dataset(
        **data,
        is_custom=True,
        meta={**payload.meta, "source": "admin", "is_custom": True},
    )
    db.add(dataset)
    await db.commit()
    await db.refresh(dataset)
    return dataset_to_out(dataset)


@admin_router.patch("/{dataset_id}", response_model=DatasetOut)
async def admin_update_dataset(
    dataset_id: uuid.UUID,
    payload: AdminDatasetPatchIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DatasetOut:
    _require_admin(user)
    dataset = await _get_dataset(db, dataset_id)
    updates = payload.model_dump(exclude_unset=True)
    meta = updates.pop("meta", None)
    for key, value in updates.items():
        setattr(dataset, key, value)
    if meta is not None:
        dataset.meta = {**(dataset.meta or {}), **meta}
    await db.commit()
    await db.refresh(dataset)
    return dataset_to_out(dataset)
