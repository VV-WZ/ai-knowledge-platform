from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime, timedelta
from urllib.parse import quote

from fastapi import APIRouter, Depends, Request, Response, status
from fastapi.responses import RedirectResponse, StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.db import get_db
from app.core.errors import AppError, NotFound
from app.deps import get_current_user, require_workspace
from app.models import File, User
from app.schemas import (
    FileOut,
    UploadCompleteIn,
    UploadInitIn,
    UploadInitOut,
    UploadTargetOut,
)
from app.services.files import (
    ensure_supported_source,
    guess_mime,
    hash_object,
    object_key,
    sanitize_filename,
    sha256_hex,
)
from app.storage.factory import get_storage

router = APIRouter(tags=["uploads"])

RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")
UPLOAD_TTL_SECONDS = 900


def _max_bytes() -> int:
    return settings.max_upload_mb * 1024 * 1024


def _too_large() -> AppError:
    return AppError(
        f"文件超过 {settings.max_upload_mb}MB 限制",
        code="payload_too_large",
        status_code=413,
        details={"max_mb": settings.max_upload_mb},
    )


async def get_file_for_user(db: AsyncSession, user: User, file_id: uuid.UUID) -> File:
    file = await db.scalar(select(File).where(File.id == file_id, File.deleted_at.is_(None)))
    if file is None or (file.workspace_id is None and file.user_id != user.id):
        raise NotFound("文件不存在或无权访问", code="file_not_found")
    return file


def _content_disposition(filename: str) -> str:
    return f"attachment; filename*=UTF-8''{quote(filename)}"


async def file_download_response(file: File, request: Request) -> Response:
    storage = get_storage()
    presigned = await storage.presign_get(file.storage_key, 300, file.original_name)
    range_header = request.headers.get("range")
    if presigned and not range_header:
        return RedirectResponse(presigned, status_code=status.HTTP_302_FOUND)

    size = file.size_bytes
    start, end = 0, max(size - 1, 0)
    partial = False
    if range_header:
        match = RANGE_RE.match(range_header.strip())
        if not match:
            return Response(
                status_code=416, headers={"Content-Range": f"bytes */{size}"}
            )
        raw_start, raw_end = match.groups()
        if raw_start == "" and raw_end == "":
            return Response(status_code=416, headers={"Content-Range": f"bytes */{size}"})
        if raw_start == "":
            suffix = int(raw_end)
            start = max(size - suffix, 0)
            end = size - 1
        else:
            start = int(raw_start)
            end = min(int(raw_end), size - 1) if raw_end else size - 1
        if start > end or start >= size:
            return Response(status_code=416, headers={"Content-Range": f"bytes */{size}"})
        partial = True

    headers = {
        "Content-Type": file.mime or "application/octet-stream",
        "Content-Length": str(max(end - start + 1, 0)),
        "Content-Disposition": _content_disposition(file.original_name),
        "Accept-Ranges": "bytes",
    }
    if partial:
        headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    return StreamingResponse(
        storage.open_range(file.storage_key, start, end),
        status_code=206 if partial else 200,
        headers=headers,
    )


