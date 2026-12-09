from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

from app.storage.base import ObjectInfo


class LocalStorage:
    """Development storage rooted at var/storage. Never expose this directory directly."""

    def __init__(self, root: Path) -> None:
        self.root = root

    def _resolve(self, key: str) -> Path:
        if key.startswith("/") or ".." in Path(key).parts:
            raise ValueError("invalid storage key")
        target = (self.root / key).resolve()
        if self.root.resolve() not in target.parents and target != self.root.resolve():
            raise ValueError("storage key escapes root")
        return target

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        target = self._resolve(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        await asyncio.to_thread(target.write_bytes, data)

    async def head(self, key: str) -> ObjectInfo:
        target = self._resolve(key)
        stat = await asyncio.to_thread(target.stat)
        return ObjectInfo(key=key, size=stat.st_size)

    async def delete(self, key: str) -> None:
        target = self._resolve(key)
        await asyncio.to_thread(target.unlink, True)

    async def presign_put(self, key: str, content_type: str, expires: int) -> str | None:
        return None

    async def presign_get(self, key: str, expires: int, filename: str | None = None) -> str | None:
        return None

    async def get_bytes(self, key: str) -> bytes:
        target = self._resolve(key)
        return await asyncio.to_thread(target.read_bytes)

    async def iter_chunks(self, key: str, chunk_size: int = 1024 * 1024) -> AsyncIterator[bytes]:
        target = self._resolve(key)
        handle = await asyncio.to_thread(target.open, "rb")
        try:
            while True:
                chunk = await asyncio.to_thread(handle.read, chunk_size)
                if not chunk:
                    break
                yield chunk
        finally:
            await asyncio.to_thread(handle.close)

    async def open_range(self, key: str, start: int, end: int) -> AsyncIterator[bytes]:
        target = self._resolve(key)
        data = await asyncio.to_thread(target.read_bytes)
        yield data[start : end + 1]

    async def health(self) -> str:
        try:
            await asyncio.to_thread(self.root.mkdir, parents=True, exist_ok=True)
            probe = self.root / ".health"
            await asyncio.to_thread(probe.write_text, "ok", encoding="utf-8")
            await asyncio.to_thread(probe.unlink, True)
            return "ok"
        except OSError:
            return "error"
