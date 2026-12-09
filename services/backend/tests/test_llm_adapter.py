from __future__ import annotations

import asyncio
import json
import logging

import httpx
import pytest

from app.core.config import Settings
from app.llm import errors as model_errors
from app.llm.base import Message
from app.llm.gateway import ModelGateway
from app.llm.openai_compat import OpenAICompatibleClient
from app.llm.registry import GatewayProvider

SECRET = "sk-test-secret-never-log"


async def _no_sleep(_: float) -> None:
    return None


def make_gateway(
    handler,
    *,
    timeout: float = 1.0,
    max_retries: int = 2,
    embedding_model: str = "",
) -> ModelGateway:
    client = OpenAICompatibleClient(
        base_url="http://model.test/v1",
        api_key=SECRET,
        default_model="test-model",
        timeout=timeout,
        max_retries=max_retries,
        retry_backoff=0.01,
        transport=httpx.MockTransport(handler),
        sleep=_no_sleep,
    )
    return ModelGateway(
        client=client,
        chat_model="test-model",
        embedding_model=embedding_model,
    )


def _chat_response(content: str, *, prompt: int = 10, completion: int = 5) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "model": "test-model",
            "choices": [
                {"message": {"role": "assistant", "content": content}, "finish_reason": "stop"}
            ],
            "usage": {
                "prompt_tokens": prompt,
                "completion_tokens": completion,
                "total_tokens": prompt + completion,
            },
        },
    )


SSE_EVENTS = [
    'data: {"model":"test-model","choices":[{"delta":{"role":"assistant"}}]}',
    'data: {"model":"test-model","choices":[{"delta":{"content":"你好"}}]}',
    'data: {"model":"test-model","choices":[{"delta":{"content":"，世界"}}]}',
    'data: {"model":"test-model","choices":[{"delta":{},"finish_reason":"stop"}]}',
    (
        'data: {"model":"test-model","choices":[],"usage":'
        '{"prompt_tokens":5,"completion_tokens":3,"total_tokens":8}}'
    ),
    "data: [DONE]",
]
SSE_STREAM = "".join(f"{event}\n\n" for event in SSE_EVENTS)


async def test_streaming_parses_sse_shards_and_usage() -> None:
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["auth"] = request.headers.get("authorization")
        captured["payload"] = json.loads(request.content)
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            content=SSE_STREAM.encode("utf-8"),
        )

    gateway = make_gateway(handler)
    chunks = [chunk async for chunk in gateway.stream_chat([Message("user", "你好")])]

    assert captured["auth"] == f"Bearer {SECRET}"
    assert captured["payload"]["stream"] is True
    assert captured["payload"]["stream_options"] == {"include_usage": True}
    assert "".join(chunk.delta for chunk in chunks) == "你好，世界"
    assert chunks[-1].usage is not None
    assert chunks[-1].usage.total_tokens == 8

    snapshot = gateway.usage_snapshot()
    assert snapshot.requests == 1
    assert snapshot.total_tokens == 8
    assert snapshot.prompt_tokens == 5
    assert snapshot.completion_tokens == 3


async def test_sse_helper_emits_delta_and_done_events() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            content=SSE_STREAM.encode("utf-8"),
        )

    gateway = make_gateway(handler)
    frames = [frame async for frame in gateway.sse([Message("user", "你好")])]
    body = "".join(frames)

    assert "event: delta" in body
    assert '"delta": "你好"' in body
    assert "event: done" in body
    assert '"total_tokens": 8' in body


async def test_timeout_maps_to_model_timeout() -> None:
    async def handler(request: httpx.Request) -> httpx.Response:
        await asyncio.sleep(0.2)
        return _chat_response("too late")

    gateway = make_gateway(handler, timeout=0.05, max_retries=0)
    with pytest.raises(model_errors.ModelTimeout) as exc_info:
        await gateway.chat([Message("user", "hi")])

    assert exc_info.value.code == "model_timeout"
    assert exc_info.value.status_code == 504
    assert gateway.usage_snapshot().failures == 1
    assert gateway.usage_snapshot().requests == 0


