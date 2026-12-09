"""Smart notebook: collect real content, auto-layout cards, keep source anchors.

The notebook is a user-private aggregate inside a workspace. Every collected
block keeps ``ref_type`` / ``ref_id`` / ``source_span_id`` so the editor can show
a source chip and link back to the original deck page, mindmap node or source
PDF location.
"""

from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import Text, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import set_current_user
from app.core.errors import AppError, NotFound, VersionConflict
from app.deps import require_workspace
from app.models import (
    Deck,
    Mindmap,
    MindmapEdge,
    MindmapNode,
    NoteBlock,
    Notebook,
    NotebookPage,
    Page,
    PageBlock,
    Source,
    SourceSpan,
    User,
)
from app.schemas import (
    NoteBlockOut,
    NoteBlockPatchIn,
    NotebookCollectIn,
    NotebookCollectOut,
    NotebookCreateIn,
    NotebookDetailOut,
    NotebookExportOut,
    NotebookOut,
    NotebookPageCreateIn,
    NotebookPageOut,
    NotebookPagePatchIn,
    NotebookPatchIn,
    NotebookSearchHit,
    NotebookSearchOut,
    NoteSourceOut,
    NoteTocItem,
)

BLOCK_LABELS = {
    "note": "重点摘要",
    "equation": "公式",
    "qa": "问答",
    "conclusion": "结论",
    "chart": "图表",
    "simulation": "实验",
    "citation": "参考文献",
    "node": "导图节点",
    "image": "图像",
    "divider": "分隔",
}

TYPE_TO_BLOCK = {
    "text": "note",
    "heading": "note",
    "quote": "note",
    "callout": "note",
    "equation": "equation",
    "image": "chart",
    "chart": "chart",
    "table": "chart",
    "diagram": "chart",
    "video": "note",
}

RECIPE_BY_BLOCK = {
    "note": "summary_card",
    "equation": "equation_card",
    "qa": "qa_card",
    "conclusion": "conclusion_card",
    "chart": "chart_card",
    "image": "chart_card",
    "simulation": "simulation_card",
    "citation": "citation_card",
    "node": "node_card",
    "divider": "divider",
}

NODE_TYPE_LABELS = {
    "center": "中心",
    "topic": "主题",
    "subtopic": "子主题",
    "free": "自由",
    "summary": "总结",
    "concept": "概念",
    "proposition": "命题",
    "equation": "公式",
    "process": "流程",
    "chart": "图表",
    "source": "来源",
    "issue": "问题",
    "finding": "发现",
    "simulation": "仿真",
}


def _now() -> datetime:
    return datetime.now(UTC)


def _clean_text(value: str | None) -> str:
    if not value:
        return ""
    return re.sub(r"\s+", " ", value).strip()


def _clean_tags(tags: list[str] | None) -> list[str]:
    if not tags:
        return []
    result: list[str] = []
    for item in tags:
        value = str(item).strip()[:40]
        if value and value not in result:
            result.append(value)
    return result[:20]


def _first_line(text: str, limit: int = 90) -> str:
    cleaned = _clean_text(text)
    if not cleaned:
        return "未命名条目"
    return cleaned[:limit]


def _workspace_href(workspace_id: uuid.UUID, suffix: str) -> str:
    return f"/w/{workspace_id}/{suffix.lstrip('/')}"


async def require_notebook(
    db: AsyncSession,
    user: User,
    notebook_id: uuid.UUID,
    *,
    lock: bool = False,
) -> Notebook:
    stmt = select(Notebook).where(
        Notebook.id == notebook_id,
        Notebook.user_id == user.id,
        Notebook.deleted_at.is_(None),
    )
    if lock:
        stmt = stmt.with_for_update()
    notebook = await db.scalar(stmt)
    if notebook is None:
        raise NotFound("笔记本不存在或无权访问", code="notebook_not_found")
    await require_workspace(db, user, notebook.workspace_id)
    return notebook


async def _require_page(
    db: AsyncSession,
    user: User,
    page_id: uuid.UUID,
    *,
    notebook_id: uuid.UUID | None = None,
) -> tuple[NotebookPage, Notebook]:
    page = await db.get(NotebookPage, page_id)
    if page is None:
        raise NotFound("笔记本页面不存在", code="notebook_page_not_found")
    notebook = await require_notebook(db, user, page.notebook_id)
    if notebook_id is not None and notebook.id != notebook_id:
        raise AppError("页面不属于该笔记本", code="invalid_page_reference", status_code=422)
    return page, notebook


async def _require_block(
    db: AsyncSession, user: User, block_id: uuid.UUID, *, lock: bool = False
) -> tuple[NoteBlock, NotebookPage, Notebook]:
    stmt = select(NoteBlock).where(NoteBlock.id == block_id)
    if lock:
        stmt = stmt.with_for_update()
    block = await db.scalar(stmt)
    if block is None:
        raise NotFound("笔记条目不存在", code="note_block_not_found")
    page, notebook = await _require_page(db, user, block.notebook_page_id)
    return block, page, notebook


