"""Long-term memory: L1 events, L2 facts and L3 profile.

The module deliberately separates two things the product must not blur:

* **short-term context** – append-only ``memory_events`` (L1). Recent events are
  shown as the current session context and never silently promoted to facts.
* **long-term memory** – ``memory_facts`` (L2) and ``memory_profiles`` (L3).
  Facts created by the user are ``locked=true``; automatic facts stay editable
  by the user and are clearly marked as auto-organised in API responses.

Everything in this module is deterministic and works without an LLM, except
``summarize()``. When the model is not configured that endpoint raises 503
instead of inventing a summary.
"""

from __future__ import annotations

import hashlib
import json
import re
import unicodedata
import uuid
from datetime import UTC, datetime, timedelta
from difflib import SequenceMatcher
from typing import Any

from sqlalchemy import delete, func, or_, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.db import set_current_user
from app.core.errors import AppError, CapabilityUnavailable, Conflict, NotFound
from app.deps import require_workspace
from app.llm import Message, get_registry
from app.models import (
    ChangeProposal,
    Deck,
    MemoryEvent,
    MemoryFact,
    MemoryProfile,
    NoteBlock,
    Notebook,
    NotebookPage,
    Page,
    ResearchIssue,
    Source,
    User,
    Workspace,
    WorkspaceMember,
)
from app.schemas import (
    MemoryConsolidateApplyOut,
    MemoryConsolidatePreviewOut,
    MemoryConsolidateRevertOut,
    MemoryConsolidationOpOut,
    MemoryConsolidationResultOut,
    MemoryEventOut,
    MemoryFactCreateIn,
    MemoryFactListOut,
    MemoryFactOut,
    MemoryFactPatchIn,
    MemoryIngestIn,
    MemoryIngestOut,
    MemoryOverviewOut,
    MemoryProfileOut,
    MemoryProfilePatchIn,
    MemorySessionOut,
    MemorySourceOut,
    MemorySummarizeIn,
    MemorySummarizeOut,
)

CATEGORY_LABELS = {
    "preference": "学习偏好",
    "goal": "长期目标",
    "workspace_knowledge": "工作区知识",
    "learning_history": "学习历史",
    "common_error": "常见错误",
    "resolved_issue": "已解决问题",
    "unresolved_issue": "未解决问题",
    "saved_highlight": "主动保存的重点",
    "ai_knowledge": "AI 总结知识",
    "note": "备注",
}

VALID_CATEGORIES = set(CATEGORY_LABELS)
VALID_SURFACES = {"qa", "explain", "research", "notebook", "learning", "settings"}


def _now() -> datetime:
    return datetime.now(UTC)


def _normalize(text: str) -> str:
    value = unicodedata.normalize("NFKC", text or "")
    return re.sub(r"\s+", " ", value).strip().lower()


def content_hash(content: str) -> str:
    return hashlib.sha256(_normalize(content).encode("utf-8")).hexdigest()


