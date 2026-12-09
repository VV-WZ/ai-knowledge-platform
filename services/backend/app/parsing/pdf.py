"""PDF parsing with real text, heading hierarchy, figure/table locations and references."""

from __future__ import annotations

import io
import re
from typing import Any

from app.parsing.base import (
    ParsedSpan,
    ParseError,
    ParseOutcome,
    is_reference_heading,
    normalize_text,
    split_references,
)

CAPTION_RE = re.compile(
    r"^(?P<label>(?:Fig(?:ure)?\.?|Table|TABLE|Tab\.)\s*"
    r"(?:[A-Z]?\.?\d{1,3}|[IVX]{1,5}))\s*[.:：]?\s*(?P<body>.*)"
)
NUMBERED_HEADING_RE = re.compile(r"^(?P<number>\d{1,2}(?:\.\d{1,2}){0,3})\s+(?P<title>\S.*)$")
EQUATION_RE = re.compile(r"[=≈≤≥∑∫√∇±∝][^。]{0,120}|\b[a-zA-Z]\s*=\s*[^,.;]{1,80}")
CID_RE = re.compile(r"\(cid:\d+\)")
NON_HEADING_PHRASES = (
    "international journal",
    "journal homepage",
    "article info",
    "available online",
    "received ",
    "accepted ",
    "doi",
    "@",
)


def _clean_line(text: str) -> str:
    return normalize_text(CID_RE.sub("", text))


def _select_title(outline: list[dict[str, Any]]) -> str | None:
    for index, item in enumerate(outline):
        title = str(item.get("title") or "").strip()
        lowered = title.lower()
        if item.get("page") != 1 or len(title) < 18:
            continue
        if any(phrase in lowered for phrase in NON_HEADING_PHRASES):
            continue
        parts = [title]
        for following in outline[index + 1 : index + 3]:
            previous = parts[-1]
            if (
                following.get("page") == item.get("page")
                and abs(float(following.get("font_size") or 0) - float(item.get("font_size") or 0)) < 0.2
                and not previous.endswith((".", "?", "!"))
                and len(" ".join(parts)) + len(str(following.get("title") or "")) < 280
            ):
                parts.append(str(following["title"]))
            else:
                break
        return " ".join(parts)[:250]
    return str(outline[0]["title"]) if outline else None


def _line_metrics(line: Any) -> tuple[str, float, bool]:
    from pdfminer.layout import LTChar

    chars = [char for char in line if isinstance(char, LTChar) and char.get_text().strip()]
    text = line.get_text().strip()
    if not chars:
        return text, 0.0, False
    total = sum(len(char.get_text()) for char in chars)
    size = sum(char.size * len(char.get_text()) for char in chars) / max(total, 1)
    bold_chars = sum(
        len(char.get_text())
        for char in chars
        if "bold" in (char.fontname or "").lower() or "black" in (char.fontname or "").lower()
    )
    return text, round(size, 1), bold_chars / max(total, 1) > 0.6


def _looks_like_heading(text: str, size: float, bold: bool, body_size: float) -> bool:
    if not text or len(text) > 160 or len(text) < 3:
        return False
    lowered = text.lower()
    if text.count(",") >= 2 or "@" in text:
        return False
    if any(phrase in lowered for phrase in ("journal homepage", "article info", "available online")):
        return False
    if lowered.replace(" ", "") in {"articleinfo", "keywords", "abstract"}:
        return False
    if "international journal" in lowered:
        return False
    if "contents lists available" in lowered:
        return False
    if text.count(". ") >= 2 or len(text.split()) > 24:
        return False
    numbered = NUMBERED_HEADING_RE.match(text)
    if numbered:
        title = numbered.group("title").strip()
        first = title[:1]
        if not (first.isupper() or "\u4e00" <= first <= "\u9fff"):
            return False
        return size >= body_size * 0.98
    if text.count(",") >= 1 and len(text.split()) <= 10:
        return False
    if size >= body_size * 1.12:
        return True
    if not (bold and size >= body_size * 0.98 and len(text.split()) <= 10):
        return False
    if "," in text or any(symbol in text for symbol in "()[]{}<>=;"):
        return False
    return text[:1].isupper() and not text.endswith((".", "。"))


