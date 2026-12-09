"""File helpers shared by upload and source endpoints."""

from __future__ import annotations

import hashlib
import mimetypes
import re
import uuid
from pathlib import Path

from app.core.errors import AppError
from app.parsing import ParseError, detect_parser
from app.storage.base import StorageBackend

SAFE_NAME_RE = re.compile(r"[^\w.\- ()\u4e00-\u9fff]+", re.UNICODE)
MIME_OVERRIDES = {
    ".md": "text/markdown",
    ".markdown": "text/markdown",
    ".csv": "text/csv",
    ".json": "application/json",
    ".txt": "text/plain",
}


def sanitize_filename(name: str) -> str:
    base = Path(name.replace("\\", "/")).name.strip() or "upload.bin"
    base = SAFE_NAME_RE.sub("_", base)[:160]
    return base or "upload.bin"


def guess_mime(filename: str, provided: str | None) -> str:
    if provided and provided != "application/octet-stream":
        return provided.split(";", 1)[0].strip()
    suffix = Path(filename).suffix.lower()
    if suffix in MIME_OVERRIDES:
        return MIME_OVERRIDES[suffix]
    guessed, _ = mimetypes.guess_type(filename)
    return guessed or "application/octet-stream"


def object_key(workspace_id: uuid.UUID, file_id: uuid.UUID, filename: str) -> str:
    return f"workspaces/{workspace_id}/files/{file_id}/{sanitize_filename(filename)}"


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


async def hash_object(
    storage: StorageBackend, key: str, chunk_size: int = 1024 * 1024
) -> tuple[str, int]:
    """Hash a stored object without loading it fully into memory.

    Returns ``(sha256_hex, total_bytes)``. Used by upload completion so a
    large object on Render does not inflate the API process RSS.
    """
    digest = hashlib.sha256()
    total = 0
    async for chunk in storage.iter_chunks(key, chunk_size):
        digest.update(chunk)
        total += len(chunk)
    return digest.hexdigest(), total


def ensure_supported_source(filename: str, mime: str | None) -> None:
    try:
        detect_parser(filename, mime, "file")
    except ParseError as exc:
        raise AppError(
            exc.message,
            code=exc.code,
            status_code=415 if exc.code == "unsupported_source_format" else 400,
            details=exc.details,
        ) from exc
