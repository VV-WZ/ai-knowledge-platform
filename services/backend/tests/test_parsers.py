from __future__ import annotations

import pytest

from app.parsing import detect_parser
from app.parsing.base import ParseError
from app.parsing.office import parse_docx, parse_pptx, parse_xlsx
from app.parsing.pdf import parse_pdf
from app.parsing.text import parse_text
from tests.fixtures_documents import (
    blank_pdf,
    sample_docx,
    sample_pdf,
    sample_pptx,
    sample_xlsx,
)


def test_pdf_extracts_text_headings_figures_and_references() -> None:
    outcome = parse_pdf(sample_pdf())

    assert outcome.status == "ready"
    assert outcome.page_count == 1
    assert outcome.stats["characters"] > 100

    headings = [span for span in outcome.spans if span.locator.get("role") == "heading"]
    assert [span.quote for span in headings][:2] == ["Attention Is All You Need", "1 Introduction"]
    assert headings[0].locator["level"] == 1

    paragraphs = " ".join(
        span.quote or "" for span in outcome.spans if span.locator.get("role") == "paragraph"
    )
    assert "Transformers replace recurrence" in paragraphs
    assert all(span.locator.get("page") == 1 for span in outcome.spans)

    references = [span for span in outcome.spans if span.locator.get("section") == "references"]
    assert len(references) == 2
    assert "Vaswani" in (references[0].quote or "")

    figures = [span for span in outcome.spans if span.kind == "figure"]
    assert figures and "Fig. 1" in (figures[0].quote or "")
    assert outcome.stats["references"] == 2


def test_pdf_without_text_reports_failure() -> None:
    with pytest.raises(ParseError) as excinfo:
        parse_pdf(blank_pdf())
    assert excinfo.value.code == "empty_text"


def test_text_parser_keeps_markdown_headings_and_references() -> None:
    raw = (
        b"# Paper Title\n\n"
        b"First paragraph with real content.\n\n"
        b"## 1. Introduction\n\n"
        b"Body paragraph for the introduction.\n\n"
        b"## References\n\n"
        b"[1] Vaswani, A., 2017. Attention is all you need.\n"
        b"[2] Devlin, J., 2019. BERT.\n"
    )
    outcome = parse_text(raw)
    assert outcome.stats["headings"] == 3
    assert outcome.stats["references"] == 2
    assert any("First paragraph" in (span.quote or "") for span in outcome.spans)


def test_docx_parser_extracts_headings_table_and_references() -> None:
    outcome = parse_docx(sample_docx())
    assert outcome.status == "ready"
    assert outcome.stats["headings"] >= 3
    assert outcome.stats["tables"] == 1
    assert outcome.stats["references"] == 2
    assert outcome.outline[0]["title"] == "Attention Is All You Need"
    table = next(span for span in outcome.spans if span.kind == "table")
    assert table.locator["rows"] == 2


def test_pptx_parser_extracts_slides_tables_and_text() -> None:
    outcome = parse_pptx(sample_pptx())
    assert outcome.page_count == 1
    assert outcome.stats["tables"] == 1
    assert outcome.title == "Attention Is All You Need"
    assert any("Self-attention" in (span.quote or "") for span in outcome.spans)


def test_xlsx_parser_extracts_sheets_as_tables() -> None:
    outcome = parse_xlsx(sample_xlsx())
    assert outcome.stats["sheets"] == 1
    assert outcome.stats["tables"] == 1
    span = next(span for span in outcome.spans if span.kind == "table")
    assert span.locator["sheet"] == "Results"
    assert "BLEU" in (span.quote or "")


def test_legacy_formats_report_actionable_error() -> None:
    with pytest.raises(ParseError) as excinfo:
        detect_parser("old-paper.doc", "application/msword", "file")
    assert excinfo.value.code == "unsupported_source_format"
    assert "docx" in excinfo.value.message
