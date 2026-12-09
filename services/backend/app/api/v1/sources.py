from __future__ import annotations

import uuid
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlparse

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, Response, status
from sqlalchemy import func, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.uploads import file_download_response
from app.core.config import settings
from app.core.db import get_db, set_current_user
from app.core.errors import AppError, CapabilityUnavailable, NotFound
from app.core.pagination import clamp_limit, decode_cursor, encode_cursor
from app.deps import get_current_user, require_workspace
from app.models import (
    File,
    Job,
    ParseArtifact,
    Source,
    SourceSpan,
    SourceVersion,
    User,
    Workspace,
    WorkspaceMember,
)
from app.schemas import (
    JobOut,
    ParseArtifactOut,
    ReparseIn,
    SourceCreateIn,
    SourceCreateOut,
    SourceDetailOut,
    SourceImportIn,
    SourceListOut,
    SourceOut,
    SourcePatchIn,
    SourceSpanListOut,
    SourceSpanOut,
    SourceVersionOut,
)
from app.services.evidence import render_span_image
from app.services.files import object_key, sha256_hex
from app.services.parsing import run_parse_job_inline
from app.storage.factory import get_storage
from app.workers.queue import enqueue_parse

router = APIRouter(tags=["sources"])


async def _dispatch_parse(
    db: AsyncSession,
    background_tasks: BackgroundTasks,
    *,
    job: Job,
    source: Source,
    user_id: uuid.UUID,
    version_id: uuid.UUID,
) -> None:
    """Queue a parse job, or fail loudly when no Worker is available.

    In production the inline fallback is disabled (see Settings), so a missing
    Worker must mark the job/source failed and return 503 instead of parsing
    inside the API process.
    """
    try:
        dispatch = await enqueue_parse(
            job_id=job.id, user_id=user_id, source_id=source.id, version_id=version_id
        )
    except AppError as exc:
        job.status = "failed"
        job.stage = "failed"
        job.error = {"code": exc.code, "message": exc.message}
        job.finished_at = datetime.now(UTC)
        source.status = "failed"
        source.error = {"code": exc.code, "message": exc.message}
        await db.commit()
        raise
    if dispatch == "inline":
        background_tasks.add_task(
            run_parse_job_inline, user_id, source.id, version_id, job.id
        )


async def _require_source(db: AsyncSession, source_id: uuid.UUID) -> Source:
    source = await db.scalar(
        select(Source).where(Source.id == source_id, Source.deleted_at.is_(None))
    )
    if source is None:
        raise NotFound("资料不存在或无权访问", code="source_not_found")
    return source


async def _latest_version(db: AsyncSession, source: Source) -> SourceVersion | None:
    if source.current_version_id is not None:
        version = await db.get(SourceVersion, source.current_version_id)
        if version is not None:
            return version
    return await db.scalar(
        select(SourceVersion)
        .where(SourceVersion.source_id == source.id)
        .order_by(SourceVersion.version_no.desc())
        .limit(1)
    )


async def _latest_artifact(db: AsyncSession, version: SourceVersion | None) -> ParseArtifact | None:
    if version is None:
        return None
    return await db.scalar(
        select(ParseArtifact)
        .where(ParseArtifact.source_version_id == version.id)
        .order_by(ParseArtifact.created_at.desc())
        .limit(1)
    )