def ensure_version(notebook: Notebook, expected: int | None) -> None:
    if expected is not None and expected != notebook.version:
        raise VersionConflict(
            "笔记本已在其他操作中更新，请刷新后重试",
            details={"current_version": notebook.version, "expected_version": expected},
        )


# --------------------------------------------------------------------------- output


async def _source_for_block(
    db: AsyncSession, block: NoteBlock, notebook: Notebook
) -> NoteSourceOut | None:
    ref_type = block.ref_type
    workspace_id = notebook.workspace_id
    if ref_type == "page_block" and block.ref_id:
        page_block = await db.get(PageBlock, block.ref_id)
        if page_block is not None:
            page = await db.get(Page, page_block.page_id)
            if page is not None:
                href = _workspace_href(
                    workspace_id, f"explain?deck={page.deck_id}&page={page.id}"
                )
                return NoteSourceOut(
                    kind="解读页",
                    label=f"解读页「{page.title}」内容块",
                    ref_type=ref_type,
                    ref_id=block.ref_id,
                    source_span_id=block.source_span_id,
                    href=href,
                    workspace_href=href,
                )
    if ref_type == "page" and block.ref_id:
        page = await db.get(Page, block.ref_id)
        if page is not None:
            href = _workspace_href(
                workspace_id, f"explain?deck={page.deck_id}&page={page.id}"
            )
            return NoteSourceOut(
                kind="解读页",
                label=f"解读页「{page.title}」",
                ref_type=ref_type,
                ref_id=block.ref_id,
                source_span_id=block.source_span_id,
                href=href,
                workspace_href=href,
            )
    if ref_type == "mindmap_node" and block.ref_id:
        node = await db.get(MindmapNode, block.ref_id)
        if node is not None:
            mindmap = await db.get(Mindmap, node.map_id)
            map_title = mindmap.title if mindmap else "导图"
            href = _workspace_href(
                workspace_id, f"map?map={node.map_id}&node={node.id}"
            )
            return NoteSourceOut(
                kind="导图节点",
                label=f"导图「{map_title}」节点「{node.title}」",
                ref_type=ref_type,
                ref_id=block.ref_id,
                source_span_id=node.source_span_id or block.source_span_id,
                href=href,
                workspace_href=href,
            )
    if block.source_span_id:
        span = await db.get(SourceSpan, block.source_span_id)
        if span is not None:
            locator = span.locator or {}
            page_no = locator.get("page")
            source = await db.get(Source, span.source_id)
            source_title = source.title if source else "原始资料"
            workspace_href = _workspace_href(
                workspace_id, f"sources?source={span.source_id}"
            )
            href = f"/api/v1/sources/{span.source_id}/download"
            if page_no:
                href = f"{href}#page={page_no}"
            return NoteSourceOut(
                kind="原文",
                label=f"{source_title}{f' · p.{page_no}' if page_no else ''}",
                ref_type=block.ref_type,
                ref_id=block.ref_id,
                source_span_id=span.id,
                href=href,
                workspace_href=workspace_href,
            )
    if ref_type == "qa_message" and block.ref_id:
        href = _workspace_href(workspace_id, f"ask?message={block.ref_id}")
        return NoteSourceOut(
            kind="问答",
            label="问答消息",
            ref_type=ref_type,
            ref_id=block.ref_id,
            href=href,
            workspace_href=href,
        )
    if ref_type == "citation" and block.ref_id:
        href = _workspace_href(workspace_id, f"research?citation={block.ref_id}")
        return NoteSourceOut(
            kind="研究证据",
            label="研究证据",
            ref_type=ref_type,
            ref_id=block.ref_id,
            href=href,
            workspace_href=href,
        )
    if ref_type in {"chart", "equation", "simulation"} and block.ref_id:
        href = _workspace_href(workspace_id, "notes")
        return NoteSourceOut(
            kind="来源",
            label=ref_type,
            ref_type=ref_type,
            ref_id=block.ref_id,
            href=href,
            workspace_href=href,
        )
    return None


async def block_out(db: AsyncSession, block: NoteBlock, notebook: Notebook) -> NoteBlockOut:
    content = block.content or {}
    title = str(content.get("title") or _first_line(str(content.get("markdown") or "")))
    source = await _source_for_block(db, block, notebook)
    return NoteBlockOut(
        id=block.id,
        notebook_page_id=block.notebook_page_id,
        workspace_id=block.workspace_id,
        block_type=block.block_type,
        recipe=block.recipe,
        order_index=block.order_index,
        title=title,
        content=content,
        tags=list(block.tags or []),
        ref_type=block.ref_type,
        ref_id=block.ref_id,
        source_span_id=block.source_span_id,
        source=source,
        created_at=block.created_at,
        updated_at=block.updated_at,
    )


def _toc(blocks: list[NoteBlock]) -> list[NoteTocItem]:
    groups: dict[str, list[uuid.UUID]] = {}
    first_order: dict[str, int] = {}
    for block in blocks:
        key = block.block_type
        groups.setdefault(key, []).append(block.id)
        first_order.setdefault(key, block.order_index)
    return [
        NoteTocItem(
            key=key,
            label=BLOCK_LABELS.get(key, key),
            block_ids=ids,
            order_index=first_order[key],
        )
        for key, ids in sorted(groups.items(), key=lambda item: first_order[item[0]])
    ]


