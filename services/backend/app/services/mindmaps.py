from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.errors import AppError, Conflict, NotFound, VersionConflict
from app.deps import require_workspace
from app.models import (
    Deck,
    Mindmap,
    MindmapEdge,
    MindmapNode,
    MindmapRevision,
    Page,
    Source,
    SourceSpan,
    User,
)
from app.schemas import (
    MindmapBatchIn,
    MindmapCreateIn,
    MindmapEdgeCreateIn,
    MindmapEdgePatchIn,
    MindmapGraphOut,
    MindmapNodeCreateIn,
    MindmapNodeMoveIn,
    MindmapNodePatchIn,
    MindmapPatchIn,
    MindmapRevisionListOut,
    MindmapRevisionOut,
)

_UNSET = object()


def ensure_version(mindmap: Mindmap, expected: int | None) -> None:
    if expected is not None and expected != mindmap.version:
        raise VersionConflict(
            "导图已在其他操作中更新，请刷新后重试",
            details={"current_version": mindmap.version, "expected_version": expected},
        )


async def require_map(
    db: AsyncSession,
    user: User,
    map_id: uuid.UUID,
    *,
    lock: bool = False,
) -> Mindmap:
    stmt = select(Mindmap).where(Mindmap.id == map_id, Mindmap.deleted_at.is_(None))
    if lock:
        stmt = stmt.with_for_update()
    mindmap = await db.scalar(stmt)
    if mindmap is None:
        raise NotFound("导图不存在或无权访问", code="mindmap_not_found")
    await require_workspace(db, user, mindmap.workspace_id)
    return mindmap


async def _require_node(
    db: AsyncSession, user: User, node_id: uuid.UUID, *, lock: bool = True
) -> tuple[MindmapNode, Mindmap]:
    node = await db.get(MindmapNode, node_id)
    if node is None:
        raise NotFound("节点不存在或无权访问", code="node_not_found")
    mindmap = await require_map(db, user, node.map_id, lock=lock)
    return node, mindmap


async def _require_edge(
    db: AsyncSession, user: User, edge_id: uuid.UUID, *, lock: bool = True
) -> tuple[MindmapEdge, Mindmap]:
    edge = await db.get(MindmapEdge, edge_id)
    if edge is None:
        raise NotFound("关系线不存在或无权访问", code="edge_not_found")
    mindmap = await require_map(db, user, edge.map_id, lock=lock)
    return edge, mindmap


async def _validate_refs(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    page_id: uuid.UUID | None,
    source_span_id: uuid.UUID | None,
) -> None:
    if page_id is not None:
        page = await db.get(Page, page_id)
        if page is None or page.workspace_id != workspace_id:
            raise AppError(
                "关联的解读页不存在或不属于当前工作区",
                code="invalid_page_reference",
                status_code=422,
            )
    if source_span_id is not None:
        span = await db.get(SourceSpan, source_span_id)
        if span is None or span.workspace_id != workspace_id:
            raise AppError(
                "关联的证据锚点不存在或不属于当前工作区",
                code="invalid_span_reference",
                status_code=422,
            )


def _clean_tags(tags: list[str] | None) -> list[str]:
    if not tags:
        return []
    result: list[str] = []
    for item in tags:
        value = item.strip()[:40]
        if value and value not in result:
            result.append(value)
    return result[:20]


def _apply_style(
    current: dict[str, Any],
    *,
    style: dict[str, Any] | None,
    color: str | None | object = _UNSET,
    tags: list[str] | None | object = _UNSET,
    link: str | None | object = _UNSET,
) -> dict[str, Any]:
    merged = dict(current or {})
    if style:
        for key, value in style.items():
            if value is None:
                merged.pop(key, None)
            else:
                merged[key] = value
    if color is not _UNSET:
        if color:
            merged["color"] = color
        else:
            merged.pop("color", None)
    if tags is not _UNSET:
        cleaned = _clean_tags(tags if isinstance(tags, list) else None)
        if cleaned:
            merged["tags"] = cleaned
        else:
            merged.pop("tags", None)
    if link is not _UNSET:
        if link:
            merged["link"] = link.strip()[:2000]
        else:
            merged.pop("link", None)
    return merged


async def _next_order(db: AsyncSession, map_id: uuid.UUID, parent_id: uuid.UUID | None) -> int:
    stmt = select(func.coalesce(func.max(MindmapNode.order_index), -1)).where(
        MindmapNode.map_id == map_id
    )
    if parent_id is None:
        stmt = stmt.where(MindmapNode.parent_id.is_(None))
    else:
        stmt = stmt.where(MindmapNode.parent_id == parent_id)
    current = await db.scalar(stmt)
    return int(current if current is not None else -1) + 1


def _serialize_node(
    node: MindmapNode,
    pages: dict[uuid.UUID, dict[str, Any]],
    spans: dict[uuid.UUID, dict[str, Any]],
) -> dict[str, Any]:
    style = node.style or {}
    tags = style.get("tags")
    return {
        "id": node.id,
        "map_id": node.map_id,
        "workspace_id": node.workspace_id,
        "parent_id": node.parent_id,
        "node_type": node.node_type,
        "title": node.title,
        "content": node.content,
        "page_id": node.page_id,
        "source_span_id": node.source_span_id,
        "x": node.x,
        "y": node.y,
        "style": style,
        "collapsed": node.collapsed,
        "order_index": node.order_index,
        "mastery": node.mastery,
        "tags": tags if isinstance(tags, list) else [],
        "link": style.get("link"),
        "color": style.get("color"),
        "page": pages.get(node.page_id) if node.page_id else None,
        "source_span": spans.get(node.source_span_id) if node.source_span_id else None,
        "created_at": node.created_at,
        "updated_at": node.updated_at,
    }


