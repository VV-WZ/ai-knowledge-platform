from __future__ import annotations

import hashlib

from app.services.files import hash_object
from app.storage.local import LocalStorage


async def test_hash_object_streams_in_chunks(tmp_path) -> None:
    storage = LocalStorage(tmp_path)
    payload = b"streamed upload verification " * 5000
    await storage.put("workspaces/ws/files/f/upload.bin", payload, "application/octet-stream")

    digest, total = await hash_object(storage, "workspaces/ws/files/f/upload.bin", chunk_size=7)

    assert total == len(payload)
    assert digest == hashlib.sha256(payload).hexdigest()


async def test_iter_chunks_preserves_bytes_without_full_read(tmp_path) -> None:
    storage = LocalStorage(tmp_path)
    payload = bytes(range(256)) * 64
    await storage.put("objects/a.bin", payload, "application/octet-stream")

    sizes: list[int] = []
    parts: list[bytes] = []
    async for chunk in storage.iter_chunks("objects/a.bin", chunk_size=13):
        sizes.append(len(chunk))
        parts.append(chunk)

    assert b"".join(parts) == payload
    assert max(sizes) <= 13
