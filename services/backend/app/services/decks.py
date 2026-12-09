"""Deterministic deck generation and page editing on top of parsed source spans.

The first version intentionally does not call any model: pages and blocks are
derived structurally from real parse artifacts (headings, paragraphs, figures,
tables, equations and references). Every generated block keeps its real
``source_span_id`` so the reader can jump back to the source location.
"""

from __future__ import annotations

import re
import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, Conflict, NotFound, VersionConflict
from app.deps import require_workspace
from app.models import (
    Deck,
    DeckReadingProgress,
    Page,
    PageBlock,
    PageComment,
    PageRevision,
    Source,
    SourceSpan,
    SourceVersion,
    User,
)
from app.parsing.base import is_reference_heading
from app.schemas import (
    BlockPatchIn,
    BlocksReplaceIn,
    DeckOut,
    DeckPagesOut,
    PageBlockOut,
    PageCommentOut,
    PageCreateIn,
    PageDetailOut,
    PagePatchIn,
    PageReorderIn,
    PageRevisionOut,
    ReadingProgressOut,
    SourceSpanOut,
)

GENERATOR_VERSION = "structured-parse-v1"
MAX_BLOCKS_PER_PAGE = 7
MAX_TEXT_CHARS_PER_BLOCK = 720
MAX_CHARS_PER_PAGE = 2600
REFERENCES_PER_PAGE = 12
MAX_REVISIONS = 20


# --------------------------------------------------------------------------- helpers
def _now() -> datetime:
    return datetime.now(UTC)


def _clean(text: str | None) -> str:
    if not text:
        return ""
    return re.sub(r"\s+", " ", text).strip()


def _pos(span: SourceSpan) -> tuple[int, float, float]:
    loc = span.locator or {}
    if loc.get("section") == "references":
        return (10**6, float(loc.get("ref_index") or 0), 0.0)
    page = int(loc.get("page") or 0)
    bbox = loc.get("bbox") or [0, 0, 0, 0]
    return (page, -float(bbox[1] or 0), -float(bbox[0] or 0))


def _page_no(span: SourceSpan) -> int | None:
    value = (span.locator or {}).get("page")
    return int(value) if value not in (None, "") else None


def _is_reference(span: SourceSpan) -> bool:
    return (span.locator or {}).get("section") == "references"


def _is_heading(span: SourceSpan) -> bool:
    return span.kind == "text" and (span.locator or {}).get("role") == "heading"


def _chunk_text(text: str, limit: int = MAX_TEXT_CHARS_PER_BLOCK) -> list[str]:
    cleaned = _clean(text)
    if len(cleaned) <= limit:
        return [cleaned] if cleaned else []
    chunks: list[str] = []
    rest = cleaned
    while len(rest) > limit:
        window = rest[: limit + 1]
        cut = max(
            window.rfind(". "),
            window.rfind("。"),
            window.rfind("; "),
            window.rfind("；"),
            window.rfind(" "),
        )
        if cut < limit // 2:
            cut = limit
        chunks.append(rest[: cut + 1].strip())
        rest = rest[cut + 1 :].strip()
    if rest:
        chunks.append(rest)
    return [chunk for chunk in chunks if chunk]


@dataclass
class PlanBlock:
    type: str
    content: dict[str, Any]
    layout: dict[str, Any]
    source_span_id: uuid.UUID | None
    position: tuple[int, float, float]

    @property
    def chars(self) -> int:
        return len(str(self.content.get("markdown") or self.content.get("text") or ""))


@dataclass
class PlanPage:
    title: str
    page_type: str
    summary: str | None
    meta: dict[str, Any]
    blocks: list[PlanBlock] = field(default_factory=list)


# --------------------------------------------------------------------------- access
async def require_deck(db: AsyncSession, user: User, deck_id: uuid.UUID) -> Deck:
    deck = await db.scalar(select(Deck).where(Deck.id == deck_id, Deck.deleted_at.is_(None)))
    if deck is None:
        raise NotFound("解读不存在或无权访问", code="deck_not_found")
    await require_workspace(db, user, deck.workspace_id)
    return deck


async def require_page(db: AsyncSession, user: User, page_id: uuid.UUID) -> Page:
    page = await db.get(Page, page_id)
    if page is None:
        raise NotFound("页面不存在或无权访问", code="page_not_found")
    await require_workspace(db, user, page.workspace_id)
    return page


async def _require_block(
    db: AsyncSession, user: User, block_id: uuid.UUID
) -> tuple[PageBlock, Page]:
    block = await db.get(PageBlock, block_id)
    if block is None:
        raise NotFound("页面块不存在或无权访问", code="block_not_found")
    page = await require_page(db, user, block.page_id)
    return block, page


def ensure_version(page_or_deck: Page | Deck, expected: int | None) -> None:
    if expected is not None and expected != page_or_deck.version:
        raise VersionConflict(
            "内容已在其他操作中更新，请刷新后重试",
            details={
                "current_version": page_or_deck.version,
                "expected_version": expected,
            },
        )


