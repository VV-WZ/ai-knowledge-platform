import { createHash, randomUUID } from "node:crypto";

import { requireUser } from "@/lib/server/auth";
import { setCurrentUser, withTransaction, type TxSql } from "@/lib/server/db";
import {
  ApiError,
  emptyResponse,
  jsonResponse,
  validationError,
} from "@/lib/server/errors";
import { toIso } from "@/lib/server/serialize";
import {
  DOWNLOAD_URL_TTL_SECONDS,
  MAX_UPLOAD_BYTES,
  SUPPORTED_SOURCE_EXTENSIONS,
  UPLOAD_URL_TTL_SECONDS,
  guessMime,
  headObject,
  objectKey,
  presignGetUrl,
  presignPutUrl,
  sanitizeFilename,
} from "@/lib/server/modules/storage";
import {
  fieldIssue,
  isUuid,
  readJsonObject,
  requireWorkspace,
} from "@/lib/server/modules/kb-common";
import { jsonParam } from "@/lib/server/modules/common";
import type { ModuleRoute } from "@/lib/server/modules/types";

const MAX_EXTRACTED_CHARS = 2_000_000;
const MAX_EXTRACTED_PAGES = 200;

function clampLimit(raw: string | null, fallback: number, max: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(Math.floor(parsed), max);
}

function requireId(value: string | undefined, code: string, message: string): string {
  if (!isUuid(value ?? "")) {
    throw new ApiError(404, code, message);
  }
  return value as string;
}

type FileRow = {
  id: string;
  workspace_id: string | null;
  user_id: string;
  purpose: string;
  bucket: string;
  storage_key: string;
  original_name: string;
  mime: string | null;
  size_bytes: number | string;
  sha256: string | null;
  status: string;
  meta: Record<string, unknown>;
  created_at: Date;
};

type SourceRow = {
  id: string;
  workspace_id: string;
  owner_id: string;
  type: string;
  title: string;
  status: string;
  index_status: string;
  current_version_id: string | null;
  file_id: string | null;
  origin_url: string | null;
  license: string | null;
  language: string | null;
  error: Record<string, unknown> | null;
  meta: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
};

type VersionRow = {
  id: string;
  source_id: string;
  workspace_id: string;
  version_no: number;
  file_id: string | null;
  sha256: string | null;
  fetched_at: Date;
  parse_status: string;
  created_at: Date;
};

type ArtifactRow = {
  id: string;
  source_id: string;
  source_version_id: string;
  workspace_id: string;
  parser: string;
  parser_version: string;
  status: string;
  page_count: number | null;
  stats: Record<string, unknown>;
  warnings: unknown[];
  error: Record<string, unknown> | null;
  created_at: Date;
};

function sizeOf(value: number | string): number {
  return typeof value === "number" ? value : Number(value);
}

/**
 * Supabase's pooler can hand jsonb columns back as decoded text depending on
 * the route, so normalise both shapes before serializing.
 */
function asObject(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Older rows were written by stringifying JSON into a jsonb parameter, which
 * stored string scalars; merging them later produced an array of strings.
 * Flatten that shape back into one object so cover, size and parser info stay
 * readable without rewriting stored data.
 */
function asMetaObject(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) {
    const merged: Record<string, unknown> = {};
    for (const item of value) {
      Object.assign(merged, asMetaObject(item));
    }
    return merged;
  }
  return asObject(value);
}

function asObjectOrNull(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) {
    return null;
  }
  const parsed = asObject(value);
  return Object.keys(parsed).length > 0 ? parsed : null;
}

function asArray(value: unknown): unknown[] {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return Array.isArray(value) ? value : [];
}

function toFileOut(row: FileRow) {
  return {
    id: row.id,
    workspace_id: row.workspace_id,
    purpose: row.purpose,
    original_name: row.original_name,
    mime: row.mime,
    size_bytes: sizeOf(row.size_bytes),
    sha256: row.sha256,
    status: row.status,
    created_at: toIso(row.created_at),
  };
}

