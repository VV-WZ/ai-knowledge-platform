import { requireUser } from "@/lib/server/auth";
import { setCurrentUser, withTransaction } from "@/lib/server/db";
import { ApiError, jsonResponse } from "@/lib/server/errors";
import { toIso } from "@/lib/server/serialize";
import {
  isUuid,
  requireWorkspace,
} from "@/lib/server/modules/kb-common";
import type { ModuleRoute } from "@/lib/server/modules/types";

/**
 * The contest knowledge base is a read-only view over rows that actually
 * exist: workspace sources, deck pages and the user's private notebook blocks.
 * There is no embeddings provider in this build, so `embedding_configured` is
 * always false and no semantic score is fabricated.
 */

type KnowledgeKind = "source" | "page" | "note";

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

type KnowledgeItem = {
  id: string;
  kind: KnowledgeKind;
  ref_id: string;
  workspace_id: string;
  workspace_name: string;
  title: string;
  snippet: string;
  href: string;
  tags: string[];
  updated_at: string;
  source_id: string | null;
  page_id: string | null;
  tokens: string[];
};

type WorkspaceRow = { id: string; name: string };

type SourceRow = {
  id: string;
  workspace_id: string;
  type: string;
  title: string;
  status: string;
  index_status: string;
  meta: Record<string, unknown>;
  updated_at: Date;
};

type PageRow = {
  id: string;
  workspace_id: string;
  deck_id: string;
  title: string;
  summary: string | null;
  page_type: string;
  updated_at: Date;
  deck_title: string | null;
  source_id: string | null;
};

type NoteRow = {
  id: string;
  workspace_id: string;
  block_type: string;
  content: Record<string, unknown>;
  ref_type: string | null;
  ref_id: string | null;
  updated_at: Date;
};

/** Supabase poolers may return jsonb as decoded text; accept both shapes. */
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

function compact(value: string | null | undefined, limit = 220): string {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= limit) {
    return text;
  }
  return `${text.slice(0, limit - 1)}…`;
}

function href(workspaceId: string, suffix: string): string {
  return `/w/${workspaceId}/${suffix.replace(/^\/+/, "")}`;
}

function tokensOf(...values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  for (const value of values) {
    if (!value) continue;
    for (const token of value.toLowerCase().split(/[^a-z0-9\u4e00-\u9fff]+/u)) {
      if (token.length >= 2) {
        seen.add(token);
      }
    }
  }
  return [...seen].slice(0, 300);
}

function blockTitle(content: Record<string, unknown>): { title: string; body: string } {
  const title = typeof content.title === "string" ? content.title.trim() : "";
  const bodyRaw =
    (typeof content.markdown === "string" && content.markdown) ||
    (typeof content.text === "string" && content.text) ||
    (typeof content.answer === "string" && content.answer) ||
    (typeof content.caption === "string" && content.caption) ||
    "";
  const body = String(bodyRaw);
  return { title: title || compact(body, 60) || "笔记条目", body };
}

async function resolveWorkspaceIds(
  tx: import("@/lib/server/db").TxSql,
  userId: string,
  workspaceId: string | null,
): Promise<string[]> {
  if (workspaceId) {
    await requireWorkspace(tx, userId, workspaceId);
    return [workspaceId];
  }
  const rows = await tx<{ workspace_id: string }[]>`
    select workspace_id
    from workspace_members
    where user_id = ${userId}
    order by created_at asc
  `;
  return [...new Set(rows.map((row) => row.workspace_id))];
}