def _serialize_map(mindmap: Mindmap, node_count: int, edge_count: int) -> dict[str, Any]:
    return {
        "id": mindmap.id,
        "workspace_id": mindmap.workspace_id,
        "source_id": mindmap.source_id,
        "deck_id": mindmap.deck_id,
        "title": mindmap.title,
        "layout": mindmap.layout,
        "version": mindmap.version,
        "node_count": node_count,
        "edge_count": edge_count,
        "created_at": mindmap.created_at,
        "updated_at": mindmap.updated_at,
    }


async def build_graph(db: AsyncSession, mindmap: Mindmap) -> MindmapGraphOut:
    nodes = list(
        (
            await db.scalars(
                select(MindmapNode)
                .where(MindmapNode.map_id == mindmap.id)
                .order_by(MindmapNode.order_index.asc(), MindmapNode.created_at.asc())
            )
        ).all()
    )
    edges = list(
        (
            await db.scalars(
                select(MindmapEdge)
                .where(MindmapEdge.map_id == mindmap.id)
                .order_by(MindmapEdge.created_at.asc())
            )
        ).all()
    )

    page_ids = {node.page_id for node in nodes if node.page_id}
    span_ids = {node.source_span_id for node in nodes if node.source_span_id}
    pages: dict[uuid.UUID, dict[str, Any]] = {}
    spans: dict[uuid.UUID, dict[str, Any]] = {}
    if page_ids:
        rows = (
            await db.scalars(
                select(Page).where(Page.id.in_(page_ids), Page.workspace_id == mindmap.workspace_id)
            )
        ).all()
        pages = {
            row.id: {
                "id": row.id,
                "title": row.title,
                "order_index": row.order_index,
                "deck_id": row.deck_id,
            }
            for row in rows
        }
    if span_ids:
        rows = (
            await db.scalars(
                select(SourceSpan).where(
                    SourceSpan.id.in_(span_ids),
                    SourceSpan.workspace_id == mindmap.workspace_id,
                )
            )
        ).all()
        spans = {
            row.id: {
                "id": row.id,
                "source_id": row.source_id,
                "kind": row.kind,
                "quote": row.quote,
                "locator": row.locator,
            }
            for row in rows
        }

    latest = await db.scalar(
        select(func.coalesce(func.max(MindmapRevision.revision_no), 0)).where(
            MindmapRevision.map_id == mindmap.id
        )
    )
    return MindmapGraphOut(
        map=_serialize_map(mindmap, len(nodes), len(edges)),
        nodes=[_serialize_node(node, pages, spans) for node in nodes],
        edges=[
            {
                "id": edge.id,
                "map_id": edge.map_id,
                "workspace_id": edge.workspace_id,
                "from_node_id": edge.from_node_id,
                "to_node_id": edge.to_node_id,
                "relation_type": edge.relation_type,
                "label": edge.label,
                "style": edge.style or {},
                "created_at": edge.created_at,
            }
            for edge in edges
        ],
        version=mindmap.version,
        latest_revision_no=int(latest or 0),
        can_generate=settings.llm_configured,
        capabilities={
            "generate": "ready" if settings.llm_configured else "not_configured",
            "export": "not_implemented",
            "proposals": "not_implemented",
        },
    )


async def list_maps(db: AsyncSession, workspace_id: uuid.UUID) -> list[dict[str, Any]]:
    node_count = (
        select(func.count(MindmapNode.id))
        .where(MindmapNode.map_id == Mindmap.id)
        .correlate(Mindmap)
        .scalar_subquery()
    )
    edge_count = (
        select(func.count(MindmapEdge.id))
        .where(MindmapEdge.map_id == Mindmap.id)
        .correlate(Mindmap)
        .scalar_subquery()
    )
    rows = (
        await db.execute(
            select(Mindmap, node_count.label("node_count"), edge_count.label("edge_count"))
            .where(
                Mindmap.workspace_id == workspace_id,
                Mindmap.deleted_at.is_(None),
            )
            .order_by(Mindmap.updated_at.desc(), Mindmap.created_at.desc())
        )
    ).all()
    return [
        _serialize_map(mindmap, int(nodes or 0), int(edges or 0)) for mindmap, nodes, edges in rows
    ]


async def create_map(
    db: AsyncSession, user: User, workspace_id: uuid.UUID, payload: MindmapCreateIn
) -> MindmapGraphOut:
    await require_workspace(db, user, workspace_id)
    if payload.source_id is not None:
        source = await db.get(Source, payload.source_id)
        if source is None or source.workspace_id != workspace_id:
            raise AppError(
                "来源资料不存在或不属于当前工作区",
                code="invalid_source_reference",
                status_code=422,
            )
    if payload.deck_id is not None:
        deck = await db.get(Deck, payload.deck_id)
        if deck is None or deck.workspace_id != workspace_id:
            raise AppError(
                "解读集不存在或不属于当前工作区",
                code="invalid_deck_reference",
                status_code=422,
            )

    now = datetime.now(UTC)
    mindmap = Mindmap(
        workspace_id=workspace_id,
        source_id=payload.source_id,
        deck_id=payload.deck_id,
        title=payload.title,
        layout=payload.layout,
        version=1,
        created_at=now,
        updated_at=now,
    )
    db.add(mindmap)
    await db.flush()
    await _insert_node(
        db,
        mindmap,
        parent_id=None,
        node_type="center",
        title=payload.root_title or payload.title,
        style={},
    )
    await _record_revision(db, mindmap, user.id)
    graph = await build_graph(db, mindmap)
    await db.commit()
    return graph