export function toSourceOut(row: SourceRow) {
  return {
    id: row.id,
    workspace_id: row.workspace_id,
    owner_id: row.owner_id,
    type: row.type,
    title: row.title,
    status: row.status,
    index_status: row.index_status,
    current_version_id: row.current_version_id,
    file_id: row.file_id,
    origin_url: row.origin_url,
    license: row.license,
    language: row.language,
    error: asObjectOrNull(row.error),
    meta: asMetaObject(row.meta),
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
  };
}

function toVersionOut(row: VersionRow) {
  return {
    id: row.id,
    source_id: row.source_id,
    workspace_id: row.workspace_id,
    version_no: row.version_no,
    file_id: row.file_id,
    sha256: row.sha256,
    fetched_at: toIso(row.fetched_at),
    parse_status: row.parse_status,
    created_at: toIso(row.created_at),
  };
}

function toArtifactOut(row: ArtifactRow) {
  return {
    id: row.id,
    source_id: row.source_id,
    source_version_id: row.source_version_id,
    parser: row.parser,
    parser_version: row.parser_version,
    status: row.status,
    page_count: row.page_count,
    stats: asObject(row.stats),
    warnings: asArray(row.warnings),
    error: asObjectOrNull(row.error),
    created_at: toIso(row.created_at),
  };
}

async function loadSource(tx: TxSql, sourceId: string): Promise<SourceRow> {
  const rows = await tx<SourceRow[]>`
    select id, workspace_id, owner_id, type, title, status, index_status,
           current_version_id, file_id, origin_url, license, language,
           error, meta, created_at, updated_at
    from sources
    where id = ${sourceId}
      and deleted_at is null
    limit 1
  `;
  const row = rows[0];
  if (!row) {
    throw new ApiError(404, "source_not_found", "资料不存在或无权访问");
  }
  return row;
}

async function latestVersion(tx: TxSql, source: SourceRow): Promise<VersionRow | null> {
  if (source.current_version_id) {
    const rows = await tx<VersionRow[]>`
      select id, source_id, workspace_id, version_no, file_id, sha256,
             fetched_at, parse_status, created_at
      from source_versions
      where id = ${source.current_version_id}
      limit 1
    `;
    if (rows[0]) {
      return rows[0];
    }
  }
  const rows = await tx<VersionRow[]>`
    select id, source_id, workspace_id, version_no, file_id, sha256,
           fetched_at, parse_status, created_at
    from source_versions
    where source_id = ${source.id}
    order by version_no desc
    limit 1
  `;
  return rows[0] ?? null;
}

async function latestArtifact(tx: TxSql, version: VersionRow | null): Promise<ArtifactRow | null> {
  if (!version) {
    return null;
  }
  const rows = await tx<ArtifactRow[]>`
    select id, source_id, source_version_id, workspace_id, parser, parser_version,
           status, page_count, stats, warnings, error, created_at
    from parse_artifacts
    where source_version_id = ${version.id}
    order by created_at desc
    limit 1
  `;
  return rows[0] ?? null;
}

async function sourceDetail(tx: TxSql, source: SourceRow) {
  const version = await latestVersion(tx, source);
  const artifact = await latestArtifact(tx, version);
  let spanCount = 0;
  if (version) {
    const rows = await tx<{ count: string | number }[]>`
      select count(*)::int as count
      from source_spans
      where source_version_id = ${version.id}
    `;
    spanCount = sizeOf(rows[0]?.count ?? 0);
  }
  const outline = asArray(asMetaObject(source.meta).outline);
  return {
    ...toSourceOut(source),
    current_version: version ? toVersionOut(version) : null,
    artifact: artifact ? toArtifactOut(artifact) : null,
    outline,
    span_count: spanCount,
  };
}