async def notebook_out(db: AsyncSession, notebook: Notebook) -> NotebookOut:
    block_count = await db.scalar(
        select(func.count(NoteBlock.id))
        .join(NotebookPage, NotebookPage.id == NoteBlock.notebook_page_id)
        .where(NotebookPage.notebook_id == notebook.id)
    )
    tag_rows = (
        await db.execute(
            select(NoteBlock.tags)
            .join(NotebookPage, NotebookPage.id == NoteBlock.notebook_page_id)
            .where(NotebookPage.notebook_id == notebook.id)
        )
    ).scalars()
    tags: list[str] = []
    for row in tag_rows:
        for tag in row or []:
            if tag not in tags:
                tags.append(tag)
    return NotebookOut(
        id=notebook.id,
        workspace_id=notebook.workspace_id,
        user_id=notebook.user_id,
        title=notebook.title,
        description=notebook.description,
        version=notebook.version,
        entry_count=int(block_count or 0),
        tags=tags[:30],
        created_at=notebook.created_at,
        updated_at=notebook.updated_at,
    )


async def detail_out(db: AsyncSession, notebook: Notebook) -> NotebookDetailOut:
    base = await notebook_out(db, notebook)
    pages = (
        await db.scalars(
            select(NotebookPage)
            .where(NotebookPage.notebook_id == notebook.id)
            .order_by(NotebookPage.order_index, NotebookPage.created_at)
        )
    ).all()
    blocks = (
        await db.scalars(
            select(NoteBlock)
            .join(NotebookPage, NotebookPage.id == NoteBlock.notebook_page_id)
            .where(NotebookPage.notebook_id == notebook.id)
            .order_by(NotebookPage.order_index, NoteBlock.order_index, NoteBlock.created_at)
        )
    ).all()
    block_outputs = [await block_out(db, block, notebook) for block in blocks]
    return NotebookDetailOut(
        **base.model_dump(),
        pages=[NotebookPageOut.model_validate(page) for page in pages],
        blocks=block_outputs,
        toc=_toc(list(blocks)),
    )


# --------------------------------------------------------------------------- notebooks


async def list_notebooks(
    db: AsyncSession, user: User, workspace_id: uuid.UUID | None = None
) -> list[NotebookOut]:
    stmt = select(Notebook).where(
        Notebook.user_id == user.id, Notebook.deleted_at.is_(None)
    )
    if workspace_id is not None:
        await require_workspace(db, user, workspace_id)
        stmt = stmt.where(Notebook.workspace_id == workspace_id)
    rows = (await db.scalars(stmt.order_by(Notebook.updated_at.desc()))).all()
    outputs: list[NotebookOut] = []
    for notebook in rows:
        if workspace_id is None:
            # Cross-workspace list must still respect membership.
            try:
                await require_workspace(db, user, notebook.workspace_id)
            except NotFound:
                continue
        outputs.append(await notebook_out(db, notebook))
    return outputs


async def create_notebook(
    db: AsyncSession, user: User, workspace_id: uuid.UUID, payload: NotebookCreateIn
) -> Notebook:
    await require_workspace(db, user, workspace_id)
    notebook = Notebook(
        workspace_id=workspace_id,
        user_id=user.id,
        title=payload.title.strip(),
        description=payload.description,
        version=1,
    )
    db.add(notebook)
    await db.flush()
    page = NotebookPage(
        notebook_id=notebook.id,
        workspace_id=workspace_id,
        title=(payload.first_page_title or "第 1 页").strip(),
        order_index=0,
    )
    db.add(page)
    await db.commit()
    await set_current_user(db, user.id)
    await db.refresh(notebook)
    return notebook


async def patch_notebook(
    db: AsyncSession, user: User, notebook_id: uuid.UUID, payload: NotebookPatchIn
) -> Notebook:
    notebook = await require_notebook(db, user, notebook_id, lock=True)
    ensure_version(notebook, payload.version)
    if payload.title is not None:
        notebook.title = payload.title.strip()
    if payload.description is not None:
        notebook.description = payload.description
    notebook.version += 1
    await db.commit()
    await set_current_user(db, user.id)
    await db.refresh(notebook)
    return notebook


async def delete_notebook(db: AsyncSession, user: User, notebook_id: uuid.UUID) -> None:
    notebook = await require_notebook(db, user, notebook_id)
    notebook.deleted_at = _now()
    notebook.version += 1
    await db.commit()
    await set_current_user(db, user.id)


# --------------------------------------------------------------------------- pages


async def list_pages(
    db: AsyncSession, user: User, notebook_id: uuid.UUID
) -> list[NotebookPageOut]:
    notebook = await require_notebook(db, user, notebook_id)
    rows = (
        await db.scalars(
            select(NotebookPage)
            .where(NotebookPage.notebook_id == notebook.id)
            .order_by(NotebookPage.order_index, NotebookPage.created_at)
        )
    ).all()
    return [NotebookPageOut.model_validate(row) for row in rows]


