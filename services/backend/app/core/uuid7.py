from __future__ import annotations

import os
import time
import uuid


def uuid7() -> uuid.UUID:
    """Generate an RFC 9562 UUIDv7 (time-ordered, non-enumerable)."""
    unix_ms = int(time.time() * 1000) & ((1 << 48) - 1)
    random_bits = int.from_bytes(os.urandom(10), "big")
    rand_a = (random_bits >> 62) & 0x0FFF
    rand_b = random_bits & ((1 << 62) - 1)
    msb = (unix_ms << 16) | (0x7 << 12) | rand_a
    lsb = (0b10 << 62) | rand_b
    return uuid.UUID(int=(msb << 64) | lsb)