function validateUploadBody(body: Record<string, unknown>) {
  const issues = [];
  const filename = typeof body.filename === "string" ? body.filename.trim() : "";
  if (filename.length < 1 || filename.length > 255) {
    issues.push(fieldIssue("filename", "文件名长度需在 1 到 255 之间"));
  }
  const size = Number(body.size_bytes);
  if (!Number.isFinite(size) || size <= 0) {
    issues.push(fieldIssue("size_bytes", "size_bytes 必须是正数"));
  }
  if (body.mime !== undefined && typeof body.mime !== "string") {
    issues.push(fieldIssue("mime", "mime 必须是字符串"));
  }
  if (body.purpose !== undefined && body.purpose !== "source") {
    issues.push(fieldIssue("purpose", "竞赛版仅支持 purpose=source"));
  }
  if (issues.length > 0) {
    throw validationError("请求字段校验失败", issues);
  }
  return {
    filename,
    size: Number(size),
    mime: typeof body.mime === "string" ? body.mime : null,
  };
}

function stripExtension(name: string): string {
  return name.replace(/\.[^.]+$/, "") || name;
}

async function initUpload(request: Request, context: { requestId: string; params: Record<string, string> }) {
  const user = await requireUser(request);
  const workspaceId = requireId(
    context.params.workspaceId,
    "workspace_not_found",
    "工作区不存在或无权访问",
  );
  const body = await readJsonObject(request);
  const { filename, size, mime: providedMime } = validateUploadBody(body);

  if (size > MAX_UPLOAD_BYTES) {
    throw new ApiError(413, "payload_too_large", "文件超过 25MB 限制", {
      max_mb: 25,
    });
  }

  const safeName = sanitizeFilename(filename);
  const suffix = safeName.slice(safeName.lastIndexOf(".")).toLowerCase();
  if (!SUPPORTED_SOURCE_EXTENSIONS.includes(suffix)) {
    throw new ApiError(
      415,
      "unsupported_source_format",
      "比赛版暂不支持该格式解析",
      { filename: safeName, supported: SUPPORTED_SOURCE_EXTENSIONS },
    );
  }
  const mime = guessMime(safeName, providedMime);

  const fileId = randomUUID();
  const key = objectKey(workspaceId, fileId, safeName);
  const uploadUrl = presignPutUrl(key, mime, UPLOAD_URL_TTL_SECONDS);
  const expiresAt = new Date(Date.now() + UPLOAD_URL_TTL_SECONDS * 1000);

  const row = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    await requireWorkspace(tx, user.id, workspaceId);
    const rows = await tx<FileRow[]>`
      insert into files (
        id, workspace_id, user_id, purpose, bucket, storage_key,
        original_name, mime, size_bytes, status, meta
      )
      values (
        ${fileId}, ${workspaceId}, ${user.id}, 'source',
        ${process.env.S3_BUCKET ?? "kb"}, ${key},
        ${safeName}, ${mime}, ${size}, 'pending',
        ${jsonParam(tx, { declared_size: size, upload: "presigned_put" })}
      )
      returning id, workspace_id, user_id, purpose, bucket, storage_key,
                original_name, mime, size_bytes, sha256, status, meta, created_at
    `;
    return rows[0];
  });

  return jsonResponse(
    {
      file: toFileOut(row),
      upload: {
        mode: "single",
        method: "PUT",
        url: uploadUrl,
        headers: { "Content-Type": mime },
        expires_at: toIso(expiresAt),
      },
      object_key: key,
    },
    201,
    context.requestId,
  );
}

