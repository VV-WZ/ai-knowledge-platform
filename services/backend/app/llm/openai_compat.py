from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from typing import Any

import httpx

from app.llm.base import (
    ChatResult,
    EmbeddingResult,
    Message,
    StreamChunk,
    Usage,
)
from app.llm.errors import (
    ModelAuthError,
    ModelBadRequest,
    ModelBadResponse,
    ModelError,
    ModelRateLimited,
    ModelServerError,
    ModelTimeout,
)

logger = logging.getLogger("app.llm")

SleepFn = Callable[[float], Awaitable[Any]]


class OpenAICompatibleClient:
    """OpenAI-compatible HTTP client with retries, timeouts and usage parsing.

    The API key only lives in this process. It is sent as an Authorization
    header and is never logged or returned to callers.
    """

    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        default_model: str = "",
        timeout: float = 60.0,
        max_retries: int = 2,
        retry_backoff: float = 0.5,
        transport: httpx.AsyncBaseTransport | None = None,
        sleep: SleepFn | None = None,
    ) -> None:
        self.base_url = (base_url or "").rstrip("/")
        self.api_key = api_key or ""
        self.default_model = default_model or ""
        self.timeout = max(0.05, float(timeout))
        self.max_retries = max(0, int(max_retries))
        self.retry_backoff = max(0.0, float(retry_backoff))
        self._sleep: SleepFn = sleep or asyncio.sleep
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        self._client = httpx.AsyncClient(
            timeout=httpx.Timeout(self.timeout),
            headers=headers,
            transport=transport,
        )

    # ------------------------------------------------------------------ config
    @property
    def configured(self) -> bool:
        return bool(self.base_url and self.api_key and self.default_model)

    async def aclose(self) -> None:
        await self._client.aclose()

    # ------------------------------------------------------------------ chat
    async def complete(
        self,
        messages: list[Message],
        *,
        model: str | None = None,
        **options: Any,
    ) -> ChatResult:
        payload = self._chat_payload(messages, model=model, stream=False, options=options)
        data = await self._request_json(
            "/chat/completions", payload, model=str(payload["model"])
        )
        choices = data.get("choices")
        if not isinstance(choices, list) or not choices:
            raise ModelBadResponse("模型返回缺少 choices")
        choice = choices[0] if isinstance(choices[0], dict) else {}
        message = choice.get("message")
        content = message.get("content") if isinstance(message, dict) else None
        if content is None and isinstance(choice.get("text"), str):
            content = choice["text"]
        if not isinstance(content, str):
            raise ModelBadResponse("模型返回缺少文本内容")
        return ChatResult(
            content=content,
            model=str(data.get("model") or payload["model"]),
            usage=Usage.from_payload(data.get("usage")),
            finish_reason=choice.get("finish_reason"),
        )

    async def stream(
        self,
        messages: list[Message],
        *,
        model: str | None = None,
        **options: Any,
    ) -> AsyncIterator[StreamChunk]:
        payload = self._chat_payload(messages, model=model, stream=True, options=options)
        headers = {"Accept": "text/event-stream"}
        request = self._client.build_request(
            "POST", self._url("/chat/completions"), json=payload, headers=headers
        )

        attempt = 0
        response: httpx.Response | None = None
        while True:
            try:
                response = await asyncio.wait_for(
                    self._client.send(request, stream=True), timeout=self.timeout
                )
            except (TimeoutError, httpx.TimeoutException) as exc:
                error: ModelError = ModelTimeout(
                    "模型服务响应超时", details={"timeout_seconds": self.timeout}
                )
                if self._should_retry(error, attempt):
                    attempt += 1
                    await self._backoff(attempt, error, model=payload["model"])
                    continue
                raise error from exc
            except httpx.TransportError as exc:
                error = ModelServerError("模型服务连接失败")
                if self._should_retry(error, attempt):
                    attempt += 1
                    await self._backoff(attempt, error, model=payload["model"])
                    continue
                raise error from exc

            if response.status_code < 400:
                break
            error = self._error_for_status(response)
            await response.aclose()
            if self._should_retry(error, attempt):
                attempt += 1
                await self._backoff(attempt, error, model=payload["model"])
                continue
            raise error

        assert response is not None
        try:
            async for line in self._iter_lines(response):
                chunk = self._parse_sse_line(line)
                if chunk is not None:
                    yield chunk
        finally:
            await response.aclose()

    # ---------------------------------------------------------------- embedding
    async def embed(
        self, texts: list[str], *, model: str | None = None
    ) -> EmbeddingResult:
        payload = {"model": model or self.default_model, "input": list(texts)}
        data = await self._request_json("/embeddings", payload, model=str(payload["model"]))
        rows = data.get("data")
        if not isinstance(rows, list):
            raise ModelBadResponse("嵌入接口返回缺少 data")
        ordered = sorted(
            (row for row in rows if isinstance(row, dict)),
            key=lambda row: int(row.get("index") or 0),
        )
        vectors: list[list[float]] = []
        for row in ordered:
            embedding = row.get("embedding")
            if not isinstance(embedding, list) or not all(
                isinstance(value, (int, float)) and not isinstance(value, bool)
                for value in embedding
            ):
                raise ModelBadResponse("嵌入接口返回了无效向量")
            vectors.append([float(value) for value in embedding])
        if len(texts) != len(vectors):
            raise ModelBadResponse(
                "嵌入向量数量与输入不一致",
                details={"expected": len(texts), "actual": len(vectors)},
            )
        return EmbeddingResult(
            vectors=vectors,
            model=str(data.get("model") or payload["model"]),
            usage=Usage.from_payload(data.get("usage")),
        )

    # ------------------------------------------------------------------ helpers
    def _url(self, path: str) -> str:
        return f"{self.base_url}{path}"

    def _chat_payload(
        self,
        messages: list[Message],
        *,
        model: str | None,
        stream: bool,
        options: dict[str, Any],
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "model": model or self.default_model,
            "messages": [message.as_dict() for message in messages],
            "stream": stream,
        }
        if stream:
            payload["stream_options"] = {"include_usage": True}
        for key, value in options.items():
            if value is not None:
                payload[key] = value
        return payload

    async def _request_json(
        self, path: str, payload: dict[str, Any], *, model: str
    ) -> dict[str, Any]:
        attempt = 0
        last_error: ModelError | None = None
        while True:
            try:
                response = await asyncio.wait_for(
                    self._client.post(self._url(path), json=payload),
                    timeout=self.timeout,
                )
            except (TimeoutError, httpx.TimeoutException) as exc:
                last_error = ModelTimeout(
                    "模型服务响应超时", details={"timeout_seconds": self.timeout}
                )
                if self._should_retry(last_error, attempt):
                    attempt += 1
                    await self._backoff(attempt, last_error, model=model)
                    continue
                raise last_error from exc
            except httpx.TransportError as exc:
                last_error = ModelServerError("模型服务连接失败")
                if self._should_retry(last_error, attempt):
                    attempt += 1
                    await self._backoff(attempt, last_error, model=model)
                    continue
                raise last_error from exc

            if response.status_code >= 400:
                error = self._error_for_status(response)
                if self._should_retry(error, attempt):
                    last_error = error
                    attempt += 1
                    await self._backoff(attempt, error, model=model)
                    continue
                raise error

            try:
                data = response.json()
            except ValueError as exc:
                raise ModelBadResponse("模型返回的不是合法 JSON") from exc
            if not isinstance(data, dict):
                raise ModelBadResponse("模型返回的 JSON 顶层不是对象")
            logger.debug(
                "model request ok model=%s path=%s prompt_tokens=%s completion_tokens=%s",
                model,
                path,
                Usage.from_payload(data.get("usage")).prompt_tokens,
                Usage.from_payload(data.get("usage")).completion_tokens,
            )
            return data

    async def _iter_lines(self, response: httpx.Response) -> AsyncIterator[str]:
        iterator = response.aiter_lines().__aiter__()
        while True:
            try:
                line = await asyncio.wait_for(iterator.__anext__(), timeout=self.timeout)
            except StopAsyncIteration:
                return
            except (TimeoutError, httpx.TimeoutException) as exc:
                raise ModelTimeout(
                    "模型流式响应超时", details={"timeout_seconds": self.timeout}
                ) from exc
            yield line

    def _parse_sse_line(self, line: str) -> StreamChunk | None:
        if not line or line.startswith(":"):
            return None
        if not line.startswith("data:"):
            return None
        data = line[5:].strip()
        if not data or data == "[DONE]":
            return None
        try:
            payload = json.loads(data)
        except json.JSONDecodeError as exc:
            raise ModelBadResponse("模型流式分片不是合法 JSON") from exc
        if not isinstance(payload, dict):
            return None

        usage = Usage.from_payload(payload.get("usage")) if payload.get("usage") else None
        choices = payload.get("choices")
        if not isinstance(choices, list) or not choices:
            if usage is not None:
                return StreamChunk(usage=usage, model=payload.get("model"))
            return None
        choice = choices[0] if isinstance(choices[0], dict) else {}
        delta = choice.get("delta")
        content = delta.get("content") if isinstance(delta, dict) else None
        finish_reason = choice.get("finish_reason")
        if content is None and finish_reason is None and usage is None:
            return None
        return StreamChunk(
            delta=content if isinstance(content, str) else "",
            model=payload.get("model"),
            finish_reason=finish_reason,
            usage=usage,
        )

    def _should_retry(self, error: ModelError, attempt: int) -> bool:
        return error.retryable and attempt < self.max_retries

    async def _backoff(self, attempt: int, error: ModelError, *, model: str) -> None:
        delay = min(self.retry_backoff * (2 ** (attempt - 1)), 8.0)
        logger.warning(
            "model request retry attempt=%s code=%s model=%s",
            attempt,
            error.code,
            model,
        )
        if delay > 0:
            await self._sleep(delay)

    def _error_for_status(self, response: httpx.Response) -> ModelError:
        status = response.status_code
        details = {"status": status}
        if status in (401, 403):
            return ModelAuthError("模型服务鉴权失败，请检查后端配置", details=details)
        if status == 429:
            return ModelRateLimited("模型服务限流，请稍后重试", details=details)
        if status == 408:
            return ModelTimeout("模型服务请求超时", details=details)
        if 500 <= status < 600:
            return ModelServerError("模型服务暂时不可用", details=details)
        if 400 <= status < 500:
            return ModelBadRequest("模型请求被拒绝", details=details)
        return ModelError("模型服务返回异常状态", details=details)
