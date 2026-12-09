"""Parser contracts shared by every document format."""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from typing import Any

PARSER_VERSION = "1.0.0"

REFERENCE_ENTRY_RE = re.compile(
    r"^(?:\[\d{1,3}\]|\d{1,3}[.)])\s+\S"
    r"|^[A-Z][A-Za-z\u00c0-\u024f'’\-]+,\s+(?:[A-Z]\.|[A-Z][a-z]+)"
)


class ParseError(Exception):
    """Raised when a document cannot be parsed; surfaced verbatim to the user."""

    def __init__(
        self,
        code: str,
        message: str,
        *,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details or {}


@dataclass(slots=True)
class ParsedSpan:
    kind: str
    locator: dict[str, Any]
    quote: str | None = None
    confidence: float | None = None

    def digest(self) -> str | None:
        if not self.quote:
            return None
        return hashlib.sha256(self.quote.encode("utf-8")).hexdigest()[:32]


@dataclass(slots=True)
class ParseOutcome:
    parser: str
    parser_version: str = PARSER_VERSION
    status: str = "ready"
    page_count: int | None = None
    title: str | None = None
    language: str | None = None
    spans: list[ParsedSpan] = field(default_factory=list)
    stats: dict[str, Any] = field(default_factory=dict)
    warnings: list[dict[str, Any]] = field(default_factory=list)
    outline: list[dict[str, Any]] = field(default_factory=list)

    def warn(self, code: str, message: str, **locator: Any) -> None:
        self.warnings.append({"code": code, "message": message, "locator": locator})

    def degrade(self, code: str, message: str, **locator: Any) -> None:
        self.warn(code, message, **locator)
        self.status = "partial"


def normalize_text(value: str) -> str:
    return " ".join(value.replace("\u00ad", "").split())


def is_reference_heading(text: str) -> bool:
    cleaned = normalize_text(text).strip(" :：").lower()
    return cleaned in {"references", "reference", "bibliography", "参考文献", "引用文献"}


def is_reference_entry(text: str) -> bool:
    return bool(REFERENCE_ENTRY_RE.match(text.strip()))


def split_references(lines: list[tuple[str, int]]) -> list[tuple[str, int]]:
    """Group reference lines into entries, keeping the source page for each entry."""
    entries: list[tuple[str, int]] = []
    current: list[str] = []
    current_page: int | None = None
    for text, page in lines:
        stripped = text.strip()
        if not stripped:
            continue
        if is_reference_entry(stripped):
            if current:
                entries.append((" ".join(current), current_page or 0))
            current = [stripped]
            current_page = page
        elif current:
            current.append(stripped)
    if current:
        entries.append((" ".join(current), current_page or 0))
    return [(normalize_text(entry), page) for entry, page in entries if entry]