async def create_page(
    db: AsyncSession, user: User, notebook_id: uuid.UUID, payload: NotebookPageCreateIn
) -> list[NotebookPageOut]:
    notebook = await require_notebook(db, user, notebook_id, lock=True)
    max_order = await db.scalar(
        select(func.max(NotebookPage.order_index)).where(
            NotebookPage.notebook_id == notebook.id
        )
    )
    page = NotebookPage(
        notebook_id=notebook.id,
        workspace_id=notebook.workspace_id,
        parent_id=payload.parent_id,
        title=payload.title.strip(),
        order_index=payload.order_index
        if payload.order_index is not None
        else int(max_order or -1) + 1,
    )
    db.add(page)
    notebook.version += 1
    await db.commit()
    await set_current_user(db, user.id)
    return await list_pages(db, user, notebook.id)


async def patch_page(
    db: AsyncSession,
    user: User,
    page_id: uuid.UUID,
    payload: NotebookPagePatchIn,
) -> list[NotebookPageOut]:
    page, notebook = await _require_page(db, user, page_id)
    if payload.title is not None:
        page.title = payload.title.strip()
    if payload.parent_id is not None:
        page.parent_id = payload.parent_id
    if payload.order_index is not None:
        page.order_index = payload.order_index
    notebook.version += 1
    await db.commit()
    await set_current_user(db, user.id)
    return await list_pages(db, user, notebook.id)


async def delete_page(db: AsyncSession, user: User, page_id: uuid.UUID) -> None:
    page, notebook = await _require_page(db, user, page_id)
    total = await db.scalar(
        select(func.count(NotebookPage.id)).where(
            NotebookPage.notebook_id == notebook.id
        )
    )
    if int(total or 0) <= 1:
        raise AppError("笔记本至少保留一个页面", code="last_page", status_code=422)
    blocks = (
        await db.scalars(select(NoteBlock).where(NoteBlock.notebook_page_id == page.id))
    ).all()
    for block in blocks:
        await db.delete(block)
    await db.delete(page)
    notebook.version += 1
    await db.commit()
    await set_current_user(db, user.id)


# --------------------------------------------------------------------------- collect