def _heading_level(text: str, size: float, body_size: float, size_rank: dict[float, int]) -> int:
    match = NUMBERED_HEADING_RE.match(text)
    if match:
        return min(len(match.group("number").split(".")), 4)
    if size >= body_size * 1.55:
        return 1
    return max(2, min(size_rank.get(size, 3), 4))


def _is_margin_noise(line: dict[str, Any]) -> bool:
    """Drop running headers/footers and the journal banner above a paper title."""
    text = line["text"]
    if len(text) > 90 or NUMBERED_HEADING_RE.match(text):
        return False
    y0, y1 = line["bbox"][1], line["bbox"][3]
    height = line["page_height"]
    if y1 > height - 30 or y0 < 34:
        return True
    if line["page"] == 1 and y0 > height * 0.82:
        words = text.split()
        if "journal" in text.lower() or len(words) <= 1:
            return True
    return False


def _is_front_matter_noise(line: dict[str, Any]) -> bool:
    if line["page"] != 1 or len(line["text"]) > 140:
        return False
    y0 = line["bbox"][1]
    if not 250 < y0 < 700:
        return False
    text = line["text"]
    return (
        text.startswith(",")
        or bool(re.search(r"\b[a-z](?:,[a-z])+\b", text))
        or bool(re.match(r"^[a-z]\s+[A-Z]", text))
        or "@" in text
    )


def _reading_order(containers: list[Any], page_width: float) -> list[Any]:
    mid = page_width / 2

    def key(item: Any) -> tuple[int, float]:
        column = 0 if item.x0 < mid else 1
        return column, -round(item.y0, 1)

    return sorted(containers, key=key)


def _bbox(element: Any) -> list[float]:
    return [round(value, 2) for value in element.bbox]


