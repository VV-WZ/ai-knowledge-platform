import { ApiError } from "@/lib/server/errors";

/**
 * OpenAI-compatible provider adapter for the contest deployment.
 *
 * Design constraints:
 * - `AI_API_KEY` is read from the server environment only. It is never logged,
 *   returned or included in error details.
 * - The default timeout stays below the Trae gateway's 30 second first-byte
 *   budget. `AI_TIMEOUT_SECONDS` may lower it but never raise it above 29s.
 * - 429/5xx/transport failures use capped exponential backoff. 401/403 and
 *   other 4xx responses are never retried.
 */

export type AiRole = "system" | "user" | "assistant";

export type AiMessage = { role: AiRole; content: string };

export type AiUsage = {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
};

export type AiConfig = {
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
  maxRetries: number;
  retryBackoffMs: number;
};

export type AiChatResult = {
  content: string;
  model: string;
  usage: AiUsage;
  finishReason: string | null;
};

export type AiStreamChunk = {
  delta: string;
  model: string | null;
  finishReason: string | null;
  usage: AiUsage | null;
};

export type AiUsageSnapshot = {
  requests: number;
  failures: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
};

const DEFAULT_TIMEOUT_SECONDS = 25;
const MAX_TIMEOUT_SECONDS = 29; // Trae gateway first-byte budget is 30s.
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_BACKOFF_SECONDS = 0.5;
const MAX_RETRY_BACKOFF_MS = 8000;

const usageTracker = {
  requests: 0,
  failures: 0,
  prompt_tokens: 0,
  completion_tokens: 0,
  total_tokens: 0,
};

export class ModelError extends ApiError {
  readonly retryable: boolean;

  constructor(
    status: number,
    code: string,
    message: string,
    details: Record<string, unknown> = {},
    retryable = false,
  ) {
    super(status, code, message, details);
    this.name = "ModelError";
    this.retryable = retryable;
  }
}

export function modelNotConfigured(capability = "llm"): ModelError {
  return new ModelError(
    503,
    "capability_unavailable",
    "模型服务未配置，无法调用真实模型",
    {
      capability,
      hint: "配置 AI_BASE_URL / AI_API_KEY / AI_MODEL 后才会调用模型；系统不会伪造模型输出",
    },
  );
}

export function modelTimeout(): ModelError {
  return new ModelError(504, "model_timeout", "模型服务响应超时", {
    timeout_seconds: Math.round(readTimeoutSeconds()),
  }, true);
}

export function modelRateLimited(): ModelError {
  return new ModelError(503, "model_rate_limited", "模型服务限流，请稍后重试", {}, true);
}

export function modelServerError(): ModelError {
  return new ModelError(502, "model_server_error", "模型服务暂时不可用", {}, true);
}

export function modelAuthError(): ModelError {
  return new ModelError(502, "model_auth_error", "模型服务鉴权失败，请检查后端配置");
}

export function modelBadRequest(): ModelError {
  return new ModelError(502, "model_bad_request", "模型请求被拒绝");
}

export function modelBadResponse(message = "模型返回内容不合法"): ModelError {
  return new ModelError(502, "model_bad_response", message);
}

export function modelCallFailed(): ModelError {
  return new ModelError(502, "model_call_failed", "模型调用失败");
}

