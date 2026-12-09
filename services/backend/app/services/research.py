"""Research problem ledger: rule-based extraction, real academic search, evidence matrix.

Design notes for this first version:

* Issue extraction is intentionally rule based. It locates "limitation" / "future
  work" sections in real parse spans and keeps the original sentence. The
  ``extraction_method`` field is always ``"rule"`` so it is never mistaken for a
  model conclusion.
* Search runs call four public academic APIs without any API key (OpenAlex,
  Crossref, arXiv, Semantic Scholar). Every request URL, keyword and per-channel
  status is persisted, including zero-result and failed channels. An empty result
  is never treated as proof that the direction is new.
* Evidence stance is a keyword-overlap heuristic. Its explanation is stored on
  each evidence row so the reader can judge it.
* Suggestions never change the human-owned issue status; the client must adopt
  them explicitly.
"""

from __future__ import annotations

import asyncio
import re
import uuid
from datetime import UTC, date, datetime, time
from typing import Any
from urllib.parse import urlencode
from xml.etree import ElementTree

import httpx
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.errors import (
    AppError,
    CapabilityUnavailable,
    Conflict,
    NotFound,
    VersionConflict,
)
from app.deps import require_workspace
from app.llm.base import Message
from app.llm.registry import get_registry
from app.models import (
    ResearchEvidence,
    ResearchIssue,
    ResearchIssueRevision,
    ResearchSearchRun,
    Source,
    SourceSpan,
    SourceVersion,
    User,
)
from app.schemas import (
    ResearchAskCitation,
    ResearchAskOut,
    ResearchEvidenceOut,
    ResearchExtractOut,
    ResearchExtractSkipped,
    ResearchIssueOut,
    ResearchRevisionOut,
    ResearchSearchOut,
    ResearchSearchRequestOut,
    ResearchSearchRunOut,
    ResearchSuggestionOut,
)

ALLOWED_STATUSES = {"solved", "partial", "related", "none", "insufficient", "outdated"}
STATUS_LABELS = {
    "solved": "已有方案可解决",
    "partial": "部分解决",
    "related": "有成果但不直接适用",
    "none": "暂未发现可靠方案",
    "insufficient": "证据不足",
    "outdated": "已有成果但可能过时",
}
STANCES = ("supports", "partially_supports", "irrelevant", "contradicts")
CHANNELS = ("openalex", "crossref", "arxiv", "semantic_scholar")
MAX_KEYWORDS = 6
MAX_QUERIES = 3
HTTP_TIMEOUT = settings.research_http_timeout_seconds
USER_AGENT = "KnowledgeBaseResearchBot/1.0 (research module; contact: local-user)"

STOPWORDS = {
    "the", "and", "for", "with", "from", "that", "this", "these", "those", "into",
    "using", "used", "use", "based", "their", "there", "have", "has", "are", "was",
    "were", "will", "can", "could", "should", "would", "may", "might", "not", "but",
    "however", "also", "such", "than", "then", "them", "they", "our", "its", "it",
    "is", "of", "to", "in", "on", "by", "as", "at", "an", "or", "be", "we", "you",
    "which", "while", "more", "most", "some", "all", "any", "each", "other",
}

LIMITATION_HEADING = re.compile(
    r"(limitation|future work|future research|future direction|future perspective|"
    r"discussion and limitation|局限|不足|未来工作|未来研究|后续工作|展望|讨论与局限)",
    re.IGNORECASE,
)
LIMITATION_CUE = re.compile(
    r"(limitation|limited|future work|future research|future direction|we leave|"
    r"not (well|fully|able)|fail(s|ed)? to|cannot|can not|does not|do not|"
    r"remain(s)? (un|a)|局限|不足|尚未|未来工作|未来研究|后续工作|有待|无法|难以|"
    r"限制|缺乏|尚未解决)",
    re.IGNORECASE,
)
NEGATIVE_CUE = re.compile(
    r"(negative result|no improvement|does not improve|fails? to|contradict|"
    r"worse than|no significant|无效|未能提升)",
    re.IGNORECASE,
)
CONNECTOR_PREFIX = re.compile(
    r"^(however|but|yet|nevertheless|moreover|furthermore|in addition|此外|然而|但是|同时)[,，\s]+",
    re.IGNORECASE,
)
TRUNCATED_ENDINGS = {
    "the", "of", "a", "an", "and", "or", "to", "in", "on", "for", "with", "by",
    "as", "at", "from", "that", "which", "is", "are", "was", "were", "be", "we",
    "our", "this", "these", "those", "its", "their", "than", "into", "using",
    "based", "such", "both", "can", "will",
}
MAX_SECTION_PARAGRAPHS = 10
MAX_SECTION_CHARS = 3600


def _now() -> datetime:
    return datetime.now(UTC)


def _clean(text: str | None) -> str:
    if not text:
        return ""
    return re.sub(r"\s+", " ", text).strip()


def _pos(span: SourceSpan) -> tuple[int, int, int]:
    loc = span.locator or {}
    page = int(loc.get("page") or 0)
    paragraph = int(loc.get("paragraph") or loc.get("line") or loc.get("index") or 0)
    bbox = loc.get("bbox") or [0, 0, 0, 0]
    try:
        y = -float(bbox[1] or 0)
    except (TypeError, ValueError):
        y = 0.0
    return (page, paragraph, int(y))


def _page_of(span: SourceSpan) -> int | None:
    value = (span.locator or {}).get("page")
    return int(value) if value not in (None, "") else None


def _is_heading(span: SourceSpan) -> bool:
    return span.kind == "text" and (span.locator or {}).get("role") == "heading"


def _is_paragraph(span: SourceSpan) -> bool:
    return span.kind == "text" and (span.locator or {}).get("role") != "heading"


def _is_reference_span(span: SourceSpan) -> bool:
    locator = span.locator or {}
    if locator.get("section") == "references":
        return True
    quote = (span.quote or "").lower()
    return "doi.org/" in quote or "arxiv preprint" in quote or "http://dx.doi" in quote


