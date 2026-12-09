from __future__ import annotations

import json
import logging
from collections.abc import AsyncIterator
from functools import lru_cache
from typing import Any

from app.core.config import settings
from app.llm.base import (
    ChatResult,
    EmbeddingResult,
    Message,
    ModelAdapter,
    ModelCapabilities,
    StreamChunk,
    StructuredResult,
    Usage,
    UsageSnapshot,
)
from app.llm.errors import ModelError, ModelNotConfigured, ModelSchemaError
from app.llm.openai_compat import OpenAICompatibleClient
from app.llm.schema import validate_json_schema

logger = logging.getLogger("app.llm")


class UsageTracker:
    """In-process token accounting shared by every consumer of the adapter."""

    def __init__(self) -> None:
        self._requests = 0
        self._failures = 0
        self._prompt_tokens = 0
        self._completion_tokens = 0
        self._total_tokens = 0

    def record(self, usage: Usage) -> None:
        self._requests += 1
        self._prompt_tokens += usage.prompt_tokens
        self._completion_tokens += usage.completion_tokens
        self._total_tokens += usage.total_tokens

    def record_failure(self) -> None:
        self._failures += 1

    def snapshot(self) -> UsageSnapshot:
        return UsageSnapshot(
            requests=self._requests,
            failures=self._failures,
            prompt_tokens=self._prompt_tokens,
            completion_tokens=self._completion_tokens,
            total_tokens=self._total_tokens,
        )


class ModelGateway(ModelAdapter):
    """Unified model interface.

    Use it from AI Q&A (``stream_chat``/``sse``), deck and mindmap generation
    (``structured``), memory/knowledge summaries (``chat``) and retrieval
    (``embed``). Configuration failures raise ``capability_unavailable`` instead
    of returning made-up content.
    """

    def __init__(
        self,
        *,
        client: OpenAICompatibleClient | None,
        chat_model: str = "",
        embedding_client: OpenAICompatibleClient | None = None,
        embedding_model: str = "",
        usage: UsageTracker | None = None,
    ) -> None:
        self._client = client
        self._chat_model = chat_model or (client.default_model if client else "")
        self._embedding_client = embedding_client if embedding_client is not None else client
        self._embedding_model = embedding_model
        self._usage = usage or UsageTracker()

    # ------------------------------------------------------------------ status
    @property
    def configured(self) -> bool:
        return bool(
            self._client is not None
            and self._client.base_url
            and self._client.api_key
            and self._chat_model
        )

    @property
    def embedding_configured(self) -> bool:
        return bool(
            self._embedding_client is not None
            and self._embedding_client.base_url
            and self._embedding_client.api_key
            and self._embedding_model
        )

    @property
    def capabilities(self) -> ModelCapabilities:
        return ModelCapabilities(embedding=self.embedding_configured)

    def usage_snapshot(self) -> UsageSnapshot:
        return self._usage.snapshot()

    def _ensure_chat(self) -> OpenAICompatibleClient:
        if not self.configured:
            raise ModelNotConfigured(
                "llm",
                "模型服务未配置，无法生成内容",
                details={
                    "hint": "配置 AI_BASE_URL / AI_API_KEY / AI_MODEL 后才会调用模型；系统不会伪造内容"
                },
            )
        assert self._client is not None
        return self._client

    def _ensure_embedding(self) -> OpenAICompatibleClient:
        if not self.embedding_configured:
            raise ModelNotConfigured(
                "embedding",
                "嵌入模型未配置，无法建立向量索引",
                details={"hint": "配置 AI_BASE_URL / AI_API_KEY / EMBEDDING_MODEL 后才会调用嵌入模型"},
            )
        assert self._embedding_client is not None
        return self._embedding_client

    # -------------------------------------------------------------------- chat
    async def chat(
        self,
        messages: list[Message],
        *,
        model: str | None = None,
        **opts: Any,
    ) -> ChatResult:
        client = self._ensure_chat()
        try:
            result = await client.complete(messages, model=model or self._chat_model, **opts)
        except ModelError:
            self._usage.record_failure()
            raise
        self._usage.record(result.usage)
        return result

    async def stream_chat(
        self,
        messages: list[Message],
        *,
        model: str | None = None,
        **opts: Any,
    ) -> AsyncIterator[StreamChunk]:
        client = self._ensure_chat()
        final_usage = Usage()
        try:
            async for chunk in client.stream(messages, model=model or self._chat_model, **opts):
                if chunk.usage is not None:
                    final_usage = chunk.usage
                yield chunk
        except ModelError:
            self._usage.record_failure()
            raise
        self._usage.record(final_usage)

    async def sse(
        self,
        messages: list[Message],
        *,
        model: str | None = None,
        **opts: Any,
    ) -> AsyncIterator[str]:
        """Yield Server-Sent Events frames: delta / done / error.

        Errors are delivered as an ``error`` event because the HTTP status has
        already been sent by the endpoint using this generator.
        """
        final_usage = Usage()
        try:
            async for chunk in self.stream_chat(messages, model=model, **opts):
                if chunk.usage is not None:
                    final_usage = chunk.usage
                if chunk.delta:
                    yield _sse_frame("delta", {"delta": chunk.delta})
            yield _sse_frame("done", {"usage": final_usage.as_dict()})
        except ModelError as exc:
            yield _sse_frame(
                "error",
                {"code": exc.code, "message": exc.message, "details": exc.details},
            )

    # -------------------------------------------------------------- structured
    async def structured(
        self,
        messages: list[Message],
        *,
        schema: dict[str, Any],
        model: str | None = None,
        **opts: Any,
    ) -> StructuredResult:
        client = self._ensure_chat()
        options = dict(opts)
        json_mode = bool(options.pop("json_mode", True))
        if json_mode:
            options.setdefault("response_format", {"type": "json_object"})
        try:
            result = await client.complete(
                messages, model=model or self._chat_model, **options
            )
        except ModelError:
            self._usage.record_failure()
            raise

        self._usage.record(result.usage)
        text = _extract_json_text(result.content)
        try:
            data = json.loads(text)
        except (json.JSONDecodeError, TypeError) as exc:
            self._usage.record_failure()
            raise ModelSchemaError(
                "模型输出不是合法 JSON", details={"reason": "invalid_json"}
            ) from exc
        if not isinstance(data, dict):
            self._usage.record_failure()
            raise ModelSchemaError(
                "模型输出必须是 JSON 对象", details={"reason": "not_an_object"}
            )
        errors = validate_json_schema(data, schema)
        if errors:
            self._usage.record_failure()
            raise ModelSchemaError(
                "模型输出不符合 JSON Schema",
                details={"errors": errors[:20], "reason": "schema_mismatch"},
            )
        return StructuredResult(data=data, model=result.model, usage=result.usage)

    # --------------------------------------------------------------- embedding
    async def embed(
        self, texts: list[str], *, model: str | None = None
    ) -> EmbeddingResult:
        client = self._ensure_embedding()
        try:
            result = await client.embed(texts, model=model or self._embedding_model)
        except ModelError:
            self._usage.record_failure()
            raise
        self._usage.record(result.usage)
        return result

    async def aclose(self) -> None:
        clients = {id(client): client for client in (self._client, self._embedding_client)}
        for client in clients.values():
            if client is not None:
                await client.aclose()


