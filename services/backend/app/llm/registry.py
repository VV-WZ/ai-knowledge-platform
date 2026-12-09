from __future__ import annotations

from collections.abc import AsyncIterator
from functools import lru_cache
from typing import Any

from app.llm.base import (
    Message,
    ProviderCapabilities,
    ProviderRegistry,
)
from app.llm.errors import ModelNotConfigured
from app.llm.gateway import ModelGateway, get_gateway


class GatewayProvider:
    """Expose the unified gateway through the legacy provider protocol."""

    name = "default"

    def __init__(self, gateway: ModelGateway) -> None:
        self._gateway = gateway
        self.capabilities = ProviderCapabilities(
            chat=True,
            embedding=gateway.embedding_configured,
            json_mode=True,
            streaming=True,
        )

    async def chat(
        self,
        messages: list[Message],
        *,
        model: str | None = None,
        stream: bool = False,
        **opts: Any,
    ) -> AsyncIterator[str]:
        if not self._gateway.configured:
            raise ModelNotConfigured("llm")
        if stream:
            async for chunk in self._gateway.stream_chat(messages, model=model, **opts):
                if chunk.delta:
                    yield chunk.delta
            return
        result = await self._gateway.chat(messages, model=model, **opts)
        if result.content:
            yield result.content

    async def embed(self, texts: list[str], *, model: str) -> list[list[float]]:
        result = await self._gateway.embed(texts, model=model)
        return result.vectors


@lru_cache
def get_registry() -> ProviderRegistry:
    registry = ProviderRegistry()
    gateway = get_gateway()
    if gateway.configured:
        registry.register(GatewayProvider(gateway))
    return registry


__all__ = ["GatewayProvider", "get_registry"]