async def patch_map(
    db: AsyncSession, user: User, map_id: uuid.UUID, payload: MindmapPatchIn
) -> MindmapGraphOut:
    mindmap = await require_map(db, user, map_id, lock=True)
    ensure_version(mindmap, payload.version)
    changed = False
    if payload.title is not None and payload.title != mindmap.title:
        mindmap.title = payload.title
        changed = True
    if payload.layout is not None and payload.layout != mindmap.layout:
        mindmap.layout = payload.layout
        changed = True
    if not changed:
        return await build_graph(db, mindmap)
    await _bump(db, mindmap, user.id)
    graph = await build_graph(db, mindmap)
    await db.commit()
    return graph


async def delete_map(db: AsyncSession, user: User, map_id: uuid.UUID) -> None:
    mindmap = await require_map(db, user, map_id, lock=True)
    mindmap.deleted_at = datetime.now(UTC)
    await db.commit()


async def _insert_node(
    db: AsyncSession,
    mindmap: Mindmap,
    *,
    parent_id: uuid.UUID | None,
    node_type: str = "topic",
    title: str,
    content: str | None = None,
    page_id: uuid.UUID | None = None,
    source_span_id: uuid.UUID | None = None,
    x: float | None = None,
    y: float | None = None,
    style: dict[str, Any] | None = None,
    collapsed: bool = False,
    mastery: str = "unread",
    order_index: int | None = None,
) -> MindmapNode:
    title = title.strip()
    if not title:
        raise AppError("节点标题不能为空", code="validation_error", status_code=422)
    if parent_id is not None:
        parent = await db.get(MindmapNode, parent_id)
        if parent is None or parent.map_id != mindmap.id:
            raise AppError("父节点不存在于当前导图", code="invalid_parent", status_code=422)
    await _validate_refs(db, mindmap.workspace_id, page_id, source_span_id)
    if order_index is None:
        order_index = await _next_order(db, mindmap.id, parent_id)
    now = datetime.now(UTC)
    node = MindmapNode(
        map_id=mindmap.id,
        workspace_id=mindmap.workspace_id,
        parent_id=parent_id,
        node_type=node_type,
        title=title,
        content=content,
        page_id=page_id,
        source_span_id=source_span_id,
        x=x,
        y=y,
        style=_apply_style({}, style=style),
        collapsed=collapsed,
        order_index=order_index,
        mastery=mastery,
        created_at=now,
        updated_at=now,
    )
    db.add(node)
    await db.flush()
    return node


async def add_node(
    db: AsyncSession,
    user: User,
    map_id: uuid.UUID,
    payload: MindmapNodeCreateIn,
) -> MindmapGraphOut:
    mindmap = await require_map(db, user, map_id, lock=True)
    ensure_version(mindmap, payload.version)
    fields = payload.model_fields_set
    style = _apply_style(
        {},
        style=payload.style,
        color=payload.color if "color" in fields else _UNSET,
        tags=payload.tags if "tags" in fields else _UNSET,
        link=payload.link if "link" in fields else _UNSET,
    )
    await _insert_node(
        db,
        mindmap,
        parent_id=payload.parent_id,
        node_type=payload.node_type,
        title=payload.title,
        content=payload.content,
        page_id=payload.page_id,
        source_span_id=payload.source_span_id,
        x=payload.x,
        y=payload.y,
        style=style,
        collapsed=payload.collapsed,
        mastery=payload.mastery,
        order_index=payload.order_index,
    )
    await _bump(db, mindmap, user.id)
    graph = await build_graph(db, mindmap)
    await db.commit()
    return graph


async def patch_node(
    db: AsyncSession,
    user: User,
    node_id: uuid.UUID,
    payload: MindmapNodePatchIn,
) -> MindmapGraphOut:
    node, mindmap = await _require_node(db, user, node_id)
    ensure_version(mindmap, payload.version)
    fields = payload.model_fields_set

    if "title" in fields:
        title = (payload.title or "").strip()
        if not title:
            raise AppError("节点标题不能为空", code="validation_error", status_code=422)
        node.title = title
    if "content" in fields:
        node.content = payload.content
    if "node_type" in fields and payload.node_type is not None:
        node.node_type = payload.node_type
    if "mastery" in fields and payload.mastery is not None:
        node.mastery = payload.mastery
    if "collapsed" in fields and payload.collapsed is not None:
        node.collapsed = payload.collapsed
    if "x" in fields:
        node.x = payload.x
    if "y" in fields:
        node.y = payload.y
    if "page_id" in fields:
        await _validate_refs(db, mindmap.workspace_id, payload.page_id, None)
        node.page_id = payload.page_id
    if "source_span_id" in fields:
        await _validate_refs(db, mindmap.workspace_id, None, payload.source_span_id)
        node.source_span_id = payload.source_span_id

    style_touched = bool({"style", "color", "tags", "link"} & fields)
    if style_touched:
        node.style = _apply_style(
            node.style or {},
            style=payload.style,
            color=payload.color if "color" in fields else _UNSET,
            tags=payload.tags if "tags" in fields else _UNSET,
            link=payload.link if "link" in fields else _UNSET,
        )
    node.updated_at = datetime.now(UTC)

    await db.flush()
    await _bump(db, mindmap, user.id)
    graph = await build_graph(db, mindmap)
    await db.commit()
    return graph


