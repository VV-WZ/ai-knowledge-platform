import { randomUUID } from "node:crypto";

import {
  clientIp,
  clearedSessionCookie,
  deleteSessionByToken,
  hashPassword,
  hashSessionToken,
  newSessionToken,
  readCookie,
  rememberSessionUser,
  requireUser,
  sessionCookie,
  sessionCookieName,
  sessionTtlSeconds,
  validatePasswordStrength,
  verifyPassword,
} from "@/lib/server/auth";
import {
  dbPing,
  setCurrentUser,
  setStatementTimeout,
  setTransactionGuc,
  withTransaction,
  type TxSql,
} from "@/lib/server/db";
import {
  ApiError,
  emptyResponse,
  isPgError,
  jsonResponse,
  validationError,
} from "@/lib/server/errors";
import type { ModuleRoute } from "@/lib/server/modules/types";
import { requireUuidParam } from "@/lib/server/modules/common";
import { toIso, toUserOut, type UserRow } from "@/lib/server/serialize";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const WORKSPACE_TEMPLATES = ["paper", "textbook", "product", "device", "free", "custom"] as const;

type WorkspaceTemplate = (typeof WORKSPACE_TEMPLATES)[number];

type FieldIssue = { loc: Array<string | number>; msg: string; type: string };

type RouteContext = { requestId: string; params: Record<string, string> };

type PasswordUserRow = UserRow & {
  password_hash: string | null;
  status: string;
  deleted_at: Date | null;
};

type WorkspaceRow = {
  id: string;
  owner_id: string;
  name: string;
  template: string;
  status: string;
  last_activity_at: Date;
  version: number;
  created_at: Date;
};

type WorkspaceOut = {
  id: string;
  owner_id: string;
  name: string;
  template: string;
  status: string;
  last_activity_at: string;
  version: number;
  created_at: string;
};

function appVersion(): string {
  const value = process.env.APP_VERSION?.trim();
  return value ? value : "0.1.0";
}

function fieldIssue(field: string, message: string): FieldIssue {
  return { loc: ["body", field], msg: message, type: "value_error" };
}

async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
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

function toWorkspaceOut(row: WorkspaceRow): WorkspaceOut {
  return {
    id: row.id,
    owner_id: row.owner_id,
    name: row.name,
    template: row.template,
    status: row.status,
    last_activity_at: toIso(row.last_activity_at),
    version: row.version,
    created_at: toIso(row.created_at),
  };
}

async function createSession(
  tx: TxSql,
  user: UserRow,
  request: Request,
): Promise<{ token: string; expiresAt: Date }> {
  const token = newSessionToken();
  const digest = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + sessionTtlSeconds() * 1000);

  await setCurrentUser(tx, user.id);
  await tx`
    insert into sessions (user_id, token_hash, user_agent, ip, expires_at, last_seen_at)
    values (
      ${user.id},
      ${digest},
      ${request.headers.get("user-agent")},
      ${clientIp(request)},
      ${expiresAt},
      now()
    )
  `;
  return { token, expiresAt };
}