def _clean_refs(refs: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    cleaned: list[dict[str, Any]] = []
    for ref in refs or []:
        if not isinstance(ref, dict):
            continue
        kind = str(ref.get("kind") or "").strip()
        if not kind:
            continue
        item: dict[str, Any] = {"kind": kind}
        for key, value in ref.items():
            if key == "kind":
                continue
            if isinstance(value, uuid.UUID):
                item[key] = str(value)
            elif isinstance(value, (str, int, float, bool)) or value is None:
                item[key] = value
        cleaned.append(item)
    return cleaned[:20]


def _tokens(text: str) -> set[str]:
    norm = _normalize(text)
    if not norm:
        return set()
    compact = re.sub(r"\s+", "", norm)
    bigrams = {compact[i : i + 2] for i in range(max(0, len(compact) - 1))}
    words = set(re.findall(r"[a-z0-9_]{2,}", norm))
    return bigrams | words


def _similarity(left: str, right: str) -> float:
    a = _normalize(left)
    b = _normalize(right)
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    ta, tb = _tokens(a), _tokens(b)
    jaccard = len(ta & tb) / len(ta | tb) if ta and tb else 0.0
    ratio = SequenceMatcher(None, a, b).ratio()
    return max(jaccard, ratio * 0.95)


def _workspace_href(workspace_id: uuid.UUID, suffix: str) -> str:
    return f"/w/{workspace_id}/{suffix.lstrip('/')}"


async def _workspace_names(
    db: AsyncSession, workspace_ids: set[uuid.UUID]
) -> dict[uuid.UUID, str]:
    if not workspace_ids:
        return {}
    rows = (
        await db.execute(
            select(Workspace.id, Workspace.name).where(Workspace.id.in_(workspace_ids))
        )
    ).all()
    return {row[0]: row[1] for row in rows}


async def _resolve_sources(
    db: AsyncSession, facts: list[MemoryFact]
) -> dict[uuid.UUID, list[MemorySourceOut]]:
    source_ids: set[uuid.UUID] = set()
    page_ids: set[uuid.UUID] = set()
    block_ids: set[uuid.UUID] = set()
    issue_ids: set[uuid.UUID] = set()
    for fact in facts:
        for ref in fact.evidence_refs or []:
            kind = ref.get("kind")
            try:
                if kind == "source" and ref.get("source_id"):
                    source_ids.add(uuid.UUID(str(ref["source_id"])))
                elif kind == "page" and ref.get("page_id"):
                    page_ids.add(uuid.UUID(str(ref["page_id"])))
                elif kind == "note_block" and ref.get("note_block_id"):
                    block_ids.add(uuid.UUID(str(ref["note_block_id"])))
                elif kind == "research_issue" and ref.get("issue_id"):
                    issue_ids.add(uuid.UUID(str(ref["issue_id"])))
            except (ValueError, TypeError):
                continue

    sources = (
        await db.scalars(select(Source).where(Source.id.in_(source_ids)))
        if source_ids
        else []
    )
    source_map = {item.id: item for item in sources}
    pages = await db.scalars(select(Page).where(Page.id.in_(page_ids))) if page_ids else []
    page_map = {item.id: item for item in pages}
    deck_ids = {item.deck_id for item in page_map.values()}
    decks = await db.scalars(select(Deck).where(Deck.id.in_(deck_ids))) if deck_ids else []
    deck_map = {item.id: item for item in decks}
    blocks = (
        await db.scalars(select(NoteBlock).where(NoteBlock.id.in_(block_ids)))
        if block_ids
        else []
    )
    block_map = {item.id: item for item in blocks}
    issues = (
        await db.scalars(select(ResearchIssue).where(ResearchIssue.id.in_(issue_ids)))
        if issue_ids
        else []
    )
    issue_map = {item.id: item for item in issues}

    ws_ids = {fact.workspace_id for fact in facts if fact.workspace_id is not None}
    ws_names = await _workspace_names(db, ws_ids)

    result: dict[uuid.UUID, list[MemorySourceOut]] = {}
    for fact in facts:
        out: list[MemorySourceOut] = []
        for ref in fact.evidence_refs or []:
            kind = ref.get("kind")
            ref_id: uuid.UUID | None = None
            label = ""
            href: str | None = None
            ws_id = fact.workspace_id
            try:
                if kind == "manual":
                    label = "用户手动保存"
                elif kind == "summary":
                    label = "AI 总结（基于已有记忆）"
                elif kind == "workspace":
                    ws_id = uuid.UUID(str(ref.get("workspace_id"))) if ref.get("workspace_id") else ws_id
                    label = "工作区"
                elif kind == "source":
                    ref_id = uuid.UUID(str(ref.get("source_id")))
                    source = source_map.get(ref_id)
                    if source is not None:
                        ws_id = source.workspace_id
                        label = f"资料《{source.title}》"
                        href = _workspace_href(ws_id, f"sources?source={source.id}")
                elif kind == "page":
                    ref_id = uuid.UUID(str(ref.get("page_id")))
                    page = page_map.get(ref_id)
                    if page is not None:
                        ws_id = page.workspace_id
                        deck = deck_map.get(page.deck_id)
                        label = f"解读页《{page.title}》"
                        href = _workspace_href(
                            ws_id, f"explain?deck={page.deck_id}&page={page.id}"
                        )
                        if deck and page.title not in (deck.title or ""):
                            label = f"{deck.title or '解读'} · {page.title}"
                elif kind == "note_block":
                    ref_id = uuid.UUID(str(ref.get("note_block_id")))
                    block = block_map.get(ref_id)
                    if block is not None:
                        ws_id = block.workspace_id
                        content = block.content or {}
                        title = str(content.get("title") or "笔记条目")
                        label = f"笔记《{title}》"
                        href = _workspace_href(ws_id, f"notes?block={block.id}")
                elif kind == "research_issue":
                    ref_id = uuid.UUID(str(ref.get("issue_id")))
                    issue = issue_map.get(ref_id)
                    if issue is not None:
                        ws_id = issue.workspace_id
                        label = f"研究问题「{issue.question[:40]}」"
                        href = _workspace_href(ws_id, f"research/{issue.id}")
            except (ValueError, TypeError):
                continue
            if not label:
                continue
            out.append(
                MemorySourceOut(
                    kind=str(kind),
                    label=label,
                    href=href,
                    workspace_id=ws_id,
                    workspace_name=ws_names.get(ws_id) if ws_id else None,
                    ref_id=ref_id,
                )
            )
        result[fact.id] = out
    return result


async def _facts_out(db: AsyncSession, facts: list[MemoryFact]) -> list[MemoryFactOut]:
    if not facts:
        return []
    ws_names = await _workspace_names(
        db, {fact.workspace_id for fact in facts if fact.workspace_id is not None}
    )
    sources = await _resolve_sources(db, facts)
    return [
        MemoryFactOut(
            id=fact.id,
            user_id=fact.user_id,
            workspace_id=fact.workspace_id,
            workspace_name=ws_names.get(fact.workspace_id) if fact.workspace_id else None,
            scope=fact.scope,
            category=fact.category,
            content=fact.content,
            confidence=float(fact.confidence) if fact.confidence is not None else None,
            locked=fact.locked,
            origin="user" if fact.locked else "auto",
            status=fact.status,
            evidence_refs=list(fact.evidence_refs or []),
            sources=sources.get(fact.id, []),
            last_verified_at=fact.last_verified_at,
            created_at=fact.created_at,
            updated_at=fact.updated_at,
        )
        for fact in facts
    ]


async def _events_out(db: AsyncSession, events: list[MemoryEvent]) -> list[MemoryEventOut]:
    ws_names = await _workspace_names(
        db, {event.workspace_id for event in events if event.workspace_id is not None}
    )
    return [
        MemoryEventOut(
            id=event.id,
            workspace_id=event.workspace_id,
            workspace_name=ws_names.get(event.workspace_id) if event.workspace_id else None,
            surface=event.surface,
            event_type=event.event_type,
            payload=dict(event.payload or {}),
            occurred_at=event.occurred_at,
            created_at=event.created_at,
        )
        for event in events
    ]


async def _reset_user(db: AsyncSession, user: User) -> None:
    await set_current_user(db, user.id)


async def _audit(
    db: AsyncSession,
    user: User,
    action: str,
    *,
    workspace_id: uuid.UUID | None,
    target_id: uuid.UUID | None,
    meta: dict[str, Any],
) -> None:
    # ``audit_logs`` is append-only for normal roles and has no SELECT policy.
    # Any implicit RETURNING would need SELECT, so use a plain INSERT statement.
    await db.execute(
        text(
            "INSERT INTO audit_logs "
            "(actor_id, workspace_id, action, target_type, target_id, meta) "
            "VALUES (:actor_id, :workspace_id, :action, :target_type, :target_id, :meta)"
        ),
        {
            "actor_id": user.id,
            "workspace_id": workspace_id,
            "action": action,
            "target_type": "memory",
            "target_id": target_id,
            "meta": json.dumps(meta, ensure_ascii=False, default=str),
        },
    )


def _memory_event(
    db: AsyncSession,
    user: User,
    event_type: str,
    *,
    workspace_id: uuid.UUID | None,
    payload: dict[str, Any],
    surface: str = "settings",
) -> None:
    db.add(
        MemoryEvent(
            user_id=user.id,
            workspace_id=workspace_id,
            surface=surface if surface in VALID_SURFACES else "settings",
            event_type=event_type,
            payload=payload,
        )
    )


# --------------------------------------------------------------------------- facts


async def list_facts(
    db: AsyncSession,
    user: User,
    *,
    scope: str | None = None,
    workspace_id: uuid.UUID | None = None,
    category: str | None = None,
    query: str | None = None,
    status: str = "active",
    limit: int = 200,
    offset: int = 0,
) -> MemoryFactListOut:
    stmt = select(MemoryFact).where(
        MemoryFact.user_id == user.id, MemoryFact.status == status
    )
    count_stmt = select(func.count(MemoryFact.id)).where(
        MemoryFact.user_id == user.id, MemoryFact.status == status
    )
    if scope:
        stmt = stmt.where(MemoryFact.scope == scope)
        count_stmt = count_stmt.where(MemoryFact.scope == scope)
    if workspace_id is not None:
        await require_workspace(db, user, workspace_id)
        stmt = stmt.where(MemoryFact.workspace_id == workspace_id)
        count_stmt = count_stmt.where(MemoryFact.workspace_id == workspace_id)
    if category:
        stmt = stmt.where(MemoryFact.category == category)
        count_stmt = count_stmt.where(MemoryFact.category == category)
    if query:
        pattern = f"%{query.strip()}%"
        stmt = stmt.where(MemoryFact.content.ilike(pattern))
        count_stmt = count_stmt.where(MemoryFact.content.ilike(pattern))
    total = int(await db.scalar(count_stmt) or 0)
    rows = (
        await db.scalars(
            stmt.order_by(MemoryFact.created_at.desc(), MemoryFact.id.desc())
            .limit(max(1, min(limit, 500)))
            .offset(max(0, offset))
        )
    ).all()
    locked = int(
        await db.scalar(
            select(func.count(MemoryFact.id)).where(
                MemoryFact.user_id == user.id,
                MemoryFact.status == "active",
                MemoryFact.locked.is_(True),
            )
        )
        or 0
    )
    return MemoryFactListOut(
        items=await _facts_out(db, list(rows)),
        total=total,
        counts={"total": total, "locked": locked},
    )


async def get_fact(db: AsyncSession, user: User, fact_id: uuid.UUID) -> MemoryFactOut:
    fact = await db.scalar(
        select(MemoryFact).where(
            MemoryFact.id == fact_id, MemoryFact.user_id == user.id
        )
    )
    if fact is None:
        raise NotFound("记忆不存在或无权访问", code="memory_fact_not_found")
    return (await _facts_out(db, [fact]))[0]


async def _active_duplicate(
    db: AsyncSession,
    user: User,
    *,
    scope: str,
    workspace_id: uuid.UUID | None,
    hash_value: str,
    exclude_id: uuid.UUID | None = None,
) -> MemoryFact | None:
    stmt = select(MemoryFact).where(
        MemoryFact.user_id == user.id,
        MemoryFact.scope == scope,
        MemoryFact.content_hash == hash_value,
        MemoryFact.status == "active",
    )
    if workspace_id is None:
        stmt = stmt.where(MemoryFact.workspace_id.is_(None))
    else:
        stmt = stmt.where(MemoryFact.workspace_id == workspace_id)
    if exclude_id is not None:
        stmt = stmt.where(MemoryFact.id != exclude_id)
    return await db.scalar(stmt)


async def create_fact(
    db: AsyncSession, user: User, payload: MemoryFactCreateIn
) -> MemoryFactOut:
    workspace_id = payload.workspace_id
    if payload.scope == "workspace" and workspace_id is not None:
        await require_workspace(db, user, workspace_id)
    content = payload.content.strip()
    if not content:
        raise AppError("记忆内容不能为空", code="empty_memory_content", status_code=422)
    hash_value = content_hash(content)
    existing = await _active_duplicate(
        db,
        user,
        scope=payload.scope,
        workspace_id=workspace_id if payload.scope == "workspace" else None,
        hash_value=hash_value,
    )
    if existing is not None:
        raise Conflict(
            "相同内容的记忆已存在",
            details={"existing_id": str(existing.id)},
        )
    refs = _clean_refs(payload.evidence_refs)
    if not refs:
        refs = [{"kind": "manual" if payload.locked else "auto"}]
    fact = MemoryFact(
        user_id=user.id,
        workspace_id=workspace_id if payload.scope == "workspace" else None,
        scope=payload.scope,
        category=payload.category,
        content=content,
        content_hash=hash_value,
        confidence=payload.confidence,
        evidence_refs=refs,
        locked=payload.locked,
        status="active",
    )
    db.add(fact)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        await _reset_user(db, user)
        raise Conflict("相同内容的记忆已存在", code="memory_fact_exists") from exc
    _memory_event(
        db,
        user,
        "memory_saved" if payload.locked else "memory_auto_created",
        workspace_id=fact.workspace_id,
        payload={"fact_id": str(fact.id), "category": fact.category},
    )
    await db.commit()
    await _reset_user(db, user)
    await db.refresh(fact)
    return (await _facts_out(db, [fact]))[0]


async def patch_fact(
    db: AsyncSession, user: User, fact_id: uuid.UUID, payload: MemoryFactPatchIn
) -> MemoryFactOut:
    fact = await db.scalar(
        select(MemoryFact)
        .where(MemoryFact.id == fact_id, MemoryFact.user_id == user.id)
        .with_for_update()
    )
    if fact is None or fact.status == "deleted":
        raise NotFound("记忆不存在或已删除", code="memory_fact_not_found")

    if payload.content is not None:
        content = payload.content.strip()
        if not content:
            raise AppError("记忆内容不能为空", code="empty_memory_content", status_code=422)
        new_hash = content_hash(content)
        if new_hash != fact.content_hash:
            duplicate = await _active_duplicate(
                db,
                user,
                scope=fact.scope,
                workspace_id=fact.workspace_id,
                hash_value=new_hash,
                exclude_id=fact.id,
            )
            if duplicate is not None:
                raise Conflict(
                    "相同内容的记忆已存在",
                    details={"existing_id": str(duplicate.id)},
                )
        fact.content = content
        fact.content_hash = new_hash
        fact.last_verified_at = _now()
    if payload.category is not None:
        fact.category = payload.category
    if payload.confidence is not None:
        fact.confidence = payload.confidence
    if payload.locked is not None:
        fact.locked = payload.locked
    _memory_event(
        db,
        user,
        "memory_updated",
        workspace_id=fact.workspace_id,
        payload={"fact_id": str(fact.id), "fields": list(payload.model_fields_set)},
    )
    await db.commit()
    await _reset_user(db, user)
    await db.refresh(fact)
    return (await _facts_out(db, [fact]))[0]


async def delete_fact(db: AsyncSession, user: User, fact_id: uuid.UUID) -> None:
    fact = await db.scalar(
        select(MemoryFact)
        .where(MemoryFact.id == fact_id, MemoryFact.user_id == user.id)
        .with_for_update()
    )
    if fact is None:
        raise NotFound("记忆不存在或无权访问", code="memory_fact_not_found")
    if fact.status != "deleted":
        fact.status = "deleted"
        _memory_event(
            db,
            user,
            "memory_deleted",
            workspace_id=fact.workspace_id,
            payload={"fact_id": str(fact.id), "locked": fact.locked},
        )
    await db.commit()
    await _reset_user(db, user)


async def restore_fact(db: AsyncSession, user: User, fact_id: uuid.UUID) -> MemoryFactOut:
    fact = await db.scalar(
        select(MemoryFact)
        .where(MemoryFact.id == fact_id, MemoryFact.user_id == user.id)
        .with_for_update()
    )
    if fact is None:
        raise NotFound("记忆不存在或无权访问", code="memory_fact_not_found")
    if fact.status == "active":
        return (await _facts_out(db, [fact]))[0]
    duplicate = await _active_duplicate(
        db,
        user,
        scope=fact.scope,
        workspace_id=fact.workspace_id,
        hash_value=fact.content_hash,
        exclude_id=fact.id,
    )
    if duplicate is not None:
        raise Conflict(
            "已有相同内容的有效记忆，无法恢复",
            details={"existing_id": str(duplicate.id)},
        )
    fact.status = "active"
    fact.last_verified_at = _now()
    _memory_event(
        db,
        user,
        "memory_restored",
        workspace_id=fact.workspace_id,
        payload={"fact_id": str(fact.id)},
    )
    await db.commit()
    await _reset_user(db, user)
    await db.refresh(fact)
    return (await _facts_out(db, [fact]))[0]


async def set_locked(
    db: AsyncSession, user: User, fact_id: uuid.UUID, locked: bool
) -> MemoryFactOut:
    fact = await db.scalar(
        select(MemoryFact)
        .where(MemoryFact.id == fact_id, MemoryFact.user_id == user.id)
        .with_for_update()
    )
    if fact is None or fact.status == "deleted":
        raise NotFound("记忆不存在或已删除", code="memory_fact_not_found")
    fact.locked = locked
    _memory_event(
        db,
        user,
        "memory_locked" if locked else "memory_unlocked",
        workspace_id=fact.workspace_id,
        payload={"fact_id": str(fact.id)},
    )
    await db.commit()
    await _reset_user(db, user)
    await db.refresh(fact)
    return (await _facts_out(db, [fact]))[0]


# --------------------------------------------------------------------------- events


async def list_events(
    db: AsyncSession,
    user: User,
    *,
    workspace_id: uuid.UUID | None = None,
    surface: str | None = None,
    limit: int = 100,
    offset: int = 0,
) -> tuple[list[MemoryEventOut], int]:
    stmt = select(MemoryEvent).where(MemoryEvent.user_id == user.id)
    count_stmt = select(func.count(MemoryEvent.id)).where(MemoryEvent.user_id == user.id)
    if workspace_id is not None:
        await require_workspace(db, user, workspace_id)
        stmt = stmt.where(MemoryEvent.workspace_id == workspace_id)
        count_stmt = count_stmt.where(MemoryEvent.workspace_id == workspace_id)
    if surface:
        stmt = stmt.where(MemoryEvent.surface == surface)
        count_stmt = count_stmt.where(MemoryEvent.surface == surface)
    total = int(await db.scalar(count_stmt) or 0)
    rows = (
        await db.scalars(
            stmt.order_by(MemoryEvent.occurred_at.desc(), MemoryEvent.id.desc())
            .limit(max(1, min(limit, 500)))
            .offset(max(0, offset))
        )
    ).all()
    return await _events_out(db, list(rows)), total


async def session_context(
    db: AsyncSession, user: User, *, workspace_id: uuid.UUID | None = None
) -> MemorySessionOut:
    items, _ = await list_events(db, user, workspace_id=workspace_id, limit=20)
    since = items[-1].occurred_at if items else None
    cutoff = _now() - timedelta(days=1)
    if since is not None and since < cutoff:
        since = cutoff
    return MemorySessionOut(
        items=items,
        since=since,
        note="L1 学习痕迹只代表近期会话上下文，不会自动变成长期记忆；长期记忆只来自用户确认或明确的工作区扫描。",
    )


# --------------------------------------------------------------------------- profile


async def ensure_profile(db: AsyncSession, user: User) -> MemoryProfile:
    profile = await db.scalar(
        select(MemoryProfile)
        .where(MemoryProfile.user_id == user.id)
        .order_by(MemoryProfile.created_at.desc())
        .limit(1)
    )
    if profile is not None:
        return profile
    profile = MemoryProfile(
        user_id=user.id,
        content={
            "preferences": [],
            "goals": [],
            "summary": None,
            "updated_by": "system",
        },
        version=1,
        evidence_refs=[],
    )
    db.add(profile)
    try:
        await db.flush()
        await db.commit()
    except IntegrityError:
        await db.rollback()
        await _reset_user(db, user)
        profile = await db.scalar(
            select(MemoryProfile).where(MemoryProfile.user_id == user.id).limit(1)
        )
        if profile is None:
            raise
        return profile
    await _reset_user(db, user)
    await db.refresh(profile)
    return profile


def _profile_out(profile: MemoryProfile) -> MemoryProfileOut:
    content = dict(profile.content or {})
    preferences = [str(item) for item in content.get("preferences") or [] if str(item).strip()]
    goals = [str(item) for item in content.get("goals") or [] if str(item).strip()]
    summary = content.get("summary")
    return MemoryProfileOut(
        id=profile.id,
        user_id=profile.user_id,
        content=content,
        version=profile.version,
        preferences=preferences,
        goals=goals,
        summary=str(summary) if summary else None,
        evidence_refs=list(profile.evidence_refs or []),
        updated_at=profile.updated_at,
    )


async def get_profile(db: AsyncSession, user: User) -> MemoryProfileOut:
    return _profile_out(await ensure_profile(db, user))


async def patch_profile(
    db: AsyncSession, user: User, payload: MemoryProfilePatchIn
) -> MemoryProfileOut:
    profile = await ensure_profile(db, user)
    content = dict(profile.content or {})
    if payload.preferences is not None:
        seen: list[str] = []
        for item in payload.preferences:
            value = str(item).strip()[:300]
            if value and value not in seen:
                seen.append(value)
        content["preferences"] = seen[:30]
    if payload.goals is not None:
        seen = []
        for item in payload.goals:
            value = str(item).strip()[:300]
            if value and value not in seen:
                seen.append(value)
        content["goals"] = seen[:30]
    if payload.summary is not None:
        content["summary"] = payload.summary.strip()[:2000] or None
    content["updated_by"] = "user"
    profile.content = content
    profile.version += 1
    _memory_event(
        db,
        user,
        "memory_profile_updated",
        workspace_id=None,
        payload={"version": profile.version},
    )
    await db.commit()
    await _reset_user(db, user)
    await db.refresh(profile)
    return _profile_out(profile)


# --------------------------------------------------------------------------- overview / export


async def overview(db: AsyncSession, user: User) -> MemoryOverviewOut:
    active = (MemoryFact.user_id == user.id, MemoryFact.status == "active")
    facts = int(await db.scalar(select(func.count(MemoryFact.id)).where(*active)) or 0)
    locked = int(
        await db.scalar(
            select(func.count(MemoryFact.id)).where(*active, MemoryFact.locked.is_(True))
        )
        or 0
    )
    events = int(
        await db.scalar(
            select(func.count(MemoryEvent.id)).where(MemoryEvent.user_id == user.id)
        )
        or 0
    )
    by_category = {
        str(row[0]): int(row[1])
        for row in (
            await db.execute(
                select(MemoryFact.category, func.count(MemoryFact.id))
                .where(*active)
                .group_by(MemoryFact.category)
            )
        ).all()
    }
    by_scope = {
        str(row[0]): int(row[1])
        for row in (
            await db.execute(
                select(MemoryFact.scope, func.count(MemoryFact.id))
                .where(*active)
                .group_by(MemoryFact.scope)
            )
        ).all()
    }
    ws_counts = (
        await db.execute(
            select(MemoryFact.workspace_id, func.count(MemoryFact.id))
            .where(*active, MemoryFact.workspace_id.is_not(None))
            .group_by(MemoryFact.workspace_id)
        )
    ).all()
    ws_names = await _workspace_names(db, {row[0] for row in ws_counts if row[0]})
    return MemoryOverviewOut(
        facts=facts,
        locked_facts=locked,
        auto_facts=facts - locked,
        events=events,
        by_category=by_category,
        by_scope=by_scope,
        by_workspace={
            str(ws_names.get(row[0], row[0])): int(row[1]) for row in ws_counts
        },
        llm_configured=settings.llm_configured,
        embedding_configured=settings.embedding_configured,
    )


async def export_memory(db: AsyncSession, user: User) -> tuple[str, str, int, int]:
    facts = (
        await db.scalars(
            select(MemoryFact)
            .where(MemoryFact.user_id == user.id)
            .order_by(MemoryFact.created_at.desc())
        )
    ).all()
    events = (
        await db.scalars(
            select(MemoryEvent)
            .where(MemoryEvent.user_id == user.id)
            .order_by(MemoryEvent.occurred_at.desc())
        )
    ).all()
    profile = await ensure_profile(db, user)
    payload = {
        "exported_at": _now().isoformat(),
        "user_id": str(user.id),
        "profile": _profile_out(profile).model_dump(mode="json"),
        "facts": [
            {
                "id": str(fact.id),
                "workspace_id": str(fact.workspace_id) if fact.workspace_id else None,
                "scope": fact.scope,
                "category": fact.category,
                "content": fact.content,
                "locked": fact.locked,
                "origin": "user" if fact.locked else "auto",
                "status": fact.status,
                "evidence_refs": fact.evidence_refs,
                "created_at": fact.created_at.isoformat(),
                "updated_at": fact.updated_at.isoformat(),
            }
            for fact in facts
        ],
        "events": [
            {
                "id": str(event.id),
                "workspace_id": str(event.workspace_id) if event.workspace_id else None,
                "surface": event.surface,
                "event_type": event.event_type,
                "payload": event.payload,
                "occurred_at": event.occurred_at.isoformat(),
                "layer": "l1",
            }
            for event in events
        ],
    }
    content = json.dumps(payload, ensure_ascii=False, indent=2, default=str)
    return "memory-export.json", content, len(facts), len(events)


async def clear_workspace(db: AsyncSession, user: User, workspace_id: uuid.UUID) -> tuple[int, int]:
    await require_workspace(db, user, workspace_id)
    facts = (
        await db.scalars(
            select(MemoryFact).where(
                MemoryFact.user_id == user.id,
                MemoryFact.workspace_id == workspace_id,
                MemoryFact.status != "deleted",
            )
        )
    ).all()
    for fact in facts:
        fact.status = "deleted"
    deleted_events = await db.execute(
        delete(MemoryEvent).where(
            MemoryEvent.user_id == user.id, MemoryEvent.workspace_id == workspace_id
        )
    )
    await _audit(
        db,
        user,
        "memory.clear_workspace",
        workspace_id=workspace_id,
        target_id=workspace_id,
        meta={
            "deleted_facts": len(facts),
            "deleted_events": int(deleted_events.rowcount or 0),
        },
    )
    await db.commit()
    await _reset_user(db, user)
    return len(facts), int(deleted_events.rowcount or 0)


# --------------------------------------------------------------------------- ingest


def _truncate(text: str, limit: int = 600) -> str:
    cleaned = re.sub(r"\s+", " ", text or "").strip()
    return cleaned[:limit]


async def ingest_workspace(
    db: AsyncSession, user: User, payload: MemoryIngestIn
) -> MemoryIngestOut:
    workspace = await require_workspace(db, user, payload.workspace_id)
    existing_hashes = set(
        (
            await db.scalars(
                select(MemoryFact.content_hash).where(
                    MemoryFact.user_id == user.id,
                    MemoryFact.scope == "workspace",
                    MemoryFact.workspace_id == workspace.id,
                    MemoryFact.status == "active",
                )
            )
        ).all()
    )
    candidates: list[tuple[str, str, list[dict[str, Any]], str]] = []
    warnings: list[str] = []

    if payload.include_sources:
        sources = (
            await db.scalars(
                select(Source).where(
                    Source.workspace_id == workspace.id, Source.deleted_at.is_(None)
                )
            )
        ).all()
        for source in sources:
            abstract = _truncate(str((source.meta or {}).get("abstract") or ""), 320)
            content = f"工作区资料《{source.title}》（类型 {source.type}，解析状态 {source.status}）"
            if abstract:
                content = f"{content}：{abstract}"
            candidates.append(
                (
                    content,
                    "workspace_knowledge",
                    [{"kind": "source", "source_id": str(source.id)}],
                    f"source:{source.id}",
                )
            )

    if payload.include_pages:
        pages = (
            await db.execute(
                select(Page, Deck.title)
                .join(Deck, Deck.id == Page.deck_id)
                .where(Page.workspace_id == workspace.id)
                .order_by(Page.order_index)
            )
        ).all()
        for page, deck_title in pages:
            summary = _truncate(page.summary or "", 500)
            content = f"知识点《{page.title}》"
            if summary:
                content = f"{content}：{summary}"
            elif deck_title:
                content = f"{content}（来自解读《{deck_title}》）"
            candidates.append(
                (
                    content,
                    "workspace_knowledge",
                    [{"kind": "page", "page_id": str(page.id), "deck_id": str(page.deck_id)}],
                    f"page:{page.id}",
                )
            )

    if payload.include_notes:
        blocks = (
            await db.execute(
                select(NoteBlock)
                .join(NotebookPage, NotebookPage.id == NoteBlock.notebook_page_id)
                .join(Notebook, Notebook.id == NotebookPage.notebook_id)
                .where(
                    NoteBlock.workspace_id == workspace.id,
                    Notebook.user_id == user.id,
                    Notebook.deleted_at.is_(None),
                )
            )
        ).scalars().all()
        for block in blocks:
            content_json = block.content or {}
            title = str(content_json.get("title") or "笔记条目")
            body = _truncate(
                str(
                    content_json.get("markdown")
                    or content_json.get("text")
                    or content_json.get("answer")
                    or ""
                ),
                400,
            )
            content = f"笔记《{title}》"
            if body:
                content = f"{content}：{body}"
            candidates.append(
                (
                    content,
                    "workspace_knowledge",
                    [{"kind": "note_block", "note_block_id": str(block.id)}],
                    f"note:{block.id}",
                )
            )

    if payload.include_issues:
        issues = (
            await db.scalars(
                select(ResearchIssue).where(
                    ResearchIssue.workspace_id == workspace.id,
                    ResearchIssue.deleted_at.is_(None),
                )
            )
        ).all()
        for issue in issues:
            category = "resolved_issue" if issue.status == "solved" else "unresolved_issue"
            content = f"研究问题「{issue.question}」当前状态：{issue.status}"
            if issue.conclusion:
                content = f"{content}；结论：{_truncate(issue.conclusion, 400)}"
            candidates.append(
                (
                    content,
                    category,
                    [{"kind": "research_issue", "issue_id": str(issue.id)}],
                    f"issue:{issue.id}",
                )
            )

    created: list[MemoryFact] = []
    skipped = 0
    for content, category, refs, dedupe_key in candidates:
        hash_value = content_hash(content)
        if hash_value in existing_hashes:
            skipped += 1
            continue
        existing_hashes.add(hash_value)
        fact = MemoryFact(
            user_id=user.id,
            workspace_id=workspace.id,
            scope="workspace",
            category=category,
            content=content,
            content_hash=hash_value,
            confidence=None,
            evidence_refs=refs,
            locked=False,
            status="active",
        )
        db.add(fact)
        created.append(fact)

    if created:
        try:
            await db.flush()
        except IntegrityError:
            await db.rollback()
            await _reset_user(db, user)
            raise Conflict("扫描期间出现重复记忆，请重试", code="memory_ingest_conflict")
        _memory_event(
            db,
            user,
            "memory_workspace_ingested",
            workspace_id=workspace.id,
            payload={"created": len(created), "skipped": skipped},
        )
    await db.commit()
    await _reset_user(db, user)
    for fact in created:
        await db.refresh(fact)
    if skipped:
        warnings.append(f"跳过 {skipped} 条已存在的知识点（按内容哈希去重）")
    return MemoryIngestOut(
        workspace_id=workspace.id,
        created=len(created),
        skipped=skipped,
        facts=await _facts_out(db, created),
        warnings=warnings,
    )


# --------------------------------------------------------------------------- consolidation


def _proposal_op(fact: MemoryFact, result: str | None, reason: str) -> dict[str, Any]:
    return {
        "id": str(fact.id),
        "content": fact.content,
        "category": fact.category,
        "scope": fact.scope,
        "workspace_id": str(fact.workspace_id) if fact.workspace_id else None,
        "locked": fact.locked,
    }


async def _first_workspace(db: AsyncSession, user: User) -> uuid.UUID | None:
    return await db.scalar(
        select(WorkspaceMember.workspace_id)
        .where(WorkspaceMember.user_id == user.id)
        .order_by(WorkspaceMember.created_at)
        .limit(1)
    )


async def consolidate_preview(
    db: AsyncSession,
    user: User,
    *,
    workspace_id: uuid.UUID | None,
    scope: str | None,
    threshold: float,
) -> MemoryConsolidatePreviewOut:
    anchor_workspace = workspace_id
    if anchor_workspace is not None:
        await require_workspace(db, user, anchor_workspace)
    else:
        anchor_workspace = await _first_workspace(db, user)
        if anchor_workspace is None:
            raise AppError(
                "整理预览至少需要一个工作区作为提案归属",
                code="memory_consolidate_requires_workspace",
                status_code=422,
            )

    stmt = select(MemoryFact).where(
        MemoryFact.user_id == user.id, MemoryFact.status == "active"
    )
    if scope:
        stmt = stmt.where(MemoryFact.scope == scope)
    if workspace_id is not None:
        stmt = stmt.where(
            or_(
                MemoryFact.scope == "account",
                MemoryFact.workspace_id == workspace_id,
            )
        )
    facts = (await db.scalars(stmt.order_by(MemoryFact.created_at))).all()

    grouped: dict[tuple[str, uuid.UUID | None, str], list[MemoryFact]] = {}
    for fact in facts:
        grouped.setdefault((fact.scope, fact.workspace_id, fact.category), []).append(fact)

    operations: list[MemoryConsolidationOpOut] = []
    serialized_ops: list[dict[str, Any]] = []
    involved: dict[uuid.UUID, MemoryFact] = {}

    for group_facts in grouped.values():
        used: set[uuid.UUID] = set()
        for index, fact in enumerate(group_facts):
            if fact.id in used:
                continue
            cluster = [fact]
            best = 0.0
            for other in group_facts[index + 1 :]:
                if other.id in used:
                    continue
                score = _similarity(fact.content, other.content)
                if score >= threshold:
                    cluster.append(other)
                    best = max(best, score)
            if len(cluster) < 2:
                continue
            for item in cluster:
                used.add(item.id)
                involved[item.id] = item
            locked_ids = [item.id for item in cluster if item.locked]
            result = max(cluster, key=lambda item: len(item.content)).content
            if locked_ids:
                op = MemoryConsolidationOpOut(
                    op="review_required",
                    fact_ids=[item.id for item in cluster],
                    result=result,
                    reason="候选中包含用户主动保存的记忆，规则整理只建议、不自动合并",
                    similarity=round(best, 4),
                    locked_ids=locked_ids,
                    auto_applicable=False,
                )
            else:
                op = MemoryConsolidationOpOut(
                    op="merge",
                    fact_ids=[item.id for item in cluster],
                    result=result,
                    reason=f"内容相似度 {best:.2f}，按规则合并为一条更完整的记忆",
                    similarity=round(best, 4),
                    auto_applicable=True,
                )
            operations.append(op)
            serialized_ops.append(
                {
                    "op": op.op,
                    "fact_ids": [str(item) for item in op.fact_ids],
                    "result": op.result,
                    "reason": op.reason,
                    "similarity": op.similarity,
                    "locked_ids": [str(item) for item in op.locked_ids],
                    "auto_applicable": op.auto_applicable,
                    "snapshot": [_proposal_op(item, None, op.reason) for item in cluster],
                }
            )

    # Expire auto facts whose evidence targets no longer exist.
    ref_source_ids: set[uuid.UUID] = set()
    ref_page_ids: set[uuid.UUID] = set()
    ref_block_ids: set[uuid.UUID] = set()
    for fact in facts:
        if fact.locked or fact.status != "active":
            continue
        for ref in fact.evidence_refs or []:
            try:
                if ref.get("kind") == "source" and ref.get("source_id"):
                    ref_source_ids.add(uuid.UUID(str(ref["source_id"])))
                elif ref.get("kind") == "page" and ref.get("page_id"):
                    ref_page_ids.add(uuid.UUID(str(ref["page_id"])))
                elif ref.get("kind") == "note_block" and ref.get("note_block_id"):
                    ref_block_ids.add(uuid.UUID(str(ref["note_block_id"])))
            except (ValueError, TypeError):
                continue
    live_sources = set(
        (
            await db.scalars(
                select(Source.id).where(
                    Source.id.in_(ref_source_ids), Source.deleted_at.is_(None)
                )
            )
        ).all()
    ) if ref_source_ids else set()
    live_pages = set(
        (await db.scalars(select(Page.id).where(Page.id.in_(ref_page_ids)))).all()
    ) if ref_page_ids else set()
    live_blocks = set(
        (await db.scalars(select(NoteBlock.id).where(NoteBlock.id.in_(ref_block_ids)))).all()
    ) if ref_block_ids else set()

    for fact in facts:
        if fact.locked or fact.status != "active":
            continue
        refs = fact.evidence_refs or []
        checked = 0
        alive = False
        for ref in refs:
            try:
                if ref.get("kind") == "source" and ref.get("source_id"):
                    checked += 1
                    alive = alive or uuid.UUID(str(ref["source_id"])) in live_sources
                elif ref.get("kind") == "page" and ref.get("page_id"):
                    checked += 1
                    alive = alive or uuid.UUID(str(ref["page_id"])) in live_pages
                elif ref.get("kind") == "note_block" and ref.get("note_block_id"):
                    checked += 1
                    alive = alive or uuid.UUID(str(ref["note_block_id"])) in live_blocks
            except (ValueError, TypeError):
                continue
        if checked and not alive:
            op = MemoryConsolidationOpOut(
                op="expire",
                fact_ids=[fact.id],
                reason="这条自动记忆引用的资料/页面/笔记已不存在，建议标记为过期",
                auto_applicable=True,
            )
            operations.append(op)
            involved[fact.id] = fact
            serialized_ops.append(
                {
                    "op": op.op,
                    "fact_ids": [str(fact.id)],
                    "result": None,
                    "reason": op.reason,
                    "similarity": None,
                    "locked_ids": [],
                    "auto_applicable": True,
                    "snapshot": [_proposal_op(fact, None, op.reason)],
                }
            )

    facts_out = await _facts_out(db, list(involved.values()))
    by_id = {item.id: item for item in facts_out}
    for op in operations:
        op.facts = [by_id[item] for item in op.fact_ids if item in by_id]

    proposal = ChangeProposal(
        workspace_id=anchor_workspace,
        target_type="memory",
        target_id=user.id,
        diff={
            "operations": serialized_ops,
            "scope": scope,
            "workspace_id": str(workspace_id) if workspace_id else None,
            "threshold": threshold,
        },
        rationale="长期记忆规则整理预览：仅合并相似内容并清理失效引用",
        status="pending",
        created_by=user.id,
    )
    db.add(proposal)
    await db.commit()
    await _reset_user(db, user)
    await db.refresh(proposal)
    return MemoryConsolidatePreviewOut(
        preview_id=proposal.id,
        operations=operations,
        scope=scope,
        workspace_id=workspace_id,
        locked_candidates=sum(1 for op in operations if op.locked_ids),
    )


async def _proposal_for_apply(
    db: AsyncSession, user: User, preview_id: uuid.UUID
) -> ChangeProposal:
    proposal = await db.scalar(
        select(ChangeProposal)
        .where(
            ChangeProposal.id == preview_id,
            ChangeProposal.target_type == "memory",
            ChangeProposal.created_by == user.id,
        )
        .with_for_update()
    )
    if proposal is None:
        raise NotFound("整理预览不存在或无权访问", code="memory_preview_not_found")
    await require_workspace(db, user, proposal.workspace_id)
    return proposal


async def consolidate_apply(
    db: AsyncSession, user: User, preview_id: uuid.UUID
) -> MemoryConsolidateApplyOut:
    proposal = await _proposal_for_apply(db, user, preview_id)
    if proposal.status != "pending":
        raise Conflict(
            "该整理预览已处理，不能重复应用",
            code="memory_preview_not_pending",
            details={"status": proposal.status},
        )
    diff = dict(proposal.diff or {})
    operations = list(diff.get("operations") or [])
    results: list[MemoryConsolidationResultOut] = []
    applied = 0
    skipped = 0

    for op in operations:
        op_type = op.get("op")
        try:
            fact_ids = [uuid.UUID(str(item)) for item in op.get("fact_ids") or []]
        except (ValueError, TypeError):
            skipped += 1
            results.append(
                MemoryConsolidationResultOut(
                    op=str(op_type), status="skipped", message="操作中的记忆 ID 无效"
                )
            )
            continue
        facts = (
            await db.scalars(
                select(MemoryFact).where(
                    MemoryFact.id.in_(fact_ids),
                    MemoryFact.user_id == user.id,
                    MemoryFact.status == "active",
                )
            )
        ).all()
        if op_type == "merge":
            if len(facts) < 2:
                skipped += 1
                results.append(
                    MemoryConsolidationResultOut(
                        op="merge",
                        fact_ids=fact_ids,
                        status="skipped",
                        message="可合并的记忆已变化，请重新生成预览",
                    )
                )
                continue
            if any(fact.locked for fact in facts):
                skipped += 1
                results.append(
                    MemoryConsolidationResultOut(
                        op="merge",
                        fact_ids=fact_ids,
                        status="skipped",
                        message="包含用户主动保存的记忆，规则整理不会自动修改",
                    )
                )
                continue
            result_text = str(op.get("result") or max(facts, key=lambda f: len(f.content)).content)
            result_text = result_text.strip()
            if not result_text:
                skipped += 1
                continue
            hash_value = content_hash(result_text)
            merged = await _active_duplicate(
                db,
                user,
                scope=facts[0].scope,
                workspace_id=facts[0].workspace_id,
                hash_value=hash_value,
            )
            merged_is_source = merged is not None and any(
                fact.id == merged.id for fact in facts
            )
            if merged is None:
                refs: list[dict[str, Any]] = [{"kind": "merged_from", "fact_ids": [str(f.id) for f in facts]}]
                for fact in facts:
                    refs.extend(_clean_refs(fact.evidence_refs))
                merged = MemoryFact(
                    user_id=user.id,
                    workspace_id=facts[0].workspace_id,
                    scope=facts[0].scope,
                    category=facts[0].category,
                    content=result_text,
                    content_hash=hash_value,
                    confidence=None,
                    evidence_refs=refs[:25],
                    locked=False,
                    status="active",
                )
                db.add(merged)
                await db.flush()
            for fact in facts:
                if fact.id != merged.id:
                    fact.status = "superseded"
            _memory_event(
                db,
                user,
                "memory_consolidated_merge",
                workspace_id=merged.workspace_id,
                payload={"merged_fact_id": str(merged.id), "source_ids": [str(f.id) for f in facts]},
            )
            applied += 1
            results.append(
                MemoryConsolidationResultOut(
                    op="merge",
                    fact_ids=fact_ids,
                    merged_fact_id=merged.id,
                    merged_is_source=merged_is_source,
                    status="applied",
                    message="已合并相似记忆；用户主动保存的内容未被修改",
                )
            )
        elif op_type == "expire":
            if not facts:
                skipped += 1
                results.append(
                    MemoryConsolidationResultOut(
                        op="expire", fact_ids=fact_ids, status="skipped", message="记忆已变化"
                    )
                )
                continue
            fact = facts[0]
            if fact.locked:
                skipped += 1
                results.append(
                    MemoryConsolidationResultOut(
                        op="expire",
                        fact_ids=fact_ids,
                        status="skipped",
                        message="用户主动保存的记忆不会被自动标记过期",
                    )
                )
                continue
            fact.status = "superseded"
            _memory_event(
                db,
                user,
                "memory_consolidated_expire",
                workspace_id=fact.workspace_id,
                payload={"fact_id": str(fact.id)},
            )
            applied += 1
            results.append(
                MemoryConsolidationResultOut(
                    op="expire",
                    fact_ids=fact_ids,
                    status="applied",
                    message="已标记为过期",
                )
            )
        else:
            skipped += 1
            results.append(
                MemoryConsolidationResultOut(
                    op=str(op_type),
                    fact_ids=fact_ids,
                    status="skipped",
                    message=str(op.get("reason") or "需要人工处理"),
                )
            )

    applied_payload = [
        {
            "op": item.op,
            "fact_ids": [str(fid) for fid in item.fact_ids],
            "merged_fact_id": str(item.merged_fact_id) if item.merged_fact_id else None,
            "merged_is_source": item.merged_is_source,
            "status": item.status,
            "message": item.message,
        }
        for item in results
    ]
    diff["applied"] = applied_payload
    diff["applied_at"] = _now().isoformat()
    diff["reverted"] = False
    proposal.diff = diff
    proposal.status = "accepted"
    proposal.reviewed_by = user.id
    proposal.reviewed_at = _now()
    await _audit(
        db,
        user,
        "memory.consolidate_apply",
        workspace_id=proposal.workspace_id,
        target_id=proposal.id,
        meta={"applied": applied, "skipped": skipped},
    )
    await db.commit()
    await _reset_user(db, user)
    facts_list = await list_facts(db, user, limit=200)
    return MemoryConsolidateApplyOut(
        preview_id=proposal.id,
        applied=applied,
        skipped=skipped,
        results=results,
        facts=facts_list.items,
    )


async def consolidate_revert(
    db: AsyncSession, user: User, preview_id: uuid.UUID
) -> MemoryConsolidateRevertOut:
    proposal = await db.scalar(
        select(ChangeProposal)
        .where(
            ChangeProposal.id == preview_id,
            ChangeProposal.target_type == "memory",
            ChangeProposal.created_by == user.id,
        )
        .with_for_update()
    )
    if proposal is None:
        raise NotFound("整理记录不存在或无权访问", code="memory_preview_not_found")
    await require_workspace(db, user, proposal.workspace_id)
    diff = dict(proposal.diff or {})
    if proposal.status != "accepted":
        raise Conflict("只有已应用的整理可以撤销", code="memory_preview_not_applied")
    if diff.get("reverted"):
        raise Conflict("该整理已经撤销", code="memory_preview_already_reverted")

    reverted = 0
    skipped = 0
    messages: list[str] = []
    for item in diff.get("applied") or []:
        if item.get("status") != "applied":
            continue
        try:
            fact_ids = [uuid.UUID(str(value)) for value in item.get("fact_ids") or []]
        except (ValueError, TypeError):
            skipped += 1
            continue
        if item.get("op") == "merge":
            merged_id = item.get("merged_fact_id")
            if merged_id and not item.get("merged_is_source"):
                merged = await db.scalar(
                    select(MemoryFact).where(
                        MemoryFact.id == uuid.UUID(str(merged_id)),
                        MemoryFact.user_id == user.id,
                    )
                )
                if merged is not None and merged.status == "active" and not merged.locked:
                    merged.status = "deleted"
            for fact_id in fact_ids:
                fact = await db.scalar(
                    select(MemoryFact).where(
                        MemoryFact.id == fact_id, MemoryFact.user_id == user.id
                    )
                )
                if fact is None or fact.locked:
                    continue
                if fact.status == "superseded":
                    duplicate = await _active_duplicate(
                        db,
                        user,
                        scope=fact.scope,
                        workspace_id=fact.workspace_id,
                        hash_value=fact.content_hash,
                        exclude_id=fact.id,
                    )
                    if duplicate is not None:
                        messages.append(f"记忆 {fact.id} 恢复时遇到同内容有效项，已跳过")
                        skipped += 1
                        continue
                    fact.status = "active"
                    reverted += 1
        elif item.get("op") == "expire":
            for fact_id in fact_ids:
                fact = await db.scalar(
                    select(MemoryFact).where(
                        MemoryFact.id == fact_id, MemoryFact.user_id == user.id
                    )
                )
                if fact is None or fact.locked or fact.status != "superseded":
                    continue
                fact.status = "active"
                reverted += 1
    diff["reverted"] = True
    diff["reverted_at"] = _now().isoformat()
    proposal.diff = diff
    await _audit(
        db,
        user,
        "memory.consolidate_revert",
        workspace_id=proposal.workspace_id,
        target_id=proposal.id,
        meta={"reverted": reverted, "skipped": skipped},
    )
    await db.commit()
    await _reset_user(db, user)
    return MemoryConsolidateRevertOut(
        preview_id=proposal.id, reverted=reverted, skipped=skipped, messages=messages
    )


# --------------------------------------------------------------------------- model summary


async def summarize(
    db: AsyncSession, user: User, payload: MemorySummarizeIn
) -> MemorySummarizeOut:
    if not settings.llm_configured:
        raise CapabilityUnavailable(
            "llm",
            "模型服务未配置，长期记忆总结暂不可用",
            details={
                "hint": "配置 LLM_BASE_URL / LLM_API_KEY / LLM_MODEL 后才会生成总结；系统不会伪造总结内容"
            },
        )
    if payload.workspace_id is not None:
        await require_workspace(db, user, payload.workspace_id)
    stmt = select(MemoryFact).where(
        MemoryFact.user_id == user.id,
        MemoryFact.status == "active",
        MemoryFact.category != "ai_knowledge",
    )
    if payload.scope:
        stmt = stmt.where(MemoryFact.scope == payload.scope)
    if payload.workspace_id is not None:
        stmt = stmt.where(
            or_(
                MemoryFact.scope == "account",
                MemoryFact.workspace_id == payload.workspace_id,
            )
        )
    facts = (
        await db.scalars(
            stmt.order_by(MemoryFact.updated_at.desc()).limit(payload.limit)
        )
    ).all()
    if not facts:
        raise AppError(
            "没有可总结的长期记忆", code="memory_empty", status_code=422
        )
    profile = await ensure_profile(db, user)
    lines = []
    for fact in facts:
        lines.append(f"- [{CATEGORY_LABELS.get(fact.category, fact.category)}] {fact.content}")
    prompt = (
        "你是学习平台的记忆整理助手。请只根据下面列出的长期记忆事实，"
        "用中文归纳用户的学习偏好、长期目标、常见错误、已解决/未解决问题。"
        "不要补充未出现在事实中的内容；如果证据不足，直接说明。\n\n"
        f"学习画像（用户维护）：{json.dumps(profile.content, ensure_ascii=False)}\n\n"
        "记忆事实：\n" + "\n".join(lines)
    )
    registry = get_registry()
    try:
        provider = registry.get("default")
        chunks = [
            chunk
            async for chunk in provider.chat(
                [
                    Message(role="system", content="只做有依据的归纳，不编造事实。"),
                    Message(role="user", content=prompt),
                ],
                model=settings.llm_model,
                stream=False,
            )
        ]
    except Exception as exc:
        raise AppError(
            "模型调用失败，未生成记忆总结",
            code="llm_call_failed",
            status_code=502,
        ) from exc
    summary = "".join(chunks).strip()
    if not summary:
        raise AppError(
            "模型返回空内容，未生成记忆总结",
            code="llm_empty_response",
            status_code=502,
        )
    hash_value = content_hash(summary)
    existing = await _active_duplicate(
        db,
        user,
        scope="account",
        workspace_id=None,
        hash_value=hash_value,
    )
    if existing is None:
        fact = MemoryFact(
            user_id=user.id,
            workspace_id=None,
            scope="account",
            category="ai_knowledge",
            content=summary,
            content_hash=hash_value,
            confidence=None,
            evidence_refs=[
                {"kind": "summary", "fact_ids": [str(item.id) for item in facts]}
            ],
            locked=False,
            status="active",
        )
        db.add(fact)
        await db.flush()
        _memory_event(
            db,
            user,
            "memory_summarized",
            workspace_id=payload.workspace_id,
            payload={"fact_id": str(fact.id), "source_facts": len(facts)},
        )
        await db.commit()
        await _reset_user(db, user)
        return MemorySummarizeOut(
            summary=summary,
            model=settings.llm_model,
            fact_count=len(facts),
            fact_id=fact.id,
        )
    return MemorySummarizeOut(
        summary=summary,
        model=settings.llm_model,
        fact_count=len(facts),
        fact_id=existing.id,
    )