async def _resolve_file(
    db: AsyncSession, user: User, workspace_id: uuid.UUID, payload: SourceCreateIn
) -> tuple[File | None, str]:
    if payload.type in {"web", "paper_url"}:
        host = urlparse(payload.origin_url or "").netloc or "网页资料"
        return None, payload.title or host
    if payload.type == "text":
        text = (payload.text or "").strip()
        data = text.encode("utf-8")
        file_id = uuid.uuid4()
        filename = f"{payload.title or '导入文本'}.txt"
        key = object_key(workspace_id, file_id, filename)
        await get_storage().put(key, data, "text/plain; charset=utf-8")
        file = File(
            id=file_id,
            workspace_id=workspace_id,
            user_id=user.id,
            purpose="source",
            bucket=settings.s3_bucket or "kb",
            storage_key=key,
            original_name=filename,
            mime="text/plain",
            size_bytes=len(data),
            sha256=sha256_hex(data),
            status="ready",
            meta={"source": "inline_text"},
        )
        db.add(file)
        await db.flush()
        return file, payload.title or Path(filename).stem

    if payload.file_id is None:
        raise AppError("文件型资料需要提供 file_id", code="invalid_request", status_code=422)
    file = await db.scalar(
        select(File).where(File.id == payload.file_id, File.deleted_at.is_(None))
    )
    if file is None:
        raise NotFound("文件不存在或无权访问", code="file_not_found")
    if file.purpose != "source":
        raise AppError("该文件不是资料用途", code="invalid_file_purpose", status_code=422)
    if file.status != "ready":
        raise AppError(
            "文件尚未完成上传", code="file_not_ready", status_code=409, details={"status": file.status}
        )
    if file.workspace_id is not None and file.workspace_id != workspace_id:
        raise NotFound("文件不属于该工作区", code="file_not_found")
    file.workspace_id = workspace_id
    return file, payload.title or Path(file.original_name).stem


async def _create_source(
    db: AsyncSession,
    user: User,
    workspace: Workspace,
    payload: SourceCreateIn,
    background_tasks: BackgroundTasks,
) -> SourceCreateOut:
    file, default_title = await _resolve_file(db, user, workspace.id, payload)
    source = Source(
        workspace_id=workspace.id,
        owner_id=user.id,
        type=payload.type,
        title=(payload.title or default_title)[:300],
        status="parsing",
        file_id=file.id if file is not None else None,
        origin_url=payload.origin_url,
        license=payload.license,
        language=payload.language,
        meta={**(payload.meta or {}), "import": {"type": payload.type}},
    )
    db.add(source)
    await db.flush()

    version = SourceVersion(
        source_id=source.id,
        workspace_id=workspace.id,
        version_no=1,
        file_id=file.id if file is not None else None,
        sha256=file.sha256 if file is not None else None,
        parse_status="pending",
    )
    db.add(version)
    await db.flush()
    source.current_version_id = version.id

    job = Job(
        user_id=user.id,
        workspace_id=workspace.id,
        type="parse_source",
        status="queued",
        stage="queued",
        payload={
            "source_id": str(source.id),
            "version_id": str(version.id),
            "source_type": source.type,
        },
    )
    db.add(job)
    await db.commit()
    await set_current_user(db, user.id)
    await db.refresh(source)
    await db.refresh(job)

    await _dispatch_parse(
        db,
        background_tasks,
        job=job,
        source=source,
        user_id=user.id,
        version_id=version.id,
    )

    return SourceCreateOut(
        source=SourceOut.model_validate(source), job=JobOut.model_validate(job)
    )