async function register(request: Request, context: RouteContext): Promise<Response> {
  const body = await readJsonObject(request);
  const issues: FieldIssue[] = [];

  const email = typeof body.email === "string" ? body.email : "";
  if (!email || email.length > 320 || !EMAIL_PATTERN.test(email)) {
    issues.push(fieldIssue("email", "邮箱格式不正确"));
  }

  const password = typeof body.password === "string" ? body.password : "";
  if (password.length < 10) {
    issues.push(fieldIssue("password", "密码至少 10 位"));
  }

  const displayName = typeof body.display_name === "string" ? body.display_name : "";
  if (displayName.length < 1 || displayName.length > 80) {
    issues.push(fieldIssue("display_name", "显示名称长度需在 1 到 80 之间"));
  }

  if (issues.length > 0) {
    throw validationError("请求字段校验失败", issues);
  }

  const weakness = validatePasswordStrength(password);
  if (weakness) {
    throw new ApiError(422, "weak_password", weakness);
  }

  const passwordHash = await hashPassword(password);

  try {
    const result = await withTransaction(async (tx) => {
      await setStatementTimeout(tx);
      await setTransactionGuc(tx, "app.auth_email", email);
      const existing = await tx<{ id: string }[]>`
        select id from users where email = ${email} limit 1
      `;
      if (existing.length > 0) {
        throw new ApiError(409, "already_exists", "邮箱已被注册");
      }

      const userId = randomUUID();
      await setCurrentUser(tx, userId);
      const users = await tx<PasswordUserRow[]>`
        insert into users (id, email, password_hash, display_name)
        values (${userId}, ${email}, ${passwordHash}, ${displayName})
        returning id, email, display_name, locale, timezone, is_admin, created_at,
                  password_hash, status, deleted_at
      `;
      const user = users[0];
      if (!user) {
        throw new Error("registered user row was not returned");
      }
      const session = await createSession(tx, user, request);
      return { user: toUserOut(user), session };
    });

    rememberSessionUser(result.session.token, result.user, result.session.expiresAt);
    return jsonResponse(
      { user: result.user, session: { expires_at: toIso(result.session.expiresAt) } },
      201,
      context.requestId,
      { cookies: [sessionCookie(result.session.token)] },
    );
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    if (isPgError(error) && error.code === "23505") {
      throw new ApiError(409, "already_exists", "邮箱已被注册");
    }
    throw error;
  }
}

async function login(request: Request, context: RouteContext): Promise<Response> {
  const body = await readJsonObject(request);
  const issues: FieldIssue[] = [];

  const email = typeof body.email === "string" ? body.email : "";
  if (!email || email.length > 320 || !EMAIL_PATTERN.test(email)) {
    issues.push(fieldIssue("email", "邮箱格式不正确"));
  }
  const password = typeof body.password === "string" ? body.password : "";
  if (!password) {
    issues.push(fieldIssue("password", "密码不能为空"));
  }
  if (issues.length > 0) {
    throw validationError("请求字段校验失败", issues);
  }

  const result = await withTransaction(async (tx) => {
    await setStatementTimeout(tx);
    await setTransactionGuc(tx, "app.auth_email", email);
    const users = await tx<PasswordUserRow[]>`
      select id, email, display_name, locale, timezone, is_admin, created_at,
             password_hash, status, deleted_at
      from users
      where email = ${email}
      limit 1
    `;
    const user = users[0];
    if (
      !user ||
      !user.password_hash ||
      !(await verifyPassword(password, user.password_hash))
    ) {
      throw new ApiError(401, "unauthenticated", "邮箱或密码错误");
    }
    if (user.status !== "active" || user.deleted_at !== null) {
      throw new ApiError(401, "unauthenticated", "账号已停用");
    }

    await setCurrentUser(tx, user.id);
    await tx`update users set last_login_at = now() where id = ${user.id}`;
    const session = await createSession(tx, user, request);
    return { user: toUserOut(user), session };
  });

  rememberSessionUser(result.session.token, result.user, result.session.expiresAt);
  return jsonResponse(
    { user: result.user, session: { expires_at: toIso(result.session.expiresAt) } },
    200,
    context.requestId,
    { cookies: [sessionCookie(result.session.token)] },
  );
}

async function logout(request: Request, context: RouteContext): Promise<Response> {
  const token = readCookie(request.headers.get("cookie"), sessionCookieName());
  if (token) {
    await withTransaction(async (tx) => {
      await setStatementTimeout(tx);
      await deleteSessionByToken(tx, token);
    });
  }
  return emptyResponse(204, context.requestId, { cookies: [clearedSessionCookie()] });
}

async function me(request: Request, context: RouteContext): Promise<Response> {
  const user = await requireUser(request);
  return jsonResponse(user, 200, context.requestId);
}

async function listWorkspaces(request: Request, context: RouteContext): Promise<Response> {
  const user = await requireUser(request);
  const rows = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    return tx<WorkspaceRow[]>`
      select w.id, w.owner_id, w.name, w.template, w.status,
             w.last_activity_at, w.version, w.created_at
      from workspaces w
      join workspace_members m on m.workspace_id = w.id
      where m.user_id = ${user.id}
        and w.deleted_at is null
      order by w.last_activity_at desc, w.created_at desc
    `;
  });
  return jsonResponse(rows.map(toWorkspaceOut), 200, context.requestId);
}

