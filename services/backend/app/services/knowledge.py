"""Personal knowledge base built from the workspace's real materials.

MVP scope follows the data model: the knowledge base is *not* a new table. It
is a deterministic view over the user's sources, deck pages, private notebook
blocks and automatic workspace knowledge facts. No embeddings are required;
when the embedding provider is missing the UI is told so explicitly instead of
showing fake semantic scores.
"""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.errors import AppError, CapabilityUnavailable
from app.deps import require_workspace
from app.llm import Message, get_registry
from app.models import (
    Deck,
    MemoryFact,
    NoteBlock,
    Notebook,
    NotebookPage,
    Page,
    PageBlock,
    Source,
    User,
    Workspace,
    WorkspaceMember,
)
from app.schemas import (
    KnowledgeDuplicateGroupOut,
    KnowledgeDuplicateItemOut,
    KnowledgeGraphOut,
    KnowledgeItemOut,
    KnowledgeLinkOut,
    KnowledgeSearchOut,
    KnowledgeStatusOut,
    KnowledgeSummaryOut,
)
from app.services.memory import _similarity, _tokens

Kind = Literal["source", "page", "note", "memory"]


@dataclass
class _Item:
    id: str
    kind: Kind
    ref_id: uuid.UUID
    workspace_id: uuid.UUID
    title: str
    snippet: str
    href: str
    tags: list[str]
    updated_at: datetime
    source_id: uuid.UUID | None = None
    page_id: uuid.UUID | None = None
    tokens: set[str] = field(default_factory=set)

    def out(self, workspace_name: str) -> KnowledgeItemOut:
        return KnowledgeItemOut(
            id=self.id,
            kind=self.kind,
            ref_id=self.ref_id,
            workspace_id=self.workspace_id,
            workspace_name=workspace_name,
            title=self.title,
            snippet=self.snippet,
            href=self.href,
            tags=self.tags,
            updated_at=self.updated_at,
            source_id=self.source_id,
            page_id=self.page_id,
        )


def _href(workspace_id: uuid.UUID, suffix: str) -> str:
    return f"/w/{workspace_id}/{suffix.lstrip('/')}"


def _snippet(text: str | None, limit: int = 220) -> str:
    value = re.sub(r"\s+", " ", text or "").strip()
    if len(value) <= limit:
        return value
    return value[: limit - 1] + "…"


def _block_title(block: NoteBlock) -> tuple[str, str]:
    content = block.content or {}
    title = str(content.get("title") or "").strip()
    body = str(
        content.get("markdown")
        or content.get("text")
        or content.get("answer")
        or content.get("caption")
        or ""
    )
    if not title:
        title = _snippet(body, 60) or "笔记条目"
    return title, body


async def _workspace_ids(
    db: AsyncSession, user: User, workspace_id: uuid.UUID | None
) -> list[uuid.UUID]:
    if workspace_id is not None:
        await require_workspace(db, user, workspace_id)
        return [workspace_id]
    rows = (
        await db.scalars(
            select(WorkspaceMember.workspace_id).where(
                WorkspaceMember.user_id == user.id
            )
        )
    ).all()
    return list(dict.fromkeys(rows))


async def _workspace_names(
    db: AsyncSession, workspace_ids: list[uuid.UUID]
) -> dict[uuid.UUID, str]:
    if not workspace_ids:
        return {}
    rows = (
        await db.execute(
            select(Workspace.id, Workspace.name).where(Workspace.id.in_(workspace_ids))
        )
    ).all()
    return {row[0]: row[1] for row in rows}