async def _build_item(
    db: AsyncSession,
    notebook: Notebook,
    item: Any,
) -> tuple[str, str, str, dict[str, Any], str | None, uuid.UUID | None, uuid.UUID | None, str | None]:
    """Return block_type, recipe, title, content, ref_type, ref_id, span_id, warning."""

    workspace_id = notebook.workspace_id
    item_type = item.type
    content = dict(item.content or {})
    warning: str | None = None

    if item_type == "page_block":
        if item.id is None:
            return "", "", "", {}, None, None, None, "page_block 缺少 id，已跳过"
        page_block = await db.get(PageBlock, item.id)
        if page_block is None or page_block.workspace_id != workspace_id:
            return "", "", "", {}, None, None, None, "解读页内容块不存在或不属于当前工作区"
        page = await db.get(Page, page_block.page_id)
        deck = await db.get(Deck, page.deck_id) if page else None
        raw = page_block.content or {}
        block_type = TYPE_TO_BLOCK.get(page_block.type, "note")
        text = str(
            raw.get("markdown")
            or raw.get("text")
            or raw.get("caption")
            or raw.get("label")
            or ""
        )
        title = str(raw.get("label") or raw.get("caption") or "")
        if not title:
            title = f"{page.title if page else '解读页'} · {BLOCK_LABELS.get(block_type, block_type)}"
        content.update(
            {
                "title": title,
                "markdown": text,
                "text": text,
                "latex": raw.get("latex") or (raw.get("text") if page_block.type == "equation" else None),
                "caption": raw.get("caption"),
                "label": raw.get("label"),
                "page_number": raw.get("page"),
                "page_id": str(page.id) if page else None,
                "page_title": page.title if page else None,
                "deck_id": str(deck.id) if deck else None,
                "deck_title": deck.title if deck else None,
                "block_id": str(page_block.id),
                "image_span_id": str(page_block.source_span_id)
                if page_block.source_span_id
                and page_block.type in {"image", "chart", "table", "diagram"}
                else None,
                "data_note": raw.get("data_note")
                or (raw.get("caption") if page_block.type in {"chart", "table"} else None),
            }
        )
        content["title"] = title or _first_line(text)
        return (
            block_type,
            RECIPE_BY_BLOCK.get(block_type, "summary_card"),
            str(content["title"]),
            content,
            "page_block",
            page_block.id,
            page_block.source_span_id or item.source_span_id,
            warning,
        )

    if item_type == "page":
        if item.id is None:
            return "", "", "", {}, None, None, None, "page 缺少 id，已跳过"
        page = await db.get(Page, item.id)
        if page is None or page.workspace_id != workspace_id:
            return "", "", "", {}, None, None, None, "解读页不存在或不属于当前工作区"
        deck = await db.get(Deck, page.deck_id)
        content.update(
            {
                "title": page.title,
                "markdown": page.summary or page.title,
                "page_id": str(page.id),
                "page_title": page.title,
                "deck_id": str(page.deck_id),
                "deck_title": deck.title if deck else None,
                "page_type": page.page_type,
            }
        )
        return (
            "note",
            "summary_card",
            page.title,
            content,
            "page",
            page.id,
            item.source_span_id,
            warning,
        )

    if item_type == "mindmap_node":
        if item.id is None:
            return "", "", "", {}, None, None, None, "mindmap_node 缺少 id，已跳过"
        node = await db.get(MindmapNode, item.id)
        if node is None or node.workspace_id != workspace_id:
            return "", "", "", {}, None, None, None, "导图节点不存在或不属于当前工作区"
        mindmap = await db.get(Mindmap, node.map_id)
        edges = (
            await db.scalars(
                select(MindmapEdge).where(
                    or_(
                        MindmapEdge.from_node_id == node.id,
                        MindmapEdge.to_node_id == node.id,
                    )
                )
            )
        ).all()
        node_ids = {edge.from_node_id for edge in edges} | {
            edge.to_node_id for edge in edges
        }
        related = (
            await db.scalars(select(MindmapNode).where(MindmapNode.id.in_(node_ids)))
        ).all()
        related_by_id = {item.id: item for item in related}
        relations = []
        for edge in edges:
            other_id = edge.to_node_id if edge.from_node_id == node.id else edge.from_node_id
            other = related_by_id.get(other_id)
            relations.append(
                {
                    "relation_type": edge.relation_type,
                    "label": edge.label,
                    "title": other.title if other else str(other_id),
                    "direction": "out" if edge.from_node_id == node.id else "in",
                }
            )
        content.update(
            {
                "title": node.title,
                "markdown": node.content or node.title,
                "node_type": node.node_type,
                "node_type_label": NODE_TYPE_LABELS.get(node.node_type, node.node_type),
                "relations": relations,
                "map_id": str(node.map_id),
                "map_title": mindmap.title if mindmap else None,
                "page_id": str(node.page_id) if node.page_id else None,
                "mastery": node.mastery,
            }
        )
        return (
            "node",
            "node_card",
            node.title,
            content,
            "mindmap_node",
            node.id,
            node.source_span_id or item.source_span_id,
            warning,
        )

    if item_type == "source_span":
        if item.id is None:
            return "", "", "", {}, None, None, None, "source_span 缺少 id，已跳过"
        span = await db.get(SourceSpan, item.id)
        if span is None or span.workspace_id != workspace_id:
            return "", "", "", {}, None, None, None, "来源锚点不存在或不属于当前工作区"
        source = await db.get(Source, span.source_id)
        block_type = "equation" if span.kind == "equation" else (
            "chart" if span.kind in {"figure", "table"} else "note"
        )
        title = f"{source.title if source else '原文'} · {span.kind}"
        content.update(
            {
                "title": title,
                "markdown": span.quote or "",
                "text": span.quote or "",
                "source_title": source.title if source else None,
                "source_id": str(span.source_id),
                "page_number": (span.locator or {}).get("page"),
            }
        )
        return (
            block_type,
            RECIPE_BY_BLOCK.get(block_type, "summary_card"),
            title,
            content,
            "source_span",
            span.id,
            span.id,
            warning,
        )

    if item_type == "note":
        text = str(content.get("markdown") or content.get("text") or "")
        title = str(content.get("title") or _first_line(text))
        content.update({"title": title, "markdown": text, "text": text})
        return (
            "note",
            "summary_card",
            title,
            content,
            "note",
            item.id,
            item.source_span_id,
            warning,
        )

    if item_type == "qa_message":
        question = str(content.get("question") or content.get("q") or "")
        answer = str(content.get("answer") or content.get("a") or "")
        title = str(content.get("title") or _first_line(question, 70))
        content.update(
            {"title": title, "question": question, "answer": answer, "markdown": answer}
        )
        return (
            "qa",
            "qa_card",
            title,
            content,
            "qa_message",
            item.id,
            item.source_span_id,
            None
            if (question or answer)
            else "问答条目没有提供 question/answer 内容",
        )

    if item_type == "citation":
        title = str(content.get("title") or "未命名参考文献")
        content.update({"title": title})
        return (
            "citation",
            "citation_card",
            title,
            content,
            "citation",
            item.id,
            item.source_span_id,
            None,
        )

    if item_type in {"chart", "equation", "simulation"}:
        block_type = item_type
        fallback = {
            "chart": "图表",
            "equation": "公式",
            "simulation": "实验",
        }[block_type]
        title = str(content.get("title") or fallback)
        content.update({"title": title})
        return (
            block_type,
            RECIPE_BY_BLOCK[block_type],
            title,
            content,
            block_type,
            item.id,
            item.source_span_id,
            None,
        )

    return "", "", "", {}, None, None, None, f"暂不支持的收集类型：{item_type}"