# --------------------------------------------------------------------------- serialization
def _float(value: Any) -> float | None:
    if value is None:
        return None
    try:
        return round(float(value), 4)
    except (TypeError, ValueError):
        return None


def _as_datetime(value: Any) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value
    if isinstance(value, date):
        return datetime.combine(value, time.min)
    return None


def evidence_out(row: ResearchEvidence) -> ResearchEvidenceOut:
    return ResearchEvidenceOut(
        id=row.id,
        issue_id=row.issue_id,
        source_type=row.source_type,
        title=row.title,
        url=row.url,
        doi=row.doi,
        authors=list(row.authors or []),
        published_at=_as_datetime(row.published_at),
        venue=row.venue,
        abstract=row.abstract,
        citations_count=row.citations_count,
        open_access=row.open_access,
        method=row.method,
        stance=row.stance,
        confidence=_float(row.confidence),
        notes=row.notes,
        provider=row.provider,
        external_id=row.external_id,
        keywords_matched=list(row.keywords_matched or []),
        search_run_id=row.search_run_id,
        fetched_at=row.fetched_at,
        created_at=row.created_at,
    )


async def _evidence_counts(db: AsyncSession, issue_id: uuid.UUID) -> dict[str, int]:
    rows = (
        await db.execute(
            select(ResearchEvidence.stance, func.count())
            .where(ResearchEvidence.issue_id == issue_id)
            .group_by(ResearchEvidence.stance)
        )
    ).all()
    counts = {stance: 0 for stance in STANCES}
    for stance, count in rows:
        counts[stance] = int(count)
    return counts


async def issue_out(db: AsyncSession, issue: ResearchIssue) -> ResearchIssueOut:
    # ``updated_at`` uses a server-side onupdate expression; refresh so serialization
    # never triggers implicit lazy IO outside an await context.
    await db.refresh(issue)
    counts = await _evidence_counts(db, issue.id)
    run_count = int(
        await db.scalar(
            select(func.count()).select_from(ResearchSearchRun).where(
                ResearchSearchRun.issue_id == issue.id
            )
        )
        or 0
    )
    return ResearchIssueOut(
        id=issue.id,
        workspace_id=issue.workspace_id,
        source_id=issue.source_id,
        page_id=issue.page_id,
        source_span_id=issue.source_span_id,
        question=issue.question,
        status=issue.status,
        conclusion=issue.conclusion,
        confidence=_float(issue.confidence),
        status_rationale=issue.status_rationale,
        suggested_status=issue.suggested_status,
        suggested_conclusion=issue.suggested_conclusion,
        extraction_method=issue.extraction_method,
        extraction_note=issue.extraction_note,
        search_keywords=list(issue.search_keywords or []),
        version=issue.version,
        last_checked_at=issue.last_checked_at,
        next_check_at=issue.next_check_at,
        created_at=issue.created_at,
        updated_at=issue.updated_at,
        evidence_counts=counts,
        search_run_count=run_count,
    )


def run_out(run: ResearchSearchRun) -> ResearchSearchRunOut:
    return ResearchSearchRunOut(
        id=run.id,
        issue_id=run.issue_id,
        query=run.query,
        keywords=list(run.keywords or []),
        channels=run.channels or {},
        channel_stats=run.channel_stats or {},
        requests=list(run.requests or []),
        status=run.status,
        result_count=run.result_count,
        started_at=run.started_at,
        finished_at=run.finished_at,
        error=run.error,
        created_at=run.created_at,
    )


def revision_out(row: ResearchIssueRevision) -> ResearchRevisionOut:
    return ResearchRevisionOut(
        id=row.id,
        issue_id=row.issue_id,
        revision_no=row.revision_no,
        created_by=row.created_by,
        created_at=row.created_at,
        snapshot=row.snapshot or {},
    )


def _snapshot(issue: ResearchIssue) -> dict[str, Any]:
    return {
        "question": issue.question,
        "status": issue.status,
        "conclusion": issue.conclusion,
        "status_rationale": issue.status_rationale,
        "suggested_status": issue.suggested_status,
        "suggested_conclusion": issue.suggested_conclusion,
        "search_keywords": list(issue.search_keywords or []),
        "confidence": _float(issue.confidence),
        "version": issue.version,
        "last_checked_at": issue.last_checked_at.isoformat() if issue.last_checked_at else None,
        "next_check_at": issue.next_check_at.isoformat() if issue.next_check_at else None,
        "extraction_method": issue.extraction_method,
        "extraction_note": issue.extraction_note,
    }


async def _add_revision(db: AsyncSession, issue: ResearchIssue, user_id: uuid.UUID | None) -> None:
    latest = await db.scalar(
        select(func.max(ResearchIssueRevision.revision_no)).where(
            ResearchIssueRevision.issue_id == issue.id
        )
    )
    db.add(
        ResearchIssueRevision(
            issue_id=issue.id,
            workspace_id=issue.workspace_id,
            revision_no=int(latest or 0) + 1,
            snapshot=_snapshot(issue),
            created_by=user_id,
        )
    )
    await db.flush()


# --------------------------------------------------------------------------- validation helpers
async def require_issue(db: AsyncSession, user: User, issue_id: uuid.UUID) -> ResearchIssue:
    issue = await db.scalar(
        select(ResearchIssue).where(
            ResearchIssue.id == issue_id, ResearchIssue.deleted_at.is_(None)
        )
    )
    if issue is None:
        raise NotFound("研究问题不存在或无权访问", code="research_issue_not_found")
    await require_workspace(db, user, issue.workspace_id)
    return issue


async def _resolve_source_version(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    source_id: uuid.UUID | None,
    source_version_id: uuid.UUID | None,
) -> tuple[Source, SourceVersion]:
    version: SourceVersion | None = None
    if source_version_id is not None:
        version = await db.get(SourceVersion, source_version_id)
        if version is None or version.workspace_id != workspace_id:
            raise NotFound("资料版本不存在或无权访问", code="version_not_found")
        source = await db.get(Source, version.source_id)
        source_id = version.source_id
    elif source_id is not None:
        source = await db.get(Source, source_id)
    else:
        raise AppError(
            "需要提供 source_id 或 source_version_id",
            code="invalid_request",
            status_code=422,
        )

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
        raise Conflict("资料版本尚未解析完成，暂时无法提取问题", code="source_not_parsed")
    return source, version


