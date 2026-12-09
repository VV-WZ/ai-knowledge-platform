"""Parser registry: format detection and dispatch."""

from __future__ import annotations

import asyncio
from collections.abc import Callable

from app.parsing.base import ParseError, ParseOutcome
from app.parsing.office import parse_docx, parse_pptx, parse_xlsx
from app.parsing.pdf import parse_pdf
from app.parsing.text import parse_text
from app.parsing.web import parse_web

PARSER_VERSION = "1.0.0"

EXTENSION_PARSERS: dict[str, str] = {
    ".pdf": "pdf",
    ".docx": "docx",
    ".pptx": "pptx",
    ".xlsx": "xlsx",
    ".txt": "text",
    ".md": "text",
    ".markdown": "text",
    ".csv": "text",
    ".json": "text",
}

MIME_PARSERS: dict[str, str] = {
    "application/pdf": "pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
    "text/plain": "text",
    "text/markdown": "text",
    "text/csv": "text",
}

LEGACY_FORMAT_HINTS: dict[str, str] = {
    ".doc": "旧版 Word，请用 LibreOffice/Word 另存为 .docx 后上传",
    ".ppt": "旧版 PowerPoint，请另存为 .pptx 后上传",
    ".xls": "旧版 Excel，请另存为 .xlsx 后上传",
    ".dwg": "CAD 图纸，当前环境无 CAD 转换器；请先转换为 PDF",
    ".dxf": "CAD 图纸，当前环境无 CAD 转换器；请先转换为 PDF",
}

SYNC_PARSERS: dict[str, Callable[[bytes], ParseOutcome]] = {
    "pdf": parse_pdf,
    "docx": parse_docx,
    "pptx": parse_pptx,
    "xlsx": parse_xlsx,
    "text": parse_text,
}


def detect_parser(filename: str, mime: str | None, source_type: str) -> str:
    if source_type in {"web", "paper_url"}:
        return "web"
    suffix = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if suffix in EXTENSION_PARSERS:
        return EXTENSION_PARSERS[suffix]
    if suffix in LEGACY_FORMAT_HINTS:
        raise ParseError(
            "unsupported_source_format",
            LEGACY_FORMAT_HINTS[suffix],
            details={"format": suffix.lstrip("."), "capability": "document", "hint": LEGACY_FORMAT_HINTS[suffix]},
        )
    if mime:
        base = mime.split(";", 1)[0].strip().lower()
        if base in MIME_PARSERS:
            return MIME_PARSERS[base]
        if base.startswith("text/"):
            return "text"
    raise ParseError(
        "unsupported_source_format",
        f"不支持的文件格式：{suffix or mime or 'unknown'}；支持 PDF/DOCX/PPTX/XLSX/TXT/MD",
        details={"format": suffix.lstrip(".") or mime, "capability": "document"},
    )


def parse_document(
    data: bytes, *, filename: str, mime: str | None, source_type: str = "file"
) -> ParseOutcome:
    parser = detect_parser(filename, mime, source_type)
    if parser == "web":
        raise ParseError("invalid_request", "网页链接必须通过 parse_web 异步解析")
    return SYNC_PARSERS[parser](data)


async def parse_document_async(
    data: bytes | None,
    *,
    filename: str,
    mime: str | None,
    source_type: str = "file",
    origin_url: str | None = None,
) -> ParseOutcome:
    if source_type in {"web", "paper_url"}:
        if not origin_url:
            raise ParseError("invalid_request", "网页资料缺少 origin_url")
        return await parse_web(origin_url)
    if data is None:
        raise ParseError("invalid_request", "缺少文件内容")
    parser = detect_parser(filename, mime, source_type)
    return await asyncio.to_thread(SYNC_PARSERS[parser], data)


__all__ = [
    "EXTENSION_PARSERS",
    "LEGACY_FORMAT_HINTS",
    "PARSER_VERSION",
    "ParseError",
    "ParseOutcome",
    "detect_parser",
    "parse_document",
    "parse_document_async",
]