# --------------------------------------------------------------------------- output
def _page_out(page: Page) -> dict[str, Any]:
    meta = page.meta or {}
    return {
        "id": page.id,
        "deck_id": page.deck_id,
        "workspace_id": page.workspace_id,
        "order_index": page.order_index,
        "page_type": page.page_type,
        "title": page.title,
        "summary": page.summary,
        "speaker_notes": page.speaker_notes,
        "status": page.status,
        "evidence_count": page.evidence_count,
        "version": page.version,
        "favorite": bool(meta.get("favorite", False)),
        "meta": meta,
        "updated_at": page.updated_at,
    }


def _block_out(block: PageBlock, span: SourceSpan | None) -> PageBlockOut:
    return PageBlockOut(
        id=block.id,
        page_id=block.page_id,
        type=block.type,
        order_index=block.order_index,
        content=block.content or {},
        layout=block.layout or {},
        source_span_id=block.source_span_id,
        source_span=SourceSpanOut.model_validate(span) if span is not None else None,
    )


async def deck_out(db: AsyncSession, deck: Deck) -> DeckOut:
    pages = (
        await db.execute(select(Page.evidence_count, Page.meta).where(Page.deck_id == deck.id))
    ).all()
    favorite_count = sum(1 for _, meta in pages if (meta or {}).get("favorite"))
    return DeckOut(
        id=deck.id,
        workspace_id=deck.workspace_id,
        source_id=deck.source_id,
        source_version_id=deck.source_version_id,
        title=deck.title,
        template=deck.template,
        status=deck.status,
        version=deck.version,
        cover_page_id=deck.cover_page_id,
        page_count=len(pages),
        evidence_count=sum(int(item[0] or 0) for item in pages),
        favorite_count=favorite_count,
        created_at=deck.created_at,
        updated_at=deck.updated_at,
    )


async def page_detail(db: AsyncSession, page: Page) -> PageDetailOut:
    await db.refresh(page)
    blocks = (
        await db.scalars(
            select(PageBlock)
            .where(PageBlock.page_id == page.id)
            .order_by(PageBlock.order_index, PageBlock.created_at)
        )
    ).all()
    span_ids = {block.source_span_id for block in blocks if block.source_span_id}
    spans: dict[uuid.UUID, SourceSpan] = {}
    if span_ids:
        rows = (await db.scalars(select(SourceSpan).where(SourceSpan.id.in_(span_ids)))).all()
        spans = {span.id: span for span in rows}
    revision_count = await db.scalar(
        select(func.count()).select_from(PageRevision).where(PageRevision.page_id == page.id)
    )
    comment_count = await db.scalar(
        select(func.count()).select_from(PageComment).where(PageComment.page_id == page.id)
    )
    return PageDetailOut(
        **_page_out(page),
        blocks=[_block_out(block, spans.get(block.source_span_id)) for block in blocks],
        revision_count=int(revision_count or 0),
        comment_count=int(comment_count or 0),
    )


async def pages_detail(db: AsyncSession, user: User, deck: Deck) -> DeckPagesOut:
    pages = (
        await db.scalars(
            select(Page).where(Page.deck_id == deck.id).order_by(Page.order_index, Page.created_at)
        )
    ).all()
    progress = await get_progress(db, user, deck)
    return DeckPagesOut(
        deck=await deck_out(db, deck),
        pages=[await page_detail(db, page) for page in pages],
        progress=progress,
    )


# --------------------------------------------------------------------------- generation plan
def _running_noise(spans: list[SourceSpan]) -> set[str]:
    seen: dict[str, set[int]] = defaultdict(set)
    for span in spans:
        if span.kind != "text" or _is_reference(span) or _is_heading(span):
            continue
        quote = _clean(span.quote)
        page = _page_no(span)
        if quote and len(quote) <= 160 and page:
            seen[quote].add(page)
    return {quote for quote, pages in seen.items() if len(pages) >= 3}


def _media_block(span: SourceSpan) -> PlanBlock:
    loc = span.locator or {}
    label = loc.get("label")
    caption = _clean(span.quote)
    common = {
        "page": loc.get("page"),
        "bbox": loc.get("bbox"),
        "label": label,
        "caption": caption,
    }
    if span.kind == "figure":
        return PlanBlock(
            type="image",
            content={**common, "width": loc.get("width"), "height": loc.get("height")},
            layout={"span": 6},
            source_span_id=span.id,
            position=_pos(span),
        )
    if span.kind == "table":
        return PlanBlock(
            type="table",
            content=common,
            layout={"span": 6},
            source_span_id=span.id,
            position=_pos(span),
        )
    return PlanBlock(
        type="equation",
        content={
            "text": caption,
            "page": loc.get("page"),
            "bbox": loc.get("bbox"),
            "latex": None,
            "heuristic": bool(loc.get("heuristic")),
        },
        layout={"span": 6},
        source_span_id=span.id,
        position=_pos(span),
    )