# --------------------------------------------------------------------------- rule extraction
def _sentences(text: str) -> list[str]:
    cleaned = _clean(text)
    if not cleaned:
        return []
    parts = re.split(r"(?<=[.!?。！？])\s+|(?<=[。！？])", cleaned)
    return [p.strip() for p in parts if p and p.strip()]


def _to_question(sentence: str) -> str:
    text = CONNECTOR_PREFIX.sub("", _clean(sentence)).strip()
    return text[:500]


def _looks_truncated(sentence: str) -> bool:
    """Reject parse fragments such as "... details of the" that end mid-sentence."""
    cleaned = _clean(sentence).rstrip("\"'\u201d\u2019)]}")
    if not cleaned:
        return True
    if cleaned.endswith((".", "!", "?", "。", "！", "？")):
        return False
    words = re.findall(r"[a-zA-Z]+", cleaned.lower())
    return bool(words) and words[-1] in TRUNCATED_ENDINGS


def _section_candidates(spans: list[SourceSpan]) -> list[dict[str, Any]]:
    """Collect limitation sentences under limitation/future-work headings."""
    candidates: list[dict[str, Any]] = []
    for index, span in enumerate(spans):
        if not _is_heading(span):
            continue
        heading = _clean(span.quote)
        if not LIMITATION_HEADING.search(heading):
            continue
        level = int((span.locator or {}).get("level") or 1)
        paragraphs: list[SourceSpan] = []
        chars = 0
        for follow in spans[index + 1 :]:
            if _is_heading(follow):
                follow_level = int((follow.locator or {}).get("level") or 1)
                if follow_level <= level:
                    break
                continue
            if not _is_paragraph(follow):
                continue
            quote = _clean(follow.quote)
            if not quote:
                continue
            paragraphs.append(follow)
            chars += len(quote)
            if len(paragraphs) >= MAX_SECTION_PARAGRAPHS or chars >= MAX_SECTION_CHARS:
                break

        for para in paragraphs:
            if _is_reference_span(para):
                continue
            for sentence in _sentences(para.quote or ""):
                if len(sentence) < 30 or len(sentence) > 600:
                    continue
                if _looks_truncated(sentence) or not LIMITATION_CUE.search(sentence):
                    continue
                candidates.append(
                    {
                        "question": _to_question(sentence),
                        "source_span_id": para.id,
                        "page": _page_of(para),
                        "heading": heading,
                        "origin": f"第 {_page_of(para) or '-'} 页「{heading}」段落的原句",
                    }
                )
    return candidates


def _fallback_candidates(spans: list[SourceSpan]) -> list[dict[str, Any]]:
    candidates: list[dict[str, Any]] = []
    for span in spans:
        if not _is_paragraph(span) or _is_reference_span(span):
            continue
        for sentence in _sentences(span.quote or ""):
            if len(sentence) < 40 or len(sentence) > 600:
                continue
            if _looks_truncated(sentence) or not LIMITATION_CUE.search(sentence):
                continue
            candidates.append(
                {
                    "question": _to_question(sentence),
                    "source_span_id": span.id,
                    "page": _page_of(span),
                    "heading": None,
                    "origin": f"第 {_page_of(span) or '-'} 页正文中的原句（全文规则扫描）",
                }
            )
    return candidates


def rule_extract_issues(
    spans: list[SourceSpan], max_issues: int
) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
    ordered = sorted(spans, key=_pos)
    candidates = _section_candidates(ordered)
    if not candidates:
        candidates = _fallback_candidates(ordered)

    seen: set[str] = set()
    picked: list[dict[str, Any]] = []
    skipped: list[dict[str, str]] = []
    for candidate in candidates:
        question = candidate["question"]
        key = re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", question.lower())
        if not key:
            continue
        if key in seen:
            skipped.append({"question": question, "reason": "同一资料内重复句子"})
            continue
        seen.add(key)
        if len(picked) >= max_issues:
            skipped.append({"question": question, "reason": "超过本次提取数量上限"})
            continue
        picked.append(candidate)
    return picked, skipped


# --------------------------------------------------------------------------- keywords / stance
def _tokenize(text: str | None) -> list[str]:
    if not text:
        return []
    tokens = re.findall(r"[a-zA-Z][a-zA-Z0-9\-]{2,}", text)
    return [token.lower() for token in tokens if token.lower() not in STOPWORDS]


def build_keywords(question: str, limit: int = MAX_KEYWORDS) -> list[str]:
    tokens = _tokenize(question)
    seen: list[str] = []
    for token in tokens:
        if token not in seen:
            seen.append(token)
        if len(seen) >= limit:
            break
    return seen


def build_queries(question: str, keywords: list[str]) -> list[str]:
    queries: list[str] = []
    cleaned = _clean(question).rstrip("?.。 ").strip()
    if cleaned:
        queries.append(cleaned[:200])
    if keywords:
        joined = " ".join(keywords[:MAX_KEYWORDS])
        if joined:
            queries.append(joined[:200])
    if len(keywords) >= 3:
        short = " ".join(keywords[:3])
        if short:
            queries.append(short[:200])
    unique: list[str] = []
    seen: set[str] = set()
    for query in queries:
        key = query.lower()
        if key and key not in seen:
            seen.add(key)
            unique.append(query)
    return unique[:MAX_QUERIES]