async def _collect(
    db: AsyncSession, user: User, workspace_ids: list[uuid.UUID]
) -> list[_Item]:
    if not workspace_ids:
        return []
    items: list[_Item] = []

    sources = (
        await db.scalars(
            select(Source).where(
                Source.workspace_id.in_(workspace_ids), Source.deleted_at.is_(None)
            )
        )
    ).all()
    for source in sources:
        abstract = str((source.meta or {}).get("abstract") or "").strip()
        snippet = abstract or f"类型 {source.type} · 状态 {source.status} · 索引 {source.index_status}"
        title = source.title or "未命名资料"
        items.append(
            _Item(
                id=f"source:{source.id}",
                kind="source",
                ref_id=source.id,
                workspace_id=source.workspace_id,
                title=title,
                snippet=_snippet(snippet),
                href=_href(source.workspace_id, f"sources?source={source.id}"),
                tags=[source.type, source.status],
                updated_at=source.updated_at,
                source_id=source.id,
                tokens=_tokens(f"{title} {snippet}"),
            )
        )

    page_rows = (
        await db.execute(
            select(Page, Deck.title, Deck.source_id)
            .join(Deck, Deck.id == Page.deck_id)
            .where(Page.workspace_id.in_(workspace_ids))
        )
    ).all()
    for page, deck_title, source_id in page_rows:
        snippet = page.summary or f"{deck_title or '解读'} · {page.page_type}"
        items.append(
            _Item(
                id=f"page:{page.id}",
                kind="page",
                ref_id=page.id,
                workspace_id=page.workspace_id,
                title=page.title,
                snippet=_snippet(snippet),
                href=_href(
                    page.workspace_id, f"explain?deck={page.deck_id}&page={page.id}"
                ),
                tags=[page.page_type],
                updated_at=page.updated_at,
                source_id=source_id,
                page_id=page.id,
                tokens=_tokens(f"{page.title} {snippet}"),
            )
        )

    block_rows = (
        await db.execute(
            select(NoteBlock)
            .join(NotebookPage, NotebookPage.id == NoteBlock.notebook_page_id)
            .join(Notebook, Notebook.id == NotebookPage.notebook_id)
            .where(
                NoteBlock.workspace_id.in_(workspace_ids),
                Notebook.user_id == user.id,
                Notebook.deleted_at.is_(None),
            )
        )
    ).scalars().all()
    page_block_ids = {
        block.ref_id
        for block in block_rows
        if block.ref_type == "page_block" and block.ref_id is not None
    }
    linked_page_ids: dict[uuid.UUID, uuid.UUID] = {}
    if page_block_ids:
        rows = (
            await db.execute(
                select(PageBlock.id, PageBlock.page_id).where(
                    PageBlock.id.in_(page_block_ids)
                )
            )
        ).all()
        linked_page_ids = {row[0]: row[1] for row in rows}
    for block in block_rows:
        title, body = _block_title(block)
        page_id: uuid.UUID | None = None
        if block.ref_type == "page_block" and block.ref_id:
            page_id = linked_page_ids.get(block.ref_id)
        elif block.ref_type == "page" and block.ref_id:
            page_id = block.ref_id
        items.append(
            _Item(
                id=f"note:{block.id}",
                kind="note",
                ref_id=block.id,
                workspace_id=block.workspace_id,
                title=title,
                snippet=_snippet(body or title),
                href=_href(block.workspace_id, f"notes?block={block.id}"),
                tags=[block.block_type, *(block.tags or [])][:8],
                updated_at=block.updated_at,
                page_id=page_id,
                tokens=_tokens(f"{title} {body}"),
            )
        )

    facts = (
        await db.scalars(
            select(MemoryFact).where(
                MemoryFact.user_id == user.id,
                MemoryFact.status == "active",
                MemoryFact.workspace_id.in_(workspace_ids),
                MemoryFact.category.in_(["workspace_knowledge", "ai_knowledge"]),
            )
        )
    ).all()
    for fact in facts:
        items.append(
            _Item(
                id=f"memory:{fact.id}",
                kind="memory",
                ref_id=fact.id,
                workspace_id=fact.workspace_id or fact.workspace_id,
                title=fact.content[:60],
                snippet=_snippet(fact.content, 260),
                href=f"/memory?fact={fact.id}",
                tags=[fact.category],
                updated_at=fact.updated_at,
                tokens=_tokens(fact.content),
            )
        )

    # Defensive filter: memory facts above are workspace scoped by construction.
    return [item for item in items if item.workspace_id in set(workspace_ids)]


def _duplicates(
    items: list[_Item], *, threshold: float = 0.82, max_groups: int = 20
) -> list[KnowledgeDuplicateGroupOut]:
    by_workspace: dict[uuid.UUID, list[_Item]] = {}
    for item in items:
        by_workspace.setdefault(item.workspace_id, []).append(item)

    groups: list[KnowledgeDuplicateGroupOut] = []
    for workspace_items in by_workspace.values():
        used: set[str] = set()
        for index, item in enumerate(workspace_items):
            if item.id in used or len(workspace_items) < 2:
                continue
            cluster = [item]
            best = 0.0
            for other in workspace_items[index + 1 :]:
                if other.id in used:
                    continue
                score = _similarity(f"{item.title} {item.snippet}", f"{other.title} {other.snippet}")
                if score >= threshold:
                    cluster.append(other)
                    best = max(best, score)
            if len(cluster) < 2:
                continue
            for member in cluster:
                used.add(member.id)
            keep = max(cluster, key=lambda member: len(member.snippet))
            groups.append(
                KnowledgeDuplicateGroupOut(
                    key=f"{item.workspace_id}:{len(groups)}",
                    title=item.title,
                    similarity=round(best, 4),
                    suggestion=(
                        f"建议保留「{keep.title}」并人工确认合并其余 "
                        f"{len(cluster) - 1} 条；系统不会自动删除任何条目"
                    ),
                    items=[
                        KnowledgeDuplicateItemOut(
                            id=member.id,
                            kind=member.kind,
                            title=member.title,
                            snippet=member.snippet,
                        )
                        for member in cluster[:8]
                    ],
                )
            )
            if len(groups) >= max_groups:
                return groups
    return groups