async def collect(
    db: AsyncSession, user: User, notebook_id: uuid.UUID, payload: NotebookCollectIn
) -> NotebookCollectOut:
    notebook = await require_notebook(db, user, notebook_id, lock=True)
    pages = (
        await db.scalars(
            select(NotebookPage)
            .where(NotebookPage.notebook_id == notebook.id)
            .order_by(NotebookPage.order_index, NotebookPage.created_at)
        )
    ).all()
    target = payload.target

    anchor: NoteBlock | None = None
    if target.anchor_block_id is not None:
        anchor, anchor_page, _ = await _require_block(
            db, user, target.anchor_block_id
        )
        if anchor_page.notebook_id != notebook.id:
            raise AppError("锚点条目不属于该笔记本", code="invalid_anchor", status_code=422)
        if target.page_id is None:
            target.page_id = anchor_page.id

    if target.position == "new_section":
        title = (target.new_page_title or "新章节").strip()[:200]
        max_page_order = await db.scalar(
            select(func.max(NotebookPage.order_index)).where(
                NotebookPage.notebook_id == notebook.id
            )
        )
        page = NotebookPage(
            notebook_id=notebook.id,
            workspace_id=notebook.workspace_id,
            title=title or "新章节",
            order_index=int(max_page_order or -1) + 1,
        )
        db.add(page)
        await db.flush()
        pages = [*pages, page]
    elif target.page_id is not None:
        page = next((item for item in pages if item.id == target.page_id), None)
        if page is None:
            raise AppError("投放页面不存在", code="invalid_page_reference", status_code=422)
    else:
        page = pages[0] if pages else None
        if page is None:
            page = NotebookPage(
                notebook_id=notebook.id,
                workspace_id=notebook.workspace_id,
                title="第 1 页",
                order_index=0,
            )
            db.add(page)
            await db.flush()
            pages = [page]

    max_order = await db.scalar(
        select(func.max(NoteBlock.order_index)).where(
            NoteBlock.notebook_page_id == page.id
        )
    )
    next_order = int(max_order or -1) + 1
    created: list[NoteBlock] = []
    warnings: list[str] = []

    replace_done = False
    for index, item in enumerate(payload.items):
        (
            block_type,
            recipe,
            title,
            content,
            ref_type,
            ref_id,
            span_id,
            warning,
        ) = await _build_item(db, notebook, item)
        if warning:
            warnings.append(warning)
        if not block_type:
            continue

        if (
            target.position == "replace_block"
            and anchor is not None
            and not replace_done
        ):
            anchor.block_type = block_type
            anchor.recipe = recipe
            anchor.content = content
            anchor.ref_type = ref_type
            anchor.ref_id = ref_id
            anchor.source_span_id = span_id
            anchor.tags = _clean_tags(item.tags) or list(anchor.tags or [])
            created.append(anchor)
            replace_done = True
            continue

        if target.position == "after_block" and anchor is not None and index == 0:
            await db.execute(
                NoteBlock.__table__.update()
                .where(
                    NoteBlock.notebook_page_id == page.id,
                    NoteBlock.order_index >= anchor.order_index + 1,
                )
                .values(order_index=NoteBlock.order_index + 1)
            )
            next_order = anchor.order_index + 1
        elif target.position == "after_block" and anchor is not None:
            next_order += 1

        block = NoteBlock(
            notebook_page_id=page.id,
            workspace_id=notebook.workspace_id,
            block_type=block_type,
            order_index=next_order,
            content=content,
            recipe=recipe,
            ref_type=ref_type,
            ref_id=ref_id,
            source_span_id=span_id,
            tags=_clean_tags(item.tags),
        )
        db.add(block)
        created.append(block)
        next_order += 1

    if target.position == "new_section" and created:
        # A section page that only receives one block still keeps a readable title.
        page.title = (page.title or "").strip() or str(created[0].content.get("title") or "新章节")

    notebook.version += 1
    await db.commit()
    await set_current_user(db, user.id)
    for block in created:
        await db.refresh(block)
    outputs = [await block_out(db, block, notebook) for block in created]
    return NotebookCollectOut(
        created_blocks=outputs,
        warnings=warnings,
        page_id=page.id,
        notebook_version=notebook.version,
    )


# --------------------------------------------------------------------------- blocks


async def create_block(
    db: AsyncSession,
    user: User,
    page_id: uuid.UUID,
    payload: Any,
) -> NoteBlockOut:
    page, notebook = await _require_page(db, user, page_id)
    max_order = await db.scalar(
        select(func.max(NoteBlock.order_index)).where(
            NoteBlock.notebook_page_id == page.id
        )
    )
    block_type = payload.block_type
    content = dict(payload.content or {})
    title = (payload.title or "").strip()
    if title:
        content["title"] = title
    elif not content.get("title"):
        content["title"] = _first_line(
            str(content.get("markdown") or content.get("text") or "")
        )
    block = NoteBlock(
        notebook_page_id=page.id,
        workspace_id=notebook.workspace_id,
        block_type=block_type,
        order_index=payload.order_index
        if payload.order_index is not None
        else int(max_order or -1) + 1,
        content=content,
        recipe=payload.recipe or RECIPE_BY_BLOCK.get(block_type),
        ref_type=None,
        ref_id=None,
        source_span_id=payload.source_span_id,
        tags=_clean_tags(payload.tags),
    )
    db.add(block)
    await db.flush()
    if payload.order_index is not None:
        await db.execute(
            NoteBlock.__table__.update()
            .where(
                NoteBlock.notebook_page_id == page.id,
                NoteBlock.id != block.id,
                NoteBlock.order_index >= block.order_index,
            )
            .values(order_index=NoteBlock.order_index + 1)
        )
    notebook.version += 1
    await db.commit()
    await set_current_user(db, user.id)
    await db.refresh(block)
    return await block_out(db, block, notebook)


