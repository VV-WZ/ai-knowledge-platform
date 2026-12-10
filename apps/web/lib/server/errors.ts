import { randomUUID } from "node:crypto";

export type ErrorDetails = Record<string, unknown>;

/**
 * Mirrors `app.core.errors.AppError` from the FastAPI service so existing
 * clients keep parsing the same envelope.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ErrorDetails;

  constructor(status: number, code: string, message: string, details: ErrorDetails = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function unauthenticated(message = "未登录或会话已过期"): ApiError {
  return new ApiError(401, "unauthenticated", message);
}

export function validationError(message: string, fields: unknown[]): ApiError {
  return new ApiError(422, "validation_error", message, { fields });
}

export function invalidRequest(message: string, code = "invalid_request"): ApiError {
  return new ApiError(400, code, message);
}

const REQUEST_ID_HEADER = "x-request-id";

export function resolveRequestId(request: Request): string {
  const incoming = request.headers.get(REQUEST_ID_HEADER);
  if (incoming && incoming.trim()) {
    return incoming.trim();
  }
  return `req_${randomUUID().replace(/-/g, "")}`;
}

export type ErrorEnvelope = {
  error: {
    code: string;
    message: string;
    details: ErrorDetails;
    request_id: string;
  };
};

export function errorEnvelope(
  code: string,
  message: string,
  details: ErrorDetails,
  requestId: string,
): ErrorEnvelope {
  return { error: { code, message, details, request_id: requestId } };
}

export function toResponseBody(error: unknown, requestId: string): { status: number; body: ErrorEnvelope } {
  if (error instanceof ApiError) {
    return {
      status: error.status,
      body: errorEnvelope(error.code, error.message, error.details, requestId),
    };
  }
  console.error("[web-api] unhandled error", error);
  return {
    status: 500,
    body: errorEnvelope("internal_error", "服务内部错误", {}, requestId),
  };
}

type JsonResponseInit = {
  cookies?: string[];
};

export function jsonResponse(
  data: unknown,
  status: number,
  requestId: string,
  init: JsonResponseInit = {},
): Response {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    [REQUEST_ID_HEADER]: requestId,
  });
  for (const cookie of init.cookies ?? []) {
    headers.append("set-cookie", cookie);
  }
  return new Response(JSON.stringify(data), { status, headers });
}

export function emptyResponse(
  status: number,
  requestId: string,
  init: JsonResponseInit = {},
): Response {
  const headers = new Headers({
    "cache-control": "no-store",
    [REQUEST_ID_HEADER]: requestId,
  });
  for (const cookie of init.cookies ?? []) {
    headers.append("set-cookie", cookie);
  }
  return new Response(null, { status, headers });
}

export function errorResponse(error: unknown, requestId: string): Response {
  const { status, body } = toResponseBody(error, requestId);
  return jsonResponse(body, status, requestId);
}

export function isPgError(error: unknown): error is { code: string } {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
  );
}
