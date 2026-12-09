"""Opaque cursor pagination: base64 of (created_at, id)."""

from __future__ import annotations

import base64
import binascii
import json
import uuid
from datetime import datetime

from app.core.errors import AppError


def encode_cursor(created_at: datetime, item_id: uuid.UUID) -> str:
    payload = json.dumps({"created_at": created_at.isoformat(), "id": str(item_id)})
    return base64.urlsafe_b64encode(payload.encode("utf-8")).decode("ascii")


def decode_cursor(cursor: str) -> tuple[datetime, uuid.UUID]:
    try:
        raw = base64.urlsafe_b64decode(cursor.encode("ascii")).decode("utf-8")
        data = json.loads(raw)
        return datetime.fromisoformat(data["created_at"]), uuid.UUID(data["id"])
    except (ValueError, KeyError, TypeError, UnicodeDecodeError, binascii.Error) as exc:
        raise AppError(
            "游标格式无效", code="invalid_request", status_code=400, details={"cursor": cursor[:80]}
        ) from exc


def clamp_limit(limit: int) -> int:
    if limit < 1 or limit > 100:
        raise AppError(
            "limit 必须在 1 到 100 之间",
            code="validation_error",
            status_code=422,
            details={"limit": limit},
        )
    return limit