async function getWorkspace(request: Request, context: RouteContext): Promise<Response> {
  const user = await requireUser(request);
  const workspaceId = requireUuidParam(context.params, "workspaceId");
  const workspace = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const rows = await tx<WorkspaceRow[]>`
      select w.id, w.owner_id, w.name, w.template, w.status,
             w.last_activity_at, w.version, w.created_at
      from workspaces w
      join workspace_members m on m.workspace_id = w.id
      where w.id = ${workspaceId}
        and m.user_id = ${user.id}
        and w.deleted_at is null
      limit 1
    `;
    const row = rows[0];
    if (!row) {
      throw new ApiError(404, "workspace_not_found", "工作区不存在或无权访问");
    }
    return row;
  });
  return jsonResponse(toWorkspaceOut(workspace), 200, context.requestId);
}

async function getWorkspaceStats(request: Request, context: RouteContext): Promise<Response> {
  const user = await requireUser(request);
  const workspaceId = requireUuidParam(context.params, "workspaceId");
  const stats = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    // These four reads are independent. Issuing them together pipelines them
    // on one connection, so the whole endpoint costs one round trip instead of
    // four sequential ones.
    const membersQuery = tx<{ workspace_id: string }[]>`
      select workspace_id
      from workspace_members
      where workspace_id = ${workspaceId} and user_id = ${user.id}
      limit 1
    `;
    const workspaceQuery = tx<{ last_activity_at: Date }[]>`
      select last_activity_at
      from workspaces
      where id = ${workspaceId} and deleted_at is null
      limit 1
    `;
    const countsQuery = tx<Record<string, number>[]>`
      select
        (select count(*)::int from sources
          where workspace_id = ${workspaceId} and deleted_at is null) as sources,
        (select count(*)::int from decks
          where workspace_id = ${workspaceId} and deleted_at is null) as decks,
        (select count(*)::int
          from pages p
          join decks d on d.id = p.deck_id
          where p.workspace_id = ${workspaceId} and d.deleted_at is null) as pages,
        (select count(*)::int
          from mindmap_nodes n
          join mindmaps m on m.id = n.map_id
          where n.workspace_id = ${workspaceId} and m.deleted_at is null) as mindmap_nodes,
        (select count(*)::int from qa_threads
          where workspace_id = ${workspaceId} and deleted_at is null) as qa_threads,
        (select count(*)::int from research_issues
          where workspace_id = ${workspaceId} and deleted_at is null) as research_issues,
        (select count(*)::int from notebooks
          where workspace_id = ${workspaceId} and deleted_at is null) as notebooks
    `;
    const pipelineQuery = tx<Record<string, string>[]>`
      select
        coalesce((
          select case
            when bool_or(status = 'failed') then 'failed'
            when bool_or(status in ('draft', 'uploading', 'parsing')) then 'parsing'
            when bool_or(status = 'pending_manual') then 'pending'
            when bool_or(status = 'partial') then 'partial'
            when count(*) > 0 then 'ready'
            else 'none'
          end
          from sources
          where workspace_id = ${workspaceId} and deleted_at is null
        ), 'none') as parse,
        coalesce((
          select case
            when bool_or(index_status = 'failed') then 'failed'
            when bool_or(index_status in ('pending', 'indexing')) then 'indexing'
            when count(*) > 0 then 'ready'
            else 'none'
          end
          from sources
          where workspace_id = ${workspaceId} and deleted_at is null
        ), 'none') as index,
        coalesce((
          select case
            when bool_or(status = 'failed') then 'failed'
            when bool_or(status = 'generating') then 'generating'
            when count(*) > 0 then 'ready'
            else 'none'
          end
          from decks
          where workspace_id = ${workspaceId} and deleted_at is null
        ), 'none') as deck
    `;

    const [members, workspaces, counts, pipeline] = await Promise.all([
      membersQuery,
      workspaceQuery,
      countsQuery,
      pipelineQuery,
    ]);
    const workspace = workspaces[0];
    if (members.length === 0 || !workspace) {
      throw new ApiError(404, "workspace_not_found", "工作区不存在或无权访问");
    }

    return {
      workspace_id: workspaceId,
      counts: counts[0] ?? {},
      pipeline: pipeline[0] ?? { parse: "none", index: "none", deck: "none" },
      last_activity_at: toIso(workspace.last_activity_at),
    };
  });
  return jsonResponse(stats, 200, context.requestId);
}

