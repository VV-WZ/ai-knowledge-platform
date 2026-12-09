from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, Protocol


@dataclass(slots=True)
class Message:
    role: str
    content: str

    def as_dict(self) -> dict[str, str]:
        return {"role": self.role, "content": self.content}


@dataclass(slots=True)
class Usage:
    """Token usage reported by the upstream model service."""

    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0

    @classmethod
    def from_payload(cls, payload: dict[str, Any] | None) -> Usage:
        if not isinstance(payload, dict):
            return cls()
        prompt = _as_int(payload.get("prompt_tokens"))
        completion = _as_int(payload.get("completion_tokens"))
        total = _as_int(payload.get("total_tokens"))
        if total == 0 and (prompt or completion):
            total = prompt + completion
        return cls(prompt_tokens=prompt, completion_tokens=completion, total_tokens=total)

    def __add__(self, other: Usage) -> Usage:
        return Usage(
            prompt_tokens=self.prompt_tokens + other.prompt_tokens,
            completion_tokens=self.completion_tokens + other.completion_tokens,
            total_tokens=self.total_tokens + other.total_tokens,
        )

    def as_dict(self) -> dict[str, int]:
        return {
            "prompt_tokens": self.prompt_tokens,
            "completion_tokens": self.completion_tokens,
            "total_tokens": self.total_tokens,
        }


def _as_int(value: Any) -> int:
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
        return 0


@dataclass(slots=True)
class ChatResult:
    content: str
    model: str
    usage: Usage = field(default_factory=Usage)
    finish_reason: str | None = None


@dataclass(slots=True)
class StreamChunk:
    delta: str = ""
    model: str | None = None
    finish_reason: str | None = None
    usage: Usage | None = None


@dataclass(slots=True)
class StructuredResult:
    data: dict[str, Any]
    model: str
    usage: Usage = field(default_factory=Usage)


@dataclass(slots=True)
class EmbeddingResult:
    vectors: list[list[float]]
    model: str
    usage: Usage = field(default_factory=Usage)


@dataclass(slots=True)
class UsageSnapshot:
    requests: int = 0
    failures: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0

    def as_dict(self) -> dict[str, int]:
        return {
            "requests": self.requests,
            "failures": self.failures,
            "prompt_tokens": self.prompt_tokens,
            "completion_tokens": self.completion_tokens,
            "total_tokens": self.total_tokens,
        }


@dataclass(slots=True)
class ModelCapabilities:
    chat: bool = True
    streaming: bool = True
    structured: bool = True
    embedding: bool = False
    json_mode: bool = True


class ModelAdapter(Protocol):
    """Unified interface shared by Q&A, deck/mindmap generation and memory."""

    @property
    def capabilities(self) -> ModelCapabilities: ...

    async def chat(self, messages: list[Message], *, model: str | None = None, **opts: Any) -> ChatResult: ...

    def stream_chat(
        self, messages: list[Message], *, model: str | None = None, **opts: Any
    ) -> AsyncIterator[StreamChunk]: ...

    async def structured(
        self,
        messages: list[Message],
        *,
        schema: dict[str, Any],
        model: str | None = None,
        **opts: Any,
    ) -> StructuredResult: ...

    async def embed(
        self, texts: list[str], *, model: str | None = None
    ) -> EmbeddingResult: ...


# --------------------------------------------------------------------------- legacy
# The registry/provider types below are kept so existing modules keep working.


@dataclass(slots=True)
class ProviderCapabilities:
    chat: bool = True
    embedding: bool = False
    vision: bool = False
    json_mode: bool = False
    streaming: bool = True
    context_length: int | None = None


class LLMProvider(Protocol):
    name: str
    capabilities: ProviderCapabilities

    async def chat(
        self, messages: list[Message], *, model: str, stream: bool = False, **opts: Any
    ) -> AsyncIterator[str]: ...

    async def embed(self, texts: list[str], *, model: str) -> list[list[float]]: ...


@dataclass(slots=True)
class ProviderRegistry:
    _providers: dict[str, LLMProvider] = field(default_factory=dict)

    def register(self, provider: LLMProvider) -> None:
        self._providers[provider.name] = provider

    def get(self, name: str) -> LLMProvider:
        if name not in self._providers:
            raise KeyError(f"unknown provider: {name}")
        return self._providers[name]

    def names(self) -> list[str]:
        return sorted(self._providers)