def _links(items: list[_Item], *, max_links: int = 400) -> list[KnowledgeLinkOut]:
    seen: set[tuple[str, str, str]] = set()
    links: list[KnowledgeLinkOut] = []

    def add(left: _Item, right: _Item, relation: str, reason: str) -> None:
        key = (left.id, right.id, relation)
        if key in seen or len(links) >= max_links:
            return
        seen.add(key)
        links.append(
            KnowledgeLinkOut(
                from_id=left.id,
                to_id=right.id,
                relation=relation,
                reason=reason,
            )
        )

    source_items = {
        (item.workspace_id, item.source_id): item
        for item in items
        if item.kind == "source" and item.source_id
    }
    page_items = {
        (item.workspace_id, item.page_id): item
        for item in items
        if item.kind == "page" and item.page_id
    }
    for item in items:
        if item.kind == "page" and item.source_id:
            source = source_items.get((item.workspace_id, item.source_id))
            if source is not None:
                add(item, source, "derived_from", "解读页来自这份资料")
        if item.kind == "note" and item.page_id:
            page = page_items.get((item.workspace_id, item.page_id))
            if page is not None:
                add(item, page, "derived_from", "笔记收集自这个解读页")

    inverted: dict[tuple[uuid.UUID, str], list[_Item]] = {}
    for item in items:
        for token in list(item.tokens)[:300]:
            inverted.setdefault((item.workspace_id, token), []).append(item)
    for item in items:
        counts: dict[str, tuple[int, _Item, set[str]]] = {}
        for token in list(item.tokens)[:300]:
            for other in inverted.get((item.workspace_id, token), []):
                if other.id == item.id:
                    continue
                prev = counts.get(other.id)
                if prev is None:
                    counts[other.id] = (1, other, {token})
                else:
                    prev[2].add(token)
        ranked = sorted(
            ((value[0], value[1], value[2]) for value in counts.values()),
            key=lambda row: row[0],
            reverse=True,
        )
        for shared, other, tokens in ranked[:4]:
            if shared < 2:
                break
            reason = "共享关键词：" + "、".join(sorted(tokens)[:3])
            add(item, other, "related_to", reason)
        if len(links) >= max_links:
            break
    return links


def _status(
    workspace_id: uuid.UUID | None,
    items: list[_Item],
    *,
    duplicate_groups: int,
    index_status: dict[str, int],
) -> KnowledgeStatusOut:
    return KnowledgeStatusOut(
        workspace_id=workspace_id,
        sources=sum(1 for item in items if item.kind == "source"),
        sources_ready=sum(
            1 for item in items if item.kind == "source" and "ready" in item.tags
        ),
        pages=sum(1 for item in items if item.kind == "page"),
        notes=sum(1 for item in items if item.kind == "note"),
        memory_facts=sum(1 for item in items if item.kind == "memory"),
        duplicate_groups=duplicate_groups,
        embedding_configured=settings.embedding_configured,
        index_status=index_status,
    )


async def _index_status(
    db: AsyncSession, workspace_ids: list[uuid.UUID]
) -> dict[str, int]:
    if not workspace_ids:
        return {}
    rows = (
        await db.execute(
            select(Source.index_status, func.count(Source.id))
            .where(
                Source.workspace_id.in_(workspace_ids), Source.deleted_at.is_(None)
            )
            .group_by(Source.index_status)
        )
    ).all()
    return {str(row[0]): int(row[1]) for row in rows}