async function collectItems(
  tx: import("@/lib/server/db").TxSql,
  userId: string,
  workspaceIds: string[],
): Promise<KnowledgeItem[]> {
  if (workspaceIds.length === 0) {
    return [];
  }
  const names = new Map<string, string>();
  const workspaces = await tx<WorkspaceRow[]>`
    select id, name from workspaces where id in ${tx(workspaceIds)}
  `;
  for (const row of workspaces) {
    names.set(row.id, row.name);
  }
  const nameOf = (workspaceId: string) => names.get(workspaceId) ?? workspaceId;

  const items: KnowledgeItem[] = [];

  const sources = await tx<SourceRow[]>`
    select id, workspace_id, type, title, status, index_status, meta, updated_at
    from sources
    where workspace_id in ${tx(workspaceIds)}
      and deleted_at is null
    order by updated_at desc
  `;
  for (const source of sources) {
    const sourceMeta = asObject(source.meta);
    const abstract = typeof sourceMeta.abstract === "string" ? sourceMeta.abstract : "";
    const snippet = compact(abstract) || `类型 ${source.type} · 状态 ${source.status}`;
    items.push({
      id: `source:${source.id}`,
      kind: "source",
      ref_id: source.id,
      workspace_id: source.workspace_id,
      workspace_name: nameOf(source.workspace_id),
      title: source.title || "未命名资料",
      snippet,
      href: href(source.workspace_id, `sources?source=${source.id}`),
      tags: [source.type, source.status],
      updated_at: toIso(source.updated_at),
      source_id: source.id,
      page_id: null,
      tokens: tokensOf(source.title, snippet),
    });
  }

  const pages = await tx<PageRow[]>`
    select p.id, p.workspace_id, p.deck_id, p.title, p.summary, p.page_type,
           p.updated_at, d.title as deck_title, d.source_id
    from pages p
    join decks d on d.id = p.deck_id
    where p.workspace_id in ${tx(workspaceIds)}
      and d.deleted_at is null
      and (
        d.source_id is null
        or exists (
          select 1 from sources s
          where s.id = d.source_id and s.deleted_at is null
        )
      )
    order by p.updated_at desc
  `;
  for (const page of pages) {
    const snippet = compact(page.summary) || `${page.deck_title ?? "解读"} · ${page.page_type}`;
    items.push({
      id: `page:${page.id}`,
      kind: "page",
      ref_id: page.id,
      workspace_id: page.workspace_id,
      workspace_name: nameOf(page.workspace_id),
      title: page.title,
      snippet,
      href: href(page.workspace_id, `explain?deck=${page.deck_id}&page=${page.id}`),
      tags: [page.page_type],
      updated_at: toIso(page.updated_at),
      source_id: page.source_id,
      page_id: page.id,
      tokens: tokensOf(page.title, snippet),
    });
  }

  const notes = await tx<NoteRow[]>`
    select b.id, b.workspace_id, b.block_type, b.content, b.ref_type, b.ref_id,
           b.updated_at
    from note_blocks b
    join notebook_pages np on np.id = b.notebook_page_id
    join notebooks n on n.id = np.notebook_id
    where b.workspace_id in ${tx(workspaceIds)}
      and n.user_id = ${userId}
      and n.deleted_at is null
    order by b.updated_at desc
  `;
  const pageBlockIds = notes
    .filter((note) => note.ref_type === "page_block" && note.ref_id)
    .map((note) => note.ref_id as string);
  const linkedPages = new Map<string, string>();
  if (pageBlockIds.length > 0) {
    const rows = await tx<{ id: string; page_id: string }[]>`
      select id, page_id from page_blocks where id in ${tx(pageBlockIds)}
    `;
    for (const row of rows) {
      linkedPages.set(row.id, row.page_id);
    }
  }
  for (const note of notes) {
    const { title, body } = blockTitle(asObject(note.content));
    let pageId: string | null = null;
    if (note.ref_type === "page" && note.ref_id) {
      pageId = note.ref_id;
    } else if (note.ref_type === "page_block" && note.ref_id) {
      pageId = linkedPages.get(note.ref_id) ?? null;
    }
    items.push({
      id: `note:${note.id}`,
      kind: "note",
      ref_id: note.id,
      workspace_id: note.workspace_id,
      workspace_name: nameOf(note.workspace_id),
      title,
      snippet: compact(body || title),
      href: href(note.workspace_id, `notes?block=${note.id}`),
      tags: [note.block_type],
      updated_at: toIso(note.updated_at),
      source_id: null,
      page_id: pageId,
      tokens: tokensOf(title, body),
    });
  }

  return items;
}

function filterByQuery(items: KnowledgeItem[], query: string): KnowledgeItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return items;
  }
  return items.filter(
    (item) =>
      item.title.toLowerCase().includes(needle) ||
      item.snippet.toLowerCase().includes(needle),
  );
}

async function buildStatus(
  tx: import("@/lib/server/db").TxSql,
  workspaceId: string | null,
  workspaceIds: string[],
  items: KnowledgeItem[],
) {
  const counts = new Map<string, number>();
  if (workspaceIds.length > 0) {
    const rows = await tx<{ index_status: string; count: string | number }[]>`
      select index_status, count(*)::int as count
      from sources
      where workspace_id in ${tx(workspaceIds)}
        and deleted_at is null
      group by index_status
    `;
    for (const row of rows) {
      counts.set(row.index_status, Number(row.count));
    }
  }
  return {
    workspace_id: workspaceId,
    sources: items.filter((item) => item.kind === "source").length,
    sources_ready: items.filter(
      (item) => item.kind === "source" && (item.tags.includes("ready") || item.tags.includes("parsed_browser")),
    ).length,
    pages: items.filter((item) => item.kind === "page").length,
    notes: items.filter((item) => item.kind === "note").length,
    memory_facts: 0,
    duplicate_groups: 0,
    embedding_configured: false,
    index_status: Object.fromEntries(counts),
  };
}

function publicItem(item: KnowledgeItem) {
  const { tokens: _tokens, ...rest } = item;
  return rest;
}

function buildLinks(items: KnowledgeItem[]) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const links: Array<{ from_id: string; to_id: string; relation: string; reason: string }> = [];
  const seen = new Set<string>();

  for (const item of items) {
    if (item.kind === "page" && item.source_id) {
      const source = byId.get(`source:${item.source_id}`);
      if (source) {
        const key = `${item.id}->${source.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          links.push({
            from_id: item.id,
            to_id: source.id,
            relation: "derived_from",
            reason: "解读页来自这份资料",
          });
        }
      }
    }
    if (item.kind === "note" && item.page_id) {
      const page = byId.get(`page:${item.page_id}`);
      if (page) {
        const key = `${item.id}->${page.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          links.push({
            from_id: item.id,
            to_id: page.id,
            relation: "derived_from",
            reason: "笔记收集自这个解读页",
          });
        }
      }
    }
  }
  return links;
}

