"""Link / web page import: fetch the URL and extract real page structure."""

from __future__ import annotations

import re
from html.parser import HTMLParser
from typing import Any

import httpx

from app.core.config import settings
from app.parsing.base import (
    ParsedSpan,
    ParseError,
    ParseOutcome,
    is_reference_heading,
    normalize_text,
    split_references,
)
from app.parsing.text import parse_text

MAX_PAGE_BYTES = 5 * 1024 * 1024
BLOCK_TAGS = {"h1", "h2", "h3", "h4", "p", "li", "blockquote", "title"}
REFERENCE_ENTRY_RE = re.compile(r"^(?:\[\d{1,3}\]|\d{1,3}[.)])\s+\S")


class _HTMLCollector(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title = ""
        self.blocks: list[dict[str, Any]] = []
        self.images = 0
        self.tables = 0
        self._tag: str | None = None
        self._buffer: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "img":
            self.images += 1
        if tag == "table":
            self.tables += 1
        if tag in BLOCK_TAGS:
            self._flush()
            self._tag = tag

    def handle_endtag(self, tag: str) -> None:
        if tag == self._tag:
            self._flush()

    def handle_data(self, data: str) -> None:
        if self._tag:
            self._buffer.append(data)

    def _flush(self) -> None:
        if not self._tag:
            return
        text = normalize_text(" ".join(self._buffer))
        if text:
            self.blocks.append({"tag": self._tag, "text": text})
            if self._tag == "title":
                self.title = text
        self._tag = None
        self._buffer = []


async def fetch_url(url: str) -> tuple[bytes, str]:
    try:
        async with httpx.AsyncClient(
            follow_redirects=True,
            timeout=httpx.Timeout(
                settings.web_fetch_timeout_seconds,
                connect=min(settings.web_fetch_timeout_seconds, 10.0),
            ),
            headers={
                "User-Agent": (
                    "Mozilla/5.0 (compatible; KnowledgePlatformBot/0.1; "
                    "+https://example.com/bot)"
                )
            },
        ) as client:
            response = await client.get(url)
    except httpx.HTTPError as exc:
        raise ParseError(
            "fetch_failed",
            f"链接抓取失败：{type(exc).__name__}",
            details={"url": url},
        ) from exc
    if response.status_code >= 400:
        raise ParseError(
            "fetch_failed",
            f"链接返回 HTTP {response.status_code}",
            details={"url": url, "status": response.status_code},
        )
    data = response.content
    if len(data) > MAX_PAGE_BYTES:
        raise ParseError(
            "page_too_large",
            f"页面超过 {MAX_PAGE_BYTES // (1024 * 1024)}MB 限制",
            details={"url": url, "bytes": len(data)},
        )
    return data, response.headers.get("content-type", "").lower()


def parse_html(data: bytes, url: str, content_type: str = "") -> ParseOutcome:
    collector = _HTMLCollector()
    try:
        collector.feed(data.decode("utf-8", errors="replace"))
    except Exception as exc:
        raise ParseError(
            "html_parse_failed", "HTML 结构无法解析", details={"reason": type(exc).__name__}
        ) from exc

    if not collector.blocks:
        raise ParseError("empty_text", "网页没有可提取的正文", details={"url": url})

    outcome = ParseOutcome(parser="web")
    heading_count = 0
    paragraph_count = 0
    references_started = False
    reference_entries: list[str] = []

    for index, block in enumerate(collector.blocks):
        tag = str(block["tag"])
        text = str(block["text"])
        if tag in {"h1", "h2", "h3", "h4"}:
            level = int(tag[1])
            heading_count += 1
            outcome.spans.append(
                ParsedSpan(
                    kind="text",
                    locator={"url": url, "tag": tag, "index": index, "role": "heading", "level": level},
                    quote=text[:500],
                    confidence=0.9,
                )
            )
            outcome.outline.append({"level": level, "title": text[:200], "index": index})
            if is_reference_heading(text):
                references_started = True
            continue
        if references_started and tag == "li":
            reference_entries.append(text)
        paragraph_count += 1
        outcome.spans.append(
            ParsedSpan(
                kind="text",
                locator={
                    "url": url,
                    "tag": tag,
                    "index": index,
                    "role": "paragraph",
                    "block": paragraph_count,
                },
                quote=text[:4000],
                confidence=0.75,
            )
        )

    if not reference_entries:
        tail = [(block["text"], index) for index, block in enumerate(collector.blocks) if block["tag"] == "li"]
        reference_entries = [entry for entry, _ in split_references(tail)]
    else:
        reference_entries = [normalize_text(entry) for entry in reference_entries if REFERENCE_ENTRY_RE.match(entry) or len(entry) > 30]

    if collector.images:
        outcome.spans.append(
            ParsedSpan(
                kind="figure",
                locator={"url": url, "role": "page", "image_count": collector.images},
                confidence=0.4,
            )
        )
    if collector.tables:
        outcome.spans.append(
            ParsedSpan(
                kind="table",
                locator={"url": url, "role": "page", "table_count": collector.tables},
                confidence=0.5,
            )
        )
    if not reference_entries:
        outcome.warn("references_not_found", "整页未识别到参考文献条目")

    for ref_index, entry in enumerate(reference_entries, start=1):
        outcome.spans.append(
            ParsedSpan(
                kind="text",
                locator={"url": url, "section": "references", "ref_index": ref_index},
                quote=entry[:1200],
                confidence=0.6,
            )
        )

    outcome.title = collector.title or (
        outcome.outline[0]["title"] if outcome.outline else None
    )
    outcome.stats = {
        "characters": sum(len(str(block["text"])) for block in collector.blocks),
        "headings": heading_count,
        "paragraphs": paragraph_count,
        "figures": collector.images,
        "tables": collector.tables,
        "references": len(reference_entries),
        "content_type": content_type,
    }
    return outcome


async def parse_web(url: str) -> ParseOutcome:
    data, content_type = await fetch_url(url)
    if "html" in content_type or (
        not content_type and data.lstrip()[:15].lower().startswith((b"<!doctype", b"<html"))
    ):
        return parse_html(data, url, content_type)
    if content_type and not any(
        allowed in content_type for allowed in ("text/", "json", "xml", "markdown")
    ):
        raise ParseError(
            "unsupported_content_type",
            f"链接内容类型 {content_type} 不支持解析",
            details={"url": url, "content_type": content_type},
        )
    outcome = parse_text(data, parser="web", source_url=url)
    outcome.stats["content_type"] = content_type
    return outcome
