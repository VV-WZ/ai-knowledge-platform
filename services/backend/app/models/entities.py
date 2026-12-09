from __future__ import annotations

from datetime import datetime
from typing import Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    Float,
    Integer,
    LargeBinary,
    Numeric,
    SmallInteger,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, INET, JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, CreatedAt, SoftDelete, UpdatedAt, UUIDPrimaryKey


class User(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt, SoftDelete):
    __tablename__ = "users"

    email: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    password_hash: Mapped[str | None] = mapped_column(Text)
    display_name: Mapped[str] = mapped_column(Text, nullable=False)
    locale: Mapped[str] = mapped_column(Text, default="zh-CN", nullable=False)
    timezone: Mapped[str] = mapped_column(Text, default="Asia/Shanghai", nullable=False)
    status: Mapped[str] = mapped_column(Text, default="active", nullable=False)
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Session(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "sessions"

    user_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    token_hash: Mapped[bytes] = mapped_column(LargeBinary, nullable=False, unique=True)
    user_agent: Mapped[str | None] = mapped_column(Text)
    ip: Mapped[str | None] = mapped_column(INET)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ApiToken(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "api_tokens"

    user_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    token_hash: Mapped[bytes] = mapped_column(LargeBinary, nullable=False, unique=True)
    scopes: Mapped[list[str]] = mapped_column(
        ARRAY(Text), nullable=False, server_default=text("'{}'")
    )
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Workspace(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt, SoftDelete):
    __tablename__ = "workspaces"

    owner_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    template: Mapped[str] = mapped_column(Text, default="free", nullable=False)
    status: Mapped[str] = mapped_column(Text, default="active", nullable=False)
    settings: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    cover_file_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    last_activity_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)


class WorkspaceMember(Base, CreatedAt):
    __tablename__ = "workspace_members"

    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), primary_key=True)
    user_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), primary_key=True)
    role: Mapped[str] = mapped_column(Text, default="owner", nullable=False)


class File(Base, UUIDPrimaryKey, CreatedAt, SoftDelete):
    __tablename__ = "files"

    workspace_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    user_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    purpose: Mapped[str] = mapped_column(Text, default="source", nullable=False)
    bucket: Mapped[str] = mapped_column(Text, default="kb", nullable=False)
    storage_key: Mapped[str] = mapped_column(Text, nullable=False)
    dedupe_of_file_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    original_name: Mapped[str] = mapped_column(Text, nullable=False)
    mime: Mapped[str | None] = mapped_column(Text)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    sha256: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="pending", nullable=False)
    meta: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )


class Source(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt, SoftDelete):
    __tablename__ = "sources"

    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    owner_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    type: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, default="draft", nullable=False)
    current_version_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    file_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    origin_url: Mapped[str | None] = mapped_column(Text)
    license: Mapped[str | None] = mapped_column(Text)
    language: Mapped[str | None] = mapped_column(Text)
    index_status: Mapped[str] = mapped_column(Text, default="none", nullable=False)
    meta: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    error: Mapped[dict[str, Any] | None] = mapped_column(JSONB)


class Deck(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt, SoftDelete):
    __tablename__ = "decks"

    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    source_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    source_version_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    title: Mapped[str] = mapped_column(Text, nullable=False)
    template: Mapped[str] = mapped_column(Text, default="paper", nullable=False)
    status: Mapped[str] = mapped_column(Text, default="generating", nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    cover_page_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))


class Page(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt):
    __tablename__ = "pages"

    deck_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    order_index: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    page_type: Mapped[str] = mapped_column(Text, default="concept", nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str | None] = mapped_column(Text)
    speaker_notes: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="draft", nullable=False)
    evidence_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    meta: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )


class PageBlock(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt):
    __tablename__ = "page_blocks"

    page_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    type: Mapped[str] = mapped_column(Text, default="text", nullable=False)
    order_index: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    content: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    layout: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    source_span_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))


class PageRevision(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "page_revisions"

    page_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    revision_no: Mapped[int] = mapped_column(Integer, nullable=False)
    snapshot: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    created_by: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))