def _section_page_type(title: str) -> str:
    lowered = title.lower()
    if "stage 1" in lowered or "stage 2" in lowered:
        return "process"
    if "appendix" in lowered or "credit" in lowered or "declaration" in lowered:
        return "custom"
    if "data availability" in lowered:
        return "custom"
    return "concept"


def _split_blocks(blocks: list[PlanBlock]) -> list[list[PlanBlock]]:
    chunks: list[list[PlanBlock]] = []
    current: list[PlanBlock] = []
    chars = 0
    for block in blocks:
        extra = block.chars
        if current and (len(current) >= MAX_BLOCKS_PER_PAGE or chars + extra > MAX_CHARS_PER_PAGE):
            chunks.append(current)
            current = []
            chars = 0
        current.append(block)
        chars += extra
    if current:
        chunks.append(current)
    return chunks or [[]]


def _page_meta(section_key: str, part: int, blocks: list[PlanBlock]) -> dict[str, Any]:
    pages = sorted(
        {
            page
            for block in blocks
            if (page := _page_of_block(block)) is not None
        }
    )
    return {
        "generator": GENERATOR_VERSION,
        "section_key": section_key,
        "part_index": part,
        "source_pages": pages,
        "block_kinds": [block.type for block in blocks],
    }


def _page_of_block(block: PlanBlock) -> int | None:
    value = block.content.get("page")
    if value in (None, ""):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def plan_deck_pages(source: Source, version: SourceVersion, spans: list[SourceSpan]) -> list[PlanPage]:
    spans = sorted(spans, key=_pos)
    noise = _running_noise(spans)
    references = [span for span in spans if _is_reference(span)]
    headings = [span for span in spans if _is_heading(span) and _clean(span.quote)]

    title_headings = [
        span
        for span in headings
        if _page_no(span) == 1 and int((span.locator or {}).get("level") or 9) == 1
    ][:2]
    title_ids = {span.id for span in title_headings}

    structural = [
        span
        for span in headings
        if span.id not in title_ids and not is_reference_heading(_clean(span.quote))
    ]
    structural.sort(key=_pos)

    content: list[SourceSpan] = []
    for span in spans:
        if _is_heading(span) or _is_reference(span):
            continue
        if span.kind == "text" and _clean(span.quote) in noise:
            continue
        if span.kind == "text" and not _clean(span.quote):
            continue
        content.append(span)

    sections: list[dict[str, Any]] = []
    root_items: list[SourceSpan] = []
    for span in content:
        pos = _pos(span)
        owner = None
        for heading in structural:
            if _pos(heading) <= pos:
                owner = heading
            else:
                break
        if owner is None:
            root_items.append(span)
        else:
            if not sections or sections[-1]["heading"].id != owner.id:
                sections.append({"heading": owner, "items": []})
            sections[-1]["items"].append(span)

    plan: list[PlanPage] = []

    # Cover: real title + one real abstract-like paragraph from the opening pages.
    cover_blocks: list[PlanBlock] = []
    title_span = title_headings[0] if title_headings else None
    document_title = _clean(source.meta.get("parsed_title") if source.meta else None) or source.title
    if len(title_headings) > 1:
        merged = " ".join(_clean(span.quote) for span in title_headings)
        if len(merged) <= 300:
            document_title = merged
    cover_blocks.append(
        PlanBlock(
            type="heading",
            content={"markdown": document_title, "level": 1},
            layout={"span": 12, "align": "left"},
            source_span_id=title_span.id if title_span else None,
            position=_pos(title_span) if title_span else (0, 0.0, 0.0),
        )
    )
    candidates = [
        span
        for span in root_items
        if span.kind == "text"
        and 120 <= len(_clean(span.quote)) <= 1600
        and "@" not in _clean(span.quote)
        and "science direct" not in _clean(span.quote).lower()
    ]
    if not candidates:
        candidates = [span for span in root_items if span.kind == "text" and len(_clean(span.quote)) > 60]
    summary_span = max(candidates, key=lambda span: len(_clean(span.quote)), default=None)
    summary = _clean(summary_span.quote) if summary_span else None
    if summary_span is not None:
        cover_blocks.append(
            PlanBlock(
                type="text",
                content={
                    "markdown": summary,
                    "format": "plain",
                    "page": _page_no(summary_span),
                },
                layout={"span": 8},
                source_span_id=summary_span.id,
                position=_pos(summary_span),
            )
        )
    plan.append(
        PlanPage(
            title=document_title[:180],
            page_type="cover",
            summary=summary[:220] if summary else None,
            meta={
                "generator": GENERATOR_VERSION,
                "section_key": "cover",
                "part_index": 0,
                "source_pages": sorted(
                    {page for span in cover_blocks if (page := _page_of_block(span))}
                ),
                "block_kinds": [block.type for block in cover_blocks],
            },
            blocks=cover_blocks,
        )
    )

    def add_section(title: str, key: str, items: list[SourceSpan], page_type: str) -> None:
        blocks: list[PlanBlock] = []
        for span in items:
            if span.kind == "text":
                for chunk in _chunk_text(span.quote or ""):
                    blocks.append(
                        PlanBlock(
                            type="text",
                            content={
                                "markdown": chunk,
                                "format": "plain",
                                "page": _page_no(span),
                            },
                            layout={"span": 12},
                            source_span_id=span.id,
                            position=_pos(span),
                        )
                    )
            else:
                blocks.append(_media_block(span))
        blocks.sort(key=lambda item: item.position)
        if not blocks:
            return
        chunks = _split_blocks(blocks)
        for index, chunk in enumerate(chunks, start=1):
            suffix = "" if index == 1 else f"（{index}）"
            first_text = next(
                (block.content.get("markdown") for block in chunk if block.type == "text"), None
            )
            plan.append(
                PlanPage(
                    title=f"{title}{suffix}"[:200],
                    page_type=page_type,
                    summary=(str(first_text)[:220] if first_text else None),
                    meta=_page_meta(key, index - 1, chunk),
                    blocks=chunk,
                )
            )

    if root_items:
        add_section("正文", "body", root_items, "concept")

    for index, section in enumerate(sections, start=1):
        heading = section["heading"]
        title = _clean(heading.quote)
        key = f"section-{index}-{_page_no(heading) or 0}"
        # The heading itself becomes the page title, not a duplicate text block.
        add_section(title, key, section["items"], _section_page_type(title))

    if references:
        references.sort(
            key=lambda span: int((span.locator or {}).get("ref_index") or 0) or 10**6
        )
        for start in range(0, len(references), REFERENCES_PER_PAGE):
            part = start // REFERENCES_PER_PAGE
            blocks = []
            for span in references[start : start + REFERENCES_PER_PAGE]:
                loc = span.locator or {}
                ref_index = int(loc.get("ref_index") or 0)
                text = _clean(span.quote)
                blocks.append(
                    PlanBlock(
                        type="quote",
                        content={
                            "index": ref_index,
                            "text": text,
                            "markdown": f"[{ref_index}] {text}" if ref_index else text,
                            "page": loc.get("page"),
                        },
                        layout={"span": 12},
                        source_span_id=span.id,
                        position=_pos(span),
                    )
                )
            title = "参考文献" if part == 0 else f"参考文献（{part + 1}）"
            plan.append(
                PlanPage(
                    title=title,
                    page_type="summary",
                    summary=None,
                    meta={
                        "generator": GENERATOR_VERSION,
                        "section_key": "references",
                        "part_index": part,
                        "source_pages": sorted(
                            {
                                int(block.content.get("page") or 0)
                                for block in blocks
                                if block.content.get("page")
                            }
                        ),
                        "block_kinds": ["quote"],
                    },
                    blocks=blocks,
                )
            )

    return plan