def _normalize_doi(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = value.strip()
    cleaned = re.sub(r"^https?://(dx\.)?doi\.org/", "", cleaned, flags=re.IGNORECASE)
    cleaned = cleaned.strip()
    return cleaned.lower() or None


def _norm_title(value: str | None) -> str:
    return re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", (value or "").lower())


def assess_stance(
    question: str, keywords: list[str], title: str, abstract: str | None
) -> tuple[str, float, list[str], str]:
    query_terms = list(dict.fromkeys([*keywords, *_tokenize(question)]))[:14]
    query_set = set(query_terms)
    title_tokens = set(_tokenize(title))
    abstract_tokens = set(_tokenize(abstract))
    matched = sorted((title_tokens | abstract_tokens) & query_set)
    title_overlap = len(title_tokens & query_set) / max(1, len(query_set))
    abstract_overlap = len(abstract_tokens & query_set) / max(1, len(query_set))

    text = f"{title} {abstract or ''}"
    if query_set and (title_overlap >= 0.2 or abstract_overlap >= 0.3) and NEGATIVE_CUE.search(text):
        stance = "contradicts"
        confidence = 0.4
    elif title_overlap >= 0.5 or (title_overlap >= 0.3 and abstract_overlap >= 0.35):
        stance = "supports"
        confidence = min(0.9, 0.5 + title_overlap / 2)
    elif title_overlap >= 0.2 or abstract_overlap >= 0.3:
        stance = "partially_supports"
        confidence = 0.45
    else:
        stance = "irrelevant"
        confidence = 0.25

    note = (
        f"规则相似度判断：标题命中 {round(title_overlap * 100)}%、"
        f"摘要命中 {round(abstract_overlap * 100)}%；未调用模型。"
    )
    return stance, round(confidence, 4), matched[:8], note


# --------------------------------------------------------------------------- HTTP channels
def _search_urls(
    channel: str, query: str, limit: int
) -> str:
    if channel == "openalex":
        params = {"search": query, "per_page": limit, "mailto": "research@example.com"}
        return "https://api.openalex.org/works?" + urlencode(params)
    if channel == "crossref":
        params = {
            "query": query,
            "rows": limit,
            "select": "DOI,title,author,container-title,published,abstract,is-referenced-by-count,URL",
        }
        return "https://api.crossref.org/works?" + urlencode(params)
    if channel == "arxiv":
        params = {
            "search_query": f"all:{query}",
            "start": 0,
            "max_results": limit,
            "sortBy": "relevance",
        }
        return "https://export.arxiv.org/api/query?" + urlencode(params)
    params = {
        "query": query,
        "limit": limit,
        "fields": "title,abstract,year,venue,authors,externalIds,citationCount,openAccessPdf,url",
    }
    return "https://api.semanticscholar.org/graph/v1/paper/search?" + urlencode(params)


def _date_from_parts(parts: Any) -> date | None:
    if not isinstance(parts, list) or not parts:
        return None
    first = parts[0]
    if not isinstance(first, list) or not first:
        return None
    year = int(first[0])
    month = int(first[1]) if len(first) > 1 else 1
    day = int(first[2]) if len(first) > 2 else 1
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _date_from_string(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        return None


def _strip_tags(value: str | None) -> str | None:
    if not value:
        return None
    text = re.sub(r"<[^>]+>", " ", value)
    return _clean(text)[:4000] or None


def _openalex_abstract(inverted: Any) -> str | None:
    if not isinstance(inverted, dict):
        return None
    positions: list[tuple[int, str]] = []
    for word, indexes in inverted.items():
        if not isinstance(indexes, list):
            continue
        for index in indexes:
            if isinstance(index, int):
                positions.append((index, word))
    if not positions:
        return None
    positions.sort(key=lambda item: item[0])
    return _clean(" ".join(word for _, word in positions))[:4000] or None


def _parse_openalex(payload: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for work in payload.get("results") or []:
        if not isinstance(work, dict):
            continue
        title = _clean(work.get("display_name") or work.get("title"))
        if not title:
            continue
        doi = _normalize_doi(work.get("doi"))
        primary = work.get("primary_location") or {}
        source = primary.get("source") or {}
        authors = [
            _clean((authorship.get("author") or {}).get("display_name"))
            for authorship in (work.get("authorships") or [])[:12]
        ]
        url = (
            primary.get("landing_page_url")
            or (f"https://doi.org/{doi}" if doi else None)
            or work.get("id")
        )
        items.append(
            {
                "provider": "openalex",
                "external_id": work.get("id"),
                "title": title,
                "url": url,
                "doi": doi,
                "authors": [author for author in authors if author],
                "published_at": _date_from_string(work.get("publication_date")),
                "venue": _clean(source.get("display_name")) or None,
                "abstract": _openalex_abstract(work.get("abstract_inverted_index")),
                "citations_count": work.get("cited_by_count"),
                "open_access": (work.get("open_access") or {}).get("is_oa"),
                "raw": {
                    "id": work.get("id"),
                    "publication_year": work.get("publication_year"),
                    "type": work.get("type"),
                },
            }
        )
    return items


def _parse_crossref(payload: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    message = payload.get("message") or {}
    for work in message.get("items") or []:
        if not isinstance(work, dict):
            continue
        titles = work.get("title") or []
        title = _clean(titles[0] if titles else "")
        if not title:
            continue
        doi = _normalize_doi(work.get("DOI"))
        authors = []
        for author in (work.get("author") or [])[:12]:
            name = _clean(f"{author.get('given') or ''} {author.get('family') or ''}")
            if name:
                authors.append(name)
        containers = work.get("container-title") or []
        items.append(
            {
                "provider": "crossref",
                "external_id": doi,
                "title": title,
                "url": work.get("URL") or (f"https://doi.org/{doi}" if doi else None),
                "doi": doi,
                "authors": authors,
                "published_at": _date_from_parts((work.get("published") or {}).get("date-parts")),
                "venue": _clean(containers[0] if containers else "") or None,
                "abstract": _strip_tags(work.get("abstract")),
                "citations_count": work.get("is-referenced-by-count"),
                "open_access": None,
                "raw": {"DOI": doi, "type": work.get("type")},
            }
        )
    return items


def _parse_arxiv(text: str) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    try:
        root = ElementTree.fromstring(text)
    except ElementTree.ParseError:
        return items
    ns = {"a": "http://www.w3.org/2005/Atom"}
    for entry in root.findall("a:entry", ns):
        title = _clean(entry.findtext("a:title", default="", namespaces=ns))
        if not title:
            continue
        link = entry.findtext("a:id", default="", namespaces=ns)
        for node in entry.findall("a:link", ns):
            if node.get("rel") == "alternate" and node.get("href"):
                link = node.get("href")
                break
        authors = [
            _clean(name.text)
            for name in entry.findall("a:author/a:name", ns)
            if name.text
        ][:12]
        external_id = link.rstrip("/").split("/")[-1] if link else None
        published = entry.findtext("a:published", default=None, namespaces=ns)
        items.append(
            {
                "provider": "arxiv",
                "external_id": external_id,
                "title": title,
                "url": link or None,
                "doi": _normalize_doi(entry.findtext("a:doi", default=None, namespaces=ns)),
                "authors": authors,
                "published_at": _date_from_string(published),
                "venue": "arXiv",
                "abstract": _clean(entry.findtext("a:summary", default="", namespaces=ns))[:4000]
                or None,
                "citations_count": None,
                "open_access": True,
                "raw": {"id": link},
            }
        )
    return items


def _parse_semantic_scholar(payload: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for paper in payload.get("data") or []:
        if not isinstance(paper, dict):
            continue
        title = _clean(paper.get("title"))
        if not title:
            continue
        external_ids = paper.get("externalIds") or {}
        doi = _normalize_doi(external_ids.get("DOI"))
        year = paper.get("year")
        published_at = date(int(year), 1, 1) if isinstance(year, int) else None
        pdf = (paper.get("openAccessPdf") or {}).get("url")
        url = pdf or paper.get("url") or (f"https://doi.org/{doi}" if doi else None)
        items.append(
            {
                "provider": "semantic_scholar",
                "external_id": paper.get("paperId"),
                "title": title,
                "url": url,
                "doi": doi,
                "authors": [
                    _clean((author or {}).get("name"))
                    for author in (paper.get("authors") or [])[:12]
                    if (author or {}).get("name")
                ],
                "published_at": published_at,
                "venue": _clean(paper.get("venue")) or None,
                "abstract": _clean(paper.get("abstract"))[:4000] or None,
                "citations_count": paper.get("citationCount"),
                "open_access": bool(pdf) if pdf is not None else None,
                "raw": {"paperId": paper.get("paperId"), "year": year},
            }
        )
    return items


PARSERS = {
    "openalex": _parse_openalex,
    "crossref": _parse_crossref,
    "arxiv": _parse_arxiv,
    "semantic_scholar": _parse_semantic_scholar,
}


async def _fetch_one(
    client: httpx.AsyncClient, channel: str, query: str, limit: int
) -> tuple[ResearchSearchRequestOut, list[dict[str, Any]], str | None]:
    url = _search_urls(channel, query, limit)
    request_started = datetime.now(UTC)
    status_code: int | None = None
    count = 0
    error: str | None = None
    ok = False
    items: list[dict[str, Any]] = []
    try:
        response = await client.get(url)
        status_code = response.status_code
        if response.status_code >= 400:
            error = f"HTTP {response.status_code}: {response.text[:160]}"
        elif channel == "arxiv":
            items = _parse_arxiv(response.text)
            count = len(items)
            ok = True
        else:
            payload = response.json()
            if channel == "openalex" and payload.get("error"):
                error = str(payload.get("error"))[:200]
            else:
                items = PARSERS[channel](payload)
                count = len(items)
                ok = True
    except (httpx.HTTPError, ValueError, ElementTree.ParseError) as exc:
        error = f"{type(exc).__name__}: {str(exc)[:180]}"
    except Exception as exc:  # pragma: no cover - defensive, recorded truthfully
        error = f"{type(exc).__name__}: {str(exc)[:180]}"

    request_elapsed = int((datetime.now(UTC) - request_started).total_seconds() * 1000)
    record = ResearchSearchRequestOut(
        channel=channel,
        keyword=query,
        url=url,
        status_code=status_code,
        ok=ok,
        result_count=count,
        elapsed_ms=request_elapsed,
        error=error,
    )
    return record, items, error


async def _fetch_channel(
    client: httpx.AsyncClient,
    channel: str,
    queries: list[str],
    limit: int,
) -> dict[str, Any]:
    started = datetime.now(UTC)
    # Queries within a channel run concurrently so one slow keyword cannot
    # multiply the request timeout and stall the whole search run.
    fetched = await asyncio.gather(
        *[_fetch_one(client, channel, query, limit) for query in queries]
    )
    requests: list[ResearchSearchRequestOut] = []
    items: list[dict[str, Any]] = []
    errors: list[str] = []
    for record, parsed_items, error in fetched:
        requests.append(record)
        items.extend(parsed_items)
        if error:
            errors.append(f"{record.keyword}: {error}")

    if any(record.ok and record.result_count > 0 for record in requests):
        status = "ok"
    elif any(record.ok for record in requests):
        status = "empty"
    else:
        status = "error"

    return {
        "channel": channel,
        "status": status,
        "items": items,
        "requests": [record.model_dump(mode="json") for record in requests],
        "errors": errors,
        "duration_ms": int((datetime.now(UTC) - started).total_seconds() * 1000),
    }


async def _run_channels(
    queries: list[str], channels: list[str], limit: int
) -> list[dict[str, Any]]:
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json, application/atom+xml"}
    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers=headers, follow_redirects=True) as client:
        tasks = [
            _fetch_channel(client, channel, queries, limit)
            for channel in channels
            if channel in CHANNELS
        ]
        results = await asyncio.gather(*tasks, return_exceptions=True)
    output: list[dict[str, Any]] = []
    for result in results:
        if isinstance(result, Exception):
            output.append(
                {
                    "channel": "unknown",
                    "status": "error",
                    "items": [],
                    "requests": [],
                    "errors": [f"{type(result).__name__}: {result}"],
                    "duration_ms": 0,
                }
            )
        else:
            output.append(result)
    return output


# --------------------------------------------------------------------------- suggestions
def _suggestion(
    evidence: list[ResearchEvidence], channel_stats: dict[str, Any]
) -> tuple[str | None, str | None, str]:
    supports = sum(1 for row in evidence if row.stance == "supports")
    partial = sum(1 for row in evidence if row.stance == "partially_supports")
    irrelevant = sum(1 for row in evidence if row.stance == "irrelevant")
    contradicts = sum(1 for row in evidence if row.stance == "contradicts")
    total = len(evidence)

    error_channels = [
        name for name, stat in channel_stats.items() if (stat or {}).get("status") == "error"
    ]
    ok_channels = [
        name for name, stat in channel_stats.items() if (stat or {}).get("status") == "ok"
    ]
    empty_channels = [
        name for name, stat in channel_stats.items() if (stat or {}).get("status") == "empty"
    ]

    if total == 0:
        if error_channels and not ok_channels:
            return (
                "insufficient",
                None,
                "所有检索通道均请求失败（"
                + "、".join(error_channels)
                + "），本次没有可采信的外部结果，不能据此判断方向是否为空。",
            )
        if error_channels:
            return (
                "insufficient",
                None,
                "部分检索通道失败（"
                + "、".join(error_channels)
                + "），其余通道无结果；证据不完整，暂不能下结论。",
            )
        return (
            "none",
            "四个公开学术接口均正常返回，但本次检索没有找到相关文献。"
            "检索为空不等于这是全新方向：需检查关键词、同义词与中文数据库后再判断。",
            "所有通道正常返回 0 条结果（"
            + "、".join(empty_channels)
            + "）；按规则仅建议“暂未发现可靠方案”，不代表该方向不存在。",
        )

    if contradicts and supports:
        status = "partial"
    elif supports >= 2 and supports >= partial:
        status = "solved"
    elif supports >= 1:
        status = "partial" if (partial or contradicts) else "solved"
    elif partial >= 1:
        status = "partial"
    else:
        status = "related"

    top = sorted(
        evidence,
        key=lambda row: (
            {"supports": 0, "partially_supports": 1, "contradicts": 2}.get(row.stance, 3),
            -(row.citations_count or 0),
        ),
    )[:3]
    examples = "；".join(
        f"《{row.title}》" + (f"（{row.url}）" if row.url else "") for row in top
    )
    conclusion = (
        f"共比对 {total} 条文献：支持 {supports}、部分支持 {partial}、"
        f"不相关 {irrelevant}、矛盾 {contradicts}。代表性文献：{examples}。"
        "以上为关键词相似度规则判断，需人工复核全文。"
    )
    rationale = (
        f"通道状态：正常 {len(ok_channels)}、空结果 {len(empty_channels)}、失败 {len(error_channels)}。"
        f"基于 {total} 条文献的规则相似度给出建议，未自动修改问题状态。"
    )
    return status, conclusion, rationale


# --------------------------------------------------------------------------- CRUD
async def create_issue(
    db: AsyncSession,
    user: User,
    workspace_id: uuid.UUID,
    *,
    question: str,
    source_id: uuid.UUID | None,
    page_id: uuid.UUID | None,
    source_span_id: uuid.UUID | None,
    status: str,
    conclusion: str | None,
    search_keywords: list[str],
) -> ResearchIssue:
    await require_workspace(db, user, workspace_id)
    if status not in ALLOWED_STATUSES:
        raise AppError("未知的问题状态", code="invalid_status", status_code=422)
    if source_id is not None:
        source = await db.get(Source, source_id)
        if source is None or source.deleted_at is not None or source.workspace_id != workspace_id:
            raise NotFound("资料不存在或无权访问", code="source_not_found")
    if source_span_id is not None:
        span = await db.get(SourceSpan, source_span_id)
        if span is None or span.workspace_id != workspace_id:
            raise NotFound("原文片段不存在或无权访问", code="source_span_not_found")

    issue = ResearchIssue(
        workspace_id=workspace_id,
        source_id=source_id,
        page_id=page_id,
        source_span_id=source_span_id,
        question=_clean(question)[:500],
        status=status,
        conclusion=conclusion,
        search_keywords=[_clean(word)[:80] for word in search_keywords if _clean(word)][:10],
        extraction_method="manual",
        extraction_note="用户手工创建",
        status_rationale="手工创建，尚未检索",
        version=1,
        created_by=user.id,
    )
    db.add(issue)
    await db.flush()
    await _add_revision(db, issue, user.id)
    return issue


async def patch_issue(
    db: AsyncSession,
    user: User,
    issue: ResearchIssue,
    *,
    question: str | None,
    status: str | None,
    conclusion: str | None,
    status_rationale: str | None,
    search_keywords: list[str] | None,
    expected_version: int | None,
    adopt_suggestion: bool = False,
) -> ResearchIssue:
    if expected_version is not None and expected_version != issue.version:
        raise VersionConflict(
            "问题已被其他操作更新，请刷新后重试",
            details={"expected": expected_version, "current": issue.version},
        )
    if status is not None and status not in ALLOWED_STATUSES:
        raise AppError("未知的问题状态", code="invalid_status", status_code=422)

    if question is not None:
        issue.question = _clean(question)[:500]
    if status is not None:
        issue.status = status
    if conclusion is not None:
        issue.conclusion = conclusion
    if status_rationale is not None:
        issue.status_rationale = status_rationale
    if search_keywords is not None:
        issue.search_keywords = [_clean(word)[:80] for word in search_keywords if _clean(word)][:10]
    if adopt_suggestion:
        if issue.suggested_status:
            issue.status = issue.suggested_status
        if issue.suggested_conclusion:
            issue.conclusion = issue.suggested_conclusion
        issue.status_rationale = "已采纳检索建议：" + (
            issue.status_rationale or "由规则检索生成，待人工复核。"
        )

    issue.version += 1
    await db.flush()
    await _add_revision(db, issue, user.id)
    return issue


async def extract_issues(
    db: AsyncSession,
    user: User,
    workspace_id: uuid.UUID,
    *,
    source_id: uuid.UUID | None,
    source_version_id: uuid.UUID | None,
    max_issues: int,
) -> ResearchExtractOut:
    await require_workspace(db, user, workspace_id)
    source, version = await _resolve_source_version(db, workspace_id, source_id, source_version_id)
    spans = list(
        (
            await db.scalars(
                select(SourceSpan).where(SourceSpan.source_version_id == version.id)
            )
        ).all()
    )
    if not spans:
        raise Conflict("该资料版本没有可用的解析结果", code="source_has_no_spans")

    candidates, skipped = rule_extract_issues(spans, max_issues)
    if not candidates:
        skipped.append(
            {
                "question": "（未定位到候选句）",
                "reason": (
                    "规则提取没有在“局限 / 未来工作”段落或正文中找到明确的局限句；"
                    "这不代表该问题不存在，请手工补充或检查解析质量。"
                ),
            }
        )

    existing = list(
        (
            await db.scalars(
                select(ResearchIssue).where(
                    ResearchIssue.workspace_id == workspace_id,
                    ResearchIssue.source_id == source.id,
                    ResearchIssue.deleted_at.is_(None),
                )
            )
        ).all()
    )
    existing_keys = {
        re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", issue.question.lower()) for issue in existing
    }

    created: list[ResearchIssue] = []
    for candidate in candidates:
        key = re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", candidate["question"].lower())
        if key in existing_keys:
            skipped.append({"question": candidate["question"], "reason": "该资料下已存在相同问题"})
            continue
        issue = ResearchIssue(
            workspace_id=workspace_id,
            source_id=source.id,
            source_span_id=candidate["source_span_id"],
            question=candidate["question"],
            status="insufficient",
            search_keywords=build_keywords(candidate["question"]),
            extraction_method="rule",
            extraction_note=f"规则提取：{candidate['origin']}；未调用模型改写。",
            status_rationale="规则提取的候选问题，尚未检索",
            version=1,
            created_by=user.id,
        )
        db.add(issue)
        await db.flush()
        await _add_revision(db, issue, user.id)
        existing_keys.add(key)
        created.append(issue)

    await db.flush()
    created_out = [await issue_out(db, issue) for issue in created]
    return ResearchExtractOut(
        method="rule",
        note=(
            "本次问题由规则提取：仅定位“局限/未来工作”等段落中的原句，"
            "未使用模型生成或改写，请在检索前人工确认问题表述。"
        ),
        created=created_out,
        skipped=[ResearchExtractSkipped(**item) for item in skipped],
        source_id=source.id,
        source_version_id=version.id,
    )


# --------------------------------------------------------------------------- search
def _dedupe_key(item: dict[str, Any]) -> str:
    doi = _normalize_doi(item.get("doi"))
    if doi:
        return f"doi:{doi}"
    provider = item.get("provider") or "unknown"
    external = item.get("external_id")
    if external:
        return f"{provider}:{external}"
    url = (item.get("url") or "").strip().lower()
    if url:
        return f"url:{url}"
    return f"title:{_norm_title(item.get('title'))}"


async def search_issue(
    db: AsyncSession,
    user: User,
    issue: ResearchIssue,
    *,
    keywords: list[str],
    channels: list[str],
    per_channel_limit: int,
) -> ResearchSearchOut:
    cleaned_keywords = [_clean(word)[:80] for word in keywords if _clean(word)][:MAX_KEYWORDS]
    if not cleaned_keywords:
        cleaned_keywords = list(issue.search_keywords or [])
    if not cleaned_keywords:
        cleaned_keywords = build_keywords(issue.question)
    channels = [channel for channel in channels if channel in CHANNELS] or list(CHANNELS)
    queries = build_queries(issue.question, cleaned_keywords)
    if not queries:
        raise AppError("无法从问题生成检索关键词，请补充关键词", code="invalid_keywords", status_code=422)

    run = ResearchSearchRun(
        issue_id=issue.id,
        workspace_id=issue.workspace_id,
        query=queries[0],
        keywords=cleaned_keywords,
        channels={channel: "running" for channel in channels},
        status="running",
        started_at=_now(),
        triggered_by=user.id,
        requests=[],
        channel_stats={},
    )
    db.add(run)
    await db.flush()

    results = await _run_channels(queries, channels, per_channel_limit)

    channel_stats: dict[str, Any] = {}
    requests: list[dict[str, Any]] = []
    channel_status: dict[str, str] = {}
    collected: list[dict[str, Any]] = []
    error_messages: dict[str, list[str]] = {}
    for result in results:
        channel = result["channel"]
        channel_status[channel] = result["status"]
        channel_stats[channel] = {
            "status": result["status"],
            "requests": len(result["requests"]),
            "results": len(result["items"]),
            "duration_ms": result.get("duration_ms"),
            "errors": result.get("errors") or [],
        }
        requests.extend(result["requests"])
        collected.extend(result["items"])
        if result.get("errors"):
            error_messages[channel] = result["errors"]

    existing_rows = list(
        (
            await db.scalars(
                select(ResearchEvidence).where(ResearchEvidence.issue_id == issue.id)
            )
        ).all()
    )
    existing_keys = {_dedupe_key({"doi": row.doi, "provider": row.provider,
                                  "external_id": row.external_id, "url": row.url,
                                  "title": row.title}) for row in existing_rows}

    new_rows: list[ResearchEvidence] = []
    skipped_duplicates = 0
    batch_keys: set[str] = set()
    for item in collected:
        key = _dedupe_key(item)
        if key in existing_keys or key in batch_keys:
            skipped_duplicates += 1
            continue
        batch_keys.add(key)
        stance, confidence, matched, note = assess_stance(
            issue.question, cleaned_keywords, item["title"], item.get("abstract")
        )
        row = ResearchEvidence(
            issue_id=issue.id,
            workspace_id=issue.workspace_id,
            source_type="paper",
            title=item["title"][:500],
            url=item.get("url"),
            doi=item.get("doi"),
            authors=item.get("authors") or [],
            published_at=item.get("published_at"),
            stance=stance,
            confidence=confidence,
            notes=note,
            provider=item.get("provider"),
            external_id=item.get("external_id"),
            venue=(item.get("venue") or None),
            abstract=item.get("abstract"),
            citations_count=item.get("citations_count"),
            open_access=item.get("open_access"),
            search_run_id=run.id,
            keywords_matched=matched,
            raw=item.get("raw"),
            fetched_at=_now(),
        )
        db.add(row)
        new_rows.append(row)
    await db.flush()

    for row in new_rows:
        await db.refresh(row)
    await db.refresh(run)
    all_rows = existing_rows + new_rows
    suggested_status, suggested_conclusion, rationale = _suggestion(all_rows, channel_stats)

    status = "succeeded" if any(value in {"ok", "empty"} for value in channel_status.values()) else "failed"
    run.status = status
    run.finished_at = _now()
    run.result_count = len(new_rows)
    run.channels = channel_status
    run.channel_stats = channel_stats
    run.requests = requests
    run.error = {"channels": error_messages} if error_messages else None

    issue.last_checked_at = _now()
    issue.search_keywords = cleaned_keywords
    issue.suggested_status = suggested_status
    issue.suggested_conclusion = suggested_conclusion
    issue.status_rationale = rationale
    issue.report = {
        **(issue.report or {}),
        "last_search": {
            "run_id": str(run.id),
            "keywords": cleaned_keywords,
            "queries": queries,
            "channels": channel_status,
            "result_count": len(new_rows),
            "duplicates_skipped": skipped_duplicates,
            "checked_at": issue.last_checked_at.isoformat(),
            "heuristic": "keyword_overlap",
            "auto_status_change": False,
        },
    }
    await db.flush()
    await _add_revision(db, issue, user.id)

    return ResearchSearchOut(
        run=run_out(run),
        issue=await issue_out(db, issue),
        evidence=[evidence_out(row) for row in new_rows],
        suggestion=ResearchSuggestionOut(
            status=suggested_status,
            conclusion=suggested_conclusion,
            rationale=rationale,
            heuristic="keyword_overlap",
            changed_automatically=False,
        ),
    )


async def list_evidence(db: AsyncSession, issue: ResearchIssue) -> list[ResearchEvidenceOut]:
    rows = list(
        (
            await db.scalars(
                select(ResearchEvidence)
                .where(ResearchEvidence.issue_id == issue.id)
                .order_by(ResearchEvidence.created_at.desc())
            )
        ).all()
    )
    return [evidence_out(row) for row in rows]


async def list_runs(db: AsyncSession, issue: ResearchIssue) -> list[ResearchSearchRunOut]:
    rows = list(
        (
            await db.scalars(
                select(ResearchSearchRun)
                .where(ResearchSearchRun.issue_id == issue.id)
                .order_by(ResearchSearchRun.created_at.desc())
            )
        ).all()
    )
    return [run_out(row) for row in rows]


async def list_revisions(
    db: AsyncSession, issue: ResearchIssue
) -> list[ResearchRevisionOut]:
    rows = list(
        (
            await db.scalars(
                select(ResearchIssueRevision)
                .where(ResearchIssueRevision.issue_id == issue.id)
                .order_by(ResearchIssueRevision.revision_no.desc())
            )
        ).all()
    )
    return [revision_out(row) for row in rows]


async def revert_issue(
    db: AsyncSession,
    user: User,
    issue: ResearchIssue,
    *,
    revision_no: int,
    expected_version: int | None,
) -> ResearchIssue:
    if expected_version is not None and expected_version != issue.version:
        raise VersionConflict(
            "问题已被其他操作更新，请刷新后重试",
            details={"expected": expected_version, "current": issue.version},
        )
    revision = await db.scalar(
        select(ResearchIssueRevision).where(
            ResearchIssueRevision.issue_id == issue.id,
            ResearchIssueRevision.revision_no == revision_no,
        )
    )
    if revision is None:
        raise NotFound("历史版本不存在", code="research_revision_not_found")
    snapshot = revision.snapshot or {}
    for field in (
        "question",
        "status",
        "conclusion",
        "status_rationale",
        "suggested_status",
        "suggested_conclusion",
        "search_keywords",
    ):
        if field in snapshot:
            setattr(issue, field, snapshot[field])
    issue.version += 1
    await db.flush()
    await _add_revision(db, issue, user.id)
    return issue


# --------------------------------------------------------------------------- follow-up ask
async def ask_issue(
    db: AsyncSession,
    user: User,
    issue: ResearchIssue,
    question: str,
) -> ResearchAskOut:
    if not settings.llm_configured:
        raise CapabilityUnavailable(
            "llm",
            "未配置模型，无法继续提问。请在后端配置 LLM_BASE_URL / LLM_API_KEY / LLM_MODEL 后重试。",
        )
    rows = list(
        (
            await db.scalars(
                select(ResearchEvidence)
                .where(ResearchEvidence.issue_id == issue.id)
                .order_by(ResearchEvidence.created_at.desc())
                .limit(12)
            )
        ).all()
    )
    context_lines = []
    for index, row in enumerate(rows, start=1):
        context_lines.append(
            f"[{index}] {row.title} | 立场={row.stance} | 来源={row.provider} | "
            f"链接={row.url or '-'} | 摘要={(row.abstract or '')[:400]}"
        )
    context = "\n".join(context_lines) or "（该问题尚无已保存的检索证据）"

    messages = [
        Message(
            role="system",
            content=(
                "你是研究问题助手。只依据用户提供的问题与已检索证据回答；"
                "如果证据不足必须明确说明，不得编造文献或链接。"
                "引用证据时使用 [编号]。"
            ),
        ),
        Message(
            role="user",
            content=(
                f"研究问题：{issue.question}\n"
                f"当前人工状态：{issue.status}（{STATUS_LABELS.get(issue.status, issue.status)}）\n"
                f"已保存证据：\n{context}\n\n"
                f"继续提问：{question}"
            ),
        ),
    ]
    provider = get_registry().get("default")
    chunks: list[str] = []
    async for chunk in provider.chat(messages, model=settings.llm_model):
        chunks.append(chunk)
    answer = "".join(chunks).strip()
    citations = [
        ResearchAskCitation(
            evidence_id=row.id,
            title=row.title,
            url=row.url,
            stance=row.stance,
        )
        for row in rows
    ]
    return ResearchAskOut(
        answer=answer,
        model=settings.llm_model or "default",
        citations=citations,
        note="回答由模型生成，仅基于本题已保存的检索证据；请人工复核。",
    )