async def patch_block(
    db: AsyncSession,
    user: User,
    block_id: uuid.UUID,
    payload: NoteBlockPatchIn,
) -> NoteBlockOut:
    block, _, notebook = await _require_block(db, user, block_id, lock=True)
    if payload.block_type is not None:
        block.block_type = payload.block_type
        if payload.recipe is None and block.recipe is None:
            block.recipe = RECIPE_BY_BLOCK.get(payload.block_type)
    if payload.recipe is not None:
        block.recipe = payload.recipe
    if payload.content is not None:
        content = dict(payload.content or {})
        if "title" not in content:
            content["title"] = (block.content or {}).get("title")
        block.content = content
    if payload.title is not None:
        content = dict(block.content or {})
        content["title"] = payload.title.strip()
        block.content = content
    if payload.tags is not None:
        block.tags = _clean_tags(payload.tags)
    if payload.source_span_id is not None:
        block.source_span_id = payload.source_span_id
    if payload.notebook_page_id is not None and payload.notebook_page_id != block.notebook_page_id:
        target_page, _ = await _require_page(
            db, user, payload.notebook_page_id, notebook_id=notebook.id
        )
        max_order = await db.scalar(
            select(func.max(NoteBlock.order_index)).where(
                NoteBlock.notebook_page_id == target_page.id
            )
        )
        block.notebook_page_id = target_page.id
        block.order_index = int(max_order or -1) + 1
    elif payload.order_index is not None:
        block.order_index = payload.order_index
    notebook.version += 1
    await db.commit()
    await set_current_user(db, user.id)
    await db.refresh(block)
    return await block_out(db, block, notebook)


async def delete_block(db: AsyncSession, user: User, block_id: uuid.UUID) -> None:
    block, _, notebook = await _require_block(db, user, block_id)
    await db.delete(block)
    notebook.version += 1
    await db.commit()
    await set_current_user(db, user.id)


async def reorder_blocks(
    db: AsyncSession, user: User, page_id: uuid.UUID, block_ids: list[uuid.UUID]
) -> list[NoteBlockOut]:
    page, notebook = await _require_page(db, user, page_id)
    rows = (
        await db.scalars(
            select(NoteBlock).where(NoteBlock.notebook_page_id == page.id)
        )
    ).all()
    by_id = {block.id: block for block in rows}
    if set(by_id) != set(block_ids):
        missing = set(by_id) - set(block_ids)
        extra = set(block_ids) - set(by_id)
        raise AppError(
            "排序列表必须包含该页全部条目",
            code="invalid_reorder",
            status_code=422,
            details={"missing": [str(item) for item in missing], "extra": [str(item) for item in extra]},
        )
    for index, block_id in enumerate(block_ids):
        by_id[block_id].order_index = index
    notebook.version += 1
    await db.commit()
    await set_current_user(db, user.id)
    ordered = [by_id[block_id] for block_id in block_ids]
    for block in ordered:
        await db.refresh(block)
    return [await block_out(db, block, notebook) for block in ordered]


# --------------------------------------------------------------------------- search / export


async def search(
    db: AsyncSession, user: User, notebook_id: uuid.UUID, query: str, limit: int = 50
) -> NotebookSearchOut:
    notebook = await require_notebook(db, user, notebook_id)
    text = query.strip()
    if not text:
        return NotebookSearchOut(query=query, items=[], total=0)
    pattern = f"%{text}%"
    stmt = (
        select(NoteBlock, NotebookPage)
        .join(NotebookPage, NotebookPage.id == NoteBlock.notebook_page_id)
        .where(
            NotebookPage.notebook_id == notebook.id,
            or_(
                cast(NoteBlock.content, Text).ilike(pattern),
                func.array_to_string(NoteBlock.tags, " ").ilike(pattern),
                NotebookPage.title.ilike(pattern),
            ),
        )
        .order_by(NotebookPage.order_index, NoteBlock.order_index)
        .limit(limit)
    )
    rows = (await db.execute(stmt)).all()
    items: list[NotebookSearchHit] = []
    lowered = text.lower()
    for block, page in rows:
        content = block.content or {}
        title = str(content.get("title") or "")
        haystack = " ".join(
            str(content.get(key) or "")
            for key in ("title", "markdown", "text", "question", "answer", "caption", "excerpt")
        )
        index = haystack.lower().find(lowered)
        if index >= 0:
            start = max(0, index - 50)
            snippet = haystack[start : start + 180]
            if start > 0:
                snippet = f"…{snippet}"
            if start + 180 < len(haystack):
                snippet = f"{snippet}…"
        else:
            snippet = haystack[:180]
        if not title:
            title = page.title
        items.append(
            NotebookSearchHit(
                block_id=block.id,
                page_id=page.id,
                page_title=page.title,
                block_type=block.block_type,
                title=title,
                snippet=snippet,
                tags=list(block.tags or []),
            )
        )
    return NotebookSearchOut(query=query, items=items, total=len(items))


