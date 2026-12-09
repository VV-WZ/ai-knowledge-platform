from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    field_validator,
    model_validator,
)


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------- auth
class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=10)
    display_name: str = Field(min_length=1, max_length=80)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class UserOut(ORMModel):
    id: uuid.UUID
    email: str
    display_name: str
    locale: str
    timezone: str
    is_admin: bool
    created_at: datetime


class SessionOut(BaseModel):
    expires_at: datetime


class AuthOut(BaseModel):
    user: UserOut
    session: SessionOut


class TokenCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    scopes: list[str] = Field(default_factory=list)
    expires_at: datetime | None = None


class TokenCreatedOut(BaseModel):
    id: uuid.UUID
    name: str
    scopes: list[str]
    expires_at: datetime | None
    plaintext: str


# ---------------------------------------------------------------- workspace
TemplateName = Literal["paper", "textbook", "product", "device", "free", "custom"]


class WorkspaceCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    template: TemplateName = "free"
    settings: dict[str, Any] = Field(default_factory=dict)


class WorkspaceOut(ORMModel):
    id: uuid.UUID
    owner_id: uuid.UUID
    name: str
    template: str
    status: str
    last_activity_at: datetime
    version: int
    created_at: datetime


class WorkspaceStatsOut(BaseModel):
    workspace_id: uuid.UUID
    counts: dict[str, int]
    pipeline: dict[str, str]
    last_activity_at: datetime | None


# ---------------------------------------------------------------- activity
class ActivityItem(BaseModel):
    kind: str
    id: uuid.UUID
    title: str
    occurred_at: datetime
    workspace_id: uuid.UUID
    workspace_name: str


class RecentActivityOut(BaseModel):
    items: list[ActivityItem]


# ---------------------------------------------------------------- pages
PageType = Literal[
    "cover",
    "problem",
    "concept",
    "equation",
    "structure",
    "process",
    "experiment",
    "comparison",
    "application",
    "limitation",
    "summary",
    "custom",
]
BlockType = Literal[
    "text",
    "heading",
    "equation",
    "image",
    "chart",
    "table",
    "diagram",
    "video",
    "quote",
    "callout",
]


class PageOut(BaseModel):
    id: uuid.UUID
    deck_id: uuid.UUID
    workspace_id: uuid.UUID
    order_index: int
    page_type: str
    title: str
    summary: str | None
    speaker_notes: str | None
    status: str
    evidence_count: int
    version: int
    favorite: bool
    meta: dict[str, Any]


class PageFavoriteOut(BaseModel):
    page_id: uuid.UUID
    favorite: bool


class PageBlockOut(BaseModel):
    id: uuid.UUID
    page_id: uuid.UUID
    type: str
    order_index: int
    content: dict[str, Any]
    layout: dict[str, Any]
    source_span_id: uuid.UUID | None
    source_span: SourceSpanOut | None = None


class PageDetailOut(PageOut):
    blocks: list[PageBlockOut] = Field(default_factory=list)
    revision_count: int = 0
    comment_count: int = 0
    updated_at: datetime


class DeckOut(BaseModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    source_id: uuid.UUID | None
    source_version_id: uuid.UUID | None
    title: str
    template: str
    status: str
    version: int
    cover_page_id: uuid.UUID | None
    page_count: int = 0
    evidence_count: int = 0
    favorite_count: int = 0
    created_at: datetime
    updated_at: datetime


DeckTemplateName = Literal[
    "paper",
    "textbook",
    "video",
    "product",
    "device",
    "drawing",
    "ai_task",
    "custom",
]


class DeckCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, max_length=200)
    template: DeckTemplateName = "paper"
    source_id: uuid.UUID | None = None
    source_version_id: uuid.UUID | None = None
    auto_generate: bool = True


class DeckPatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    template: DeckTemplateName | None = None
    version: int | None = Field(default=None, ge=1)


class DeckGenerateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_id: uuid.UUID | None = None
    source_version_id: uuid.UUID | None = None
    title: str | None = Field(default=None, max_length=200)
    template: DeckTemplateName | None = None


class PageCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    page_type: PageType = "concept"
    summary: str | None = Field(default=None, max_length=2000)
    speaker_notes: str | None = Field(default=None, max_length=8000)
    order_index: int | None = Field(default=None, ge=0)


class PagePatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    page_type: PageType | None = None
    summary: str | None = Field(default=None, max_length=2000)
    speaker_notes: str | None = Field(default=None, max_length=8000)
    order_index: int | None = Field(default=None, ge=0)
    version: int | None = Field(default=None, ge=1)


class PageReorderIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    page_ids: list[uuid.UUID] = Field(min_length=1)
    version: int | None = Field(default=None, ge=1)


class BlockIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: BlockType
    order_index: int = Field(default=0, ge=0)
    content: dict[str, Any] = Field(default_factory=dict)
    layout: dict[str, Any] = Field(default_factory=dict)
    source_span_id: uuid.UUID | None = None


class BlocksReplaceIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: int | None = Field(default=None, ge=1)
    blocks: list[BlockIn] = Field(default_factory=list, max_length=100)


class BlockPatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: BlockType | None = None
    order_index: int | None = Field(default=None, ge=0)
    content: dict[str, Any] | None = None
    layout: dict[str, Any] | None = None
    source_span_id: uuid.UUID | None = None
    version: int | None = Field(default=None, ge=1)


class PageRevisionOut(BaseModel):
    id: uuid.UUID
    page_id: uuid.UUID
    revision_no: int
    created_by: uuid.UUID | None
    created_at: datetime
    title: str
    block_count: int


class PageRevertIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision_no: int = Field(ge=1)
    version: int | None = Field(default=None, ge=1)


class PageCommentCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: str = Field(min_length=1, max_length=4000)
    block_id: uuid.UUID | None = None
    anchor: dict[str, Any] = Field(default_factory=dict)


class PageCommentPatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: str | None = Field(default=None, min_length=1, max_length=4000)
    status: Literal["open", "resolved"] | None = None


class PageCommentOut(BaseModel):
    id: uuid.UUID
    page_id: uuid.UUID
    workspace_id: uuid.UUID
    user_id: uuid.UUID
    author_name: str
    block_id: uuid.UUID | None
    content: str
    anchor: dict[str, Any]
    status: str
    created_at: datetime
    updated_at: datetime


class ReadingProgressIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    page_id: uuid.UUID


class ReadingProgressOut(BaseModel):
    deck_id: uuid.UUID
    page_id: uuid.UUID | None
    page_index: int
    total_pages: int
    percent: int
    updated_at: datetime


class DeckPagesOut(BaseModel):
    deck: DeckOut
    pages: list[PageDetailOut]
    progress: ReadingProgressOut | None = None


class DeckGenerateOut(BaseModel):
    deck: DeckOut
    page_count: int
    source_version_id: uuid.UUID | None


class PageRegenerateOut(BaseModel):
    page: PageDetailOut
    revision_no: int


class PageRevisionListOut(BaseModel):
    items: list[PageRevisionOut]


# ---------------------------------------------------------------- datasets
class DatasetOut(ORMModel):
    id: uuid.UUID
    name: str
    provider: str | None
    homepage_url: str | None
    download_url: str | None
    license: str | None
    modalities: list[str]
    task: str | None
    size: str | None
    format: str | None
    quick_experiment: bool
    is_custom: bool
    paper_url: str | None
    updated_at: datetime
    # 以下字段来自来源元数据；缺失时保持 None/空列表，由前端如实显示。
    hub_id: str | None = None
    description: str | None = None
    task_categories: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    size_bytes: int | None = None
    access_restriction: str | None = None
    citation: str | None = None
    download_method: str | None = None
    downloads: int | None = None
    likes: int | None = None
    fetched_at: datetime | None = None
    quick_experiment_reason: str | None = None
    bookmarked: bool = False


class DatasetBookmarkOut(BaseModel):
    dataset_id: uuid.UUID
    bookmarked: bool


class AdminDatasetCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=300)
    provider: str | None = Field(default=None, max_length=120)
    homepage_url: str | None = Field(default=None, max_length=2000)
    download_url: str | None = Field(default=None, max_length=2000)
    license: str | None = Field(default=None, max_length=200)
    modalities: list[str] = Field(default_factory=list)
    task: str | None = Field(default=None, max_length=200)
    size: str | None = Field(default=None, max_length=120)
    format: str | None = Field(default=None, max_length=200)
    quick_experiment: bool = False
    paper_url: str | None = Field(default=None, max_length=2000)
    meta: dict[str, Any] = Field(default_factory=dict)


class AdminDatasetPatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=300)
    provider: str | None = Field(default=None, max_length=120)
    homepage_url: str | None = Field(default=None, max_length=2000)
    download_url: str | None = Field(default=None, max_length=2000)
    license: str | None = Field(default=None, max_length=200)
    modalities: list[str] | None = None
    task: str | None = Field(default=None, max_length=200)
    size: str | None = Field(default=None, max_length=120)
    format: str | None = Field(default=None, max_length=200)
    quick_experiment: bool | None = None
    paper_url: str | None = Field(default=None, max_length=2000)
    meta: dict[str, Any] | None = None


# ---------------------------------------------------------------- deck templates
class DeckTemplateOut(ORMModel):
    id: uuid.UUID
    workspace_id: uuid.UUID | None
    name: str
    source_type: str
    config: dict[str, Any]
    is_builtin: bool


# ---------------------------------------------------------------- channels
class ChannelScopes(BaseModel):
    model_config = ConfigDict(extra="forbid")

    qa_read: bool = True
    qa_write: bool = False
    notebook_read: bool = True
    notebook_write: bool = False
    research_trigger: bool = False


class ChannelOut(BaseModel):
    channel: str
    display_name: str
    available: bool
    configured: bool
    scopes_schema: ChannelScopes
    binding_count: int


