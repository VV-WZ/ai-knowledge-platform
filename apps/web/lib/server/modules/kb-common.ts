import type { TxSql } from "@/lib/server/db";
import { ApiError, validationError } from "@/lib/server/errors";

/**
 * Small, self-contained helpers for the source-import and knowledge modules.
 * They intentionally live next to those modules instead of the shared
 * `common.ts` so this feature can be committed on its own.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type FieldIssue = { loc: Array<string | number>; msg: string; type: string };

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function fieldIssue(field: string, message: string): FieldIssue {
  return { loc: ["body", field], msg: message, type: "value_error" };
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
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw validationError("请求字段校验失败", [
      { loc: ["body"], msg: "请求体必须是 JSON 对象", type: "value_error" },
    ]);
  }
  return payload as Record<string, unknown>;
}

export async function requireWorkspace(
  tx: TxSql,
  userId: string,
  workspaceId: string,
): Promise<void> {
  if (!isUuid(workspaceId)) {
    throw new ApiError(404, "workspace_not_found", "工作区不存在或无权访问");
  }
  const rows = await tx<{ ok: number }[]>`
    select 1 as ok
    from workspace_members
    where workspace_id = ${workspaceId}
      and user_id = ${userId}
    limit 1
  `;
  if (rows.length === 0) {
    throw new ApiError(404, "workspace_not_found", "工作区不存在或无权访问");
  }
}