async function completeUpload(request: Request, context: { requestId: string; params: Record<string, string> }) {
  const user = await requireUser(request);
  const fileId = requireId(context.params.fileId, "file_not_found", "文件不存在或无权访问");
  const body = await readJsonObject(request);
  const sha256 = typeof body.sha256 === "string" ? body.sha256.trim().toLowerCase() : "";
  if (sha256 && !/^[0-9a-f]{64}$/.test(sha256)) {
    throw validationError("请求字段校验失败", [
      fieldIssue("sha256", "sha256 必须是 64 位十六进制字符串"),
    ]);
  }

  const file = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const rows = await tx<FileRow[]>`
      select id, workspace_id, user_id, purpose, bucket, storage_key,
             original_name, mime, size_bytes, sha256, status, meta, created_at
      from files
      where id = ${fileId}
        and deleted_at is null
      limit 1
    `;
    const row = rows[0];
    if (!row) {
      throw new ApiError(404, "file_not_found", "文件不存在或无权访问");
    }
    if (row.workspace_id) {
      await requireWorkspace(tx, user.id, row.workspace_id);
    }
    return row;
  });

  if (file.status === "ready") {
    return jsonResponse(toFileOut(file), 200, context.requestId);
  }
  if (file.status !== "pending") {
    throw new ApiError(409, "invalid_state", "文件当前状态不可完成上传", { status: file.status });
  }

  const head = await headObject(file.storage_key);
  if (head.size <= 0) {
    throw new ApiError(409, "file_empty", "对象存储中的文件为空");
  }
  if (head.size > MAX_UPLOAD_BYTES) {
    throw new ApiError(413, "payload_too_large", "文件超过 25MB 限制", { max_mb: 25 });
  }

  const updated = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    await requireWorkspace(tx, user.id, file.workspace_id ?? "");
    const rows = await tx<FileRow[]>`
      update files
      set size_bytes = ${head.size},
          sha256 = ${sha256 || file.sha256},
          status = 'ready',
          meta = meta || ${jsonParam(tx, {
            upload: "presigned_put",
            uploaded_at: new Date().toISOString(),
            sha256_source: sha256 ? "client" : "none",
            storage_size: head.size,
          })}
      where id = ${file.id}
      returning id, workspace_id, user_id, purpose, bucket, storage_key,
                original_name, mime, size_bytes, sha256, status, meta, created_at
    `;
    return rows[0];
  });

  return jsonResponse(toFileOut(updated), 200, context.requestId);
}

async function createSource(request: Request, context: { requestId: string; params: Record<string, string> }) {
  const user = await requireUser(request);
  const workspaceId = requireId(
    context.params.workspaceId,
    "workspace_not_found",
    "工作区不存在或无权访问",
  );
  const body = await readJsonObject(request);
  const fileId = typeof body.file_id === "string" ? body.file_id : "";
  if (!isUuid(fileId)) {
    throw validationError("请求字段校验失败", [fieldIssue("file_id", "file_id 必须是合法 UUID")]);
  }
  const requestedType = typeof body.type === "string" ? body.type : "file";
  if (requestedType !== "file") {
    throw new ApiError(415, "unsupported_source_format", "比赛版仅支持文件型资料导入", {
      type: requestedType,
    });
  }
  const titleInput = typeof body.title === "string" ? body.title.trim() : "";

  const result = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    await requireWorkspace(tx, user.id, workspaceId);

    const files = await tx<FileRow[]>`
      select id, workspace_id, user_id, purpose, bucket, storage_key,
             original_name, mime, size_bytes, sha256, status, meta, created_at
      from files
      where id = ${fileId}
        and deleted_at is null
      limit 1
    `;
    const file = files[0];
    if (!file) {
      throw new ApiError(404, "file_not_found", "文件不存在或无权访问");
    }
    if (file.purpose !== "source") {
      throw new ApiError(422, "invalid_file_purpose", "该文件不是资料用途");
    }
    if (file.workspace_id !== workspaceId) {
      throw new ApiError(404, "file_not_found", "文件不属于该工作区");
    }
    if (file.status !== "ready") {
      throw new ApiError(409, "file_not_ready", "文件尚未完成上传", { status: file.status });
    }

    const title = (titleInput || stripExtension(file.original_name)).slice(0, 300);
    const meta = {
      import: {
        type: "file",
        file_id: file.id,
        filename: file.original_name,
        mime: file.mime,
        size_bytes: sizeOf(file.size_bytes),
        sha256: file.sha256,
      },
      parser_plan: "browser_pdf_text",
    };
    const sources = await tx<SourceRow[]>`
      insert into sources (
        workspace_id, owner_id, type, title, status, file_id, meta
      )
      values (
        ${workspaceId}, ${user.id}, 'file', ${title}, 'pending_manual',
        ${file.id}, ${jsonParam(tx, meta)}
      )
      returning id, workspace_id, owner_id, type, title, status, index_status,
                current_version_id, file_id, origin_url, license, language,
                error, meta, created_at, updated_at
    `;
    const source = sources[0];
    if (!source) {
      throw new Error("created source row was not returned");
    }
    const versions = await tx<VersionRow[]>`
      insert into source_versions (
        source_id, workspace_id, version_no, file_id, sha256, parse_status
      )
      values (${source.id}, ${workspaceId}, 1, ${file.id}, ${file.sha256}, 'pending')
      returning id, source_id, workspace_id, version_no, file_id, sha256,
                fetched_at, parse_status, created_at
    `;
    const version = versions[0];
    if (!version) {
      throw new Error("created source version row was not returned");
    }
    const updatedSources = await tx<SourceRow[]>`
      update sources
      set current_version_id = ${version.id}, updated_at = now()
      where id = ${source.id}
      returning id, workspace_id, owner_id, type, title, status, index_status,
                current_version_id, file_id, origin_url, license, language,
                error, meta, created_at, updated_at
    `;
    return { source: updatedSources[0] ?? source, version };
  });

  return jsonResponse(
    {
      source: toSourceOut(result.source),
      current_version: toVersionOut(result.version),
      // No parse job exists in the contest build; the browser extracts PDF text.
      job: null,
    },
    201,
    context.requestId,
  );
}

