"""Render a parsed source span back to an image so citations can jump to the original."""

from __future__ import annotations

import asyncio
import io
import logging
import shutil
import subprocess
import tempfile
import uuid
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.errors import AppError, NotFound
from app.models import File, Source, SourceSpan, SourceVersion
from app.storage.factory import get_storage

logger = logging.getLogger("kb.evidence")


def _cache_dir() -> Path:
    path = settings.storage_root.parent / "cache" / "evidence"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _page_size(pdf_bytes: bytes, page_no: int) -> tuple[float, float]:
    try:
        from pdfminer.high_level import extract_pages

        pages = list(extract_pages(io.BytesIO(pdf_bytes), page_numbers=[page_no - 1]))
        if pages:
            return float(pages[0].width), float(pages[0].height)
    except Exception:
        logger.warning("failed to measure PDF page size, using A4 fallback", exc_info=True)
    return 595.0, 842.0


def _render_sync(
    pdf_bytes: bytes, page_no: int, dpi: int, bbox: list[float] | None, cache_key: str
) -> bytes:
    output = _cache_dir() / f"{cache_key}.png"
    if output.exists():
        return output.read_bytes()
    binary = settings.pdftoppm_path or shutil.which("pdftoppm")
    if binary is None or not Path(binary).exists():
        raise AppError(
            "当前环境缺少 pdftoppm，无法渲染原文页面",
            code="render_unavailable",
            status_code=503,
            details={"capability": "pdf_render"},
        )
    with tempfile.TemporaryDirectory(prefix="kb-evidence-") as tmp:
        pdf_path = Path(tmp) / "source.pdf"
        pdf_path.write_bytes(pdf_bytes)
        prefix = Path(tmp) / "page"
        try:
            subprocess.run(
                [
                    binary,
                    "-f",
                    str(page_no),
                    "-l",
                    str(page_no),
                    "-r",
                    str(dpi),
                    "-png",
                    "-singlefile",
                    str(pdf_path),
                    str(prefix),
                ],
                check=True,
                timeout=45,
                capture_output=True,
            )
        except (OSError, subprocess.SubprocessError) as exc:
            logger.warning("pdftoppm failed to render source page %s", page_no, exc_info=True)
            raise AppError(
                "原文页面渲染失败，可打开原始 PDF 查看对应页",
                code="render_failed",
                status_code=503,
                details={"capability": "pdf_render"},
            ) from exc
        png = Path(str(prefix) + ".png").read_bytes()
    if bbox and len(bbox) == 4:
        try:
            from PIL import Image

            page_width, page_height = _page_size(pdf_bytes, page_no)
            scale = dpi / 72.0
            image = Image.open(io.BytesIO(png))
            width, height = image.size
            x_scale = width / page_width if page_width else scale
            y_scale = height / page_height if page_height else scale
            pad = 8
            left = max(0, int(float(bbox[0]) * x_scale) - pad)
            right = min(width, int(float(bbox[2]) * x_scale) + pad)
            # pdfminer bbox uses a bottom-left origin; PIL crops from top-left.
            top = max(0, int(height - float(bbox[3]) * y_scale) - pad)
            bottom = min(height, int(height - float(bbox[1]) * y_scale) + pad)
            if right > left and bottom > top:
                image = image.crop((left, top, right, bottom))
            buffer = io.BytesIO()
            image.save(buffer, format="PNG", optimize=True)
            png = buffer.getvalue()
        except Exception:
            logger.warning("failed to crop evidence image, returning full page", exc_info=True)
    output.write_bytes(png)
    return png


async def render_span_image(
    db: AsyncSession, span: SourceSpan, *, dpi: int = 130, crop: bool = True
) -> tuple[bytes, str]:
    page_no = int((span.locator or {}).get("page") or 0)
    if page_no < 1:
        raise AppError(
            "该证据没有页码，无法渲染原文",
            code="span_has_no_page",
            status_code=422,
        )
    version = await db.get(SourceVersion, span.source_version_id)
    file_id = version.file_id if version else None
    if file_id is None:
        source = await db.get(Source, span.source_id)
        file_id = source.file_id if source else None
    if file_id is None:
        raise NotFound("原始文件不存在，无法渲染原文", code="source_file_missing")
    file = await db.scalar(select(File).where(File.id == file_id, File.deleted_at.is_(None)))
    if file is None:
        raise NotFound("原始文件不存在，无法渲染原文", code="file_not_found")
    pdf_bytes = await get_storage().get_bytes(file.storage_key)
    bbox = (span.locator or {}).get("bbox") if crop else None
    cache_key = f"{span.id}-{dpi}-{'crop' if crop else 'page'}"
    png = await asyncio.to_thread(
        _render_sync,
        pdf_bytes,
        page_no,
        max(72, min(dpi, 200)),
        bbox if isinstance(bbox, list) else None,
        cache_key,
    )
    return png, "image/png"


def _parse_uuid(value: object) -> uuid.UUID | None:
    try:
        return uuid.UUID(str(value))
    except (TypeError, ValueError):
        return None