@router.get("/workspaces/{workspace_id}/sources", response_model=SourceListOut)
async def list_sources(
    workspace_id: uuid.UUID,
    type: str | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    cursor: str | None = None,
    limit: int = 50,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SourceListOut:
    await require_workspace(db, user, workspace_id)
    safe_limit = clamp_limit(limit)
    stmt = select(Source).where(Source.workspace_id == workspace_id, Source.deleted_at.is_(None))
    if type:
        stmt = stmt.where(Source.type == type)
    if status_filter:
        stmt = stmt.where(Source.status == status_filter)
    if cursor:
        created_at, item_id = decode_cursor(cursor)
        stmt = stmt.where(tuple_(Source.created_at, Source.id) < tuple_(created_at, item_id))
    rows = list(
        (
            await db.scalars(
                stmt.order_by(Source.created_at.desc(), Source.id.desc()).limit(safe_limit + 1)
            )
        ).all()
    )
    has_more = len(rows) > safe_limit
    items = rows[:safe_limit]
    next_cursor = encode_cursor(items[-1].created_at, items[-1].id) if has_more and items else None
    return SourceListOut(
        items=[SourceOut.model_validate(item) for item in items],
        next_cursor=next_cursor,
        has_more=has_more,
    )


@router.post(
    "/workspaces/{workspace_id}/sources",
    response_model=SourceCreateOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_source_in_workspace(
    workspace_id: uuid.UUID,
    payload: SourceCreateIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SourceCreateOut:
    workspace = await require_workspace(db, user, workspace_id)
    return await _create_source(db, user, workspace, payload, background_tasks)


@router.post("/sources", response_model=SourceCreateOut, status_code=status.HTTP_201_CREATED)
async def create_source_auto(
    payload: SourceImportIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SourceCreateOut:
    if payload.workspace_id is not None:
        workspace = await require_workspace(db, user, payload.workspace_id)
    else:
        title = payload.title or Path(payload.origin_url or "未命名资料").stem or "未命名资料"
        workspace = Workspace(
            owner_id=user.id,
            name=title[:120],
            template="free",
            settings={},
            last_activity_at=datetime.now(UTC),
        )
        db.add(workspace)
        await db.flush()
        db.add(WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role="owner"))
        await db.flush()
    return await _create_source(db, user, workspace, payload, background_tasks)


@router.get("/sources/{source_id}", response_model=SourceDetailOut)
async def get_source(
    source_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SourceDetailOut:
    source = await _require_source(db, source_id)
    version = await _latest_version(db, source)
    artifact = await _latest_artifact(db, version)
    span_count = 0
    if version is not None:
        span_count = int(
            await db.scalar(
                select(func.count()).select_from(SourceSpan).where(
                    SourceSpan.source_version_id == version.id
                )
            )
            or 0
        )
    detail = SourceDetailOut.model_validate(source)
    detail.current_version = SourceVersionOut.model_validate(version) if version else None
    detail.artifact = ParseArtifactOut.model_validate(artifact) if artifact else None
    detail.outline = list((source.meta or {}).get("outline") or [])
    detail.span_count = span_count
    return detail


@router.patch("/sources/{source_id}", response_model=SourceOut)
async def patch_source(
    source_id: uuid.UUID,
    payload: SourcePatchIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SourceOut:
    source = await _require_source(db, source_id)
    if payload.title is not None:
        source.title = payload.title
    if payload.license is not None:
        source.license = payload.license
    if payload.language is not None:
        source.language = payload.language
    if payload.meta is not None:
        source.meta = {**(source.meta or {}), **payload.meta}
    await db.commit()
    return SourceOut.model_validate(source)


@router.delete("/sources/{source_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_source(
    source_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    source = await _require_source(db, source_id)
    source.deleted_at = datetime.now(UTC)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/sources/{source_id}/reparse", response_model=SourceCreateOut)
async def reparse_source(
    source_id: uuid.UUID,
    payload: ReparseIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SourceCreateOut:
    source = await _require_source(db, source_id)
    current = await _latest_version(db, source)
    if current is None:
        raise NotFound("资料没有可重解析的版本", code="version_not_found")

    if payload.new_version:
        last_no = int(
            await db.scalar(
                select(func.max(SourceVersion.version_no)).where(
                    SourceVersion.source_id == source.id
                )
            )
            or 0
        )
        version = SourceVersion(
            source_id=source.id,
            workspace_id=source.workspace_id,
            version_no=last_no + 1,
            file_id=current.file_id,
            sha256=current.sha256,
            parse_status="pending",
        )
        db.add(version)
        await db.flush()
        source.current_version_id = version.id
    else:
        version = current
        version.parse_status = "pending"

    source.status = "parsing"
    source.error = None
    job = Job(
        user_id=user.id,
        workspace_id=source.workspace_id,
        type="parse_source",
        status="queued",
        stage="queued",
        payload={
            "source_id": str(source.id),
            "version_id": str(version.id),
            "source_type": source.type,
            "reparse": not payload.new_version,
        },
    )
    db.add(job)
    await db.commit()
    await set_current_user(db, user.id)
    await db.refresh(source)
    await db.refresh(job)

    await _dispatch_parse(
        db,
        background_tasks,
        job=job,
        source=source,
        user_id=user.id,
        version_id=version.id,
    )

    return SourceCreateOut(
        source=SourceOut.model_validate(source), job=JobOut.model_validate(job)
    )


@router.get("/sources/{source_id}/versions", response_model=list[SourceVersionOut])
async def list_source_versions(
    source_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[SourceVersionOut]:
    source = await _require_source(db, source_id)
    rows = (
        await db.scalars(
            select(SourceVersion)
            .where(SourceVersion.source_id == source.id)
            .order_by(SourceVersion.version_no.desc())
        )
    ).all()
    return [SourceVersionOut.model_validate(row) for row in rows]


@router.get("/sources/{source_id}/download")
async def download_source(
    source_id: uuid.UUID,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    source = await _require_source(db, source_id)
    version = await _latest_version(db, source)
    file_id = version.file_id if version and version.file_id else source.file_id
    if file_id is None:
        raise AppError(
            "链接型资料没有可下载的原始文件，请打开 origin_url",
            code="source_has_no_file",
            status_code=404,
            details={"origin_url": source.origin_url},
        )
    file = await db.scalar(select(File).where(File.id == file_id, File.deleted_at.is_(None)))
    if file is None:
        raise NotFound("原始文件不存在", code="file_not_found")
    return await file_download_response(file, request)


@router.post("/sources/{source_id}/index", status_code=status.HTTP_202_ACCEPTED)
async def index_source(
    source_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    await _require_source(db, source_id)
    raise CapabilityUnavailable(
        "embedding",
        "向量索引尚未启用：请配置嵌入模型后再重建索引",
        {"source_id": str(source_id)},
    )


@router.get("/source-versions/{version_id}", response_model=SourceVersionOut)
async def get_source_version(
    version_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SourceVersionOut:
    version = await db.get(SourceVersion, version_id)
    if version is None:
        raise NotFound("版本不存在或无权访问", code="version_not_found")
    return SourceVersionOut.model_validate(version)


@router.get("/source-versions/{version_id}/artifact", response_model=ParseArtifactOut)
async def get_source_artifact(
    version_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ParseArtifactOut:
    version = await db.get(SourceVersion, version_id)
    if version is None:
        raise NotFound("版本不存在或无权访问", code="version_not_found")
    artifact = await _latest_artifact(db, version)
    if artifact is None:
        raise NotFound("该版本还没有解析产物", code="artifact_not_found")
    return ParseArtifactOut.model_validate(artifact)


@router.get("/source-versions/{version_id}/spans", response_model=SourceSpanListOut)
async def list_source_spans(
    version_id: uuid.UUID,
    kind: str | None = None,
    cursor: str | None = None,
    limit: int = 100,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SourceSpanListOut:
    version = await db.get(SourceVersion, version_id)
    if version is None:
        raise NotFound("版本不存在或无权访问", code="version_not_found")
    if limit < 1 or limit > 100:
        raise AppError(
            "limit 必须在 1 到 100 之间", code="validation_error", status_code=422
        )
    stmt = select(SourceSpan).where(SourceSpan.source_version_id == version.id)
    if kind:
        stmt = stmt.where(SourceSpan.kind == kind)
    if cursor:
        created_at, item_id = decode_cursor(cursor)
        stmt = stmt.where(tuple_(SourceSpan.created_at, SourceSpan.id) > tuple_(created_at, item_id))
    rows = list(
        (
            await db.scalars(
                stmt.order_by(SourceSpan.created_at.asc(), SourceSpan.id.asc()).limit(limit + 1)
            )
        ).all()
    )
    has_more = len(rows) > limit
    items = rows[:limit]
    next_cursor = encode_cursor(items[-1].created_at, items[-1].id) if has_more and items else None
    return SourceSpanListOut(
        items=[SourceSpanOut.model_validate(item) for item in items],
        next_cursor=next_cursor,
        has_more=has_more,
    )


@router.get("/source-spans/{span_id}", response_model=SourceSpanOut)
async def get_source_span(
    span_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SourceSpanOut:
    span = await db.get(SourceSpan, span_id)
    if span is None:
        raise NotFound("证据锚点不存在或无权访问", code="span_not_found")
    return SourceSpanOut.model_validate(span)


@router.get("/source-spans/{span_id}/image")
async def get_source_span_image(
    span_id: uuid.UUID,
    dpi: int = 130,
    crop: bool = True,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    span = await db.get(SourceSpan, span_id)
    if span is None:
        raise NotFound("证据锚点不存在或无权访问", code="span_not_found")
    await require_workspace(db, user, span.workspace_id)
    png, media_type = await render_span_image(db, span, dpi=dpi, crop=crop)
    return Response(
        content=png,
        media_type=media_type,
        headers={"Cache-Control": "private, max-age=3600"},
    )