async function listSources(request: Request, context: { requestId: string; params: Record<string, string> }) {
  const user = await requireUser(request);
  const workspaceId = requireId(
    context.params.workspaceId,
    "workspace_not_found",
    "工作区不存在或无权访问",
  );
  const url = new URL(request.url);
  const limit = clampLimit(url.searchParams.get("limit"), 50, 100);
  const type = url.searchParams.get("type");
  const status = url.searchParams.get("status");
  const cursor = url.searchParams.get("cursor");

  let cursorCreatedAt: string | null = null;
  let cursorId: string | null = null;
  if (cursor) {
    try {
      const decoded = Buffer.from(cursor, "base64url").toString("utf8");
      const [createdAt, id] = decoded.split("|");
      if (createdAt && isUuid(id ?? "")) {
        cursorCreatedAt = createdAt;
        cursorId = id;
      }
    } catch {
      throw new ApiError(422, "validation_error", "cursor 不合法");
    }
  }

  const rows = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const membership = requireWorkspace(tx, user.id, workspaceId);
    const listing = cursorCreatedAt && cursorId
      ? tx<SourceRow[]>`
          select id, workspace_id, owner_id, type, title, status, index_status,
                 current_version_id, file_id, origin_url, license, language,
                 error, meta, created_at, updated_at
          from sources
          where workspace_id = ${workspaceId}
            and deleted_at is null
            and (${type ?? null}::text is null or type = ${type ?? null})
            and (${status ?? null}::text is null or status = ${status ?? null})
            and (created_at, id) < (${cursorCreatedAt}::timestamptz, ${cursorId}::uuid)
          order by created_at desc, id desc
          limit ${limit + 1}
        `
      : tx<SourceRow[]>`
          select id, workspace_id, owner_id, type, title, status, index_status,
                 current_version_id, file_id, origin_url, license, language,
                 error, meta, created_at, updated_at
          from sources
          where workspace_id = ${workspaceId}
            and deleted_at is null
            and (${type ?? null}::text is null or type = ${type ?? null})
            and (${status ?? null}::text is null or status = ${status ?? null})
          order by created_at desc, id desc
          limit ${limit + 1}
        `;
    // Membership and listing are independent; pipelining them keeps the
    // endpoint at one round trip after the GUC is set.
    const [, items] = await Promise.all([membership, listing]);
    return items;
  });

  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  const nextCursor =
    hasMore && last
      ? Buffer.from(`${new Date(last.created_at).toISOString()}|${last.id}`, "utf8").toString("base64url")
      : null;

  return jsonResponse(
    { items: items.map(toSourceOut), next_cursor: nextCursor, has_more: hasMore },
    200,
    context.requestId,
  );
}

