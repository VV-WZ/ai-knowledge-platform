from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db, set_current_user
from app.core.errors import AppError, NotFound
from app.deps import get_current_user, require_workspace
from app.models import ResearchIssue, User
from app.schemas import (
    ResearchAskIn,
    ResearchAskOut,
    ResearchEvidenceOut,
    ResearchExtractIn,
    ResearchExtractOut,
    ResearchIssueCreateIn,
    ResearchIssueListOut,
    ResearchIssueOut,
    ResearchIssuePatchIn,
    ResearchRevisionListOut,
    ResearchRevertIn,
    ResearchSearchIn,
    ResearchSearchOut,
    ResearchSearchRunOut,
)
from app.services import research as service

router = APIRouter(tags=["research"])


def _expected_version(request: Request, body_version: int | None) -> int | None:
    header = request.headers.get("if-match")
    if not header:
        return body_version
    raw = header.strip().removeprefix("W/").strip().strip('"')
    try:
        return int(raw)
    except ValueError as exc:
        raise AppError("If-Match 必须是问题版本号", code="invalid_if_match", status_code=422) from exc


@router.get("/workspaces/{workspace_id}/research/issues", response_model=ResearchIssueListOut)
async def list_issues(
    workspace_id: uuid.UUID,
    status_filter: str | None = Query(default=None, alias="status"),
    source_id: uuid.UUID | None = None,
    q: str | None = None,
    limit: int = Query(default=100, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ResearchIssueListOut:
    await require_workspace(db, user, workspace_id)
    if status_filter is not None and status_filter not in service.ALLOWED_STATUSES:
        raise AppError("未知的问题状态", code="invalid_status", status_code=422)

    conditions = [
        ResearchIssue.workspace_id == workspace_id,
        ResearchIssue.deleted_at.is_(None),
    ]
    if status_filter:
        conditions.append(ResearchIssue.status == status_filter)
    if source_id:
        conditions.append(ResearchIssue.source_id == source_id)
    if q:
        conditions.append(ResearchIssue.question.ilike(f"%{q.strip()}%"))

    rows = list(
        (
            await db.scalars(
                select(ResearchIssue)
                .where(*conditions)
                .order_by(ResearchIssue.updated_at.desc(), ResearchIssue.created_at.desc())
                .limit(limit)
            )
        ).all()
    )

    count_rows = (
        await db.execute(
            select(ResearchIssue.status, func.count())
            .where(
                ResearchIssue.workspace_id == workspace_id,
                ResearchIssue.deleted_at.is_(None),
            )
            .group_by(ResearchIssue.status)
        )
    ).all()
    status_counts = {status: 0 for status in service.ALLOWED_STATUSES}
    for value, count in count_rows:
        status_counts[value] = int(count)

    return ResearchIssueListOut(
        items=[await service.issue_out(db, issue) for issue in rows],
        total=sum(status_counts.values()),
        status_counts=status_counts,
    )


@router.post(
    "/workspaces/{workspace_id}/research/issues",
    response_model=ResearchIssueOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_issue(
    workspace_id: uuid.UUID,
    payload: ResearchIssueCreateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ResearchIssueOut:
    issue = await service.create_issue(
        db,
        user,
        workspace_id,
        question=payload.question,
        source_id=payload.source_id,
        page_id=payload.page_id,
        source_span_id=payload.source_span_id,
        status=payload.status,
        conclusion=payload.conclusion,
        search_keywords=payload.search_keywords,
    )
    await db.commit()
    await set_current_user(db, user.id)
    await db.refresh(issue)
    return await service.issue_out(db, issue)


@router.post(
    "/workspaces/{workspace_id}/research/issues/extract",
    response_model=ResearchExtractOut,
)
async def extract_issues(
    workspace_id: uuid.UUID,
    payload: ResearchExtractIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ResearchExtractOut:
    result = await service.extract_issues(
        db,
        user,
        workspace_id,
        source_id=payload.source_id,
        source_version_id=payload.source_version_id,
        max_issues=payload.max_issues,
    )
    await db.commit()
    await set_current_user(db, user.id)
    return result


@router.get("/research/issues/{issue_id}", response_model=ResearchIssueOut)
async def get_issue(
    issue_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ResearchIssueOut:
    issue = await service.require_issue(db, user, issue_id)
    return await service.issue_out(db, issue)


@router.patch("/research/issues/{issue_id}", response_model=ResearchIssueOut)
async def patch_issue(
    issue_id: uuid.UUID,
    payload: ResearchIssuePatchIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ResearchIssueOut:
    issue = await service.require_issue(db, user, issue_id)
    issue = await service.patch_issue(
        db,
        user,
        issue,
        question=payload.question,
        status=payload.status,
        conclusion=payload.conclusion,
        status_rationale=payload.status_rationale,
        search_keywords=payload.search_keywords,
        expected_version=_expected_version(request, payload.version),
        adopt_suggestion=payload.adopt_suggestion,
    )
    await db.commit()
    await set_current_user(db, user.id)
    await db.refresh(issue)
    return await service.issue_out(db, issue)


@router.get("/research/issues/{issue_id}/evidence", response_model=list[ResearchEvidenceOut])
async def list_evidence(
    issue_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ResearchEvidenceOut]:
    issue = await service.require_issue(db, user, issue_id)
    return await service.list_evidence(db, issue)


@router.get("/research/issues/{issue_id}/searches", response_model=list[ResearchSearchRunOut])
async def list_search_runs(
    issue_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ResearchSearchRunOut]:
    issue = await service.require_issue(db, user, issue_id)
    return await service.list_runs(db, issue)


@router.post("/research/issues/{issue_id}/search", response_model=ResearchSearchOut)
async def search_issue(
    issue_id: uuid.UUID,
    payload: ResearchSearchIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ResearchSearchOut:
    issue = await service.require_issue(db, user, issue_id)
    result = await service.search_issue(
        db,
        user,
        issue,
        keywords=payload.keywords,
        channels=list(payload.channels),
        per_channel_limit=payload.per_channel_limit,
    )
    await db.commit()
    await set_current_user(db, user.id)
    return result


@router.get("/research/issues/{issue_id}/revisions", response_model=ResearchRevisionListOut)
async def list_revisions(
    issue_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ResearchRevisionListOut:
    issue = await service.require_issue(db, user, issue_id)
    return ResearchRevisionListOut(items=await service.list_revisions(db, issue))


@router.post("/research/issues/{issue_id}/revert", response_model=ResearchIssueOut)
async def revert_issue(
    issue_id: uuid.UUID,
    payload: ResearchRevertIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ResearchIssueOut:
    issue = await service.require_issue(db, user, issue_id)
    issue = await service.revert_issue(
        db,
        user,
        issue,
        revision_no=payload.revision_no,
        expected_version=_expected_version(request, payload.version),
    )
    await db.commit()
    await set_current_user(db, user.id)
    await db.refresh(issue)
    return await service.issue_out(db, issue)


@router.post("/research/issues/{issue_id}/ask", response_model=ResearchAskOut)
async def ask_issue(
    issue_id: uuid.UUID,
    payload: ResearchAskIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ResearchAskOut:
    issue = await service.require_issue(db, user, issue_id)
    return await service.ask_issue(db, user, issue, payload.question)