function toNumber(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function readTimeoutSeconds(): number {
  const configured = toNumber(process.env.AI_TIMEOUT_SECONDS, DEFAULT_TIMEOUT_SECONDS);
  return Math.min(Math.max(configured, 1), MAX_TIMEOUT_SECONDS);
}

export function aiProviderName(): string {
  return (process.env.AI_PROVIDER ?? "").trim() || "openai-compatible";
}

export function readAiConfig(): AiConfig | null {
  const baseUrl = (process.env.AI_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const apiKey = (process.env.AI_API_KEY ?? "").trim();
  const model = (process.env.AI_MODEL ?? "").trim();
  if (!baseUrl || !apiKey || !model) {
    return null;
  }
  return {
    provider: aiProviderName(),
    baseUrl,
    model,
    apiKey,
    timeoutMs: Math.round(readTimeoutSeconds() * 1000),
    maxRetries: Math.max(0, Math.trunc(toNumber(process.env.AI_MAX_RETRIES, DEFAULT_MAX_RETRIES))),
    retryBackoffMs: Math.max(
      0,
      toNumber(process.env.AI_RETRY_BACKOFF_SECONDS, DEFAULT_RETRY_BACKOFF_SECONDS) * 1000,
    ),
  };
}

export function aiConfigured(): boolean {
  return readAiConfig() !== null;
}

export function aiUsageSnapshot(): AiUsageSnapshot {
  return { ...usageTracker };
}

function recordUsage(usage: AiUsage): void {
  usageTracker.requests += 1;
  usageTracker.prompt_tokens += usage.prompt_tokens;
  usageTracker.completion_tokens += usage.completion_tokens;
  usageTracker.total_tokens += usage.total_tokens;
}

function recordFailure(): void {
  usageTracker.failures += 1;
}

function zeroUsage(): AiUsage {
  return { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function parseUsage(value: unknown): AiUsage | null {
  if (!isObject(value)) {
    return null;
  }
  const prompt = value.prompt_tokens;
  const completion = value.completion_tokens;
  const total = value.total_tokens;
  if (
    typeof prompt !== "number" &&
    typeof completion !== "number" &&
    typeof total !== "number"
  ) {
    return null;
  }
  const promptTokens = typeof prompt === "number" ? prompt : 0;
  const completionTokens = typeof completion === "number" ? completion : 0;
  return {
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: typeof total === "number" ? total : promptTokens + completionTokens,
  };
}

function errorForStatus(status: number): ModelError {
  if (status === 401 || status === 403) {
    return modelAuthError();
  }
  if (status === 429) {
    return modelRateLimited();
  }
  if (status === 408) {
    return modelTimeout();
  }
  if (status >= 500 && status < 600) {
    return modelServerError();
  }
  if (status >= 400 && status < 500) {
    return modelBadRequest();
  }
  return modelCallFailed();
}

function shouldRetry(error: ModelError, attempt: number, config: AiConfig): boolean {
  return error.retryable && attempt < config.maxRetries;
}

function backoffDelay(attempt: number, config: AiConfig): number {
  return Math.min(config.retryBackoffMs * 2 ** (attempt - 1), MAX_RETRY_BACKOFF_MS);
}

async function sleep(ms: number): Promise<void> {
  if (ms > 0) {
    await new Promise((resolve) => setTimeout(resolve, ms));
  }
}

function chatUrl(config: AiConfig): string {
  if (config.baseUrl.endsWith("/chat/completions")) {
    return config.baseUrl;
  }
  return `${config.baseUrl}/chat/completions`;
}

function chatPayload(
  config: AiConfig,
  messages: AiMessage[],
  stream: boolean,
): Record<string, unknown> {
  return {
    model: config.model,
    messages,
    stream,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
  };
}

function requestHeaders(config: AiConfig): HeadersInit {
  return {
    "content-type": "application/json",
    accept: "application/json",
    authorization: `Bearer ${config.apiKey}`,
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) {
      throw modelTimeout();
    }
    throw modelServerError();
  } finally {
    clearTimeout(timer);
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(modelTimeout()), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

async function discardBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // The body may already be closed.
  }
}

async function requestJson(
  config: AiConfig,
  messages: AiMessage[],
): Promise<Record<string, unknown>> {
  const payload = chatPayload(config, messages, false);
  const url = chatUrl(config);
  let attempt = 0;

  for (;;) {
    let response: Response;
    try {
      response = await fetchWithTimeout(
        url,
        {
          method: "POST",
          headers: requestHeaders(config),
          body: JSON.stringify(payload),
        },
        config.timeoutMs,
      );
    } catch (error) {
      const modelError = error instanceof ModelError ? error : modelServerError();
      if (shouldRetry(modelError, attempt, config)) {
        attempt += 1;
        await sleep(backoffDelay(attempt, config));
        continue;
      }
      throw modelError;
    }

    if (response.status >= 400) {
      const modelError = errorForStatus(response.status);
      await discardBody(response);
      if (shouldRetry(modelError, attempt, config)) {
        attempt += 1;
        await sleep(backoffDelay(attempt, config));
        continue;
      }
      throw modelError;
    }

    let text: string;
    try {
      text = await withTimeout(response.text(), config.timeoutMs);
    } catch (error) {
      await discardBody(response);
      const modelError = error instanceof ModelError ? error : modelServerError();
      if (shouldRetry(modelError, attempt, config)) {
        attempt += 1;
        await sleep(backoffDelay(attempt, config));
        continue;
      }
      throw modelError;
    }

    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw modelBadResponse("模型返回的不是合法 JSON");
    }
    if (!isObject(data)) {
      throw modelBadResponse("模型返回的 JSON 顶层不是对象");
    }
    return data;
  }
}

/** Non-streaming chat completion. */
export async function completeChat(messages: AiMessage[]): Promise<AiChatResult> {
  const config = readAiConfig();
  if (!config) {
    throw modelNotConfigured();
  }

  let data: Record<string, unknown>;
  try {
    data = await requestJson(config, messages);
  } catch (error) {
    recordFailure();
    throw error;
  }

  const choices = Array.isArray(data.choices) ? data.choices : [];
  if (choices.length === 0) {
    recordFailure();
    throw modelBadResponse("模型返回缺少 choices");
  }
  const choice = isObject(choices[0]) ? choices[0] : {};
  const message = isObject(choice.message) ? choice.message : {};
  let content = stringValue(message.content);
  if (content === null) {
    content = stringValue(choice.text);
  }
  if (content === null) {
    recordFailure();
    throw modelBadResponse("模型返回缺少文本内容");
  }

  const usage = parseUsage(data.usage) ?? zeroUsage();
  recordUsage(usage);
  return {
    content,
    model: stringValue(data.model) ?? config.model,
    usage,
    finishReason: stringValue(choice.finish_reason),
  };
}

type SseLineResult = AiStreamChunk | "done" | null;

function parseSseLine(line: string, fallbackModel: string): SseLineResult {
  if (!line || line.startsWith(":")) {
    return null;
  }
  if (!line.startsWith("data:")) {
    return null;
  }
  const raw = line.slice(5).trim();
  if (!raw) {
    return null;
  }
  if (raw === "[DONE]") {
    return "done";
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw modelBadResponse("模型流式分片不是合法 JSON");
  }
  if (!isObject(payload)) {
    return null;
  }

  const usage = parseUsage(payload.usage);
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const model = stringValue(payload.model) ?? fallbackModel;

  if (choices.length === 0) {
    if (usage) {
      return { delta: "", model, finishReason: null, usage };
    }
    return null;
  }

  const choice = isObject(choices[0]) ? choices[0] : {};
  const delta = isObject(choice.delta) ? choice.delta : {};
  const content = stringValue(delta.content) ?? "";
  const finishReason = stringValue(choice.finish_reason);
  if (!content && !finishReason && !usage) {
    return null;
  }
  return { delta: content, model, finishReason, usage };
}

async function readWithTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timeoutMs: number,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(modelTimeout()), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

async function* readSse(
  response: Response,
  timeoutMs: number,
): AsyncGenerator<AiStreamChunk> {
  if (!response.body) {
    throw modelBadResponse("模型流式响应缺少响应体");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  try {
    for (;;) {
      const { value, done } = await readWithTimeout(reader, timeoutMs);
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline).replace(/\r$/, "");
        buffer = buffer.slice(newline + 1);
        const parsed = parseSseLine(line, "");
        if (parsed === "done") {
          return;
        }
        if (parsed) {
          yield parsed;
        }
        newline = buffer.indexOf("\n");
      }
    }

    const tail = buffer.replace(/\r$/, "");
    if (tail) {
      const parsed = parseSseLine(tail, "");
      if (parsed && parsed !== "done") {
        yield parsed;
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // The response may already be closed.
    }
  }
}

/** Streaming chat completion using the OpenAI SSE protocol. */
export async function* streamChat(messages: AiMessage[]): AsyncGenerator<AiStreamChunk> {
  const config = readAiConfig();
  if (!config) {
    throw modelNotConfigured();
  }

  const payload = chatPayload(config, messages, true);
  const url = chatUrl(config);
  let attempt = 0;
  let response: Response | null = null;

  for (;;) {
    try {
      response = await fetchWithTimeout(
        url,
        {
          method: "POST",
          headers: { ...requestHeaders(config), accept: "text/event-stream" },
          body: JSON.stringify(payload),
        },
        config.timeoutMs,
      );
    } catch (error) {
      const modelError = error instanceof ModelError ? error : modelServerError();
      if (shouldRetry(modelError, attempt, config)) {
        attempt += 1;
        await sleep(backoffDelay(attempt, config));
        continue;
      }
      recordFailure();
      throw modelError;
    }

    if (response.status < 400) {
      break;
    }
    const modelError = errorForStatus(response.status);
    await discardBody(response);
    if (shouldRetry(modelError, attempt, config)) {
      attempt += 1;
      await sleep(backoffDelay(attempt, config));
      continue;
    }
    recordFailure();
    throw modelError;
  }

  if (!response) {
    recordFailure();
    throw modelCallFailed();
  }

  let usageRecorded = false;
  try {
    for await (const chunk of readSse(response, config.timeoutMs)) {
      if (chunk.usage && !usageRecorded) {
        recordUsage(chunk.usage);
        usageRecorded = true;
      }
      yield chunk;
    }
    if (!usageRecorded) {
      recordUsage(zeroUsage());
    }
  } catch (error) {
    if (!usageRecorded) {
      recordFailure();
    }
    throw error instanceof ModelError ? error : modelServerError();
  }
}