async function getSource(request: Request, context: { requestId: string; params: Record<string, string> }) {
  const user = await requireUser(request);
  const sourceId = requireId(context.params.sourceId, "source_not_found", "资料不存在或无权访问");
  const detail = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const source = await loadSource(tx, sourceId);
    return sourceDetail(tx, source);
  });
  return jsonResponse(detail, 200, context.requestId);
}

/**
 * Hands the browser a short-lived object-storage URL instead of proxying the
 * bytes: the gateway cuts the connection at 30s to first byte, and a
 * multi-megabyte PDF streamed through Next would trip it.
 */
async function downloadSource(
  request: Request,
  context: { requestId: string; params: Record<string, string> },
) {
  const user = await requireUser(request);
  const sourceId = requireId(context.params.sourceId, "source_not_found", "资料不存在或无权访问");

  const file = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const source = await loadSource(tx, sourceId);
    await requireWorkspace(tx, user.id, source.workspace_id);
    const version = await latestVersion(tx, source);
    const fileId = version?.file_id ?? source.file_id;
    if (!fileId) {
      throw new ApiError(404, "source_has_no_file", "该资料没有可下载的原始文件", {
        origin_url: source.origin_url,
      });
    }
    const rows = await tx<Pick<FileRow, "id" | "bucket" | "storage_key" | "original_name">[]>`
      select id, bucket, storage_key, original_name
      from files
      where id = ${fileId}
        and deleted_at is null
      limit 1
    `;
    const row = rows[0];
    if (!row) {
      throw new ApiError(404, "file_not_found", "原始文件不存在或无权访问");
    }
    return row;
  });

  // No response-content-disposition override: keeping the stored
  // `application/pdf` type lets Chromium/Firefox render the file inline, and
  // the `#page=N` fragment the caller appended survives the 302.
  const location = presignGetUrl(file.storage_key, DOWNLOAD_URL_TTL_SECONDS);
  return new Response(null, {
    status: 302,
    headers: {
      location,
      "cache-control": "no-store",
      "x-request-id": context.requestId,
    },
  });
}

async function deleteSource(request: Request, context: { requestId: string; params: Record<string, string> }) {
  const user = await requireUser(request);
  const sourceId = requireId(context.params.sourceId, "source_not_found", "资料不存在或无权访问");
  await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const source = await loadSource(tx, sourceId);
    if (source.file_id) {
      await tx`
        update files
        set deleted_at = now(), status = 'deleted'
        where id = ${source.file_id}
          and deleted_at is null
      `;
    }
    await tx`
      update sources
      set deleted_at = now(), updated_at = now()
      where id = ${sourceId}
    `;
  });
  return emptyResponse(204, context.requestId);
}

type ExtractedPage = { page: number; text: string };