def _sse_frame(event: str, payload: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _extract_json_text(content: str) -> str:
    text = (content or "").strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        text = text[start : end + 1]
    return text


def build_gateway() -> ModelGateway:
    chat_client: OpenAICompatibleClient | None = None
    if settings.llm_configured:
        chat_client = OpenAICompatibleClient(
            base_url=settings.llm_base_url,
            api_key=settings.llm_api_key,
            default_model=settings.llm_model,
            timeout=settings.ai_timeout_seconds,
            max_retries=settings.ai_max_retries,
            retry_backoff=settings.ai_retry_backoff_seconds,
        )

    embedding_client: OpenAICompatibleClient | None = None
    if settings.embedding_configured:
        if (
            chat_client is not None
            and settings.embedding_base_url == settings.llm_base_url
            and settings.embedding_api_key == settings.llm_api_key
        ):
            embedding_client = chat_client
        else:
            embedding_client = OpenAICompatibleClient(
                base_url=settings.embedding_base_url,
                api_key=settings.embedding_api_key,
                default_model=settings.embedding_model,
                timeout=settings.ai_timeout_seconds,
                max_retries=settings.ai_max_retries,
                retry_backoff=settings.ai_retry_backoff_seconds,
            )

    return ModelGateway(
        client=chat_client,
        chat_model=settings.llm_model,
        embedding_client=embedding_client,
        embedding_model=settings.embedding_model,
    )


@lru_cache
def get_gateway() -> ModelGateway:
    return build_gateway()