async def delete_node(
    db: AsyncSession,
    user: User,
    node_id: uuid.UUID,
    *,
    reparent: bool,
    expected_version: int | None,
) -> MindmapGraphOut:
    node, mindmap = await _require_node(db, user, node_id)
    ensure_version(mindmap, expected_version)
    if reparent:
        children = list(
            (
                await db.scalars(
                    select(MindmapNode).where(
                        MindmapNode.map_id == mindmap.id,
                        MindmapNode.parent_id == node.id,
                    )
                )
            ).all()
        )
        start = await _next_order(db, mindmap.id, node.parent_id)
        now = datetime.now(UTC)
        for offset, child in enumerate(
            sorted(children, key=lambda item: (item.order_index, item.created_at))
        ):
            child.parent_id = node.parent_id
            child.order_index = start + offset
            child.updated_at = now
        await db.delete(node)
        await db.flush()
        await _normalize_siblings(db, mindmap.id, node.parent_id)
    else:
        ids = await _collect_subtree(db, mindmap.id, node.id)
        await db.execute(
            delete(MindmapNode).where(MindmapNode.map_id == mindmap.id, MindmapNode.id.in_(ids))
        )
        await db.flush()
    await _bump(db, mindmap, user.id)
    graph = await build_graph(db, mindmap)
    await db.commit()
    return graph


async def _collect_subtree(
    db: AsyncSession, map_id: uuid.UUID, root_id: uuid.UUID
) -> list[uuid.UUID]:
    collected = [root_id]
    frontier = [root_id]
    while frontier:
        rows = (
            await db.scalars(
                select(MindmapNode.id).where(
                    MindmapNode.map_id == map_id, MindmapNode.parent_id.in_(frontier)
                )
            )
        ).all()
        frontier = [row for row in rows if row not in collected]
        collected.extend(frontier)
    return collected


async def _is_descendant(
    db: AsyncSession, map_id: uuid.UUID, ancestor_id: uuid.UUID, candidate_id: uuid.UUID
) -> bool:
    current: uuid.UUID | None = candidate_id
    seen: set[uuid.UUID] = set()
    while current is not None and current not in seen:
        if current == ancestor_id:
            return True
        seen.add(current)
        current = await db.scalar(
            select(MindmapNode.parent_id).where(
                MindmapNode.id == current, MindmapNode.map_id == map_id
            )
        )
    return False


async def _normalize_siblings(
    db: AsyncSession, map_id: uuid.UUID, parent_id: uuid.UUID | None
) -> None:
    stmt = select(MindmapNode).where(MindmapNode.map_id == map_id)
    if parent_id is None:
        stmt = stmt.where(MindmapNode.parent_id.is_(None))
    else:
        stmt = stmt.where(MindmapNode.parent_id == parent_id)
    rows = list(
        (
            await db.scalars(
                stmt.order_by(MindmapNode.order_index.asc(), MindmapNode.created_at.asc())
            )
        ).all()
    )
    now = datetime.now(UTC)
    for index, row in enumerate(rows):
        if row.order_index != index:
            row.order_index = index
            row.updated_at = now


async def move_node(
    db: AsyncSession,
    user: User,
    node_id: uuid.UUID,
    payload: MindmapNodeMoveIn,
) -> MindmapGraphOut:
    node, mindmap = await _require_node(db, user, node_id)
    ensure_version(mindmap, payload.version)
    fields = payload.model_fields_set
    old_parent = node.parent_id
    parent_changed = False

    if "parent_id" in fields:
        new_parent = payload.parent_id
        if new_parent == node.id:
            raise AppError("节点不能成为自己的父节点", code="cycle_detected", status_code=422)
        if new_parent is not None:
            parent = await db.get(MindmapNode, new_parent)
            if parent is None or parent.map_id != mindmap.id:
                raise AppError("父节点不存在于当前导图", code="invalid_parent", status_code=422)
            if await _is_descendant(db, mindmap.id, node.id, new_parent):
                raise AppError(
                    "不能把节点移动到自己的后代节点下", code="cycle_detected", status_code=422
                )
        node.parent_id = new_parent
        parent_changed = new_parent != old_parent

    if "x" in fields:
        node.x = payload.x
    if "y" in fields:
        node.y = payload.y

    if parent_changed or "order_index" in fields:
        if parent_changed and payload.order_index is None:
            node.order_index = await _next_order(db, mindmap.id, node.parent_id)
        else:
            await _move_order(
                db,
                mindmap.id,
                node,
                payload.order_index if "order_index" in fields else None,
            )
        if parent_changed:
            await _normalize_siblings(db, mindmap.id, old_parent)
        await _normalize_siblings(db, mindmap.id, node.parent_id)
    node.updated_at = datetime.now(UTC)

    await db.flush()
    await _bump(db, mindmap, user.id)
    graph = await build_graph(db, mindmap)
    await db.commit()
    return graph