function normalizePages(body: Record<string, unknown>): {
  pages: ExtractedPage[];
  characters: number;
  pageTotal: number | null;
  truncated: boolean;
  extractorVersion: string;
} {
  const rawPages = body.pages;
  const pages: ExtractedPage[] = [];
  if (Array.isArray(rawPages)) {
    if (rawPages.length > MAX_EXTRACTED_PAGES) {
      throw validationError("请求字段校验失败", [
        fieldIssue("pages", `pages 最多 ${MAX_EXTRACTED_PAGES} 页`),
      ]);
    }
    for (const entry of rawPages) {
      if (typeof entry !== "object" || entry === null) {
        throw validationError("请求字段校验失败", [fieldIssue("pages", "pages 元素必须是对象")]);
      }
      const page = Number((entry as { page?: unknown }).page);
      const text = (entry as { text?: unknown }).text;
      if (!Number.isInteger(page) || page < 1 || page > 100_000 || typeof text !== "string") {
        throw validationError("请求字段校验失败", [
          fieldIssue("pages", "每页需要 page(正整数) 与 text(字符串)"),
        ]);
      }
      pages.push({ page, text });
    }
  } else if (typeof body.text === "string") {
    pages.push({ page: 1, text: body.text });
  } else {
    throw validationError("请求字段校验失败", [
      fieldIssue("text", "需要提供 text 或 pages"),
    ]);
  }

  const characters = pages.reduce((sum, page) => sum + page.text.length, 0);
  if (characters === 0) {
    throw new ApiError(422, "extraction_empty", "浏览器提取结果为空，未写入数据库");
  }
  if (characters > MAX_EXTRACTED_CHARS) {
    throw new ApiError(413, "payload_too_large", "提取文本超过 2MB 限制", {
      max_chars: MAX_EXTRACTED_CHARS,
    });
  }

  const rawTotal = Number(body.page_total);
  const pageTotal = Number.isInteger(rawTotal) && rawTotal > 0 ? rawTotal : null;
  const truncated = typeof body.truncated === "boolean" ? body.truncated : false;
  const rawVersion = typeof body.extractor_version === "string" ? body.extractor_version : "";
  const extractorVersion = rawVersion.replace(/[^\w.\-]+/g, "").slice(0, 40) || "unknown";

  return { pages, characters, pageTotal, truncated, extractorVersion };
}

type ExtractionKind = "pdf" | "text";

/**
 * Formats the browser can really extract. PDF goes through pdf.js; plain text
 * and Markdown are read with `File.text()` and split into pages. Office
 * formats have no extractor in the contest build and are rejected at upload
 * time instead of being advertised.
 */
function extractionKind(filename: string, mime: string | null): ExtractionKind | null {
  const name = filename.toLowerCase();
  const type = (mime ?? "").toLowerCase();
  if (type.includes("pdf") || name.endsWith(".pdf")) {
    return "pdf";
  }
  if (type.startsWith("text/") || name.endsWith(".txt") || name.endsWith(".md") || name.endsWith(".markdown")) {
    return "text";
  }
  return null;
}

