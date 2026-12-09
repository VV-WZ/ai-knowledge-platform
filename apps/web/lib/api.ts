export const API_BASE =
  process.env.API_BASE_URL?.replace(/\/$/, "") ?? "http://localhost:8010";

// Render cold starts routinely exceed the old 8s budget. Keep this
// configurable per environment; the BFF uses BFF_TIMEOUT_MS separately.
const DEFAULT_API_TIMEOUT_MS = 60000;

function apiTimeoutMs(): number {
  const raw = Number(process.env.API_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_API_TIMEOUT_MS;
}

export type ApiResult<T> =
  | { ok: true; data: T; status: number }
  | { ok: false; error: string; status: number; code?: string };

type ErrorEnvelope = {
  error?: {
    code?: string;
    message?: string;
  };
};

export async function readResponse<T>(response: Response): Promise<ApiResult<T>> {
  const status = response.status;
  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = text;
    }
  }

  if (!response.ok) {
    const envelope = payload as ErrorEnvelope | null;
    return {
      ok: false,
      status,
      code: envelope?.error?.code,
      error:
        envelope?.error?.message ??
        (typeof payload === "string" && payload
          ? payload
          : `HTTP ${status} ${response.statusText}`),
    };
  }

  if (status === 204 || text.length === 0) {
    return { ok: true, data: undefined as T, status };
  }
  return { ok: true, data: payload as T, status };
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<ApiResult<T>> {
  const url = path.startsWith("http") ? path : `${API_BASE}${path}`;
  const headers = new Headers(init.headers);
  if (!headers.has("accept")) {
    headers.set("accept", "application/json");
  }
  try {
    const response = await fetch(url, {
      ...init,
      headers,
      cache: "no-store",
      signal: init.signal ?? AbortSignal.timeout(apiTimeoutMs()),
    });
    return await readResponse<T>(response);
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error:
        error instanceof Error
          ? error.name === "TimeoutError"
            ? "API 请求超时"
            : error.message
          : "无法连接 API",
    };
  }
}