async function loadKnowledge(
  request: Request,
  workspaceIdParam: string | null,
  query: string,
  limit: number,
) {
  const user = await requireUser(request);
  const workspaceId = workspaceIdParam
    ? requireId(workspaceIdParam, "workspace_not_found", "工作区不存在或无权访问")
    : null;
  return withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const workspaceIds = await resolveWorkspaceIds(tx, user.id, workspaceId);
    const all = await collectItems(tx, user.id, workspaceIds);
    const status = await buildStatus(tx, workspaceId, workspaceIds, all);
    const matched = filterByQuery(all, query).slice(0, limit);
    return { matched, all, status };
  });
}

async function searchKnowledge(
  request: Request,
  context: { requestId: string; params: Record<string, string> },
) {
  const url = new URL(request.url);
  const limit = clampLimit(url.searchParams.get("limit"), 100, 300);
  const query = (url.searchParams.get("q") ?? "").slice(0, 200);
  const workspaceId = url.searchParams.get("workspace_id");
  const { matched, all, status } = await loadKnowledge(request, workspaceId, query, limit);
  return jsonResponse(
    {
      query,
      workspace_id: workspaceId,
      items: matched.map(publicItem),
      total: filterByQuery(all, query).length,
      duplicate_groups: [],
      status: { ...status, duplicate_groups: 0 },
    },
    200,
    context.requestId,
  );
}

async function knowledgeGraph(
  request: Request,
  context: { requestId: string; params: Record<string, string> },
) {
  const url = new URL(request.url);
  const limit = clampLimit(url.searchParams.get("limit"), 120, 300);
  const query = (url.searchParams.get("q") ?? "").slice(0, 200);
  const workspaceId = url.searchParams.get("workspace_id");
  const { matched, status } = await loadKnowledge(request, workspaceId, query, limit);
  return jsonResponse(
    {
      items: matched.map(publicItem),
      links: buildLinks(matched),
      status: { ...status, duplicate_groups: 0 },
    },
    200,
    context.requestId,
  );
}

async function workspaceKnowledge(
  request: Request,
  context: { requestId: string; params: Record<string, string> },
) {
  const url = new URL(request.url);
  const limit = clampLimit(url.searchParams.get("limit"), 100, 300);
  const query = (url.searchParams.get("q") ?? "").slice(0, 200);
  const { matched, all, status } = await loadKnowledge(
    request,
    context.params.workspaceId,
    query,
    limit,
  );
  return jsonResponse(
    {
      query,
      workspace_id: context.params.workspaceId,
      items: matched.map(publicItem),
      total: filterByQuery(all, query).length,
      duplicate_groups: [],
      status: { ...status, duplicate_groups: 0 },
    },
    200,
    context.requestId,
  );
}

async function workspaceGraph(
  request: Request,
  context: { requestId: string; params: Record<string, string> },
) {
  const url = new URL(request.url);
  const limit = clampLimit(url.searchParams.get("limit"), 120, 300);
  const query = (url.searchParams.get("q") ?? "").slice(0, 200);
  const { matched, status } = await loadKnowledge(
    request,
    context.params.workspaceId,
    query,
    limit,
  );
  return jsonResponse(
    { items: matched.map(publicItem), links: buildLinks(matched), status: { ...status, duplicate_groups: 0 } },
    200,
    context.requestId,
  );
}

async function summarize(
  request: Request,
  context: { requestId: string; params: Record<string, string> },
): Promise<Response> {
  await requireUser(request);
  requireId(
    context.params.workspaceId,
    "workspace_not_found",
    "工作区不存在或无权访问",
  );
  // No LLM is configured in the contest build; never fabricate a summary.
  throw new ApiError(
    503,
    "capability_unavailable",
    "模型服务未配置，知识库总结暂不可用",
    {
      capability: "llm",
      hint: "竞赛版没有模型调用；系统不会用规则拼接冒充模型总结",
    },
  );
}

export const knowledgeRoutes: ModuleRoute[] = [
  { method: "GET", pattern: "/api/v1/knowledge", handler: searchKnowledge },
  { method: "GET", pattern: "/api/v1/knowledge/graph", handler: knowledgeGraph },
  {
    method: "GET",
    pattern: "/api/v1/workspaces/:workspaceId/knowledge",
    handler: workspaceKnowledge,
  },
  {
    method: "GET",
    pattern: "/api/v1/workspaces/:workspaceId/knowledge/graph",
    handler: workspaceGraph,
  },
  {
    method: "POST",
    pattern: "/api/v1/workspaces/:workspaceId/knowledge/summary",
    handler: summarize,
  },
];