def parse_pdf(data: bytes) -> ParseOutcome:
    try:
        from pdfminer.high_level import extract_pages
        from pdfminer.layout import LAParams, LTFigure, LTTextContainer, LTTextLine
    except ImportError as exc:  # pragma: no cover - dependency guard
        raise ParseError(
            "parser_dependency_missing",
            "PDF 解析依赖 pdfminer.six 未安装，请执行 pip install pdfminer.six",
            details={"dependency": "pdfminer.six"},
        ) from exc

    try:
        pages = list(extract_pages(io.BytesIO(data), laparams=LAParams()))
    except Exception as exc:  # pdfminer raises many internal exceptions
        raise ParseError(
            "pdf_parse_failed",
            "PDF 结构无法读取，文件可能损坏、加密或不是标准 PDF",
            details={"reason": type(exc).__name__},
        ) from exc

    outcome = ParseOutcome(parser="pdf", page_count=len(pages))
    if not pages:
        raise ParseError("empty_pdf", "PDF 没有可读取的页面")

    page_lines: list[dict[str, Any]] = []
    figure_boxes: list[dict[str, Any]] = []
    page_text_chars = 0
    size_counts: dict[float, int] = {}

    for page_no, page in enumerate(pages, start=1):
        page_width = float(page.width)
        page_chars = 0
        containers = [
            element for element in page if isinstance(element, LTTextContainer) and element.get_text().strip()
        ]
        for container in _reading_order(containers, page_width):
            for line in container:
                if not isinstance(line, LTTextLine):
                    continue
                text, size, bold = _line_metrics(line)
                text = _clean_line(text)
                if not text:
                    continue
                page_chars += len(text)
                if size:
                    size_counts[size] = size_counts.get(size, 0) + len(text)
                page_lines.append(
                    {
                        "page": page_no,
                        "text": text,
                        "size": size,
                        "bold": bold,
                        "bbox": _bbox(line),
                        "page_height": float(page.height),
                    }
                )
        page_text_chars += page_chars
        for element in page:
            if not isinstance(element, LTFigure):
                continue
            width = float(element.x1 - element.x0)
            height = float(element.y1 - element.y0)
            if width * height >= 15000:
                figure_boxes.append(
                    {
                        "page": page_no,
                        "bbox": _bbox(element),
                        "width": round(width, 1),
                        "height": round(height, 1),
                    }
                )

    if page_text_chars == 0:
        raise ParseError(
            "empty_text",
            "PDF 未提取到可读文本，可能是扫描件或图片型 PDF；请先 OCR 或提供可复制文本的版本",
            details={"pages": len(pages)},
        )

    body_size = max(size_counts, key=lambda key: size_counts[key]) if size_counts else 10.0
    heading_sizes = sorted(
        {
            line["size"]
            for line in page_lines
            if _looks_like_heading(line["text"], line["size"], line["bold"], body_size)
            and line["size"] > body_size
        },
        reverse=True,
    )
    size_rank = {size: index + 1 for index, size in enumerate(heading_sizes)}

    captions: list[dict[str, Any]] = []
    for index, line in enumerate(page_lines):
        match = CAPTION_RE.match(line["text"])
        if match:
            caption_text = line["text"]
            following = page_lines[index + 1] if index + 1 < len(page_lines) else None
            if (
                following is not None
                and following["page"] == line["page"]
                and abs(following["bbox"][3] - line["bbox"][1]) < 22
                and not CAPTION_RE.match(following["text"])
                and len(following["text"]) <= 300
                and not caption_text.endswith((".", "。"))
            ):
                caption_text = f"{caption_text} {following['text']}"
            if len(caption_text) > 400:
                continue
            kind = "table" if match.group("label").lower().startswith(("tab", "table")) else "figure"
            captions.append(
                {
                    "kind": kind,
                    "label": normalize_text(match.group("label")),
                    "text": caption_text,
                    "page": line["page"],
                    "bbox": line["bbox"],
                }
            )

    heading_count = 0
    paragraph_count = 0
    equation_count = 0
    last_paragraph: dict[str, Any] | None = None

    for line in page_lines:
        text = line["text"]
        if _is_margin_noise(line) or _is_front_matter_noise(line):
            last_paragraph = None
            continue
        if _looks_like_heading(text, line["size"], line["bold"], body_size):
            level = _heading_level(text, line["size"], body_size, size_rank)
            heading_count += 1
            outcome.spans.append(
                ParsedSpan(
                    kind="text",
                    locator={
                        "page": line["page"],
                        "bbox": line["bbox"],
                        "role": "heading",
                        "level": level,
                        "font_size": line["size"],
                    },
                    quote=text[:500],
                    confidence=0.9,
                )
            )
            outcome.outline.append(
                {
                    "level": level,
                    "title": text[:200],
                    "page": line["page"],
                    "bbox": line["bbox"],
                    "font_size": line["size"],
                }
            )
            last_paragraph = None
            continue

        if not is_reference_heading(text) and EQUATION_RE.search(text) and len(text) <= 160:
            equation_count += 1
            outcome.spans.append(
                ParsedSpan(
                    kind="equation",
                    locator={"page": line["page"], "bbox": line["bbox"], "heuristic": True},
                    quote=text[:400],
                    confidence=0.35,
                )
            )

        if (
            last_paragraph
            and last_paragraph["page"] == line["page"]
            and len(last_paragraph["quote"]) + len(text) <= 3000
        ):
            last_paragraph["quote"] = f"{last_paragraph['quote']} {text}"
            last_paragraph["locator"]["bbox"] = [
                min(last_paragraph["locator"]["bbox"][0], line["bbox"][0]),
                min(last_paragraph["locator"]["bbox"][1], line["bbox"][1]),
                max(last_paragraph["locator"]["bbox"][2], line["bbox"][2]),
                max(last_paragraph["locator"]["bbox"][3], line["bbox"][3]),
            ]
        else:
            span = ParsedSpan(
                kind="text",
                locator={
                    "page": line["page"],
                    "bbox": line["bbox"],
                    "role": "paragraph",
                    "block": paragraph_count,
                },
                quote=text,
                confidence=0.85,
            )
            outcome.spans.append(span)
            last_paragraph = {"page": line["page"], "quote": text, "locator": span.locator}
            paragraph_count += 1

    for figure in figure_boxes:
        same_page = [item for item in captions if item["page"] == figure["page"]]
        caption = None
        if same_page:
            center_y = (figure["bbox"][1] + figure["bbox"][3]) / 2
            caption = min(
                same_page,
                key=lambda item: abs((item["bbox"][1] + item["bbox"][3]) / 2 - center_y),
            )
            if abs((caption["bbox"][1] + caption["bbox"][3]) / 2 - center_y) > 260:
                caption = None
        if caption:
            caption["used"] = True
        outcome.spans.append(
            ParsedSpan(
                kind="figure",
                locator={
                    "page": figure["page"],
                    "bbox": figure["bbox"],
                    "width": figure["width"],
                    "height": figure["height"],
                    "label": caption["label"] if caption else None,
                },
                quote=caption["text"] if caption else None,
                confidence=0.75 if caption else 0.6,
            )
        )

    for caption in captions:
        if caption.get("used"):
            continue
        outcome.spans.append(
            ParsedSpan(
                kind=caption["kind"],
                locator={
                    "page": caption["page"],
                    "bbox": caption["bbox"],
                    "label": caption["label"],
                    "caption_only": True,
                },
                quote=caption["text"],
                confidence=0.6,
            )
        )

    outcome.spans = [span for span in outcome.spans if span.kind != "text" or span.quote]
    if len(outcome.spans) > 6000:
        outcome.spans = outcome.spans[:6000]
        outcome.degrade("spans_truncated", "解析结果超过 6000 条，已截断", limit=6000)

    reference_start = None
    for index, line in enumerate(page_lines):
        if is_reference_heading(line["text"]):
            reference_start = index
            break

    references: list[tuple[str, int]] = []
    if reference_start is None:
        outcome.warn("references_not_found", "未找到“References/参考文献”章节")
    else:
        tail = [(line["text"], line["page"]) for line in page_lines[reference_start + 1 :]]
        references = split_references(tail)
        if not references:
            outcome.warn("references_empty", "找到参考文献标题但未识别出条目")
        for index, (entry, page) in enumerate(references, start=1):
            outcome.spans.append(
                ParsedSpan(
                    kind="text",
                    locator={"section": "references", "ref_index": index, "page": page},
                    quote=entry[:1200],
                    confidence=0.7,
                )
            )

    empty_pages = [
        page_no
        for page_no in range(1, len(pages) + 1)
        if not any(line["page"] == page_no for line in page_lines)
    ]
    if empty_pages:
        outcome.degrade(
            "pages_without_text",
            f"{len(empty_pages)} 页未提取到文本",
            pages=empty_pages[:20],
        )
    if page_text_chars / max(len(pages), 1) < 80:
        outcome.degrade("text_extraction_low", "平均每页文本过少，可能是扫描件或排版异常")

    outcome.title = _select_title(outcome.outline)
    outcome.stats = {
        "characters": page_text_chars,
        "headings": heading_count,
        "paragraphs": paragraph_count,
        "figures": sum(1 for span in outcome.spans if span.kind == "figure"),
        "tables": sum(1 for span in outcome.spans if span.kind == "table"),
        "equations": equation_count,
        "references": len(references),
        "empty_pages": len(empty_pages),
        "body_font_size": body_size,
    }
    return outcome