async def _resolve_source_version(
    db: AsyncSession,
    user: User,
    workspace_id: uuid.UUID,
    source_id: uuid.UUID | None,
    source_version_id: uuid.UUID | None,
) -> tuple[Source, SourceVersion]:
    version: SourceVersion | None = None
    if source_version_id is not None:
        version = await db.get(SourceVersion, source_version_id)
        if version is None:
            raise NotFound("资料版本不存在或无权访问", code="version_not_found")
        if version.workspace_id != workspace_id:
            raise NotFound("资料版本不存在或无权访问", code="version_not_found")
        source = await db.get(Source, version.source_id)
        source_id = version.source_id
    elif source_id is not None:
        source = await db.get(Source, source_id)
    else:
        raise AppError("需要提供 source_id 或 source_version_id", code="invalid_request", status_code=422)

    if source is None or source.deleted_at is not None or source.workspace_id != workspace_id:
        raise NotFound("资料不存在或无权访问", code="source_not_found")

    if version is None:
        if source.current_version_id is not None:
            version = await db.get(SourceVersion, source.current_version_id)
        if version is None:
            version = await db.scalar(
                select(SourceVersion)
                .where(SourceVersion.source_id == source.id)
                .order_by(SourceVersion.version_no.desc())
                .limit(1)
            )
    if version is None:
        raise Conflict("资料还没有可用的解析版本，请先完成解析", code="source_not_parsed")
    if version.parse_status not in {"ready", "partial"}:
        raise Conflict("资料版本尚未解析完成，暂时无法生成解读", code="source_not_parsed")
    return source, version


async def _load_spans(db: AsyncSession, version: SourceVersion) -> list[SourceSpan]:
    spans = (
        await db.scalars(select(SourceSpan).where(SourceSpan.source_version_id == version.id))
    ).all()
    if not spans:
        raise Conflict("该资料版本没有可用的解析结果", code="source_has_no_spans")
    return list(spans)