async def test_429_is_retried_then_succeeds() -> None:
    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        if calls["count"] == 1:
            return httpx.Response(429, json={"error": {"message": "rate limited"}})
        return _chat_response("ok")

    gateway = make_gateway(handler, max_retries=2)
    result = await gateway.chat([Message("user", "hi")])

    assert result.content == "ok"
    assert calls["count"] == 2
    assert gateway.usage_snapshot().requests == 1
    assert gateway.usage_snapshot().failures == 0


async def test_5xx_retries_are_bounded_and_mapped() -> None:
    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        return httpx.Response(503, json={"error": {"message": "upstream down"}})

    gateway = make_gateway(handler, max_retries=1)
    with pytest.raises(model_errors.ModelServerError) as exc_info:
        await gateway.chat([Message("user", "hi")])

    assert exc_info.value.code == "model_server_error"
    assert calls["count"] == 2
    snapshot = gateway.usage_snapshot()
    assert snapshot.failures == 1
    assert snapshot.requests == 0


async def test_auth_error_is_not_retried(caplog: pytest.LogCaptureFixture) -> None:
    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        return httpx.Response(401, json={"error": {"message": "bad key"}})

    gateway = make_gateway(handler, max_retries=2)
    with (
        caplog.at_level(logging.WARNING, logger="app.llm"),
        pytest.raises(model_errors.ModelAuthError) as exc_info,
    ):
        await gateway.chat([Message("user", "hi")])

    assert exc_info.value.code == "model_auth_error"
    assert calls["count"] == 1
    assert SECRET not in caplog.text


async def test_retry_logs_do_not_contain_api_key(caplog: pytest.LogCaptureFixture) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, json={"error": {"message": "upstream down"}})

    gateway = make_gateway(handler, max_retries=1)
    with (
        caplog.at_level(logging.WARNING, logger="app.llm"),
        pytest.raises(model_errors.ModelServerError),
    ):
        await gateway.chat([Message("user", "hi")])

    assert "model request retry" in caplog.text
    assert SECRET not in caplog.text


