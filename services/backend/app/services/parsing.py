"""Persist parse jobs: status transitions, spans, artifacts and failure reporting."""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import SessionLocal, set_current_user
from app.models import File, Job, ParseArtifact, Source, SourceSpan, SourceVersion
from app.parsing import PARSER_VERSION, ParseOutcome, detect_parser, parse_document_async
from app.parsing.base import ParseError
from app.storage.factory import get_storage

logger = logging.getLogger("kb.parse")


def _now() -> datetime:
    return datetime.now(UTC)


async def _reset_context(db: AsyncSession, user_id: uuid.UUID) -> None:
    await set_current_user(db, user_id)


async def _commit(db: AsyncSession, user_id: uuid.UUID) -> None:
    await db.commit()
    await _reset_context(db, user_id)


async def _progress(db: AsyncSession, user_id: uuid.UUID, job: Job, stage: str, progress: int) -> None:
    job.stage = stage
    job.progress = max(0, min(progress, 99))
    await _commit(db, user_id)


async def _fail(
    db: AsyncSession,
    user_id: uuid.UUID,
    *,
    job: Job | None,
    source: Source | None,
    version: SourceVersion | None,
    artifact: ParseArtifact | None,
    code: str,
    message: str,
    details: dict[str, Any] | None = None,
    parser: str = "unknown",
) -> dict[str, Any]:
    artifact_id = getattr(artifact, "id", None)
    version_id = getattr(version, "id", None)
    source_id = getattr(source, "id", None)
    job_id = getattr(job, "id", None)
    workspace_id = getattr(version, "workspace_id", None) or getattr(source, "workspace_id", None)
    artifact_meta = (
        {
            "source_id": artifact.source_id,
            "source_version_id": artifact.source_version_id,
            "workspace_id": artifact.workspace_id,
            "parser": artifact.parser,
            "parser_version": artifact.parser_version,
        }
        if artifact is not None
        else None
    )
    await db.rollback()
    await _reset_context(db, user_id)
    error = {
        "code": code,
        "message": message,
        "details": details or {},
        "at": _now().isoformat(),
    }
    if artifact_id is not None:
        fresh = await db.get(ParseArtifact, artifact_id)
        if fresh is None and artifact_meta is not None:
            fresh = ParseArtifact(**artifact_meta, status="failed", error=error)
            db.add(fresh)
        elif fresh is not None:
            fresh.status = "failed"
            fresh.error = error
    elif version_id is not None and source_id is not None and workspace_id is not None:
        db.add(
            ParseArtifact(
                source_id=source_id,
                source_version_id=version_id,
                workspace_id=workspace_id,
                parser=parser,
                parser_version=PARSER_VERSION,
                status="failed",
                error=error,
            )
        )
    if version_id is not None:
        fresh_version = await db.get(SourceVersion, version_id)
        if fresh_version is not None:
            fresh_version.parse_status = "failed"
    if source_id is not None:
        fresh_source = await db.get(Source, source_id)
        if fresh_source is not None:
            fresh_source.status = "failed"
            fresh_source.error = error
    if job_id is not None:
        fresh_job = await db.get(Job, job_id)
        if fresh_job is not None:
            fresh_job.status = "failed"
            fresh_job.stage = "failed"
            fresh_job.progress = 100
            fresh_job.error = {"code": code, "message": message, "retryable": False}
            fresh_job.finished_at = _now()
    await _commit(db, user_id)
    return {"ok": False, "error": error}


async def _upsert_artifact(
    db: AsyncSession, version: SourceVersion, outcome: ParseOutcome
) -> ParseArtifact:
    artifact = await db.scalar(
        select(ParseArtifact).where(
            ParseArtifact.source_version_id == version.id,
            ParseArtifact.parser == outcome.parser,
            ParseArtifact.parser_version == outcome.parser_version,
        )
    )
    if artifact is None:
        artifact = ParseArtifact(
            source_id=version.source_id,
            source_version_id=version.id,
            workspace_id=version.workspace_id,
            parser=outcome.parser,
            parser_version=outcome.parser_version,
        )
        db.add(artifact)
    artifact.status = outcome.status
    artifact.page_count = outcome.page_count
    artifact.stats = outcome.stats
    artifact.warnings = outcome.warnings
    artifact.error = None
    return artifact


