import { validationError } from "@/lib/server/errors";

/** Permissive UUID shape check: contest rows use UUIDv4 and UUIDv7. */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type FieldIssue = { loc: Array<string | number>; msg: string; type: string };

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function requireUuid(value: unknown, field: string): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw validationError("请求字段校验失败", [
      { loc: ["path", field], msg: "必须是合法的 UUID", type: "value_error" } satisfies FieldIssue,
    ]);
  }
  return value;
}

export function optionalUuid(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  return requireUuid(value, field);
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    throw validationError("请求字段校验失败", [
      { loc: ["body"], msg: "请求体必须是合法 JSON", type: "json_invalid" },
    ]);
  }
  if (!isPlainObject(payload)) {
    throw validationError("请求字段校验失败", [
      { loc: ["body"], msg: "请求体必须是 JSON 对象", type: "value_error" },
    ]);
  }
  return payload;
}

export function toInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.trunc(value);
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
  }
  return null;
}