# --------------------------------------------------------------------------- generation write
async def _add_plan_page(
    db: AsyncSession, deck: Deck, user: User, plan_page: PlanPage, order_index: int
) -> Page:
    page = Page(
        deck_id=deck.id,
        workspace_id=deck.workspace_id,
        order_index=order_index,
        page_type=plan_page.page_type,
        title=plan_page.title,
        summary=plan_page.summary,
        status="ready",
        evidence_count=sum(1 for block in plan_page.blocks if block.source_span_id),
        version=1,
        meta={
            **plan_page.meta,
            "source_id": str(deck.source_id) if deck.source_id else None,
            "source_version_id": str(deck.source_version_id) if deck.source_version_id else None,
        },
    )
    db.add(page)
    await db.flush()
    for index, block in enumerate(plan_page.blocks):
        db.add(
            PageBlock(
                page_id=page.id,
                workspace_id=deck.workspace_id,
                type=block.type,
                order_index=index,
                content=block.content,
                layout=block.layout,
                source_span_id=block.source_span_id,
            )
        )
    await db.flush()
    await _create_revision(db, page, user.id)
    return page


async def create_deck(
    db: AsyncSession,
    user: User,
    workspace_id: uuid.UUID,
    *,
    title: str | None,
    template: str,
    source_id: uuid.UUID | None,
    source_version_id: uuid.UUID | None,
    auto_generate: bool,
) -> Deck:
    await require_workspace(db, user, workspace_id)
    deck = Deck(
        workspace_id=workspace_id,
        title=(title or "未命名解读")[:200],
        template=template,
        status="ready",
    )
    if source_id is not None or source_version_id is not None:
        source, version = await _resolve_source_version(
            db, user, workspace_id, source_id, source_version_id
        )
        deck.source_id = source.id
        deck.source_version_id = version.id
        deck.title = (title or f"{source.title} 解读")[:200]
        if auto_generate:
            spans = await _load_spans(db, version)
            plan = plan_deck_pages(source, version, spans)
            if not plan:
                raise Conflict("解析结果不足以生成解读页", code="deck_empty_plan")
            deck.status = "generating"
            db.add(deck)
            await db.flush()
            for index, plan_page in enumerate(plan):
                await _add_plan_page(db, deck, user, plan_page, index)
            deck.cover_page_id = (
                await db.scalar(
                    select(Page.id).where(Page.deck_id == deck.id).order_by(Page.order_index).limit(1)
                )
            )
            deck.status = "ready"
    db.add(deck)
    await db.flush()
    return deck


async def regenerate_deck(
    db: AsyncSession,
    user: User,
    deck: Deck,
    *,
    source_id: uuid.UUID | None,
    source_version_id: uuid.UUID | None,
    title: str | None,
    template: str | None,
) -> Deck:
    resolved_source_id = source_id or deck.source_id
    resolved_version_id = source_version_id or deck.source_version_id
    source, version = await _resolve_source_version(
        db, user, deck.workspace_id, resolved_source_id, resolved_version_id
    )
    spans = await _load_spans(db, version)
    plan = plan_deck_pages(source, version, spans)
    if not plan:
        raise Conflict("解析结果不足以生成解读页", code="deck_empty_plan")
    await db.execute(delete(Page).where(Page.deck_id == deck.id))
    deck.source_id = source.id
    deck.source_version_id = version.id
    if title:
        deck.title = title[:200]
    if template:
        deck.template = template
    deck.status = "ready"
    deck.version += 1
    for index, plan_page in enumerate(plan):
        await _add_plan_page(db, deck, user, plan_page, index)
    deck.cover_page_id = await db.scalar(
        select(Page.id).where(Page.deck_id == deck.id).order_by(Page.order_index).limit(1)
    )
    await db.flush()
    return deck


async def regenerate_page(db: AsyncSession, user: User, page: Page) -> Page:
    deck = await require_deck(db, user, page.deck_id)
    if deck.source_version_id is None or deck.source_id is None:
        raise Conflict("该页面不是从资料解析结果生成的，无法重新生成", code="page_not_generated")
    source = await db.get(Source, deck.source_id)
    version = await db.get(SourceVersion, deck.source_version_id)
    if source is None or version is None:
        raise NotFound("生成页面所依赖的资料版本不存在", code="source_version_not_found")
    spans = await _load_spans(db, version)
    plan = plan_deck_pages(source, version, spans)
    section_key = (page.meta or {}).get("section_key")
    part_index = int((page.meta or {}).get("part_index") or 0)
    target = next(
        (
            item
            for item in plan
            if item.meta.get("section_key") == section_key
            and int(item.meta.get("part_index") or 0) == part_index
        ),
        None,
    )
    if target is None:
        raise Conflict("未找到该页面在原始资料中的对应章节", code="page_section_not_found")
    await _replace_page_content(db, page, target)
    return page


async def _replace_page_content(db: AsyncSession, page: Page, plan_page: PlanPage) -> None:
    page.title = plan_page.title
    page.page_type = plan_page.page_type
    page.summary = plan_page.summary
    page.status = "ready"
    page.meta = {**(page.meta or {}), **plan_page.meta}
    await db.execute(delete(PageBlock).where(PageBlock.page_id == page.id))
    for index, block in enumerate(plan_page.blocks):
        db.add(
            PageBlock(
                page_id=page.id,
                workspace_id=page.workspace_id,
                type=block.type,
                order_index=index,
                content=block.content,
                layout=block.layout,
                source_span_id=block.source_span_id,
            )
        )
    page.evidence_count = sum(1 for block in plan_page.blocks if block.source_span_id)
    page.version += 1
    await db.flush()
    await _create_revision(db, page, None)