def _markdown_source(block: NoteBlockOut) -> str:
    source = block.source
    if source is None:
        return ""
    label = source.label.replace("[", "\\[").replace("]", "\\]")
    href = source.workspace_href or source.href or ""
    if href:
        return f"\n\n> 来源：[{label}]({href})"
    return f"\n\n> 来源：{label}"


def _markdown_block(block: NoteBlockOut) -> str:
    content = block.content or {}
    title = block.title
    lines: list[str] = []
    if block.block_type == "divider":
        return "---"
    lines.append(f"### {title}")
    if block.tags:
        lines.append("")
        lines.append(" ".join(f"`#{tag}`" for tag in block.tags))
    if block.block_type == "equation":
        latex = content.get("latex") or content.get("text") or content.get("markdown")
        lines.append("")
        lines.append("```latex")
        lines.append(str(latex or ""))
        lines.append("```")
        variables = content.get("variables")
        if variables:
            lines.append("")
            lines.append(f"变量说明：{variables}")
    elif block.block_type == "qa":
        lines.append("")
        lines.append(f"**Q：** {content.get('question') or ''}")
        lines.append("")
        lines.append(f"**A：** {content.get('answer') or content.get('markdown') or ''}")
    elif block.block_type == "citation":
        authors = content.get("authors") or content.get("author") or ""
        venue = content.get("source") or content.get("venue") or ""
        url = content.get("url") or content.get("link") or ""
        lines.append("")
        lines.append(f"- **{content.get('title') or title}** — {authors} {venue}".strip())
        if content.get("excerpt"):
            lines.append(f"  > {content.get('excerpt')}")
        if url:
            lines.append(f"  - 链接：{url}")
    elif block.block_type == "chart":
        caption = content.get("caption") or content.get("label") or title
        lines.append("")
        if block.source_span_id:
            lines.append(
                f"![{caption}](/api/v1/source-spans/{block.source_span_id}/image?dpi=150&crop=true)"
            )
        else:
            lines.append(f"*{caption}*")
        if content.get("data_note"):
            lines.append("")
            lines.append(f"数据说明：{content.get('data_note')}")
    elif block.block_type == "node":
        lines.append("")
        lines.append(f"节点类型：{content.get('node_type_label') or content.get('node_type') or '—'}")
        if content.get("markdown"):
            lines.append("")
            lines.append(str(content.get("markdown")))
        relations = content.get("relations") or []
        if relations:
            lines.append("")
            lines.append("关系：")
            for relation in relations:
                lines.append(
                    f"- {relation.get('relation_type')} → {relation.get('title')}"
                )
    elif block.block_type == "simulation":
        lines.append("")
        if content.get("config"):
            lines.append(f"配置：{content.get('config')}")
        if content.get("metrics"):
            lines.append(f"关键指标：{content.get('metrics')}")
        if content.get("log_tail"):
            lines.append("```")
            lines.append(str(content.get("log_tail")))
            lines.append("```")
    else:
        text = content.get("markdown") or content.get("text") or ""
        if text:
            lines.append("")
            lines.append(str(text))
    if content.get("annotation"):
        lines.append("")
        lines.append(f"> 批注：{content.get('annotation')}")
    return "\n".join(lines) + _markdown_source(block)


async def export_markdown(
    db: AsyncSession, user: User, notebook_id: uuid.UUID
) -> NotebookExportOut:
    notebook = await require_notebook(db, user, notebook_id)
    detail = await detail_out(db, notebook)
    lines: list[str] = [f"# {notebook.title}", ""]
    lines.append(f"> 工作区链接：/w/{notebook.workspace_id}/notes?notebook={notebook.id}")
    if notebook.description:
        lines.append("")
        lines.append(notebook.description)
    lines.append("")
    lines.append("## 目录")
    for toc in detail.toc:
        lines.append(f"- {toc.label}（{len(toc.block_ids)} 条）")
    lines.append("")
    blocks_by_page: dict[uuid.UUID, list[NoteBlockOut]] = {}
    for block in detail.blocks:
        blocks_by_page.setdefault(block.notebook_page_id, []).append(block)
    for page in detail.pages:
        lines.append(f"## {page.title}")
        lines.append("")
        for block in blocks_by_page.get(page.id, []):
            lines.append(_markdown_block(block))
            lines.append("")
    content = "\n".join(lines).rstrip() + "\n"
    safe_title = re.sub(r"[\\/:*?\"<>|]+", "-", notebook.title).strip() or "notebook"
    return NotebookExportOut(
        filename=f"{safe_title}.md",
        content=content,
        block_count=len(detail.blocks),
    )