async def run_parse_job(
    *, user_id: uuid.UUID | str, source_id: uuid.UUID | str, version_id: uuid.UUID | str, job_id: uuid.UUID | str
) -> dict[str, Any]:
    uid = uuid.UUID(str(user_id))
    sid = uuid.UUID(str(source_id))
    vid = uuid.UUID(str(version_id))
    jid = uuid.UUID(str(job_id))

    async with SessionLocal() as db:
        await _reset_context(db, uid)
        job = await db.get(Job, jid)
        source = await db.get(Source, sid)
        version = await db.get(SourceVersion, vid)
        if job is None or source is None or version is None:
            logger.warning("parse job target missing", extra={"job_id": str(jid)})
            return {"ok": False, "error": {"code": "not_found"}}
        if job.status == "canceled":
            return {"ok": False, "error": {"code": "canceled"}}
        if source.deleted_at is not None:
            return await _fail(
                db,
                uid,
                job=job,
                source=source,
                version=version,
                artifact=None,
                code="source_deleted",
                message="资料已删除，任务取消",
            )

        artifact: ParseArtifact | None = None
        parser_name = "web" if source.type in {"web", "paper_url"} else "unknown"
        try:
            job.status = "running"
            job.attempts += 1
            job.started_at = job.started_at or _now()
            job.heartbeat_at = _now()
            source.status = "parsing"
            version.parse_status = "parsing"
            await _progress(db, uid, job, "prepare", 5)

            filename = source.title
            mime = None
            data: bytes | None = None
            if source.type not in {"web", "paper_url"}:
                file = None
                if version.file_id is not None:
                    file = await db.get(File, version.file_id)
                if file is None and source.file_id is not None:
                    file = await db.get(File, source.file_id)
                if file is None:
                    raise ParseFailure(
                        "source_file_missing", "资料缺少原始文件，无法解析", {"source_id": str(sid)}
                    )
                filename = file.original_name
                mime = file.mime
                try:
                    parser_name = detect_parser(filename, mime, source.type)
                except ParseError:
                    parser_name = "unknown"
                await _progress(db, uid, job, "download", 15)
                try:
                    data = await get_storage().get_bytes(file.storage_key)
                except Exception as exc:
                    raise ParseFailure(
                        "storage_read_failed",
                        "原始文件读取失败，请检查对象存储",
                        {"reason": type(exc).__name__},
                    ) from exc

            await _progress(db, uid, job, "extract", 40)
            outcome = await parse_document_async(
                data,
                filename=filename,
                mime=mime,
                source_type=source.type,
                origin_url=source.origin_url,
            )

            await _progress(db, uid, job, "persist", 80)
            artifact = await _upsert_artifact(db, version, outcome)
            await db.execute(
                delete(SourceSpan).where(SourceSpan.source_version_id == version.id)
            )
            spans: list[SourceSpan] = []
            for parsed in outcome.spans:
                spans.append(
                    SourceSpan(
                        source_id=version.source_id,
                        source_version_id=version.id,
                        workspace_id=version.workspace_id,
                        kind=parsed.kind,
                        locator=parsed.locator,
                        quote=parsed.quote,
                        hash=parsed.digest(),
                        confidence=parsed.confidence,
                    )
                )
            for start in range(0, len(spans), 500):
                db.add_all(spans[start : start + 500])
                await db.flush()

            meta = dict(source.meta or {})
            meta.update(
                {
                    "parser": outcome.parser,
                    "parser_version": outcome.parser_version,
                    "parsed_title": outcome.title,
                    "page_count": outcome.page_count,
                    "outline": outcome.outline[:300],
                    "span_count": len(spans),
                    "parsed_at": _now().isoformat(),
                }
            )
            source.meta = meta
            source.current_version_id = version.id
            source.status = outcome.status
            source.error = None
            source.index_status = "none"
            version.parse_status = outcome.status
            job.status = "succeeded"
            job.stage = "done"
            job.progress = 100
            job.result = {
                "source_id": str(source.id),
                "version_id": str(version.id),
                "parser": outcome.parser,
                "status": outcome.status,
                "page_count": outcome.page_count,
                "spans": len(spans),
                "stats": outcome.stats,
                "warnings": outcome.warnings,
            }
            job.error = None
            job.finished_at = _now()
            await _commit(db, uid)
            return {"ok": True, "result": job.result}

        except ParseFailure as exc:
            return await _fail(
                db,
                uid,
                job=job,
                source=source,
                version=version,
                artifact=artifact,
                code=exc.code,
                message=exc.message,
                details=exc.details,
                parser=parser_name,
            )
        except ParseError as exc:
            return await _fail(
                db,
                uid,
                job=job,
                source=source,
                version=version,
                artifact=artifact,
                code=exc.code,
                message=exc.message,
                details=exc.details,
                parser=parser_name,
            )
        except Exception as exc:
            logger.exception("parse job crashed", extra={"job_id": str(jid)})
            return await _fail(
                db,
                uid,
                job=job,
                source=source,
                version=version,
                artifact=artifact,
                code="parse_failed",
                message="解析任务异常失败，请查看服务日志",
                details={"reason": type(exc).__name__, "error": str(exc)[:500]},
                parser=parser_name,
            )


class ParseFailure(Exception):
    def __init__(self, code: str, message: str, details: dict[str, Any] | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details or {}


async def run_parse_job_inline(
    user_id: uuid.UUID | str, source_id: uuid.UUID | str, version_id: uuid.UUID | str, job_id: uuid.UUID | str
) -> None:
    """Fallback when Redis is unreachable: run inside the API process background task."""
    await run_parse_job(
        user_id=user_id, source_id=source_id, version_id=version_id, job_id=job_id
    )
