"""Plain text / Markdown parsing."""

from __future__ import annotations

import re

from app.parsing.base import (
    ParsedSpan,
    ParseError,
    ParseOutcome,
    is_reference_heading,
    normalize_text,
    split_references,
)

MD_HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*#*$")
NUMBERED_HEADING_RE = re.compile(r"^(\d{1,2}(?:\.\d{1,2}){0,3})[.、]?\s+(\S.*)$")
CHAR_SET_ENCODINGS = ("utf-8-sig", "utf-16", "gb18030", "latin-1")


def decode_text(data: bytes) -> str:
    for encoding in CHAR_SET_ENCODINGS:
        try:
            return data.decode(encoding)
        except (UnicodeDecodeError, UnicodeError):
            continue
    return data.decode("utf-8", errors="replace")


def _heading_of_line(line: str) -> int | None:
    match = MD_HEADING_RE.match(line)
    if match:
        return min(len(match.group(1)), 6)
    match = NUMBERED_HEADING_RE.match(line)
    if match and len(line) <= 120 and not line.endswith("。"):
        return min(len(match.group(1).split(".")), 4)
    stripped = line.strip()
    if 0 < len(stripped) <= 60 and stripped.isupper() and any(ch.isalpha() for ch in stripped):
        return 2
    return None


def parse_text(data: bytes, *, parser: str = "text", source_url: str | None = None) -> ParseOutcome:
    text = decode_text(data).replace("\r\n", "\n").replace("\r", "\n")
    if not text.strip():
        raise ParseError("empty_text", "文本内容为空")

    outcome = ParseOutcome(parser=parser)
    lines = text.split("\n")
    paragraph: list[str] = []
    paragraph_start = 0
    headings = 0
    paragraphs = 0
    all_lines: list[tuple[str, int]] = []

    def flush(end_offset: int) -> None:
        nonlocal paragraph, paragraphs
        if not paragraph:
            return
        body = normalize_text(" ".join(paragraph))
        if body:
            paragraphs += 1
            locator = {
                "role": "paragraph",
                "line_start": paragraph_start + 1,
                "line_end": end_offset,
                "char_start": _char_offset(lines, paragraph_start),
            }
            if source_url:
                locator["url"] = source_url
            outcome.spans.append(
                ParsedSpan(kind="text", locator=locator, quote=body[:4000], confidence=0.8)
            )
        paragraph = []

    for index, raw in enumerate(lines):
        line = raw.rstrip()
        stripped = line.strip()
        markdown = MD_HEADING_RE.match(stripped)
        all_lines.append((markdown.group(2).strip() if markdown else stripped, index + 1))
        if not stripped:
            flush(index)
            continue
        level = _heading_of_line(stripped)
        if level is not None:
            flush(index)
            headings += 1
            locator = {"role": "heading", "level": level, "line": index + 1}
            if source_url:
                locator["url"] = source_url
            outcome.spans.append(
                ParsedSpan(kind="text", locator=locator, quote=stripped[:500], confidence=0.85)
            )
            outcome.outline.append(
                {"level": level, "title": stripped[:200], "line": index + 1}
            )
            continue
        if not paragraph:
            paragraph_start = index
        paragraph.append(stripped)
    flush(len(lines))

    references = split_references(_reference_tail(all_lines))
    if not references:
        outcome.warn("references_not_found", "未找到“References/参考文献”章节")
    for index, (entry, line_no) in enumerate(references, start=1):
        locator = {"section": "references", "ref_index": index, "line": line_no}
        if source_url:
            locator["url"] = source_url
        outcome.spans.append(
            ParsedSpan(kind="text", locator=locator, quote=entry[:1200], confidence=0.7)
        )

    if paragraphs == 0 and headings == 0:
        raise ParseError("empty_text", "文本未提取到有效内容")

    outcome.title = outcome.outline[0]["title"] if outcome.outline else normalize_text(
        next((line for line, _ in all_lines if line), "")
    )[:200]
    outcome.stats = {
        "characters": len(text),
        "lines": len(lines),
        "headings": headings,
        "paragraphs": paragraphs,
        "references": len(references),
    }
    return outcome


def _reference_tail(lines: list[tuple[str, int]]) -> list[tuple[str, int]]:
    for index, (text, _) in enumerate(lines):
        if is_reference_heading(text):
            return lines[index + 1 :]
    return []


def _char_offset(lines: list[str], line_index: int) -> int:
    return sum(len(line) + 1 for line in lines[:line_index])