async function createWorkspace(request: Request, context: RouteContext): Promise<Response> {
  const user = await requireUser(request);
  const body = await readJsonObject(request);
  const issues: FieldIssue[] = [];

  const name = typeof body.name === "string" ? body.name : "";
  if (name.length < 1 || name.length > 120) {
    issues.push(fieldIssue("name", "工作区名称长度需在 1 到 120 之间"));
  }

  let template: WorkspaceTemplate = "free";
  if (body.template !== undefined) {
    if (
      typeof body.template !== "string" ||
      !WORKSPACE_TEMPLATES.includes(body.template as WorkspaceTemplate)
    ) {
      issues.push(fieldIssue("template", "工作区模板不受支持"));
    } else {
      template = body.template as WorkspaceTemplate;
    }
  }

  let settings: Record<string, unknown> = {};
  if (body.settings !== undefined) {
    if (typeof body.settings !== "object" || body.settings === null || Array.isArray(body.settings)) {
      issues.push(fieldIssue("settings", "settings 必须是 JSON 对象"));
    } else {
      settings = body.settings as Record<string, unknown>;
    }
  }

  if (issues.length > 0) {
    throw validationError("请求字段校验失败", issues);
  }

  const workspace = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const rows = await tx<WorkspaceRow[]>`
      insert into workspaces (owner_id, name, template, settings, last_activity_at)
      values (${user.id}, ${name}, ${template}, ${JSON.stringify(settings)}::jsonb, now())
      returning id, owner_id, name, template, status, last_activity_at, version, created_at
    `;
    const row = rows[0];
    if (!row) {
      throw new Error("created workspace row was not returned");
    }
    await tx`
      insert into workspace_members (workspace_id, user_id, role)
      values (${row.id}, ${user.id}, 'owner')
    `;
    return row;
  });

  return jsonResponse(toWorkspaceOut(workspace), 201, context.requestId);
}

async function healthz(_request: Request, context: RouteContext): Promise<Response> {
  return jsonResponse({ status: "ok", version: appVersion() }, 200, context.requestId);
}

async function readyz(_request: Request, context: RouteContext): Promise<Response> {
  // Bounded probe: the readiness route must answer before the gateway's 30s
  // first-byte timeout even when the database socket is wedged. `dbPing`
  // enforces a 2s deadline, resets the pool after a transient failure and
  // retries once; a still-broken database becomes a fast 503.
  try {
    await dbPing();
  } catch (error) {
    console.error(
      "[web-api] readiness probe failed",
      error instanceof Error ? `${(error as { code?: string }).code ?? error.name}: ${error.message}` : error,
    );
    throw new ApiError(503, "database_unavailable", "数据库暂时不可用，请稍后重试", {
      component: "database",
    });
  }
  return jsonResponse(
    { status: "ok", components: { database: "ok" }, version: appVersion() },
    200,
    context.requestId,
  );
}

/**
 * Shared-foundation endpoints. They are registered as plain route entries so
 * the single dispatcher in `lib/server/modules/registry.ts` can serve them
 * alongside the contest modules with one matching and error contract.
 */
export const baseRoutes: ModuleRoute[] = [
  { method: "POST", pattern: "/api/v1/auth/register", handler: register },
  { method: "POST", pattern: "/api/v1/auth/login", handler: login },
  { method: "POST", pattern: "/api/v1/auth/logout", handler: logout },
  { method: "GET", pattern: "/api/v1/auth/me", handler: me },
  { method: "GET", pattern: "/api/v1/users/me", handler: me },
  { method: "GET", pattern: "/api/v1/workspaces", handler: listWorkspaces },
  { method: "GET", pattern: "/api/v1/workspaces/:workspaceId", handler: getWorkspace },
  { method: "GET", pattern: "/api/v1/workspaces/:workspaceId/stats", handler: getWorkspaceStats },
  { method: "POST", pattern: "/api/v1/workspaces", handler: createWorkspace },
  { method: "GET", pattern: "/healthz", handler: healthz },
  { method: "GET", pattern: "/readyz", handler: readyz },
];
