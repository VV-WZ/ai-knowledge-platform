import { setCurrentUser, withTransaction, type TxSql } from "@/lib/server/db";
import { ApiError, validationError } from "@/lib/server/errors";
import { toIso } from "@/lib/server/serialize";

export type RouteParams = Record<string, string>;

export type ModuleContext = {
  requestId: string;
  params: RouteParams;
};

export type ModuleHandler = (request: Request, context: ModuleContext) => Promise<Response>;

export type ModuleRoute = {
  method: string;
  /** Pattern segments may use `:name` placeholders, e.g. `/api/v1/nodes/:nodeId`. */
  pattern: string;
  handler: ModuleHandler;
};

export type DispatchContext = { requestId: string };

export type FieldIssue = { loc: Array<string | number>; msg: string; type: string };

export type JsonObject = Record<string, unknown>;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** pg returns json/jsonb columns as strings unless a global transform is installed. */
export function parseJson(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export function asJsonObject(value: unknown): JsonObject {
  const parsed = parseJson(value);
  return isJsonObject(parsed) ? parsed : {};
}

/** Serializes an object as a real jsonb value rather than a jsonb string scalar. */
export function jsonParam(tx: TxSql, value: unknown): ReturnType<TxSql["json"]> {
  return tx.json((value ?? {}) as never);
}

export async function readJsonObject(request: Request): Promise<JsonObject> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    throw validationError("请求字段校验失败", [
      { loc: ["body"], msg: "请求体必须是合法 JSON", type: "json_invalid" },
    ]);
  }
  if (!isJsonObject(payload)) {
    throw validationError("请求字段校验失败", [
      { loc: ["body"], msg: "请求体必须是 JSON 对象", type: "value_error" },
    ]);
  }
  return payload;
}

export function fieldIssue(field: string, message: string): FieldIssue {
  return { loc: ["body", field], msg: message, type: "value_error" };
}

export function failValidation(issues: FieldIssue[], message = "请求字段校验失败"): never {
  throw validationError(message, issues);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function requireUuidParam(params: RouteParams, key: string): string {
  const value = params[key];
  if (!isUuid(value)) {
    throw new ApiError(404, "not_found", "资源不存在或无权访问", { param: key });
  }
  return value;
}

export function optionalUuid(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  if (!isUuid(value)) {
    throw validationError("请求字段校验失败", [
      fieldIssue(field, `${field} 必须是 UUID`),
    ]);
  }
  return value;
}

export function requireString(
  body: JsonObject,
  field: string,
  min: number,
  max: number,
): string {
  const value = body[field];
  if (typeof value !== "string") {
    throw validationError("请求字段校验失败", [fieldIssue(field, `${field} 必须是字符串`)]);
  }
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw validationError("请求字段校验失败", [
      fieldIssue(field, `${field} 长度需在 ${min} 到 ${max} 之间`),
    ]);
  }
  return trimmed;
}

export function optionalString(
  body: JsonObject,
  field: string,
  max: number,
): string | null {
  if (!(field in body)) {
    return null;
  }
  const value = body[field];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string") {
    throw validationError("请求字段校验失败", [fieldIssue(field, `${field} 必须是字符串`)]);
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    throw validationError("请求字段校验失败", [
      fieldIssue(field, `${field} 长度不能超过 ${max}`),
    ]);
  }
  return trimmed || null;
}

export function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") {
      continue;
    }
    const tag = item.trim().slice(0, 40);
    if (tag && !result.includes(tag)) {
      result.push(tag);
    }
  }
  return result.slice(0, 20);
}

export function normalizeText(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  return value.replace(/\s+/g, " ").trim();
}

export function firstLine(value: string | null | undefined, limit = 90): string {
  const cleaned = normalizeText(value);
  if (!cleaned) {
    return "未命名条目";
  }
  return cleaned.slice(0, limit);
}

export function truncate(value: string, limit: number): string {
  return value.length <= limit ? value : `${value.slice(0, limit - 1)}…`;
}

export function expectedVersion(request: Request, bodyVersion: unknown): number | null {
  const header = request.headers.get("if-match");
  const raw = header?.trim();
  if (!raw) {
    return typeof bodyVersion === "number" &&
      Number.isInteger(bodyVersion) &&
      bodyVersion >= 1
      ? bodyVersion
      : null;
  }
  const cleaned = raw.replace(/^W\//i, "").trim().replace(/^"|"$/g, "");
  const parsed = Number(cleaned);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new ApiError(422, "invalid_if_match", "If-Match 必须是版本号");
  }
  return parsed;
}

export function ensureVersion(current: number, expected: number | null, message: string): void {
  if (expected !== null && expected !== current) {
    throw new ApiError(409, "version_conflict", message, {
      current_version: current,
      expected_version: expected,
    });
  }
}

export function notFound(message: string, code: string): ApiError {
  return new ApiError(404, code, message);
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "23505"
  );
}

/** Runs a transaction with `app.user_id` set so FORCE RLS policies apply. */
export async function withUser<T>(
  userId: string,
  fn: (tx: TxSql) => Promise<T>,
): Promise<T> {
  return withTransaction(async (tx) => {
    await setCurrentUser(tx, userId);
    return fn(tx);
  });
}

export async function requireWorkspace(
  tx: TxSql,
  userId: string,
  workspaceId: string,
): Promise<void> {
  const rows = await tx<{ id: string }[]>`
    select w.id
    from workspaces w
    join workspace_members m on m.workspace_id = w.id
    where w.id = ${workspaceId}
      and m.user_id = ${userId}
      and w.deleted_at is null
    limit 1
  `;
  if (!rows[0]) {
    throw notFound("工作区不存在或无权访问", "workspace_not_found");
  }
}

/** Serializes a pg timestamptz value using the same wire format as Pydantic. */
export function iso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return toIso(value);
}

export function jsonb(value: unknown): string {
  return JSON.stringify(value ?? {});
}

export function countOf(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Matches a `:param` route pattern and returns a dispatcher compatible with handlers.ts. */
export function matchModuleRoute(
  routes: ModuleRoute[],
  method: string,
  path: string,
): ((request: Request, context: DispatchContext) => Promise<Response>) | null {
  const upper = method.toUpperCase();
  const pathSegments = path.split("/").filter(Boolean);
  for (const route of routes) {
    if (route.method.toUpperCase() !== upper) {
      continue;
    }
    const patternSegments = route.pattern.split("/").filter(Boolean);
    if (patternSegments.length !== pathSegments.length) {
      continue;
    }
    const params: RouteParams = {};
    let matched = true;
    for (let index = 0; index < patternSegments.length; index += 1) {
      const pattern = patternSegments[index];
      const segment = pathSegments[index];
      if (pattern.startsWith(":")) {
        params[pattern.slice(1)] = decodeURIComponent(segment);
        continue;
      }
      if (pattern !== segment) {
        matched = false;
        break;
      }
    }
    if (!matched) {
      continue;
    }
    return (request, context) =>
      route.handler(request, { requestId: context.requestId, params });
  }
  return null;
}