async def _move_order(
    db: AsyncSession,
    map_id: uuid.UUID,
    node: MindmapNode,
    order_index: int | None,
) -> None:
    stmt = select(MindmapNode).where(MindmapNode.map_id == map_id, MindmapNode.id != node.id)
    if node.parent_id is None:
        stmt = stmt.where(MindmapNode.parent_id.is_(None))
    else:
        stmt = stmt.where(MindmapNode.parent_id == node.parent_id)
    siblings = list((await db.scalars(stmt)).all())
    siblings.sort(key=lambda item: (item.order_index, item.created_at))
    index = len(siblings) if order_index is None else max(0, min(order_index, len(siblings)))
    node.order_index = index
    now = datetime.now(UTC)
    for offset, sibling in enumerate(siblings, start=0):
        sibling.order_index = offset if offset < index else offset + 1
        sibling.updated_at = now


async def add_edge(
    db: AsyncSession,
    user: User,
    map_id: uuid.UUID,
    payload: MindmapEdgeCreateIn,
) -> MindmapGraphOut:
    mindmap = await require_map(db, user, map_id, lock=True)
    ensure_version(mindmap, payload.version)
    await _insert_edge(
        db,
        mindmap,
        from_node_id=payload.from_node_id,
        to_node_id=payload.to_node_id,
        relation_type=payload.relation_type,
        label=payload.label,
        style=payload.style,
    )
    await _bump(db, mindmap, user.id)
    graph = await build_graph(db, mindmap)
    await db.commit()
    return graph


async def _insert_edge(
    db: AsyncSession,
    mindmap: Mindmap,
    *,
    from_node_id: uuid.UUID,
    to_node_id: uuid.UUID,
    relation_type: str,
    label: str | None,
    style: dict[str, Any] | None,
) -> MindmapEdge:
    if from_node_id == to_node_id:
        raise AppError("关系线不能连接同一个节点", code="self_loop", status_code=422)
    for node_id in (from_node_id, to_node_id):
        node = await db.get(MindmapNode, node_id)
        if node is None or node.map_id != mindmap.id:
            raise AppError(
                "关系线引用的节点不存在于当前导图", code="invalid_edge_node", status_code=422
            )
    existing = await db.scalar(
        select(MindmapEdge.id).where(
            MindmapEdge.map_id == mindmap.id,
            MindmapEdge.from_node_id == from_node_id,
            MindmapEdge.to_node_id == to_node_id,
            MindmapEdge.relation_type == relation_type,
        )
    )
    if existing is not None:
        raise Conflict("同类型关系线已存在", code="edge_exists")
    edge = MindmapEdge(
        map_id=mindmap.id,
        workspace_id=mindmap.workspace_id,
        from_node_id=from_node_id,
        to_node_id=to_node_id,
        relation_type=relation_type,
        label=label,
        style=dict(style or {}),
        created_at=datetime.now(UTC),
    )
    db.add(edge)
    await db.flush()
    return edge


async def patch_edge(
    db: AsyncSession,
    user: User,
    edge_id: uuid.UUID,
    payload: MindmapEdgePatchIn,
) -> MindmapGraphOut:
    edge, mindmap = await _require_edge(db, user, edge_id)
    ensure_version(mindmap, payload.version)
    fields = payload.model_fields_set
    if "relation_type" in fields and payload.relation_type is not None:
        duplicate = await db.scalar(
            select(MindmapEdge.id).where(
                MindmapEdge.map_id == mindmap.id,
                MindmapEdge.from_node_id == edge.from_node_id,
                MindmapEdge.to_node_id == edge.to_node_id,
                MindmapEdge.relation_type == payload.relation_type,
                MindmapEdge.id != edge.id,
            )
        )
        if duplicate is not None:
            raise Conflict("同类型关系线已存在", code="edge_exists")
        edge.relation_type = payload.relation_type
    if "label" in fields:
        edge.label = payload.label
    if "style" in fields and payload.style is not None:
        edge.style = {**(edge.style or {}), **payload.style}
    await db.flush()
    await _bump(db, mindmap, user.id)
    graph = await build_graph(db, mindmap)
    await db.commit()
    return graph


async def delete_edge(
    db: AsyncSession,
    user: User,
    edge_id: uuid.UUID,
    *,
    expected_version: int | None,
) -> MindmapGraphOut:
    edge, mindmap = await _require_edge(db, user, edge_id)
    ensure_version(mindmap, expected_version)
    await db.delete(edge)
    await db.flush()
    await _bump(db, mindmap, user.id)
    graph = await build_graph(db, mindmap)
    await db.commit()
    return graph


