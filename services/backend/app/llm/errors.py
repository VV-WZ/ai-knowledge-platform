from __future__ import annotations

from typing import Any

from app.core.errors import AppError


class ModelError(AppError):
    """Base error for the model adapter layer.

    Codes are stable so callers never need to inspect provider-specific errors.
    """

    status_code = 502
    code = "model_call_failed"
    retryable = False

    def __init__(
        self,
        message: str,
        *,
        code: str | None = None,
        status_code: int | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message, code=code, status_code=status_code, details=details)


class ModelNotConfigured(ModelError):
    status_code = 503
    code = "capability_unavailable"

    def __init__(
        self,
        capability: str = "llm",
        message: str | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(
            message
            or f"模型能力未配置：{capability}。请在后端配置 AI_BASE_URL / AI_API_KEY / AI_MODEL。",
            code="capability_unavailable",
            status_code=503,
            details={"capability": capability, **(details or {})},
        )


class ModelTimeout(ModelError):
    status_code = 504
    code = "model_timeout"
    retryable = True


class ModelRateLimited(ModelError):
    status_code = 503
    code = "model_rate_limited"
    retryable = True


class ModelServerError(ModelError):
    status_code = 502
    code = "model_server_error"
    retryable = True


class ModelAuthError(ModelError):
    status_code = 502
    code = "model_auth_error"


class ModelBadRequest(ModelError):
    status_code = 502
    code = "model_bad_request"


class ModelBadResponse(ModelError):
    status_code = 502
    code = "model_bad_response"


class ModelSchemaError(ModelError):
    status_code = 502
    code = "model_schema_invalid"