# --------------------------------------------------------------------------- revisions
async def _snapshot(db: AsyncSession, page: Page) -> dict[str, Any]:
    blocks = (
        await db.scalars(
            select(PageBlock)
            .where(PageBlock.page_id == page.id)
            .order_by(PageBlock.order_index, PageBlock.created_at)
        )
    ).all()
    return {
        "page": {
            "title": page.title,
            "summary": page.summary,
            "speaker_notes": page.speaker_notes,
            "page_type": page.page_type,
            "status": page.status,
            "order_index": page.order_index,
            "evidence_count": page.evidence_count,
            "meta": page.meta or {},
        },
        "blocks": [
            {
                "type": block.type,
                "order_index": block.order_index,
                "content": block.content or {},
                "layout": block.layout or {},
                "source_span_id": str(block.source_span_id) if block.source_span_id else None,
            }
            for block in blocks
        ],
    }


async def _create_revision(
    db: AsyncSession, page: Page, created_by: uuid.UUID | None
) -> PageRevision:
    latest = await db.scalar(
        select(func.max(PageRevision.revision_no)).where(PageRevision.page_id == page.id)
    )
    revision = PageRevision(
        page_id=page.id,
        workspace_id=page.workspace_id,
        revision_no=int(latest or 0) + 1,
        snapshot=await _snapshot(db, page),
        created_by=created_by,
    )
    db.add(revision)
    await db.flush()
    stale = (
        await db.scalars(
            select(PageRevision)
            .where(PageRevision.page_id == page.id)
            .order_by(PageRevision.revision_no.desc())
            .offset(MAX_REVISIONS)
        )
    ).all()
    if stale:
        await db.execute(
            delete(PageRevision).where(PageRevision.id.in_([item.id for item in stale]))
        )
    return revision


async def list_revisions(db: AsyncSession, page: Page) -> list[PageRevisionOut]:
    revisions = (
        await db.scalars(
            select(PageRevision)
            .where(PageRevision.page_id == page.id)
            .order_by(PageRevision.revision_no.desc())
        )
    ).all()
    return [
        PageRevisionOut(
            id=item.id,
            page_id=item.page_id,
            revision_no=item.revision_no,
            created_by=item.created_by,
            created_at=item.created_at,
            title=str((item.snapshot or {}).get("page", {}).get("title") or page.title),
            block_count=len((item.snapshot or {}).get("blocks") or []),
        )
        for item in revisions
    ]


async def revert_page(
    db: AsyncSession, user: User, page: Page, revision_no: int, expected_version: int | None
) -> Page:
    ensure_version(page, expected_version)
    revision = await db.scalar(
        select(PageRevision).where(
            PageRevision.page_id == page.id, PageRevision.revision_no == revision_no
        )
    )
    if revision is None:
        raise NotFound("版本不存在", code="revision_not_found")
    snapshot = revision.snapshot or {}
    page_data = snapshot.get("page") or {}
    for key in ("title", "summary", "speaker_notes", "page_type", "status", "order_index"):
        if key in page_data:
            setattr(page, key, page_data[key])
    if isinstance(page_data.get("meta"), dict):
        page.meta = page_data["meta"]
    await db.execute(delete(PageBlock).where(PageBlock.page_id == page.id))
    blocks = snapshot.get("blocks") or []
    span_ids = {
        uuid.UUID(str(item["source_span_id"]))
        for item in blocks
        if item.get("source_span_id")
    }
    existing: set[uuid.UUID] = set()
    if span_ids:
        existing = set(
            (
                await db.scalars(select(SourceSpan.id).where(SourceSpan.id.in_(span_ids)))
            ).all()
        )
    for index, item in enumerate(blocks):
        span_id = uuid.UUID(str(item["source_span_id"])) if item.get("source_span_id") else None
        db.add(
            PageBlock(
                page_id=page.id,
                workspace_id=page.workspace_id,
                type=str(item.get("type") or "text"),
                order_index=int(item.get("order_index") if item.get("order_index") is not None else index),
                content=item.get("content") or {},
                layout=item.get("layout") or {},
                source_span_id=span_id if span_id in existing else None,
            )
        )
    page.evidence_count = sum(1 for item in blocks if item.get("source_span_id"))
    page.version += 1
    await db.flush()
    await _create_revision(db, page, user.id)
    return page