async def _snapshot(db: AsyncSession, mindmap: Mindmap) -> dict[str, Any]:
    nodes = list(
        (await db.scalars(select(MindmapNode).where(MindmapNode.map_id == mindmap.id))).all()
    )
    edges = list(
        (await db.scalars(select(MindmapEdge).where(MindmapEdge.map_id == mindmap.id))).all()
    )
    return {
        "map": {"title": mindmap.title, "layout": mindmap.layout},
        "nodes": [
            {
                "id": str(node.id),
                "parent_id": str(node.parent_id) if node.parent_id else None,
                "node_type": node.node_type,
                "title": node.title,
                "content": node.content,
                "page_id": str(node.page_id) if node.page_id else None,
                "source_span_id": str(node.source_span_id) if node.source_span_id else None,
                "x": node.x,
                "y": node.y,
                "style": node.style or {},
                "collapsed": node.collapsed,
                "order_index": node.order_index,
                "mastery": node.mastery,
                "created_at": node.created_at.isoformat(),
                "updated_at": node.updated_at.isoformat(),
            }
            for node in nodes
        ],
        "edges": [
            {
                "id": str(edge.id),
                "from_node_id": str(edge.from_node_id),
                "to_node_id": str(edge.to_node_id),
                "relation_type": edge.relation_type,
                "label": edge.label,
                "style": edge.style or {},
                "created_at": edge.created_at.isoformat(),
            }
            for edge in edges
        ],
    }


async def _record_revision(db: AsyncSession, mindmap: Mindmap, user_id: uuid.UUID | None) -> int:
    latest = await db.scalar(
        select(func.coalesce(func.max(MindmapRevision.revision_no), 0)).where(
            MindmapRevision.map_id == mindmap.id
        )
    )
    revision_no = int(latest or 0) + 1
    db.add(
        MindmapRevision(
            map_id=mindmap.id,
            workspace_id=mindmap.workspace_id,
            revision_no=revision_no,
            snapshot=await _snapshot(db, mindmap),
            created_by=user_id,
            created_at=datetime.now(UTC),
        )
    )
    await db.flush()
    return revision_no


async def _bump(db: AsyncSession, mindmap: Mindmap, user_id: uuid.UUID) -> None:
    mindmap.version += 1
    mindmap.updated_at = datetime.now(UTC)
    await db.flush()
    await _record_revision(db, mindmap, user_id)


async def list_revisions(
    db: AsyncSession, user: User, map_id: uuid.UUID, limit: int = 50
) -> MindmapRevisionListOut:
    mindmap = await require_map(db, user, map_id)
    rows = list(
        (
            await db.scalars(
                select(MindmapRevision)
                .where(MindmapRevision.map_id == mindmap.id)
                .order_by(MindmapRevision.revision_no.desc())
                .limit(limit)
            )
        ).all()
    )
    items = []
    for row in rows:
        snapshot = row.snapshot or {}
        items.append(
            MindmapRevisionOut(
                id=row.id,
                map_id=row.map_id,
                revision_no=row.revision_no,
                created_by=row.created_by,
                created_at=row.created_at,
                node_count=len(snapshot.get("nodes", [])),
                edge_count=len(snapshot.get("edges", [])),
            )
        )
    return MindmapRevisionListOut(items=items)


def _parse_dt(value: Any) -> datetime | None:
    if not value:
        return None
    if isinstance(value, datetime):
        return value
    try:
        return datetime.fromisoformat(str(value))
    except ValueError:
        return None


async def revert(
    db: AsyncSession,
    user: User,
    map_id: uuid.UUID,
    revision_no: int,
    expected_version: int | None,
) -> MindmapGraphOut:
    mindmap = await require_map(db, user, map_id, lock=True)
    ensure_version(mindmap, expected_version)
    revision = await db.scalar(
        select(MindmapRevision).where(
            MindmapRevision.map_id == mindmap.id,
            MindmapRevision.revision_no == revision_no,
        )
    )
    if revision is None:
        raise NotFound("历史版本不存在", code="revision_not_found")
    snapshot = revision.snapshot or {}
    nodes = snapshot.get("nodes", [])
    edges = snapshot.get("edges", [])

    await db.execute(delete(MindmapNode).where(MindmapNode.map_id == mindmap.id))
    await db.flush()

    page_ids = {uuid.UUID(item["page_id"]) for item in nodes if item.get("page_id")}
    span_ids = {uuid.UUID(item["source_span_id"]) for item in nodes if item.get("source_span_id")}
    valid_pages: set[uuid.UUID] = set()
    valid_spans: set[uuid.UUID] = set()
    if page_ids:
        valid_pages = {
            row
            for row in (
                await db.scalars(
                    select(Page.id).where(
                        Page.id.in_(page_ids), Page.workspace_id == mindmap.workspace_id
                    )
                )
            ).all()
        }
    if span_ids:
        valid_spans = {
            row
            for row in (
                await db.scalars(
                    select(SourceSpan.id).where(
                        SourceSpan.id.in_(span_ids),
                        SourceSpan.workspace_id == mindmap.workspace_id,
                    )
                )
            ).all()
        }

    pending = {item["id"]: item for item in nodes}
    inserted: set[str] = set()
    while pending:
        progressed = False
        for raw_id, item in list(pending.items()):
            parent = item.get("parent_id")
            if parent and parent in pending and parent not in inserted:
                continue
            page_id = uuid.UUID(item["page_id"]) if item.get("page_id") else None
            span_id = uuid.UUID(item["source_span_id"]) if item.get("source_span_id") else None
            db.add(
                MindmapNode(
                    id=uuid.UUID(raw_id),
                    map_id=mindmap.id,
                    workspace_id=mindmap.workspace_id,
                    parent_id=uuid.UUID(parent) if parent else None,
                    node_type=item.get("node_type", "topic"),
                    title=item.get("title", "未命名"),
                    content=item.get("content"),
                    page_id=page_id if page_id in valid_pages else None,
                    source_span_id=span_id if span_id in valid_spans else None,
                    x=item.get("x"),
                    y=item.get("y"),
                    style=item.get("style") or {},
                    collapsed=bool(item.get("collapsed", False)),
                    order_index=int(item.get("order_index", 0)),
                    mastery=item.get("mastery", "unread"),
                    created_at=_parse_dt(item.get("created_at")) or datetime.now(UTC),
                    updated_at=_parse_dt(item.get("updated_at")) or datetime.now(UTC),
                )
            )
            pending.pop(raw_id)
            inserted.add(raw_id)
            progressed = True
        if not progressed:
            raise AppError(
                "历史版本快照包含无法恢复的父子环",
                code="invalid_snapshot",
                status_code=500,
            )
        await db.flush()
    await db.flush()

    for item in edges:
        db.add(
            MindmapEdge(
                id=uuid.UUID(item["id"]),
                map_id=mindmap.id,
                workspace_id=mindmap.workspace_id,
                from_node_id=uuid.UUID(item["from_node_id"]),
                to_node_id=uuid.UUID(item["to_node_id"]),
                relation_type=item.get("relation_type", "related_to"),
                label=item.get("label"),
                style=item.get("style") or {},
                created_at=_parse_dt(item.get("created_at")) or datetime.now(UTC),
            )
        )
    await db.flush()

    map_meta = snapshot.get("map") or {}
    if map_meta.get("title"):
        mindmap.title = map_meta["title"]
    if map_meta.get("layout") in {"structured", "free"}:
        mindmap.layout = map_meta["layout"]
    await _bump(db, mindmap, user.id)
    graph = await build_graph(db, mindmap)
    await db.commit()
    return graph