class ChannelBindingCreateIn(BaseModel):
    external_user_id: str = Field(min_length=1, max_length=200)
    external_chat_id: str | None = None
    default_workspace_id: uuid.UUID | None = None
    scopes: ChannelScopes = Field(default_factory=ChannelScopes)
    credentials_ref: str | None = None


class ChannelBindingOut(ORMModel):
    id: uuid.UUID
    channel: str
    external_user_id: str
    external_chat_id: str | None
    default_workspace_id: uuid.UUID | None
    scopes: dict[str, Any]
    status: str
    created_at: datetime


# ---------------------------------------------------------------- simulations
class SimulationCapabilityOut(ORMModel):
    engine: str
    display_name: str
    available: bool
    requirements: dict[str, Any]
    network_allowed: bool
    filesystem_access: str
    notes: str | None


class FeasibilityIn(BaseModel):
    engine: str = "python"
    limits: dict[str, Any] = Field(default_factory=dict)


class FeasibilityOut(BaseModel):
    engine: str
    feasible: bool
    available: bool
    reasons: list[str]
    requirements: dict[str, Any]
    limits: dict[str, Any]


class SimulationCreateIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    engine: str = "python"
    source_id: uuid.UUID | None = None
    config: dict[str, Any] = Field(default_factory=dict)
    limits: dict[str, Any] = Field(default_factory=dict)