# --------------------------------------------------------------------------- page editing
async def create_page(
    db: AsyncSession, user: User, deck: Deck, payload: PageCreateIn
) -> Page:
    count = await db.scalar(select(func.count()).select_from(Page).where(Page.deck_id == deck.id))
    order_index = payload.order_index if payload.order_index is not None else int(count or 0)
    if payload.order_index is not None:
        existing = (
            await db.scalars(
                select(Page)
                .where(Page.deck_id == deck.id, Page.order_index >= order_index)
                .order_by(Page.order_index.desc())
            )
        ).all()
        for page in existing:
            page.order_index += 1
    page = Page(
        deck_id=deck.id,
        workspace_id=deck.workspace_id,
        order_index=order_index,
        page_type=payload.page_type,
        title=payload.title,
        summary=payload.summary,
        speaker_notes=payload.speaker_notes,
        status="ready",
        evidence_count=0,
        version=1,
        meta={"source": "manual"},
    )
    db.add(page)
    await db.flush()
    await _create_revision(db, page, user.id)
    deck.version += 1
    return page


async def patch_page(
    db: AsyncSession, user: User, page: Page, payload: PagePatchIn
) -> Page:
    ensure_version(page, payload.version)
    fields = payload.model_fields_set
    if (
        "order_index" in fields
        and payload.order_index is not None
        and payload.order_index != page.order_index
    ):
        others = (
            await db.scalars(
                select(Page)
                .where(
                    Page.deck_id == page.deck_id,
                    Page.id != page.id,
                    Page.order_index >= payload.order_index,
                )
                .order_by(Page.order_index.desc())
            )
        ).all()
        for other in others:
            other.order_index += 1
        page.order_index = payload.order_index
    for key in ("title", "summary", "speaker_notes", "page_type"):
        if key in fields:
            setattr(page, key, getattr(payload, key))
    page.version += 1
    await db.flush()
    await _create_revision(db, page, user.id)
    return page


async def delete_page(db: AsyncSession, user: User, page: Page) -> None:
    deck = await db.get(Deck, page.deck_id)
    await db.delete(page)
    if deck is not None:
        deck.version += 1
    await db.flush()


async def reorder_pages(
    db: AsyncSession, deck: Deck, payload: PageReorderIn
) -> list[Page]:
    pages = (
        await db.scalars(
            select(Page).where(Page.deck_id == deck.id).order_by(Page.order_index, Page.created_at)
        )
    ).all()
    by_id = {page.id: page for page in pages}
    unknown = [page_id for page_id in payload.page_ids if page_id not in by_id]
    if unknown:
        raise AppError("页面不属于当前解读", code="invalid_page_reference", status_code=422)
    ordered: list[Page] = [by_id[page_id] for page_id in payload.page_ids]
    ordered.extend(page for page in pages if page.id not in set(payload.page_ids))
    for index, page in enumerate(ordered):
        page.order_index = index
    deck.version += 1
    await db.flush()
    return ordered


async def _validate_span_ids(
    db: AsyncSession, workspace_id: uuid.UUID, span_ids: set[uuid.UUID]
) -> None:
    if not span_ids:
        return
    found = set(
        (
            await db.scalars(
                select(SourceSpan.id).where(
                    SourceSpan.id.in_(span_ids), SourceSpan.workspace_id == workspace_id
                )
            )
        ).all()
    )
    if found != span_ids:
        raise AppError(
            "页面块引用的证据锚点不存在或不属于当前工作区",
            code="invalid_span_reference",
            status_code=422,
        )


async def replace_blocks(
    db: AsyncSession, user: User, page: Page, payload: BlocksReplaceIn
) -> Page:
    ensure_version(page, payload.version)
    span_ids = {block.source_span_id for block in payload.blocks if block.source_span_id}
    await _validate_span_ids(db, page.workspace_id, span_ids)
    await db.execute(delete(PageBlock).where(PageBlock.page_id == page.id))
    for index, block in enumerate(payload.blocks):
        db.add(
            PageBlock(
                page_id=page.id,
                workspace_id=page.workspace_id,
                type=block.type,
                order_index=block.order_index if block.order_index is not None else index,
                content=block.content,
                layout=block.layout,
                source_span_id=block.source_span_id,
            )
        )
    page.evidence_count = len(span_ids)
    page.version += 1
    await db.flush()
    await _create_revision(db, page, user.id)
    return page


async def patch_block(
    db: AsyncSession, user: User, block: PageBlock, page: Page, payload: BlockPatchIn
) -> Page:
    ensure_version(page, payload.version)
    if payload.source_span_id is not None:
        await _validate_span_ids(db, page.workspace_id, {payload.source_span_id})
    fields = payload.model_fields_set
    if "type" in fields and payload.type is not None:
        block.type = payload.type
    if "order_index" in fields and payload.order_index is not None:
        block.order_index = payload.order_index
    if "content" in fields and payload.content is not None:
        block.content = payload.content
    if "layout" in fields and payload.layout is not None:
        block.layout = payload.layout
    if "source_span_id" in fields:
        block.source_span_id = payload.source_span_id
    page.evidence_count = await db.scalar(
        select(func.count())
        .select_from(PageBlock)
        .where(PageBlock.page_id == page.id, PageBlock.source_span_id.is_not(None))
    )
    page.evidence_count = int(page.evidence_count or 0)
    page.version += 1
    await db.flush()
    await _create_revision(db, page, user.id)
    return page