async def batch_apply(
    db: AsyncSession, user: User, map_id: uuid.UUID, payload: MindmapBatchIn
) -> MindmapGraphOut:
    mindmap = await require_map(db, user, map_id, lock=True)
    ensure_version(mindmap, payload.version)
    temp_ids: dict[str, uuid.UUID] = {}

    def resolve(value: Any) -> uuid.UUID | None:
        if value in (None, ""):
            return None
        key = str(value)
        if key in temp_ids:
            return temp_ids[key]
        return uuid.UUID(key)

    for operation in payload.operations:
        op = str(operation.get("op", ""))
        data = {key: value for key, value in operation.items() if key != "op"}
        if op == "add_node":
            data.pop("temp_id", None)
            if data.get("parent_id") is not None:
                data["parent_id"] = resolve(data["parent_id"])
            node_payload = MindmapNodeCreateIn.model_validate(data)
            create_fields = node_payload.model_fields_set
            style = _apply_style(
                {},
                style=node_payload.style,
                color=node_payload.color if "color" in create_fields else _UNSET,
                tags=node_payload.tags if "tags" in create_fields else _UNSET,
                link=node_payload.link if "link" in create_fields else _UNSET,
            )
            node = await _insert_node(
                db,
                mindmap,
                parent_id=node_payload.parent_id,
                node_type=node_payload.node_type,
                title=node_payload.title,
                content=node_payload.content,
                page_id=node_payload.page_id,
                source_span_id=node_payload.source_span_id,
                x=node_payload.x,
                y=node_payload.y,
                style=style,
                collapsed=node_payload.collapsed,
                mastery=node_payload.mastery,
                order_index=node_payload.order_index,
            )
            if operation.get("temp_id"):
                temp_ids[str(operation["temp_id"])] = node.id
        elif op == "update_node":
            node_id = resolve(operation.get("id"))
            if node_id is None:
                raise AppError("update_node 缺少 id", code="invalid_operation", status_code=422)
            data.pop("id", None)
            node_payload = MindmapNodePatchIn.model_validate(data)
            fields = node_payload.model_fields_set
            node = await db.get(MindmapNode, node_id)
            if node is None or node.map_id != mindmap.id:
                raise AppError("节点不存在", code="node_not_found", status_code=404)
            if "title" in fields:
                node.title = (node_payload.title or "").strip()
                if not node.title:
                    raise AppError("节点标题不能为空", code="validation_error", status_code=422)
            if "content" in fields:
                node.content = node_payload.content
            if "node_type" in fields and node_payload.node_type:
                node.node_type = node_payload.node_type
            if "mastery" in fields and node_payload.mastery:
                node.mastery = node_payload.mastery
            if "collapsed" in fields and node_payload.collapsed is not None:
                node.collapsed = node_payload.collapsed
            if "x" in fields:
                node.x = node_payload.x
            if "y" in fields:
                node.y = node_payload.y
            if "page_id" in fields:
                await _validate_refs(db, mindmap.workspace_id, node_payload.page_id, None)
                node.page_id = node_payload.page_id
            if "source_span_id" in fields:
                await _validate_refs(db, mindmap.workspace_id, None, node_payload.source_span_id)
                node.source_span_id = node_payload.source_span_id
            if {"style", "color", "tags", "link"} & fields:
                node.style = _apply_style(
                    node.style or {},
                    style=node_payload.style,
                    color=node_payload.color if "color" in fields else _UNSET,
                    tags=node_payload.tags if "tags" in fields else _UNSET,
                    link=node_payload.link if "link" in fields else _UNSET,
                )
            node.updated_at = datetime.now(UTC)
        elif op == "move_node":
            node_id = resolve(operation.get("id"))
            if node_id is None:
                raise AppError("move_node 缺少 id", code="invalid_operation", status_code=422)
            data.pop("id", None)
            if "parent_id" in data:
                data["parent_id"] = resolve(data["parent_id"])
            node_payload = MindmapNodeMoveIn.model_validate(data)
            node = await db.get(MindmapNode, node_id)
            if node is None or node.map_id != mindmap.id:
                raise AppError("节点不存在", code="node_not_found", status_code=404)
            fields = node_payload.model_fields_set
            old_parent = node.parent_id
            parent_changed = False
            if "parent_id" in fields:
                new_parent = node_payload.parent_id
                if new_parent == node.id:
                    raise AppError(
                        "节点不能成为自己的父节点", code="cycle_detected", status_code=422
                    )
                if new_parent is not None:
                    parent = await db.get(MindmapNode, new_parent)
                    if parent is None or parent.map_id != mindmap.id:
                        raise AppError("父节点不存在", code="invalid_parent", status_code=422)
                    if await _is_descendant(db, mindmap.id, node.id, new_parent):
                        raise AppError(
                            "不能把节点移动到自己的后代节点下",
                            code="cycle_detected",
                            status_code=422,
                        )
                node.parent_id = new_parent
                parent_changed = new_parent != old_parent
            if "x" in fields:
                node.x = node_payload.x
            if "y" in fields:
                node.y = node_payload.y
            if parent_changed or "order_index" in fields:
                if parent_changed and node_payload.order_index is None:
                    node.order_index = await _next_order(db, mindmap.id, node.parent_id)
                else:
                    await _move_order(
                        db,
                        mindmap.id,
                        node,
                        node_payload.order_index if "order_index" in fields else None,
                    )
                if parent_changed:
                    await _normalize_siblings(db, mindmap.id, old_parent)
                await _normalize_siblings(db, mindmap.id, node.parent_id)
            node.updated_at = datetime.now(UTC)
        elif op == "delete_node":
            node_id = resolve(operation.get("id"))
            if node_id is None:
                raise AppError("delete_node 缺少 id", code="invalid_operation", status_code=422)
            node = await db.get(MindmapNode, node_id)
            if node is None or node.map_id != mindmap.id:
                raise AppError("节点不存在", code="node_not_found", status_code=404)
            if operation.get("reparent"):
                children = list(
                    (
                        await db.scalars(
                            select(MindmapNode).where(
                                MindmapNode.map_id == mindmap.id,
                                MindmapNode.parent_id == node.id,
                            )
                        )
                    ).all()
                )
                start = await _next_order(db, mindmap.id, node.parent_id)
                now = datetime.now(UTC)
                for offset, child in enumerate(
                    sorted(children, key=lambda item: (item.order_index, item.created_at))
                ):
                    child.parent_id = node.parent_id
                    child.order_index = start + offset
                    child.updated_at = now
                await db.delete(node)
            else:
                ids = await _collect_subtree(db, mindmap.id, node.id)
                await db.execute(
                    delete(MindmapNode).where(
                        MindmapNode.map_id == mindmap.id, MindmapNode.id.in_(ids)
                    )
                )
            await db.flush()
        elif op == "add_edge":
            edge_payload = MindmapEdgeCreateIn.model_validate(
                {
                    "from_node_id": resolve(operation.get("from")),
                    "to_node_id": resolve(operation.get("to")),
                    "relation_type": operation.get("relation_type", "related_to"),
                    "label": operation.get("label"),
                    "style": operation.get("style") or {},
                }
            )
            await _insert_edge(
                db,
                mindmap,
                from_node_id=edge_payload.from_node_id,
                to_node_id=edge_payload.to_node_id,
                relation_type=edge_payload.relation_type,
                label=edge_payload.label,
                style=edge_payload.style,
            )
        elif op == "update_edge":
            edge_id = resolve(operation.get("id"))
            if edge_id is None:
                raise AppError("update_edge 缺少 id", code="invalid_operation", status_code=422)
            edge = await db.get(MindmapEdge, edge_id)
            if edge is None or edge.map_id != mindmap.id:
                raise AppError("关系线不存在", code="edge_not_found", status_code=404)
            data.pop("id", None)
            edge_payload = MindmapEdgePatchIn.model_validate(data)
            fields = edge_payload.model_fields_set
            if "relation_type" in fields and edge_payload.relation_type:
                edge.relation_type = edge_payload.relation_type
            if "label" in fields:
                edge.label = edge_payload.label
            if "style" in fields and edge_payload.style is not None:
                edge.style = {**(edge.style or {}), **edge_payload.style}
        elif op == "delete_edge":
            edge_id = resolve(operation.get("id"))
            if edge_id is None:
                raise AppError("delete_edge 缺少 id", code="invalid_operation", status_code=422)
            edge = await db.get(MindmapEdge, edge_id)
            if edge is None or edge.map_id != mindmap.id:
                raise AppError("关系线不存在", code="edge_not_found", status_code=404)
            await db.delete(edge)
        else:
            raise AppError(
                f"不支持的批量操作：{op}",
                code="invalid_operation",
                status_code=422,
            )

    await db.flush()
    await _bump(db, mindmap, user.id)
    graph = await build_graph(db, mindmap)
    graph.temp_ids = temp_ids
    await db.commit()
    return graph