@router.post(
    "/workspaces/{workspace_id}/uploads",
    response_model=UploadInitOut,
    status_code=status.HTTP_201_CREATED,
)
async def init_upload(
    workspace_id: uuid.UUID,
    payload: UploadInitIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UploadInitOut:
    await require_workspace(db, user, workspace_id)
    if payload.size_bytes > _max_bytes():
        raise _too_large()
    filename = sanitize_filename(payload.filename)
    mime = guess_mime(filename, payload.mime)
    if payload.purpose == "source":
        ensure_supported_source(filename, mime)

    file_id = uuid.uuid4()
    storage = get_storage()
    key = object_key(workspace_id, file_id, filename)
    file = File(
        id=file_id,
        workspace_id=workspace_id,
        user_id=user.id,
        purpose=payload.purpose,
        bucket=settings.s3_bucket or "kb",
        storage_key=key,
        original_name=filename,
        mime=mime,
        size_bytes=payload.size_bytes,
        sha256=payload.sha256,
        status="pending",
        meta={"declared_size": payload.size_bytes},
    )
    db.add(file)
    await db.commit()

    expires_at = datetime.now(UTC) + timedelta(seconds=UPLOAD_TTL_SECONDS)
    presigned = await storage.presign_put(key, mime, UPLOAD_TTL_SECONDS)
    if presigned:
        target = UploadTargetOut(
            mode="single",
            method="PUT",
            url=presigned,
            headers={"Content-Type": mime},
            expires_at=expires_at,
        )
    else:
        target = UploadTargetOut(
            mode="api",
            method="PUT",
            url=f"/api/v1/uploads/{file_id}/content",
            headers={"Content-Type": mime},
            expires_at=expires_at,
        )
    return UploadInitOut(file=FileOut.model_validate(file), upload=target)


@router.put("/uploads/{file_id}/content", response_model=FileOut)
async def upload_content(
    file_id: uuid.UUID,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FileOut:
    file = await get_file_for_user(db, user, file_id)
    if file.status != "pending":
        raise AppError("文件已上传完成，不能重复写入", code="file_not_pending", status_code=409)
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > _max_bytes():
        raise _too_large()
    data = await request.body()
    if not data:
        raise AppError("上传内容为空", code="invalid_request", status_code=400)
    if len(data) > _max_bytes():
        raise _too_large()
    content_type = (
        request.headers.get("content-type", "").split(";", 1)[0].strip()
        or file.mime
        or "application/octet-stream"
    )
    await get_storage().put(file.storage_key, data, content_type)
    file.size_bytes = len(data)
    file.mime = content_type
    file.meta = {
        **(file.meta or {}),
        "sha256_actual": sha256_hex(data),
        "uploaded_at": datetime.now(UTC).isoformat(),
    }
    await db.commit()
    return FileOut.model_validate(file)


@router.post("/uploads/{file_id}/complete", response_model=FileOut)
async def complete_upload(
    file_id: uuid.UUID,
    payload: UploadCompleteIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FileOut:
    file = await get_file_for_user(db, user, file_id)
    if file.status == "ready":
        return FileOut.model_validate(file)
    if file.status != "pending":
        raise AppError("文件当前状态不可完成上传", code="invalid_state", status_code=409)

    storage = get_storage()
    try:
        info = await storage.head(file.storage_key)
        if info.size > _max_bytes():
            raise _too_large()
        if info.size <= 0:
            raise AppError("文件内容为空", code="file_empty", status_code=409)
        # Stream the object through SHA-256 instead of get_bytes(): completion
        # must not hold the whole file in memory on a 512MB Render instance.
        actual, actual_size = await hash_object(storage, file.storage_key)
    except AppError:
        raise
    except Exception as exc:
        raise AppError(
            "对象存储不可用或文件尚未写入",
            code="storage_unavailable",
            status_code=503,
            details={"reason": type(exc).__name__},
        ) from exc
    if actual_size <= 0:
        raise AppError("文件内容为空", code="file_empty", status_code=409)

    expected = payload.sha256 or file.sha256
    if expected and expected != actual:
        raise AppError(
            "文件哈希与声明值不一致",
            code="checksum_mismatch",
            status_code=422,
            details={"expected": expected, "actual": actual},
        )

    file.size_bytes = actual_size
    file.sha256 = actual
    file.status = "ready"
    file.meta = {**(file.meta or {}), "sha256_actual": actual}
    await db.commit()
    return FileOut.model_validate(file)


@router.get("/files/{file_id}", response_model=FileOut)
async def get_file(
    file_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FileOut:
    file = await get_file_for_user(db, user, file_id)
    return FileOut.model_validate(file)


@router.get("/files/{file_id}/content")
async def get_file_content(
    file_id: uuid.UUID,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    file = await get_file_for_user(db, user, file_id)
    if file.status != "ready":
        raise AppError("文件尚未完成上传", code="file_not_ready", status_code=409)
    return await file_download_response(file, request)


@router.delete("/files/{file_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_file(
    file_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    file = await get_file_for_user(db, user, file_id)
    file.deleted_at = datetime.now(UTC)
    file.status = "deleted"
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