async function submitExtractedText(
  request: Request,
  context: { requestId: string; params: Record<string, string> },
) {
  const user = await requireUser(request);
  const sourceId = requireId(context.params.sourceId, "source_not_found", "资料不存在或无权访问");
  const body = await readJsonObject(request);
  const { pages, characters, pageTotal, truncated, extractorVersion } = normalizePages(body);

  const detail = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const source = await loadSource(tx, sourceId);
    if (source.type !== "file" || !source.file_id) {
      throw new ApiError(415, "unsupported_source_format", "比赛版暂不支持该格式解析", {
        type: source.type,
      });
    }
    const files = await tx<FileRow[]>`
      select id, workspace_id, user_id, purpose, bucket, storage_key,
             original_name, mime, size_bytes, sha256, status, meta, created_at
      from files
      where id = ${source.file_id}
      limit 1
    `;
    const file = files[0];
    if (!file) {
      throw new ApiError(409, "file_not_found", "资料原始文件不存在");
    }
    const kind = extractionKind(file.original_name, file.mime);
    if (!kind) {
      throw new ApiError(415, "unsupported_source_format", "比赛版暂不支持该格式解析", {
        filename: file.original_name,
        mime: file.mime,
      });
    }
    const parser = kind === "pdf" ? "browser-pdfjs" : "browser-text";
    const extractor = kind === "pdf" ? "browser_pdfjs" : "browser_text";

    const version = await latestVersion(tx, source);
    if (!version) {
      throw new ApiError(409, "version_not_found", "资料没有可写入的版本");
    }

    const warnings: Array<{ code: string; message: string }> = [];
    if (truncated || (pageTotal !== null && pages.length < pageTotal)) {
      warnings.push({
        code: "pages_truncated",
        message:
          pageTotal !== null
            ? `仅提取前 ${pages.length}/${pageTotal} 页`
            : `仅提取前 ${pages.length} 页`,
      });
    }

    const pagesExtracted = pages.length;
    const stats = {
      pages_extracted: pagesExtracted,
      characters,
      page_total: pageTotal,
      truncated: truncated || (pageTotal !== null && pages.length < pageTotal),
      extractor,
      extractor_version: extractorVersion,
    };

    await tx`
      delete from parse_artifacts
      where source_version_id = ${version.id}
        and parser in ('browser-pdfjs', 'browser-text')
    `;
    await tx`
      insert into parse_artifacts (
        source_id, source_version_id, workspace_id, parser, parser_version,
        status, page_count, stats, warnings
      )
      values (
        ${source.id}, ${version.id}, ${source.workspace_id},
        ${parser}, ${extractorVersion}, 'ready', ${pagesExtracted},
        ${jsonParam(tx, stats)}, ${jsonParam(tx, warnings)}
      )
    `;

    await tx`
      delete from source_spans
      where source_id = ${source.id}
        and kind in ('page', 'text')
    `;
    // One set-based insert instead of a round trip per page. A 4-page PDF
    // previously cost four extra cross-region round trips inside this
    // transaction, pushing a normal browser parse past the deadline.
    if (pages.length > 0) {
      await tx`
        insert into source_spans (
          source_id, source_version_id, workspace_id, kind, locator, quote, hash
        )
        select
          ${source.id}::uuid, ${version.id}::uuid, ${source.workspace_id}::uuid,
          'page', v.locator::jsonb, v.quote, v.hash
        from unnest(
          ${tx.array(
            pages.map((page) => JSON.stringify({ page: page.page, extractor })),
          )}::text[],
          ${tx.array(pages.map((page) => page.text))}::text[],
          ${tx.array(
            pages.map((page) => createHash("sha256").update(page.text, "utf8").digest("hex")),
          )}::text[]
        ) as v(locator, quote, hash)
      `;
    }

    await tx`
      update source_versions
      set parse_status = 'ready'
      where id = ${version.id}
    `;

    const excerpt = pages
      .map((page) => page.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 240);
    const metaPatch = {
      browser_parse: {
        parser_version: extractorVersion,
        pages_extracted: pagesExtracted,
        characters,
        page_total: pageTotal,
        truncated: stats.truncated,
        extracted_at: new Date().toISOString(),
      },
      abstract: excerpt,
    };
    await tx`
      update sources
      set status = 'parsed_browser',
          error = null,
          meta = meta || ${jsonParam(tx, metaPatch)},
          updated_at = now()
      where id = ${source.id}
    `;
    const refreshed = await loadSource(tx, source.id);
    return sourceDetail(tx, refreshed);
    },
    { timeoutMs: 20_000 },
  );

  return jsonResponse(detail, 200, context.requestId);
}

export const sourceRoutes: ModuleRoute[] = [
  {
    method: "POST",
    pattern: "/api/v1/workspaces/:workspaceId/uploads",
    handler: initUpload,
  },
  {
    method: "POST",
    pattern: "/api/v1/uploads/:fileId/complete",
    handler: completeUpload,
  },
  {
    method: "GET",
    pattern: "/api/v1/workspaces/:workspaceId/sources",
    handler: listSources,
  },
  {
    method: "POST",
    pattern: "/api/v1/workspaces/:workspaceId/sources",
    handler: createSource,
  },
  {
    method: "GET",
    pattern: "/api/v1/sources/:sourceId",
    handler: getSource,
  },
  {
    method: "DELETE",
    pattern: "/api/v1/sources/:sourceId",
    handler: deleteSource,
  },
  {
    method: "GET",
    pattern: "/api/v1/sources/:sourceId/download",
    handler: downloadSource,
  },
  {
    method: "POST",
    pattern: "/api/v1/sources/:sourceId/text",
    handler: submitExtractedText,
  },
];