async def delete_block(db: AsyncSession, user: User, block: PageBlock, page: Page) -> Page:
    await db.delete(block)
    await db.flush()
    page.evidence_count = int(
        await db.scalar(
            select(func.count())
            .select_from(PageBlock)
            .where(PageBlock.page_id == page.id, PageBlock.source_span_id.is_not(None))
        )
        or 0
    )
    page.version += 1
    await db.flush()
    await _create_revision(db, page, user.id)
    return page


# --------------------------------------------------------------------------- comments
async def list_comments(db: AsyncSession, page: Page) -> list[PageCommentOut]:
    rows = (
        await db.scalars(
            select(PageComment)
            .where(PageComment.page_id == page.id)
            .order_by(PageComment.created_at)
        )
    ).all()
    author_ids = {row.user_id for row in rows}
    names: dict[uuid.UUID, str] = {}
    if author_ids:
        user_rows = (
            await db.execute(select(User.id, User.display_name).where(User.id.in_(author_ids)))
        ).all()
        names = {row[0]: row[1] for row in user_rows}
    return [
        PageCommentOut(
            id=row.id,
            page_id=row.page_id,
            workspace_id=row.workspace_id,
            user_id=row.user_id,
            author_name=names.get(row.user_id, "工作区成员"),
            block_id=row.block_id,
            content=row.content,
            anchor=row.anchor or {},
            status=row.status,
            created_at=row.created_at,
            updated_at=row.updated_at,
        )
        for row in rows
    ]


async def create_comment(
    db: AsyncSession, user: User, page: Page, content: str, block_id: uuid.UUID | None, anchor: dict
) -> PageComment:
    if block_id is not None:
        block = await db.get(PageBlock, block_id)
        if block is None or block.page_id != page.id:
            raise AppError("批注关联的页面块不存在", code="invalid_block_reference", status_code=422)
    comment = PageComment(
        page_id=page.id,
        workspace_id=page.workspace_id,
        user_id=user.id,
        block_id=block_id,
        content=content.strip(),
        anchor=anchor,
    )
    db.add(comment)
    await db.flush()
    return comment


async def _require_comment(
    db: AsyncSession, page: Page, comment_id: uuid.UUID
) -> PageComment:
    comment = await db.get(PageComment, comment_id)
    if comment is None or comment.page_id != page.id:
        raise NotFound("批注不存在", code="comment_not_found")
    return comment


async def update_comment(
    db: AsyncSession, user: User, page: Page, comment_id: uuid.UUID, content: str | None, status: str | None
) -> PageComment:
    comment = await _require_comment(db, page, comment_id)
    if comment.user_id != user.id:
        raise NotFound("批注不存在", code="comment_not_found")
    if content is not None:
        comment.content = content.strip()
    if status is not None:
        comment.status = status
    await db.flush()
    return comment


async def delete_comment(
    db: AsyncSession, user: User, page: Page, comment_id: uuid.UUID
) -> None:
    comment = await _require_comment(db, page, comment_id)
    if comment.user_id != user.id:
        raise NotFound("批注不存在", code="comment_not_found")
    await db.delete(comment)
    await db.flush()


# --------------------------------------------------------------------------- reading progress
async def get_progress(
    db: AsyncSession, user: User, deck: Deck
) -> ReadingProgressOut | None:
    row = await db.get(DeckReadingProgress, (user.id, deck.id))
    if row is None:
        return None
    return ReadingProgressOut(
        deck_id=row.deck_id,
        page_id=row.page_id,
        page_index=row.page_index,
        total_pages=row.total_pages,
        percent=row.percent,
        updated_at=row.updated_at,
    )


async def save_progress(
    db: AsyncSession, user: User, deck: Deck, page: Page
) -> ReadingProgressOut:
    subject = await db.get(DeckReadingProgress, (user.id, deck.id))
    total = int(
        await db.scalar(select(func.count()).select_from(Page).where(Page.deck_id == deck.id)) or 0
    )
    index = int(
        await db.scalar(
            select(func.count())
            .select_from(Page)
            .where(Page.deck_id == deck.id, Page.order_index < page.order_index)
        )
        or 0
    )
    percent = round(((index + 1) / total) * 100) if total else 0
    if subject is None:
        subject = DeckReadingProgress(
            user_id=user.id,
            deck_id=deck.id,
            workspace_id=deck.workspace_id,
            page_id=page.id,
            page_index=index,
            total_pages=total,
            percent=percent,
        )
        db.add(subject)
    else:
        subject.page_id = page.id
        subject.page_index = index
        subject.total_pages = total
        subject.percent = percent
        subject.updated_at = _now()
    await db.flush()
    return ReadingProgressOut(
        deck_id=subject.deck_id,
        page_id=subject.page_id,
        page_index=subject.page_index,
        total_pages=subject.total_pages,
        percent=subject.percent,
        updated_at=subject.updated_at,
    )