class PageComment(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt):
    __tablename__ = "page_comments"

    page_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    user_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    block_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    content: Mapped[str] = mapped_column(Text, nullable=False)
    anchor: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    status: Mapped[str] = mapped_column(Text, default="open", nullable=False)


class DeckReadingProgress(Base):
    __tablename__ = "deck_reading_progress"

    user_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), primary_key=True)
    deck_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), primary_key=True)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    page_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    page_index: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_pages: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    percent: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class QaThread(Base, UUIDPrimaryKey, CreatedAt, SoftDelete):
    __tablename__ = "qa_threads"

    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    user_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    title: Mapped[str | None] = mapped_column(Text)
    scope_type: Mapped[str] = mapped_column(Text, default="workspace", nullable=False)
    scope_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    status: Mapped[str] = mapped_column(Text, default="active", nullable=False)
    last_message_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Mindmap(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt, SoftDelete):
    __tablename__ = "mindmaps"

    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    source_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    deck_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    title: Mapped[str] = mapped_column(Text, nullable=False)
    layout: Mapped[str] = mapped_column(Text, default="structured", nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)


class MindmapNode(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt):
    __tablename__ = "mindmap_nodes"

    map_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    parent_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    node_type: Mapped[str] = mapped_column(Text, default="topic", nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    content: Mapped[str | None] = mapped_column(Text)
    page_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    source_span_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    x: Mapped[float | None] = mapped_column(Float)
    y: Mapped[float | None] = mapped_column(Float)
    style: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    collapsed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    order_index: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    mastery: Mapped[str] = mapped_column(Text, default="unread", nullable=False)


class MindmapEdge(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "mindmap_edges"

    map_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    from_node_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    to_node_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    relation_type: Mapped[str] = mapped_column(Text, default="related_to", nullable=False)
    label: Mapped[str | None] = mapped_column(Text)
    style: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )


class MindmapRevision(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "mindmap_revisions"

    map_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    revision_no: Mapped[int] = mapped_column(Integer, nullable=False)
    snapshot: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    created_by: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))


class Notebook(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt, SoftDelete):
    __tablename__ = "notebooks"

    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    user_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)


class NotebookPage(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt):
    __tablename__ = "notebook_pages"

    notebook_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    parent_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    title: Mapped[str] = mapped_column(Text, nullable=False)
    order_index: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class NoteBlock(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt):
    __tablename__ = "note_blocks"

    notebook_page_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    block_type: Mapped[str] = mapped_column(Text, nullable=False)
    order_index: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    content: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    recipe: Mapped[str | None] = mapped_column(Text)
    ref_type: Mapped[str | None] = mapped_column(Text)
    ref_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    source_span_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    tags: Mapped[list[str]] = mapped_column(
        ARRAY(Text), nullable=False, server_default=text("'{}'")
    )


class MemoryEvent(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "memory_events"

    user_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    surface: Mapped[str] = mapped_column(Text, nullable=False)
    event_type: Mapped[str] = mapped_column(Text, nullable=False)
    payload: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class MemoryFact(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt):
    __tablename__ = "memory_facts"

    user_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    scope: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(
        Text, default="note", server_default=text("'note'"), nullable=False
    )
    content: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(Text, nullable=False)
    confidence: Mapped[float | None] = mapped_column(Numeric(5, 4))
    evidence_refs: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    status: Mapped[str] = mapped_column(Text, default="active", nullable=False)
    last_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class MemoryProfile(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt):
    __tablename__ = "memory_profiles"

    user_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    content: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    evidence_refs: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )


class ResearchIssue(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt, SoftDelete):
    __tablename__ = "research_issues"

    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    source_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    page_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    question: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, default="none", nullable=False)
    conclusion: Mapped[str | None] = mapped_column(Text)
    confidence: Mapped[float | None] = mapped_column(Numeric(5, 4))
    report: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    search_keywords: Mapped[list[str]] = mapped_column(
        ARRAY(Text), nullable=False, server_default=text("'{}'")
    )
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_check_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    extraction_method: Mapped[str] = mapped_column(
        Text, default="manual", server_default=text("'manual'"), nullable=False
    )
    extraction_note: Mapped[str | None] = mapped_column(Text)
    status_rationale: Mapped[str | None] = mapped_column(Text)
    suggested_status: Mapped[str | None] = mapped_column(Text)
    suggested_conclusion: Mapped[str | None] = mapped_column(Text)
    version: Mapped[int] = mapped_column(
        Integer, default=1, server_default=text("1"), nullable=False
    )
    created_by: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    source_span_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))