async def search(
    db: AsyncSession,
    user: User,
    *,
    workspace_id: uuid.UUID | None = None,
    query: str = "",
    limit: int = 100,
) -> KnowledgeSearchOut:
    workspace_ids = await _workspace_ids(db, user, workspace_id)
    names = await _workspace_names(db, workspace_ids)
    items = await _collect(db, user, workspace_ids)
    index_status = await _index_status(db, workspace_ids)

    text = query.strip().lower()
    matched = items
    if text:
        matched = [
            item
            for item in items
            if text in item.title.lower() or text in item.snippet.lower()
        ]
    matched.sort(key=lambda item: item.updated_at, reverse=True)
    limited = matched[: max(1, min(limit, 300))]
    duplicates = _duplicates(matched)
    return KnowledgeSearchOut(
        query=query,
        workspace_id=workspace_id,
        items=[item.out(names.get(item.workspace_id, str(item.workspace_id))) for item in limited],
        total=len(matched),
        duplicate_groups=duplicates,
        status=_status(
            workspace_id,
            items,
            duplicate_groups=len(duplicates),
            index_status=index_status,
        ),
    )


async def status(
    db: AsyncSession, user: User, workspace_id: uuid.UUID
) -> KnowledgeStatusOut:
    workspace_ids = await _workspace_ids(db, user, workspace_id)
    items = await _collect(db, user, workspace_ids)
    index_status = await _index_status(db, workspace_ids)
    duplicates = _duplicates(items)
    return _status(
        workspace_id,
        items,
        duplicate_groups=len(duplicates),
        index_status=index_status,
    )


async def duplicates(
    db: AsyncSession,
    user: User,
    *,
    workspace_id: uuid.UUID | None = None,
    query: str = "",
) -> list[KnowledgeDuplicateGroupOut]:
    workspace_ids = await _workspace_ids(db, user, workspace_id)
    items = await _collect(db, user, workspace_ids)
    if query.strip():
        needle = query.strip().lower()
        items = [
            item
            for item in items
            if needle in item.title.lower() or needle in item.snippet.lower()
        ]
    return _duplicates(items)


async def graph(
    db: AsyncSession,
    user: User,
    *,
    workspace_id: uuid.UUID | None = None,
    query: str = "",
    limit: int = 120,
) -> KnowledgeGraphOut:
    workspace_ids = await _workspace_ids(db, user, workspace_id)
    names = await _workspace_names(db, workspace_ids)
    items = await _collect(db, user, workspace_ids)
    index_status = await _index_status(db, workspace_ids)
    if query.strip():
        needle = query.strip().lower()
        items = [
            item
            for item in items
            if needle in item.title.lower() or needle in item.snippet.lower()
        ]
    items.sort(key=lambda item: item.updated_at, reverse=True)
    items = items[: max(1, min(limit, 300))]
    allowed = {item.id for item in items}
    links = [link for link in _links(items) if link.from_id in allowed and link.to_id in allowed]
    return KnowledgeGraphOut(
        items=[item.out(names.get(item.workspace_id, str(item.workspace_id))) for item in items],
        links=links,
        status=_status(
            workspace_id,
            items,
            duplicate_groups=len(_duplicates(items)),
            index_status=index_status,
        ),
    )


async def summarize(
    db: AsyncSession, user: User, workspace_id: uuid.UUID
) -> KnowledgeSummaryOut:
    if not settings.llm_configured:
        raise CapabilityUnavailable(
            "llm",
            "模型服务未配置，知识库总结暂不可用",
            details={
                "hint": "配置 LLM_BASE_URL / LLM_API_KEY / LLM_MODEL 后才会生成总结；系统不会用规则拼接冒充模型总结"
            },
        )
    workspace_ids = await _workspace_ids(db, user, workspace_id)
    items = await _collect(db, user, workspace_ids)
    if not items:
        raise AppError("当前工作区还没有可总结的知识条目", code="knowledge_empty", status_code=422)
    lines = [f"- [{item.kind}] {item.title}：{item.snippet}" for item in items[:60]]
    prompt = (
        "你是个人知识库整理助手。请只根据下面的知识条目，用中文归纳这个工作区的核心知识点、"
        "可能的重复内容和知识之间的联系。不要编造条目以外的信息。\n\n" + "\n".join(lines)
    )
    try:
        provider = get_registry().get("default")
        chunks = [
            chunk
            async for chunk in provider.chat(
                [
                    Message(role="system", content="只做有依据的归纳，不编造。"),
                    Message(role="user", content=prompt),
                ],
                model=settings.llm_model,
                stream=False,
            )
        ]
    except Exception as exc:
        raise AppError(
            "模型调用失败，未生成知识库总结", code="llm_call_failed", status_code=502
        ) from exc
    summary = "".join(chunks).strip()
    if not summary:
        raise AppError(
            "模型返回空内容，未生成知识库总结",
            code="llm_empty_response",
            status_code=502,
        )
    return KnowledgeSummaryOut(
        summary=summary, model=settings.llm_model, item_count=len(items)
    )