def test_ai_env_is_canonical_and_embedding_reuses_it(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in (
        "LLM_BASE_URL",
        "LLM_API_KEY",
        "LLM_MODEL",
        "EMBEDDING_BASE_URL",
        "EMBEDDING_API_KEY",
    ):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("AI_BASE_URL", "http://ai.test/v1")
    monkeypatch.setenv("AI_API_KEY", "key-from-env")
    monkeypatch.setenv("AI_MODEL", "model-from-env")
    monkeypatch.setenv("EMBEDDING_MODEL", "embed-from-env")

    settings = Settings(_env_file=None)

    assert settings.llm_configured is True
    assert settings.llm_base_url == "http://ai.test/v1"
    assert settings.llm_api_key == "key-from-env"
    assert settings.llm_model == "model-from-env"
    assert settings.embedding_base_url == "http://ai.test/v1"
    assert settings.embedding_api_key == "key-from-env"
    assert settings.embedding_model == "embed-from-env"
    assert settings.embedding_configured is True


async def test_structured_output_is_validated_against_schema() -> None:
    schema = {
        "type": "object",
        "required": ["title", "nodes"],
        "additionalProperties": False,
        "properties": {
            "title": {"type": "string"},
            "nodes": {
                "type": "array",
                "items": {
                    "type": "object",
                    "required": ["id", "title"],
                    "additionalProperties": False,
                    "properties": {
                        "id": {"type": "string"},
                        "title": {"type": "string"},
                    },
                },
            },
        },
    }
    content = "```json\n" + json.dumps(
        {"title": "导图", "nodes": [{"id": "n1", "title": "节点一"}]},
        ensure_ascii=False,
    ) + "\n```"
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["payload"] = json.loads(request.content)
        return _chat_response(content, prompt=7, completion=4)

    gateway = make_gateway(handler)
    result = await gateway.structured(
        [Message("user", "生成导图节点")], schema=schema
    )

    assert result.data["title"] == "导图"
    assert result.data["nodes"][0]["id"] == "n1"
    assert captured["payload"]["response_format"] == {"type": "json_object"}
    assert result.usage.total_tokens == 11
    assert gateway.usage_snapshot().total_tokens == 11


async def test_structured_output_rejects_schema_violations() -> None:
    schema = {
        "type": "object",
        "required": ["title", "nodes"],
        "properties": {
            "title": {"type": "string"},
            "nodes": {"type": "array"},
        },
    }

    def handler(request: httpx.Request) -> httpx.Response:
        return _chat_response(json.dumps({"title": "缺少 nodes"}))

    gateway = make_gateway(handler)
    with pytest.raises(model_errors.ModelSchemaError) as exc_info:
        await gateway.structured([Message("user", "生成")], schema=schema)

    assert exc_info.value.code == "model_schema_invalid"
    assert exc_info.value.details["reason"] == "schema_mismatch"
    assert any("nodes" in item for item in exc_info.value.details["errors"])
    snapshot = gateway.usage_snapshot()
    assert snapshot.requests == 1
    assert snapshot.failures == 1


async def test_structured_output_rejects_malformed_json() -> None:
    schema = {"type": "object", "properties": {"title": {"type": "string"}}}

    def handler(request: httpx.Request) -> httpx.Response:
        return _chat_response("这不是 JSON")

    gateway = make_gateway(handler)
    with pytest.raises(model_errors.ModelSchemaError) as exc_info:
        await gateway.structured([Message("user", "生成")], schema=schema)

    assert exc_info.value.code == "model_schema_invalid"
    assert exc_info.value.details["reason"] == "invalid_json"


async def test_usage_accumulates_across_calls() -> None:
    responses = [
        _chat_response("a", prompt=10, completion=2),
        _chat_response("b", prompt=5, completion=3),
    ]

    def handler(request: httpx.Request) -> httpx.Response:
        return responses.pop(0)

    gateway = make_gateway(handler)
    await gateway.chat([Message("user", "1")])
    await gateway.chat([Message("user", "2")])

    snapshot = gateway.usage_snapshot()
    assert snapshot.requests == 2
    assert snapshot.failures == 0
    assert snapshot.prompt_tokens == 15
    assert snapshot.completion_tokens == 5
    assert snapshot.total_tokens == 20


async def test_missing_configuration_returns_capability_unavailable() -> None:
    gateway = ModelGateway(client=None, chat_model="")

    with pytest.raises(model_errors.ModelNotConfigured) as exc_info:
        await gateway.chat([Message("user", "hi")])

    assert exc_info.value.code == "capability_unavailable"
    assert exc_info.value.status_code == 503
    assert exc_info.value.details["capability"] == "llm"


async def test_legacy_registry_provider_uses_the_same_adapter() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return _chat_response("legacy-ok")

    gateway = make_gateway(handler)
    provider = GatewayProvider(gateway)

    chunks = [
        chunk
        async for chunk in provider.chat(
            [Message("user", "hi")], model="test-model", stream=False
        )
    ]

    assert chunks == ["legacy-ok"]
    assert gateway.usage_snapshot().requests == 1


async def test_embeddings_use_configured_model_and_usage() -> None:
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["path"] = request.url.path
        captured["payload"] = json.loads(request.content)
        return httpx.Response(
            200,
            json={
                "model": "embed-from-env",
                "data": [
                    {"index": 1, "embedding": [0.2, 0.3]},
                    {"index": 0, "embedding": [0.1, 0.2]},
                ],
                "usage": {"prompt_tokens": 4, "total_tokens": 4},
            },
        )

    gateway = make_gateway(handler, embedding_model="embed-from-env")
    result = await gateway.embed(["a", "b"])

    assert captured["path"].endswith("/embeddings")
    assert captured["payload"]["model"] == "embed-from-env"
    assert result.vectors == [[0.1, 0.2], [0.2, 0.3]]
    assert gateway.usage_snapshot().total_tokens == 4