class ResearchEvidence(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "research_evidence"

    issue_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    source_type: Mapped[str] = mapped_column(Text, default="paper", nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    url: Mapped[str | None] = mapped_column(Text)
    doi: Mapped[str | None] = mapped_column(Text)
    authors: Mapped[list[str] | None] = mapped_column(ARRAY(Text))
    published_at: Mapped[object | None] = mapped_column(Date)
    method: Mapped[str | None] = mapped_column(Text)
    stance: Mapped[str] = mapped_column(Text, default="irrelevant", nullable=False)
    confidence: Mapped[float | None] = mapped_column(Numeric(5, 4))
    notes: Mapped[str | None] = mapped_column(Text)
    source_span_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    provider: Mapped[str | None] = mapped_column(Text)
    external_id: Mapped[str | None] = mapped_column(Text)
    venue: Mapped[str | None] = mapped_column(Text)
    abstract: Mapped[str | None] = mapped_column(Text)
    citations_count: Mapped[int | None] = mapped_column(Integer)
    open_access: Mapped[bool | None] = mapped_column(Boolean)
    search_run_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    keywords_matched: Mapped[list[str] | None] = mapped_column(ARRAY(Text))
    raw: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    fetched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ResearchSearchRun(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "research_search_runs"

    issue_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    query: Mapped[str] = mapped_column(Text, nullable=False)
    channels: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    status: Mapped[str] = mapped_column(Text, default="queued", nullable=False)
    result_count: Mapped[int | None] = mapped_column(Integer)
    job_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    keywords: Mapped[list[str]] = mapped_column(
        ARRAY(Text), nullable=False, server_default=text("'{}'")
    )
    requests: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    channel_stats: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    triggered_by: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))


class ResearchIssueRevision(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "research_issue_revisions"

    issue_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    revision_no: Mapped[int] = mapped_column(Integer, nullable=False)
    snapshot: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    created_by: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))


class SimulationRun(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "simulation_runs"

    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    source_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    title: Mapped[str] = mapped_column(Text, nullable=False)
    engine: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, default="queued", nullable=False)
    config: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    limits: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    exit_code: Mapped[int | None] = mapped_column(Integer)
    error: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    job_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SimulationEngineCapability(Base):
    __tablename__ = "simulation_engine_capabilities"

    engine: Mapped[str] = mapped_column(Text, primary_key=True)
    display_name: Mapped[str] = mapped_column(Text, nullable=False)
    available: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    requirements: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    network_allowed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    filesystem_access: Mapped[str] = mapped_column(Text, default="none", nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)


class Job(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "jobs"

    user_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    type: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, default="queued", nullable=False)
    stage: Mapped[str | None] = mapped_column(Text)
    progress: Mapped[int] = mapped_column(SmallInteger, default=0, nullable=False)
    payload: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    result: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    error: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_attempts: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    idempotency_key: Mapped[str | None] = mapped_column(Text)
    priority: Mapped[int] = mapped_column(SmallInteger, default=100, nullable=False)
    locked_by: Mapped[str | None] = mapped_column(Text)
    locked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    scheduled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class DeckTemplate(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt):
    __tablename__ = "deck_templates"

    workspace_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    name: Mapped[str] = mapped_column(Text, nullable=False)
    source_type: Mapped[str] = mapped_column(Text, nullable=False)
    config: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    is_builtin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class Dataset(Base, UUIDPrimaryKey):
    __tablename__ = "datasets"

    name: Mapped[str] = mapped_column(Text, nullable=False)
    provider: Mapped[str | None] = mapped_column(Text)
    homepage_url: Mapped[str | None] = mapped_column(Text)
    download_url: Mapped[str | None] = mapped_column(Text)
    license: Mapped[str | None] = mapped_column(Text)
    modalities: Mapped[list[str]] = mapped_column(
        ARRAY(Text), nullable=False, server_default=text("'{}'")
    )
    task: Mapped[str | None] = mapped_column(Text)
    size: Mapped[str | None] = mapped_column(Text)
    format: Mapped[str | None] = mapped_column(Text)
    quick_experiment: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_custom: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    paper_url: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    meta: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )


class DatasetBookmark(Base, CreatedAt):
    __tablename__ = "dataset_bookmarks"

    user_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), primary_key=True)
    dataset_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), primary_key=True)


class ChannelBinding(Base, UUIDPrimaryKey, CreatedAt, UpdatedAt):
    __tablename__ = "channel_bindings"

    user_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    channel: Mapped[str] = mapped_column(Text, nullable=False)
    external_user_id: Mapped[str] = mapped_column(Text, nullable=False)
    external_chat_id: Mapped[str | None] = mapped_column(Text)
    default_workspace_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    scopes: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    status: Mapped[str] = mapped_column(Text, default="active", nullable=False)
    credentials_ref: Mapped[str | None] = mapped_column(Text)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    actor_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    workspace_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    action: Mapped[str] = mapped_column(Text, nullable=False)
    target_type: Mapped[str | None] = mapped_column(Text)
    target_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    ip: Mapped[str | None] = mapped_column(INET)
    user_agent: Mapped[str | None] = mapped_column(Text)
    meta: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class Notification(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "notifications"

    user_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    type: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    body: Mapped[str | None] = mapped_column(Text)
    link: Mapped[str | None] = mapped_column(Text)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class EmbeddingChunk(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "embedding_chunks"

    workspace_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    user_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    source_type: Mapped[str] = mapped_column(Text, nullable=False)
    source_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    source_span_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    chunk_index: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    token_count: Mapped[int | None] = mapped_column(Integer)
    content_hash: Mapped[str] = mapped_column(Text, nullable=False)
    embedding: Mapped[list[float] | None] = mapped_column(Vector(1024))
    embedding_model: Mapped[str] = mapped_column(Text, nullable=False)


class RunMetric(Base):
    __tablename__ = "run_metrics"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    run_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    step: Mapped[int] = mapped_column(BigInteger, nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    value: Mapped[float] = mapped_column(Float, nullable=False)
    unit: Mapped[str | None] = mapped_column(Text)
    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class RunArtifact(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "run_artifacts"

    run_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    file_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    meta: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )


class RunLog(Base):
    __tablename__ = "run_logs"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    run_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    seq: Mapped[int] = mapped_column(BigInteger, nullable=False)
    level: Mapped[str] = mapped_column(Text, nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    ts: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class ChangeProposal(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "change_proposals"

    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    target_type: Mapped[str] = mapped_column(Text, nullable=False)
    target_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    diff: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    rationale: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="pending", nullable=False)
    created_by: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    reviewed_by: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ParseArtifact(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "parse_artifacts"

    source_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    source_version_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    parser: Mapped[str] = mapped_column(Text, nullable=False)
    parser_version: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, default="running", nullable=False)
    page_count: Mapped[int | None] = mapped_column(Integer)
    stats: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    warnings: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    error: Mapped[dict[str, Any] | None] = mapped_column(JSONB)


class SourceVersion(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "source_versions"

    source_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    version_no: Mapped[int] = mapped_column(Integer, nullable=False)
    file_id: Mapped[object | None] = mapped_column(PGUUID(as_uuid=True))
    sha256: Mapped[str | None] = mapped_column(Text)
    fetched_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    parse_status: Mapped[str] = mapped_column(Text, default="pending", nullable=False)


class SourceSpan(Base, UUIDPrimaryKey, CreatedAt):
    __tablename__ = "source_spans"

    source_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    source_version_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    workspace_id: Mapped[object] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    locator: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    quote: Mapped[str | None] = mapped_column(Text)
    hash: Mapped[str | None] = mapped_column(Text)
    confidence: Mapped[float | None] = mapped_column(Numeric(5, 4))