class SimulationRunOut(ORMModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    title: str
    engine: str
    status: str
    created_at: datetime


# ---------------------------------------------------------------- research
ResearchStatus = Literal["solved", "partial", "related", "none", "insufficient", "outdated"]
ResearchStance = Literal["supports", "partially_supports", "irrelevant", "contradicts"]
ResearchChannel = Literal["openalex", "crossref", "arxiv", "semantic_scholar"]


class ResearchIssueCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: str = Field(min_length=1, max_length=500)
    source_id: uuid.UUID | None = None
    page_id: uuid.UUID | None = None
    source_span_id: uuid.UUID | None = None
    status: ResearchStatus = "insufficient"
    conclusion: str | None = Field(default=None, max_length=4000)
    search_keywords: list[str] = Field(default_factory=list, max_length=10)


class ResearchIssuePatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: str | None = Field(default=None, min_length=1, max_length=500)
    status: ResearchStatus | None = None
    conclusion: str | None = Field(default=None, max_length=4000)
    status_rationale: str | None = Field(default=None, max_length=4000)
    search_keywords: list[str] | None = Field(default=None, max_length=10)
    adopt_suggestion: bool = False
    version: int | None = Field(default=None, ge=1)


class ResearchEvidenceOut(BaseModel):
    id: uuid.UUID
    issue_id: uuid.UUID
    source_type: str
    title: str
    url: str | None
    doi: str | None
    authors: list[str] = Field(default_factory=list)
    published_at: datetime | None = None
    venue: str | None = None
    abstract: str | None = None
    citations_count: int | None = None
    open_access: bool | None = None
    method: str | None = None
    stance: str
    confidence: float | None = None
    notes: str | None = None
    provider: str | None = None
    external_id: str | None = None
    keywords_matched: list[str] = Field(default_factory=list)
    search_run_id: uuid.UUID | None = None
    fetched_at: datetime | None = None
    created_at: datetime


class ResearchIssueOut(BaseModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    source_id: uuid.UUID | None
    page_id: uuid.UUID | None
    source_span_id: uuid.UUID | None
    question: str
    status: str
    conclusion: str | None
    confidence: float | None
    status_rationale: str | None
    suggested_status: str | None
    suggested_conclusion: str | None
    extraction_method: str
    extraction_note: str | None
    search_keywords: list[str]
    version: int
    last_checked_at: datetime | None
    next_check_at: datetime | None
    created_at: datetime
    updated_at: datetime
    evidence_counts: dict[str, int] = Field(default_factory=dict)
    search_run_count: int = 0


class ResearchIssueListOut(BaseModel):
    items: list[ResearchIssueOut]
    total: int
    status_counts: dict[str, int] = Field(default_factory=dict)


class ResearchExtractIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_id: uuid.UUID | None = None
    source_version_id: uuid.UUID | None = None
    max_issues: int = Field(default=6, ge=1, le=20)


class ResearchExtractSkipped(BaseModel):
    question: str
    reason: str


class ResearchExtractOut(BaseModel):
    method: str = "rule"
    note: str
    created: list[ResearchIssueOut] = Field(default_factory=list)
    skipped: list[ResearchExtractSkipped] = Field(default_factory=list)
    source_id: uuid.UUID
    source_version_id: uuid.UUID


class ResearchSearchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    keywords: list[str] = Field(default_factory=list, max_length=6)
    channels: list[ResearchChannel] = Field(
        default_factory=lambda: ["openalex", "crossref", "arxiv", "semantic_scholar"]
    )
    per_channel_limit: int = Field(default=5, ge=1, le=10)


class ResearchSearchRequestOut(BaseModel):
    channel: str
    keyword: str
    url: str
    status_code: int | None = None
    ok: bool = False
    result_count: int = 0
    elapsed_ms: int | None = None
    error: str | None = None


class ResearchSearchRunOut(BaseModel):
    id: uuid.UUID
    issue_id: uuid.UUID
    query: str
    keywords: list[str]
    channels: dict[str, Any]
    channel_stats: dict[str, Any]
    requests: list[dict[str, Any]]
    status: str
    result_count: int | None
    started_at: datetime | None
    finished_at: datetime | None
    error: dict[str, Any] | None
    created_at: datetime


class ResearchSuggestionOut(BaseModel):
    status: str | None
    conclusion: str | None
    rationale: str
    heuristic: str = "keyword_overlap"
    changed_automatically: bool = False


class ResearchSearchOut(BaseModel):
    run: ResearchSearchRunOut
    issue: ResearchIssueOut
    evidence: list[ResearchEvidenceOut]
    suggestion: ResearchSuggestionOut


class ResearchAskIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: str = Field(min_length=1, max_length=1000)


class ResearchAskCitation(BaseModel):
    evidence_id: uuid.UUID
    title: str
    url: str | None
    stance: str


class ResearchAskOut(BaseModel):
    answer: str
    model: str
    citations: list[ResearchAskCitation] = Field(default_factory=list)
    note: str | None = None


class ResearchRevisionOut(BaseModel):
    id: uuid.UUID
    issue_id: uuid.UUID
    revision_no: int
    created_by: uuid.UUID | None
    created_at: datetime
    snapshot: dict[str, Any]


class ResearchRevisionListOut(BaseModel):
    items: list[ResearchRevisionOut]


class ResearchRevertIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision_no: int = Field(ge=1)
    version: int | None = Field(default=None, ge=1)


class ResearchAskCapabilityOut(BaseModel):
    configured: bool
    model: str | None = None


# ---------------------------------------------------------------- capabilities / health
class CapabilityOut(BaseModel):
    name: str
    status: str
    detail: str


class CapabilitiesOut(BaseModel):
    items: list[CapabilityOut]


class ReadyOut(BaseModel):
    status: str
    components: dict[str, str]
    version: str


class HealthOut(BaseModel):
    status: str
    version: str


class ErrorDetail(BaseModel):
    code: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)
    request_id: str | None = None


class ErrorOut(BaseModel):
    error: ErrorDetail


class ChannelScopesValidator(BaseModel):
    scopes: ChannelScopes

    @field_validator("scopes")
    @classmethod
    def _at_least_one(cls, value: ChannelScopes) -> ChannelScopes:
        if not any(value.model_dump().values()):
            raise ValueError("至少需要一个读取或写入权限")
        return value


# ---------------------------------------------------------------- uploads / files
SourceType = Literal[
    "file",
    "paper_url",
    "web",
    "video",
    "audio",
    "text",
    "ai_conversation",
    "cad",
]


class FileOut(ORMModel):
    id: uuid.UUID
    workspace_id: uuid.UUID | None
    purpose: str
    original_name: str
    mime: str | None
    size_bytes: int
    sha256: str | None
    status: str
    created_at: datetime


class UploadInitIn(BaseModel):
    filename: str = Field(min_length=1, max_length=255)
    mime: str | None = None
    size_bytes: int = Field(ge=0)
    sha256: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")
    purpose: Literal["source", "attachment", "avatar"] = "source"


class UploadTargetOut(BaseModel):
    mode: Literal["api", "single"]
    method: str
    url: str
    headers: dict[str, str] = Field(default_factory=dict)
    expires_at: datetime


class UploadInitOut(BaseModel):
    file: FileOut
    upload: UploadTargetOut


class UploadCompleteIn(BaseModel):
    sha256: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")


# ---------------------------------------------------------------- sources
class SourceCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    file_id: uuid.UUID | None = None
    type: SourceType = "file"
    title: str | None = Field(default=None, max_length=300)
    origin_url: str | None = Field(default=None, max_length=2000)
    text: str | None = None
    license: str | None = Field(default=None, max_length=200)
    language: str | None = Field(default=None, max_length=40)
    meta: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _check_payload(self) -> SourceCreateIn:
        if self.type == "file" and self.file_id is None:
            raise ValueError("文件型资料需要提供 file_id")
        if self.type in {"web", "paper_url"}:
            if not self.origin_url:
                raise ValueError("链接型资料需要提供 origin_url")
            if not self.origin_url.lower().startswith(("http://", "https://")):
                raise ValueError("origin_url 必须是 http(s) 链接")
        if self.type == "text" and not (self.text and self.text.strip()):
            raise ValueError("文本型资料需要提供非空 text")
        return self


class SourceImportIn(SourceCreateIn):
    workspace_id: uuid.UUID | None = None


class SourceOut(ORMModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    owner_id: uuid.UUID
    type: str
    title: str
    status: str
    index_status: str
    current_version_id: uuid.UUID | None
    file_id: uuid.UUID | None
    origin_url: str | None
    license: str | None
    language: str | None
    error: dict[str, Any] | None
    meta: dict[str, Any]
    created_at: datetime
    updated_at: datetime


class SourceVersionOut(ORMModel):
    id: uuid.UUID
    source_id: uuid.UUID
    workspace_id: uuid.UUID
    version_no: int
    file_id: uuid.UUID | None
    sha256: str | None
    fetched_at: datetime
    parse_status: str
    created_at: datetime


class ParseArtifactOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    source_id: uuid.UUID
    source_version_id: uuid.UUID
    parser: str
    parser_version: str
    status: str
    page_count: int | None
    stats: dict[str, Any]
    warnings: list[Any]
    error: dict[str, Any] | None
    created_at: datetime


class SourceDetailOut(SourceOut):
    current_version: SourceVersionOut | None = None
    artifact: ParseArtifactOut | None = None
    outline: list[dict[str, Any]] = Field(default_factory=list)
    span_count: int = 0


class SourcePatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=300)
    license: str | None = Field(default=None, max_length=200)
    language: str | None = Field(default=None, max_length=40)
    meta: dict[str, Any] | None = None


class JobOut(ORMModel):
    id: uuid.UUID
    workspace_id: uuid.UUID | None
    type: str
    status: str
    stage: str | None
    progress: int
    attempts: int
    max_attempts: int
    payload: dict[str, Any]
    result: dict[str, Any] | None
    error: dict[str, Any] | None
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None


class SourceCreateOut(BaseModel):
    source: SourceOut
    job: JobOut


class SourceListOut(BaseModel):
    items: list[SourceOut]
    next_cursor: str | None = None
    has_more: bool = False


class JobListOut(BaseModel):
    items: list[JobOut]
    next_cursor: str | None = None
    has_more: bool = False


class ReparseIn(BaseModel):
    new_version: bool = False


class SourceSpanOut(ORMModel):
    id: uuid.UUID
    source_id: uuid.UUID
    source_version_id: uuid.UUID
    workspace_id: uuid.UUID
    kind: str
    locator: dict[str, Any]
    quote: str | None
    hash: str | None
    confidence: float | None
    created_at: datetime


class SourceSpanListOut(BaseModel):
    items: list[SourceSpanOut]
    next_cursor: str | None = None
    has_more: bool = False


# ---------------------------------------------------------------- mindmaps
MindmapLayout = Literal["structured", "free"]
NodeType = Literal[
    "center",
    "topic",
    "subtopic",
    "free",
    "summary",
    "concept",
    "proposition",
    "equation",
    "process",
    "chart",
    "source",
    "issue",
    "finding",
    "simulation",
]
RelationType = Literal[
    "contains",
    "prerequisite",
    "causes",
    "contrasts",
    "applies_to",
    "evidence_for",
    "contradicts",
    "related_to",
    "custom",
]
Mastery = Literal["unread", "fuzzy", "understood", "teachable"]


class MindmapCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    layout: MindmapLayout = "structured"
    source_id: uuid.UUID | None = None
    deck_id: uuid.UUID | None = None
    root_title: str | None = Field(default=None, max_length=200)


class MindmapPatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    layout: MindmapLayout | None = None
    version: int | None = Field(default=None, ge=1)


class MindmapNodePageRef(BaseModel):
    id: uuid.UUID
    title: str
    order_index: int
    deck_id: uuid.UUID


class MindmapNodeSpanRef(BaseModel):
    id: uuid.UUID
    source_id: uuid.UUID
    kind: str
    quote: str | None
    locator: dict[str, Any]


class MindmapNodeOut(BaseModel):
    id: uuid.UUID
    map_id: uuid.UUID
    workspace_id: uuid.UUID
    parent_id: uuid.UUID | None
    node_type: str
    title: str
    content: str | None
    page_id: uuid.UUID | None
    source_span_id: uuid.UUID | None
    x: float | None
    y: float | None
    style: dict[str, Any]
    collapsed: bool
    order_index: int
    mastery: str
    tags: list[str] = Field(default_factory=list)
    link: str | None = None
    color: str | None = None
    page: MindmapNodePageRef | None = None
    source_span: MindmapNodeSpanRef | None = None
    created_at: datetime
    updated_at: datetime


class MindmapEdgeOut(ORMModel):
    id: uuid.UUID
    map_id: uuid.UUID
    workspace_id: uuid.UUID
    from_node_id: uuid.UUID
    to_node_id: uuid.UUID
    relation_type: str
    label: str | None
    style: dict[str, Any]
    created_at: datetime


class MindmapOut(ORMModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    source_id: uuid.UUID | None
    deck_id: uuid.UUID | None
    title: str
    layout: str
    version: int
    node_count: int = 0
    edge_count: int = 0
    created_at: datetime
    updated_at: datetime


class MindmapGraphOut(BaseModel):
    map: MindmapOut
    nodes: list[MindmapNodeOut]
    edges: list[MindmapEdgeOut]
    version: int
    latest_revision_no: int
    can_generate: bool = False
    capabilities: dict[str, str] = Field(default_factory=dict)
    temp_ids: dict[str, uuid.UUID] = Field(default_factory=dict)


class MindmapNodeCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    parent_id: uuid.UUID | None = None
    node_type: NodeType = "topic"
    title: str = Field(min_length=1, max_length=300)
    content: str | None = None
    page_id: uuid.UUID | None = None
    source_span_id: uuid.UUID | None = None
    x: float | None = None
    y: float | None = None
    style: dict[str, Any] = Field(default_factory=dict)
    collapsed: bool = False
    mastery: Mastery = "unread"
    order_index: int | None = None
    color: str | None = Field(default=None, max_length=40)
    tags: list[str] | None = None
    link: str | None = Field(default=None, max_length=2000)
    version: int | None = Field(default=None, ge=1)


class MindmapNodePatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=300)
    content: str | None = None
    node_type: NodeType | None = None
    page_id: uuid.UUID | None = None
    source_span_id: uuid.UUID | None = None
    x: float | None = None
    y: float | None = None
    style: dict[str, Any] | None = None
    collapsed: bool | None = None
    mastery: Mastery | None = None
    color: str | None = Field(default=None, max_length=40)
    tags: list[str] | None = None
    link: str | None = Field(default=None, max_length=2000)
    version: int | None = Field(default=None, ge=1)


class MindmapNodeMoveIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    parent_id: uuid.UUID | None = None
    order_index: int | None = Field(default=None, ge=0)
    x: float | None = None
    y: float | None = None
    version: int | None = Field(default=None, ge=1)


class MindmapEdgeCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    from_node_id: uuid.UUID
    to_node_id: uuid.UUID
    relation_type: RelationType = "related_to"
    label: str | None = Field(default=None, max_length=200)
    style: dict[str, Any] = Field(default_factory=dict)
    version: int | None = Field(default=None, ge=1)


class MindmapEdgePatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    relation_type: RelationType | None = None
    label: str | None = Field(default=None, max_length=200)
    style: dict[str, Any] | None = None
    version: int | None = Field(default=None, ge=1)


class MindmapRevisionOut(BaseModel):
    id: uuid.UUID
    map_id: uuid.UUID
    revision_no: int
    created_by: uuid.UUID | None
    created_at: datetime
    node_count: int
    edge_count: int


class MindmapRevisionListOut(BaseModel):
    items: list[MindmapRevisionOut]


class MindmapRevertIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision_no: int = Field(ge=1)
    version: int | None = Field(default=None, ge=1)


class MindmapBatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: int | None = Field(default=None, ge=1)
    operations: list[dict[str, Any]] = Field(min_length=1, max_length=200)


# ---------------------------------------------------------------- notebooks
NoteBlockType = Literal[
    "note",
    "equation",
    "qa",
    "conclusion",
    "chart",
    "simulation",
    "citation",
    "node",
    "image",
    "divider",
]
NoteRecipe = Literal[
    "summary_card",
    "equation_card",
    "qa_card",
    "conclusion_card",
    "chart_card",
    "simulation_card",
    "citation_card",
    "node_card",
    "image_card",
    "divider",
]
NotebookCollectType = Literal[
    "page_block",
    "page",
    "mindmap_node",
    "note",
    "qa_message",
    "citation",
    "chart",
    "equation",
    "source_span",
    "simulation",
]


class NotebookCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    first_page_title: str | None = Field(default=None, max_length=200)


class NotebookPatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    version: int | None = Field(default=None, ge=1)


class NotebookOut(BaseModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    user_id: uuid.UUID
    title: str
    description: str | None
    version: int
    entry_count: int = 0
    tags: list[str] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class NotebookPageCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    parent_id: uuid.UUID | None = None
    order_index: int | None = Field(default=None, ge=0)


class NotebookPagePatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    parent_id: uuid.UUID | None = None
    order_index: int | None = Field(default=None, ge=0)


class NotebookPageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    notebook_id: uuid.UUID
    workspace_id: uuid.UUID
    parent_id: uuid.UUID | None
    title: str
    order_index: int
    created_at: datetime
    updated_at: datetime


class NoteSourceOut(BaseModel):
    kind: str
    label: str
    ref_type: str | None = None
    ref_id: uuid.UUID | None = None
    source_span_id: uuid.UUID | None = None
    href: str | None = None
    workspace_href: str | None = None


class NoteBlockOut(BaseModel):
    id: uuid.UUID
    notebook_page_id: uuid.UUID
    workspace_id: uuid.UUID
    block_type: str
    recipe: str | None
    order_index: int
    title: str
    content: dict[str, Any]
    tags: list[str]
    ref_type: str | None
    ref_id: uuid.UUID | None
    source_span_id: uuid.UUID | None
    source_span: SourceSpanOut | None = None
    source: NoteSourceOut | None = None
    created_at: datetime
    updated_at: datetime


class NoteTocItem(BaseModel):
    key: str
    label: str
    block_ids: list[uuid.UUID]
    order_index: int


class NotebookDetailOut(NotebookOut):
    pages: list[NotebookPageOut] = Field(default_factory=list)
    blocks: list[NoteBlockOut] = Field(default_factory=list)
    toc: list[NoteTocItem] = Field(default_factory=list)


class NotebookCollectTarget(BaseModel):
    model_config = ConfigDict(extra="forbid")

    page_id: uuid.UUID | None = None
    position: Literal["end", "new_section", "after_block", "replace_block"] = "end"
    anchor_block_id: uuid.UUID | None = None
    new_page_title: str | None = Field(default=None, max_length=200)


class NotebookCollectItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: NotebookCollectType
    id: uuid.UUID | None = None
    content: dict[str, Any] = Field(default_factory=dict)
    source_span_id: uuid.UUID | None = None
    tags: list[str] = Field(default_factory=list)


class NotebookCollectIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    target: NotebookCollectTarget = Field(default_factory=NotebookCollectTarget)
    items: list[NotebookCollectItem] = Field(min_length=1, max_length=50)
    auto_layout: bool = True


class NotebookCollectOut(BaseModel):
    created_blocks: list[NoteBlockOut]
    warnings: list[str] = Field(default_factory=list)
    page_id: uuid.UUID | None = None
    notebook_version: int


class NoteBlockCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    block_type: NoteBlockType = "note"
    title: str | None = Field(default=None, max_length=300)
    content: dict[str, Any] = Field(default_factory=dict)
    tags: list[str] = Field(default_factory=list)
    recipe: NoteRecipe | None = None
    order_index: int | None = Field(default=None, ge=0)
    source_span_id: uuid.UUID | None = None


class NoteBlockPatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, max_length=300)
    content: dict[str, Any] | None = None
    tags: list[str] | None = None
    block_type: NoteBlockType | None = None
    recipe: NoteRecipe | None = None
    order_index: int | None = Field(default=None, ge=0)
    notebook_page_id: uuid.UUID | None = None
    source_span_id: uuid.UUID | None = None


class NoteBlockReorderIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    block_ids: list[uuid.UUID] = Field(min_length=1)


class NotebookSearchHit(BaseModel):
    block_id: uuid.UUID
    page_id: uuid.UUID
    page_title: str
    block_type: str
    title: str
    snippet: str
    tags: list[str]


class NotebookSearchOut(BaseModel):
    query: str
    items: list[NotebookSearchHit]
    total: int


class NotebookExportIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    format: Literal["markdown", "md"] = "markdown"


class NotebookExportOut(BaseModel):
    filename: str
    content: str
    block_count: int


# ---------------------------------------------------------------- memory
MemoryCategory = Literal[
    "preference",
    "goal",
    "workspace_knowledge",
    "learning_history",
    "common_error",
    "resolved_issue",
    "unresolved_issue",
    "saved_highlight",
    "ai_knowledge",
    "note",
]
MemoryScope = Literal["account", "workspace"]
MemorySurface = Literal["qa", "explain", "research", "notebook", "learning", "settings"]


class MemorySourceOut(BaseModel):
    kind: str
    label: str
    href: str | None = None
    workspace_id: uuid.UUID | None = None
    workspace_name: str | None = None
    ref_id: uuid.UUID | None = None


class MemoryFactCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    scope: MemoryScope = "workspace"
    workspace_id: uuid.UUID | None = None
    category: MemoryCategory = "saved_highlight"
    content: str = Field(min_length=1, max_length=4000)
    confidence: float | None = Field(default=None, ge=0, le=1)
    locked: bool = True
    evidence_refs: list[dict[str, Any]] = Field(default_factory=list)

    @model_validator(mode="after")
    def _check_scope(self) -> MemoryFactCreateIn:
        if self.scope == "workspace" and self.workspace_id is None:
            raise ValueError("工作区级记忆必须提供 workspace_id")
        if self.scope == "account" and self.workspace_id is not None:
            raise ValueError("账号级记忆不能绑定 workspace_id")
        return self


class MemoryFactPatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: str | None = Field(default=None, min_length=1, max_length=4000)
    category: MemoryCategory | None = None
    confidence: float | None = Field(default=None, ge=0, le=1)
    locked: bool | None = None


class MemoryFactOut(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    workspace_id: uuid.UUID | None
    workspace_name: str | None
    scope: str
    category: str
    content: str
    confidence: float | None
    locked: bool
    origin: Literal["user", "auto"]
    status: str
    evidence_refs: list[dict[str, Any]]
    sources: list[MemorySourceOut] = Field(default_factory=list)
    last_verified_at: datetime | None
    created_at: datetime
    updated_at: datetime


class MemoryFactListOut(BaseModel):
    items: list[MemoryFactOut]
    total: int
    counts: dict[str, int] = Field(default_factory=dict)


class MemoryEventOut(BaseModel):
    id: uuid.UUID
    workspace_id: uuid.UUID | None
    workspace_name: str | None
    surface: str
    event_type: str
    payload: dict[str, Any]
    occurred_at: datetime
    created_at: datetime
    layer: Literal["l1"] = "l1"
    short_term: bool = True


class MemoryEventListOut(BaseModel):
    items: list[MemoryEventOut]
    total: int


class MemoryProfileOut(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    content: dict[str, Any]
    version: int
    preferences: list[str] = Field(default_factory=list)
    goals: list[str] = Field(default_factory=list)
    summary: str | None = None
    evidence_refs: list[dict[str, Any]]
    updated_at: datetime


class MemoryProfilePatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    preferences: list[str] | None = Field(default=None, max_length=30)
    goals: list[str] | None = Field(default=None, max_length=30)
    summary: str | None = Field(default=None, max_length=2000)


class MemoryOverviewOut(BaseModel):
    facts: int
    locked_facts: int
    auto_facts: int
    events: int
    by_category: dict[str, int]
    by_scope: dict[str, int]
    by_workspace: dict[str, int]
    llm_configured: bool
    embedding_configured: bool


class MemorySessionOut(BaseModel):
    items: list[MemoryEventOut]
    since: datetime | None
    note: str


class MemoryIngestIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    workspace_id: uuid.UUID
    include_sources: bool = True
    include_pages: bool = True
    include_notes: bool = True
    include_issues: bool = True


class MemoryIngestOut(BaseModel):
    workspace_id: uuid.UUID
    created: int
    skipped: int
    facts: list[MemoryFactOut] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class MemoryConsolidatePreviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    workspace_id: uuid.UUID | None = None
    scope: MemoryScope | None = None
    similarity_threshold: float = Field(default=0.86, ge=0.6, le=1.0)


class MemoryConsolidationOpOut(BaseModel):
    op: Literal["merge", "expire", "review_required"]
    fact_ids: list[uuid.UUID] = Field(default_factory=list)
    result: str | None = None
    reason: str
    similarity: float | None = None
    locked_ids: list[uuid.UUID] = Field(default_factory=list)
    facts: list[MemoryFactOut] = Field(default_factory=list)
    auto_applicable: bool = True


class MemoryConsolidatePreviewOut(BaseModel):
    preview_id: uuid.UUID
    operations: list[MemoryConsolidationOpOut]
    requires_confirmation: bool = True
    scope: str | None
    workspace_id: uuid.UUID | None
    locked_candidates: int = 0


class MemoryConsolidateApplyIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    preview_id: uuid.UUID


class MemoryConsolidationResultOut(BaseModel):
    op: str
    fact_ids: list[uuid.UUID] = Field(default_factory=list)
    merged_fact_id: uuid.UUID | None = None
    merged_is_source: bool = False
    status: str
    message: str


class MemoryConsolidateApplyOut(BaseModel):
    preview_id: uuid.UUID
    applied: int
    skipped: int
    results: list[MemoryConsolidationResultOut]
    facts: list[MemoryFactOut] = Field(default_factory=list)


class MemoryConsolidateRevertIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    preview_id: uuid.UUID


class MemoryConsolidateRevertOut(BaseModel):
    preview_id: uuid.UUID
    reverted: int
    skipped: int
    messages: list[str] = Field(default_factory=list)


class MemoryExportOut(BaseModel):
    filename: str
    content: str
    fact_count: int
    event_count: int


class MemorySummarizeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    scope: MemoryScope | None = None
    workspace_id: uuid.UUID | None = None
    limit: int = Field(default=40, ge=1, le=200)


class MemorySummarizeOut(BaseModel):
    summary: str
    model: str
    fact_count: int
    fact_id: uuid.UUID | None = None


class MemoryClearOut(BaseModel):
    workspace_id: uuid.UUID
    deleted_facts: int
    deleted_events: int


# ---------------------------------------------------------------- knowledge base
class KnowledgeStatusOut(BaseModel):
    workspace_id: uuid.UUID | None
    sources: int
    sources_ready: int
    pages: int
    notes: int
    memory_facts: int
    duplicate_groups: int
    embedding_configured: bool
    index_status: dict[str, int] = Field(default_factory=dict)


class KnowledgeItemOut(BaseModel):
    id: str
    kind: Literal["source", "page", "note", "memory"]
    ref_id: uuid.UUID
    workspace_id: uuid.UUID
    workspace_name: str
    title: str
    snippet: str
    href: str
    tags: list[str] = Field(default_factory=list)
    updated_at: datetime
    source_id: uuid.UUID | None = None
    page_id: uuid.UUID | None = None


class KnowledgeDuplicateItemOut(BaseModel):
    id: str
    kind: str
    title: str
    snippet: str


class KnowledgeDuplicateGroupOut(BaseModel):
    key: str
    title: str
    similarity: float
    suggestion: str
    items: list[KnowledgeDuplicateItemOut]


class KnowledgeLinkOut(BaseModel):
    from_id: str
    to_id: str
    relation: str
    reason: str


class KnowledgeSearchOut(BaseModel):
    query: str
    workspace_id: uuid.UUID | None
    items: list[KnowledgeItemOut]
    total: int
    duplicate_groups: list[KnowledgeDuplicateGroupOut] = Field(default_factory=list)
    status: KnowledgeStatusOut


class KnowledgeGraphOut(BaseModel):
    items: list[KnowledgeItemOut]
    links: list[KnowledgeLinkOut]
    status: KnowledgeStatusOut


class KnowledgeSummaryOut(BaseModel):
    summary: str
    model: str
    item_count: int
