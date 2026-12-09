"""Office document parsers: Word (.docx), PowerPoint (.pptx), Excel (.xlsx)."""

from __future__ import annotations

import io
import re

from app.parsing.base import (
    ParsedSpan,
    ParseError,
    ParseOutcome,
    is_reference_heading,
    normalize_text,
    split_references,
)

HEADING_STYLE_RE = re.compile(r"(?:heading|标题)\s*(\d)", re.IGNORECASE)


def _heading_level(style_name: str | None) -> int | None:
    if not style_name:
        return None
    cleaned = style_name.strip()
    if cleaned.lower() in {"title", "标题"}:
        return 1
    match = HEADING_STYLE_RE.search(cleaned)
    if match:
        return min(int(match.group(1)), 4)
    return None


def _reference_lines(paragraphs: list[tuple[str, int]]) -> list[tuple[str, int]]:
    start = None
    for index, (text, _) in enumerate(paragraphs):
        if is_reference_heading(text):
            start = index
            break
    if start is None:
        return []
    return split_references([(text, order) for text, order in paragraphs[start + 1 :]])


def parse_docx(data: bytes) -> ParseOutcome:
    try:
        from docx import Document
    except ImportError as exc:  # pragma: no cover - dependency guard
        raise ParseError(
            "parser_dependency_missing",
            "Word 解析依赖 python-docx 未安装，请执行 pip install python-docx",
            details={"dependency": "python-docx"},
        ) from exc

    try:
        document = Document(io.BytesIO(data))
    except Exception as exc:
        raise ParseError(
            "docx_parse_failed",
            "Word 文档无法读取，文件可能损坏或不是 .docx 格式",
            details={"reason": type(exc).__name__},
        ) from exc

    outcome = ParseOutcome(parser="docx")
    paragraph_lines: list[tuple[str, int]] = []
    heading_count = 0
    paragraph_count = 0

    for index, paragraph in enumerate(document.paragraphs):
        text = normalize_text(paragraph.text)
        if not text:
            continue
        paragraph_lines.append((text, index + 1))
        level = _heading_level(getattr(paragraph.style, "name", None))
        if level is not None:
            heading_count += 1
            outcome.spans.append(
                ParsedSpan(
                    kind="text",
                    locator={"paragraph": index + 1, "role": "heading", "level": level},
                    quote=text[:500],
                    confidence=0.9,
                )
            )
            outcome.outline.append({"level": level, "title": text[:200], "paragraph": index + 1})
        else:
            paragraph_count += 1
            outcome.spans.append(
                ParsedSpan(
                    kind="text",
                    locator={"paragraph": index + 1, "role": "paragraph", "block": paragraph_count},
                    quote=text[:3000],
                    confidence=0.85,
                )
            )

    for index, table in enumerate(document.tables):
        rows = len(table.rows)
        columns = len(table.columns)
        header = " | ".join(
            normalize_text(cell.text) for cell in table.rows[0].cells
        ) if rows else ""
        outcome.spans.append(
            ParsedSpan(
                kind="table",
                locator={"table": index + 1, "rows": rows, "columns": columns},
                quote=header[:1000] or None,
                confidence=0.8,
            )
        )

    for index, shape in enumerate(document.inline_shapes):
        outcome.spans.append(
            ParsedSpan(
                kind="figure",
                locator={
                    "inline_shape": index + 1,
                    "width_emu": int(shape.width or 0),
                    "height_emu": int(shape.height or 0),
                },
                confidence=0.6,
            )
        )

    references = _reference_lines(paragraph_lines)
    if not references:
        outcome.warn("references_not_found", "未找到“References/参考文献”章节")
    for index, (entry, paragraph_no) in enumerate(references, start=1):
        outcome.spans.append(
            ParsedSpan(
                kind="text",
                locator={"section": "references", "ref_index": index, "paragraph": paragraph_no},
                quote=entry[:1200],
                confidence=0.7,
            )
        )

    if paragraph_lines:
        outcome.title = outcome.outline[0]["title"] if outcome.outline else paragraph_lines[0][0][:200]
    else:
        raise ParseError("empty_text", "Word 文档未提取到文本")

    outcome.stats = {
        "paragraphs": paragraph_count,
        "headings": heading_count,
        "tables": len(document.tables),
        "figures": len(document.inline_shapes),
        "references": len(references),
        "characters": sum(len(text) for text, _ in paragraph_lines),
    }
    if paragraph_count == 0 and heading_count > 0:
        outcome.warn("body_text_missing", "只提取到标题，未提取到正文段落")
        outcome.status = "partial"
    return outcome


def parse_pptx(data: bytes) -> ParseOutcome:
    try:
        from pptx import Presentation
        from pptx.enum.shapes import MSO_SHAPE_TYPE
    except ImportError as exc:  # pragma: no cover - dependency guard
        raise ParseError(
            "parser_dependency_missing",
            "PPT 解析依赖 python-pptx 未安装，请执行 pip install python-pptx",
            details={"dependency": "python-pptx"},
        ) from exc

    try:
        presentation = Presentation(io.BytesIO(data))
    except Exception as exc:
        raise ParseError(
            "pptx_parse_failed",
            "PPT 文档无法读取，文件可能损坏或不是 .pptx 格式",
            details={"reason": type(exc).__name__},
        ) from exc

    outcome = ParseOutcome(parser="pptx", page_count=len(presentation.slides))
    heading_count = 0
    paragraph_count = 0
    figure_count = 0
    table_count = 0

    for slide_no, slide in enumerate(presentation.slides, start=1):
        title_shape = slide.shapes.title
        title_text = normalize_text(title_shape.text) if title_shape is not None else ""
        if title_text:
            heading_count += 1
            outcome.spans.append(
                ParsedSpan(
                    kind="text",
                    locator={"slide": slide_no, "role": "heading", "level": 1},
                    quote=title_text[:500],
                    confidence=0.9,
                )
            )
            outcome.outline.append({"level": 1, "title": title_text[:200], "slide": slide_no})

        for shape_no, shape in enumerate(slide.shapes, start=1):
            if shape.has_text_frame and shape != title_shape:
                for paragraph in shape.text_frame.paragraphs:
                    text = normalize_text(paragraph.text)
                    if not text:
                        continue
                    level = 0
                    if paragraph.level:
                        level = min(paragraph.level + 2, 4)
                    if level:
                        heading_count += 1
                        outcome.spans.append(
                            ParsedSpan(
                                kind="text",
                                locator={
                                    "slide": slide_no,
                                    "shape": shape_no,
                                    "role": "heading",
                                    "level": level,
                                },
                                quote=text[:500],
                                confidence=0.8,
                            )
                        )
                        outcome.outline.append(
                            {"level": level, "title": text[:200], "slide": slide_no}
                        )
                    else:
                        paragraph_count += 1
                        outcome.spans.append(
                            ParsedSpan(
                                kind="text",
                                locator={
                                    "slide": slide_no,
                                    "shape": shape_no,
                                    "role": "paragraph",
                                    "block": paragraph_count,
                                },
                                quote=text[:3000],
                                confidence=0.85,
                            )
                        )
            if shape.has_table:
                table_count += 1
                rows = len(shape.table.rows)
                columns = len(shape.table.columns)
                outcome.spans.append(
                    ParsedSpan(
                        kind="table",
                        locator={"slide": slide_no, "shape": shape_no, "rows": rows, "columns": columns},
                        quote=None,
                        confidence=0.8,
                    )
                )
            if shape.shape_type == MSO_SHAPE_TYPE.PICTURE:
                figure_count += 1
                outcome.spans.append(
                    ParsedSpan(
                        kind="figure",
                        locator={
                            "slide": slide_no,
                            "shape": shape_no,
                            "width_emu": int(shape.width or 0),
                            "height_emu": int(shape.height or 0),
                        },
                        confidence=0.65,
                    )
                )

    text_spans = [span for span in outcome.spans if span.kind == "text" and span.quote]
    if not text_spans:
        raise ParseError("empty_text", "PPT 文档未提取到文本")

    outcome.title = outcome.outline[0]["title"] if outcome.outline else text_spans[0].quote
    outcome.stats = {
        "slides": len(presentation.slides),
        "headings": heading_count,
        "paragraphs": paragraph_count,
        "tables": table_count,
        "figures": figure_count,
        "characters": sum(len(span.quote or "") for span in text_spans),
    }
    return outcome


def parse_xlsx(data: bytes) -> ParseOutcome:
    try:
        from openpyxl import load_workbook
    except ImportError as exc:  # pragma: no cover - dependency guard
        raise ParseError(
            "parser_dependency_missing",
            "Excel 解析依赖 openpyxl 未安装，请执行 pip install openpyxl",
            details={"dependency": "openpyxl"},
        ) from exc

    try:
        workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as exc:
        raise ParseError(
            "xlsx_parse_failed",
            "Excel 工作簿无法读取，文件可能损坏或不是 .xlsx 格式",
            details={"reason": type(exc).__name__},
        ) from exc

    outcome = ParseOutcome(parser="xlsx")
    sheet_count = 0
    row_count = 0
    cell_count = 0
    scanned_limit = 2000

    for sheet in workbook.worksheets:
        sheet_count += 1
        header: list[str] = []
        rows = 0
        columns = 0
        for row_index, row in enumerate(sheet.iter_rows(values_only=True)):
            if row_index >= scanned_limit:
                outcome.degrade(
                    "sheet_scan_truncated",
                    f"工作表 {sheet.title} 超过 {scanned_limit} 行，仅统计前 {scanned_limit} 行",
                    sheet=sheet.title,
                )
                break
            values = [normalize_text(str(value)) for value in row if value is not None]
            if not values:
                continue
            rows += 1
            columns = max(columns, len(values))
            cell_count += len(values)
            if not header:
                header = values
        row_count += rows
        outcome.spans.append(
            ParsedSpan(
                kind="table",
                locator={
                    "sheet": sheet.title,
                    "rows": rows,
                    "columns": columns,
                    "max_row": sheet.max_row,
                    "max_column": sheet.max_column,
                },
                quote=" | ".join(header)[:1000] or None,
                confidence=0.8,
            )
        )
        outcome.outline.append(
            {"level": 1, "title": sheet.title, "sheet": sheet.title, "rows": rows}
        )
        if rows == 0:
            outcome.warn("empty_sheet", f"工作表 {sheet.title} 没有数据", sheet=sheet.title)

    if sheet_count == 0:
        raise ParseError("empty_workbook", "Excel 工作簿没有工作表")
    if row_count == 0:
        raise ParseError("empty_text", "Excel 工作簿没有可读取的单元格数据")

    outcome.title = workbook.worksheets[0].title
    outcome.stats = {
        "sheets": sheet_count,
        "tables": sheet_count,
        "rows": row_count,
        "cells": cell_count,
    }
    if cell_count < 10:
        outcome.status = "partial"
        outcome.warn("sparse_workbook", "工作簿数据量很少，可能只是模板或清单")
    return outcome
