import { requireUser } from "@/lib/server/auth";
import { type TxSql } from "@/lib/server/db";
import { ApiError, emptyResponse, jsonResponse } from "@/lib/server/errors";
import {
  asJsonObject,
  cleanTags,
  countOf,
  ensureVersion,
  expectedVersion,
  failValidation,
  fieldIssue,
  firstLine,
  isJsonObject,
  isUuid,
  iso,
  jsonParam,
  matchModuleRoute,
  notFound,
  optionalString,
  optionalUuid,
  readJsonObject,
  requireString,
  requireUuidParam,
  requireWorkspace,
  withUser,
  type DispatchContext,
  type JsonObject,
  type ModuleRoute,
  type RouteParams,
} from "@/lib/server/modules/common";

const NOTEBOOK_NOT_FOUND = "notebook_not_found";
const PAGE_NOT_FOUND = "notebook_page_not_found";
const BLOCK_NOT_FOUND = "note_block_not_found";

const BLOCK_TYPES = new Set([
  "note",
  "equation",
  "qa",
  "conclusion",
  "chart",
  "simulation",
  "citation",
  "node",
  "image",
  "divider",
]);

const BLOCK_LABELS: Record<string, string> = {
  note: "重点摘要",
  equation: "公式",
  qa: "问答",
  conclusion: "结论",
  chart: "图表",
  simulation: "实验",
  citation: "参考文献",
  node: "导图节点",
  image: "图像",
  divider: "分隔",
};

const RECIPE_BY_BLOCK: Record<string, string> = {
  note: "summary_card",
  equation: "equation_card",
  qa: "qa_card",
  conclusion: "conclusion_card",
  chart: "chart_card",
  simulation: "simulation_card",
  citation: "citation_card",
  node: "node_card",
  image: "image_card",
  divider: "divider",
};

const TYPE_TO_BLOCK: Record<string, string> = {
  text: "note",
  heading: "note",
  quote: "note",
  callout: "note",
  equation: "equation",
  image: "chart",
  chart: "chart",
  table: "chart",
  diagram: "chart",
  video: "note",
};

type NotebookRow = {
  id: string;
  workspace_id: string;
  user_id: string;
  title: string;
  description: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
};

type PageRow = {
  id: string;
  notebook_id: string;
  workspace_id: string;
  parent_id: string | null;
  title: string;
  order_index: number;
  created_at: Date;
  updated_at: Date;
};

type BlockRow = {
  id: string;
  notebook_page_id: string;
  workspace_id: string;
  block_type: string;
  order_index: number;
  content: unknown;
  recipe: string | null;
  ref_type: string | null;
  ref_id: string | null;
  source_span_id: string | null;
  tags: string[];
  created_at: Date;
  updated_at: Date;
};

type BlockBuild = {
  blockType: string;
  recipe: string;
  title: string;
  content: JsonObject;
  refType: string | null;
  refId: string | null;
  spanId: string | null;
  warning: string | null;
};

type CollectItem = {
  type: string;
  id: string | null;
  content: JsonObject;
  sourceSpanId: string | null;
  tags: string[];
};

function workspaceHref(workspaceId: string, suffix: string): string {
  return `/w/${workspaceId}/${suffix.replace(/^\//, "")}`;
}

function pageOut(row: PageRow): JsonObject {
  return {
    id: row.id,
    notebook_id: row.notebook_id,
    workspace_id: row.workspace_id,
    parent_id: row.parent_id,
    title: row.title,
    order_index: row.order_index,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

function notebookBase(row: NotebookRow, entryCount: number, tags: string[]): JsonObject {
  return {
    id: row.id,
    workspace_id: row.workspace_id,
    user_id: row.user_id,
    title: row.title,
    description: row.description,
    version: row.version,
    entry_count: countOf(entryCount),
    tags,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

async function notebookOut(tx: TxSql, row: NotebookRow): Promise<JsonObject> {
  const countsQuery = tx<{ total: number }[]>`
    select count(*) as total
    from note_blocks b
    join notebook_pages p on p.id = b.notebook_page_id
    where p.notebook_id = ${row.id}
  `;
  const tagsQuery = tx<{ tag: string }[]>`
    select distinct t.tag
    from note_blocks b
    join notebook_pages p on p.id = b.notebook_page_id
    cross join lateral unnest(b.tags) as t(tag)
    where p.notebook_id = ${row.id} and t.tag is not null
    order by t.tag
    limit 30
  `;
  const [counts, tags] = await Promise.all([countsQuery, tagsQuery]);
  return notebookBase(row, counts[0]?.total ?? 0, tags.map((item) => item.tag));
}

/**
 * List projection for several notebooks. Entry counts and tags are aggregated
 * for all ids in two queries instead of two queries per notebook, which was an
 * N+1 over the network.
 */
async function notebooksOut(tx: TxSql, rows: NotebookRow[]): Promise<JsonObject[]> {
  if (rows.length === 0) {
    return [];
  }
  const ids = rows.map((row) => row.id);
  const countsQuery = tx<{ notebook_id: string; total: number }[]>`
    select p.notebook_id, count(*)::int as total
    from note_blocks b
    join notebook_pages p on p.id = b.notebook_page_id
    where p.notebook_id in ${tx(ids)}
    group by p.notebook_id
  `;
  const tagsQuery = tx<{ notebook_id: string; tag: string }[]>`
    select p.notebook_id, t.tag
    from note_blocks b
    join notebook_pages p on p.id = b.notebook_page_id
    cross join lateral unnest(b.tags) as t(tag)
    where p.notebook_id in ${tx(ids)} and t.tag is not null
    group by p.notebook_id, t.tag
    order by p.notebook_id, t.tag
  `;
  const [counts, tags] = await Promise.all([countsQuery, tagsQuery]);
  const countByNotebook = new Map(counts.map((item) => [item.notebook_id, item.total]));
  const tagsByNotebook = new Map<string, string[]>();
  for (const item of tags) {
    const list = tagsByNotebook.get(item.notebook_id) ?? [];
    if (list.length < 30) {
      list.push(item.tag);
    }
    tagsByNotebook.set(item.notebook_id, list);
  }
  return rows.map((row) =>
    notebookBase(row, countByNotebook.get(row.id) ?? 0, tagsByNotebook.get(row.id) ?? []),
  );
}

async function requireNotebook(
  tx: TxSql,
  userId: string,
  notebookId: string,
  lock = false,
): Promise<NotebookRow> {
  const rows = lock
    ? await tx<NotebookRow[]>`
        select id, workspace_id, user_id, title, description, version, created_at, updated_at
        from notebooks
        where id = ${notebookId} and user_id = ${userId} and deleted_at is null
        limit 1
        for update
      `
    : await tx<NotebookRow[]>`
        select id, workspace_id, user_id, title, description, version, created_at, updated_at
        from notebooks
        where id = ${notebookId} and user_id = ${userId} and deleted_at is null
        limit 1
      `;
  const row = rows[0];
  if (!row) {
    throw notFound("笔记本不存在或无权访问", NOTEBOOK_NOT_FOUND);
  }
  await requireWorkspace(tx, userId, row.workspace_id);
  return row;
}

async function requirePage(
  tx: TxSql,
  userId: string,
  pageId: string,
  notebookId?: string,
): Promise<{ page: PageRow; notebook: NotebookRow }> {
  const rows = await tx<PageRow[]>`
    select id, notebook_id, workspace_id, parent_id, title, order_index, created_at, updated_at
    from notebook_pages where id = ${pageId} limit 1
  `;
  const page = rows[0];
  if (!page) {
    throw notFound("笔记本页面不存在", PAGE_NOT_FOUND);
  }
  const notebook = await requireNotebook(tx, userId, page.notebook_id);
  if (notebookId && notebook.id !== notebookId) {
    throw new ApiError(422, "invalid_page_reference", "页面不属于该笔记本");
  }
  return { page, notebook };
}

async function requireBlock(
  tx: TxSql,
  userId: string,
  blockId: string,
  lock = false,
): Promise<{ block: BlockRow; page: PageRow; notebook: NotebookRow }> {
  const rows = lock
    ? await tx<BlockRow[]>`
        select * from note_blocks where id = ${blockId} limit 1 for update
      `
    : await tx<BlockRow[]>`
        select * from note_blocks where id = ${blockId} limit 1
      `;
  const block = rows[0];
  if (!block) {
    throw notFound("笔记条目不存在", BLOCK_NOT_FOUND);
  }
  const { page, notebook } = await requirePage(tx, userId, block.notebook_page_id);
  return { block, page, notebook };
}

async function sourceForBlock(
  tx: TxSql,
  block: BlockRow,
  notebook: NotebookRow,
): Promise<JsonObject | null> {
  const workspaceId = notebook.workspace_id;
  const deletedSource = (): JsonObject => ({
    kind: "来源已删除",
    label: "原资料已删除",
    ref_type: block.ref_type,
    ref_id: block.ref_id,
    source_span_id: block.source_span_id,
    href: null,
    workspace_href: null,
  });
  const sourceGone = async (sourceId: string): Promise<boolean> => {
    const rows = await tx<{ deleted_at: Date | null }[]>`
      select deleted_at from sources where id = ${sourceId} limit 1
    `;
    return rows.length === 0 || rows[0]?.deleted_at !== null;
  };
  const pageSourceGone = async (deckId: string): Promise<boolean> => {
    const rows = await tx<{ source_id: string | null; deleted_at: Date | null }[]>`
      select source_id, deleted_at from decks where id = ${deckId} limit 1
    `;
    const deck = rows[0];
    if (!deck || deck.deleted_at !== null) {
      return true;
    }
    return deck.source_id ? sourceGone(deck.source_id) : false;
  };

  if (block.ref_type === "page_block" && block.ref_id) {
    const rows = await tx<{ page_id: string; workspace_id: string }[]>`
      select page_id, workspace_id from page_blocks where id = ${block.ref_id} limit 1
    `;
    const pageBlock = rows[0];
    if (pageBlock) {
      const pages = await tx<{ id: string; title: string; deck_id: string }[]>`
        select id, title, deck_id from pages where id = ${pageBlock.page_id} limit 1
      `;
      const page = pages[0];
      if (page) {
        if (await pageSourceGone(page.deck_id)) {
          return deletedSource();
        }
        const href = workspaceHref(workspaceId, `explain?deck=${page.deck_id}&page=${page.id}`);
        return {
          kind: "解读页",
          label: `解读页「${page.title}」内容块`,
          ref_type: block.ref_type,
          ref_id: block.ref_id,
          source_span_id: block.source_span_id,
          href,
          workspace_href: href,
        };
      }
    }
  }
  if (block.ref_type === "page" && block.ref_id) {
    const rows = await tx<{ id: string; title: string; deck_id: string }[]>`
      select id, title, deck_id from pages where id = ${block.ref_id} limit 1
    `;
    const page = rows[0];
    if (page) {
      if (await pageSourceGone(page.deck_id)) {
        return deletedSource();
      }
      const href = workspaceHref(workspaceId, `explain?deck=${page.deck_id}&page=${page.id}`);
      return {
        kind: "解读页",
        label: `解读页「${page.title}」`,
        ref_type: block.ref_type,
        ref_id: block.ref_id,
        source_span_id: block.source_span_id,
        href,
        workspace_href: href,
      };
    }
  }
  if (block.ref_type === "mindmap_node" && block.ref_id) {
    const rows = await tx<{
      id: string;
      map_id: string;
      title: string;
      source_span_id: string | null;
    }[]>`
      select id, map_id, title, source_span_id from mindmap_nodes where id = ${block.ref_id} limit 1
    `;
    const node = rows[0];
    if (node) {
      const maps = await tx<{
        title: string;
        source_id: string | null;
        deck_id: string | null;
        deleted_at: Date | null;
      }[]>`
        select title, source_id, deck_id, deleted_at from mindmaps where id = ${node.map_id} limit 1
      `;
      const map = maps[0];
      if (map && map.deleted_at === null) {
        const sourceId = map.source_id;
        const gone =
          (sourceId ? await sourceGone(sourceId) : false) ||
          (map.deck_id ? await pageSourceGone(map.deck_id) : false);
        if (gone) {
          return deletedSource();
        }
        const href = workspaceHref(workspaceId, `map?map=${node.map_id}&node=${node.id}`);
        return {
          kind: "导图节点",
          label: `导图「${map.title ?? "导图"}」节点「${node.title}」`,
          ref_type: block.ref_type,
          ref_id: block.ref_id,
          source_span_id: node.source_span_id ?? block.source_span_id,
          href,
          workspace_href: href,
        };
      }
    }
  }
  if (block.source_span_id) {
    const rows = await tx<{
      id: string;
      source_id: string;
      locator: unknown;
    }[]>`
      select id, source_id, locator from source_spans where id = ${block.source_span_id} limit 1
    `;
    const span = rows[0];
    if (span) {
      if (await sourceGone(span.source_id)) {
        return deletedSource();
      }
      const sources = await tx<{ title: string }[]>`
        select title from sources where id = ${span.source_id} limit 1
      `;
      const pageNo = asJsonObject(span.locator).page;
      const pageText = typeof pageNo === "number" || typeof pageNo === "string" ? String(pageNo) : "";
      const href = pageText
        ? `/api/v1/sources/${span.source_id}/download#page=${pageText}`
        : `/api/v1/sources/${span.source_id}/download`;
      return {
        kind: "原文",
        label: `${sources[0]?.title ?? "原始资料"}${pageText ? ` · p.${pageText}` : ""}`,
        ref_type: block.ref_type,
        ref_id: block.ref_id,
        source_span_id: span.id,
        href,
        workspace_href: workspaceHref(workspaceId, `sources?source=${span.source_id}`),
      };
    }
  }
  if (block.ref_type === "qa_message" && block.ref_id) {
    const href = workspaceHref(workspaceId, `ask?message=${block.ref_id}`);
    return {
      kind: "问答",
      label: "问答消息",
      ref_type: block.ref_type,
      ref_id: block.ref_id,
      source_span_id: block.source_span_id,
      href,
      workspace_href: href,
    };
  }
  if (block.ref_type === "citation" && block.ref_id) {
    const href = workspaceHref(workspaceId, `research?citation=${block.ref_id}`);
    return {
      kind: "研究证据",
      label: "研究证据",
      ref_type: block.ref_type,
      ref_id: block.ref_id,
      source_span_id: block.source_span_id,
      href,
      workspace_href: href,
    };
  }
  if (
    block.ref_type &&
    ["chart", "equation", "simulation", "image"].includes(block.ref_type) &&
    block.ref_id
  ) {
    const href = workspaceHref(workspaceId, "notes");
    return {
      kind: "来源",
      label: block.ref_type,
      ref_type: block.ref_type,
      ref_id: block.ref_id,
      source_span_id: block.source_span_id,
      href,
      workspace_href: href,
    };
  }
  return null;
}

async function blockOut(tx: TxSql, block: BlockRow, notebook: NotebookRow): Promise<JsonObject> {
  const content = asJsonObject(block.content);
  const title = String(content.title || firstLine(String(content.markdown || "")));
  const source = await sourceForBlock(tx, block, notebook);
  return {
    id: block.id,
    notebook_page_id: block.notebook_page_id,
    workspace_id: block.workspace_id,
    block_type: block.block_type,
    recipe: block.recipe,
    order_index: block.order_index,
    title,
    content,
    tags: Array.isArray(block.tags) ? block.tags : [],
    ref_type: block.ref_type,
    ref_id: block.ref_id,
    source_span_id: block.source_span_id,
    source_span: null,
    source,
    created_at: iso(block.created_at),
    updated_at: iso(block.updated_at),
  };
}

function buildToc(blocks: BlockRow[]): JsonObject[] {
  const order: string[] = [];
  const groups = new Map<string, string[]>();
  for (const block of blocks) {
    if (!groups.has(block.block_type)) {
      groups.set(block.block_type, []);
      order.push(block.block_type);
    }
    groups.get(block.block_type)?.push(block.id);
  }
  return order.map((key) => ({
    key,
    label: BLOCK_LABELS[key] ?? key,
    block_ids: groups.get(key) ?? [],
    order_index: blocks.find((block) => block.block_type === key)?.order_index ?? 0,
  }));
}

async function detailOut(tx: TxSql, notebook: NotebookRow): Promise<JsonObject> {
  const base = await notebookOut(tx, notebook);
  const pages = await tx<PageRow[]>`
    select id, notebook_id, workspace_id, parent_id, title, order_index, created_at, updated_at
    from notebook_pages
    where notebook_id = ${notebook.id}
    order by order_index asc, created_at asc
  `;
  const blocks = await tx<BlockRow[]>`
    select b.*
    from note_blocks b
    join notebook_pages p on p.id = b.notebook_page_id
    where p.notebook_id = ${notebook.id}
    order by p.order_index asc, b.order_index asc, b.created_at asc
  `;
  const blocksOut: JsonObject[] = [];
  for (const block of blocks) {
    blocksOut.push(await blockOut(tx, block, notebook));
  }
  return {
    ...base,
    pages: pages.map(pageOut),
    blocks: blocksOut,
    toc: buildToc(blocks),
  };
}

async function bumpNotebook(tx: TxSql, notebookId: string): Promise<number> {
  const rows = await tx<{ version: number }[]>`
    update notebooks set version = version + 1, updated_at = now()
    where id = ${notebookId}
    returning version
  `;
  return countOf(rows[0]?.version);
}

async function listPages(tx: TxSql, notebookId: string): Promise<JsonObject[]> {
  const rows = await tx<PageRow[]>`
    select id, notebook_id, workspace_id, parent_id, title, order_index, created_at, updated_at
    from notebook_pages
    where notebook_id = ${notebookId}
    order by order_index asc, created_at asc
  `;
  return rows.map(pageOut);
}

async function handleListAllNotebooks(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const url = new URL(request.url);
  const workspaceId = optionalUuid(url.searchParams.get("workspace_id"), "workspace_id");
  const outputs = await withUser(user.id, async (tx) => {
    const membership = workspaceId ? requireWorkspace(tx, user.id, workspaceId) : Promise.resolve();
    const listing = workspaceId
      ? tx<NotebookRow[]>`
          select id, workspace_id, user_id, title, description, version, created_at, updated_at
          from notebooks
          where user_id = ${user.id} and workspace_id = ${workspaceId} and deleted_at is null
          order by updated_at desc
        `
      : tx<NotebookRow[]>`
          select id, workspace_id, user_id, title, description, version, created_at, updated_at
          from notebooks
          where user_id = ${user.id} and deleted_at is null
          order by updated_at desc
        `;
    const [, rows] = await Promise.all([membership, listing]);
    return notebooksOut(tx, rows);
  });
  return jsonResponse(outputs, 200, context.requestId);
}

async function handleListWorkspaceNotebooks(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const workspaceId = requireUuidParam(context.params, "workspaceId");
  const outputs = await withUser(user.id, async (tx) => {
    const membership = requireWorkspace(tx, user.id, workspaceId);
    const listing = tx<NotebookRow[]>`
      select id, workspace_id, user_id, title, description, version, created_at, updated_at
      from notebooks
      where user_id = ${user.id} and workspace_id = ${workspaceId} and deleted_at is null
      order by updated_at desc
    `;
    const [, rows] = await Promise.all([membership, listing]);
    return notebooksOut(tx, rows);
  });
  return jsonResponse(outputs, 200, context.requestId);
}

async function handleCreateNotebook(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const workspaceId = requireUuidParam(context.params, "workspaceId");
  const body = await readJsonObject(request);
  const title = requireString(body, "title", 1, 200);
  const description = optionalString(body, "description", 2000);
  const firstPageTitle = optionalString(body, "first_page_title", 200);

  const output = await withUser(user.id, async (tx) => {
    await requireWorkspace(tx, user.id, workspaceId);
    const rows = await tx<NotebookRow[]>`
      insert into notebooks (workspace_id, user_id, title, description, version)
      values (${workspaceId}, ${user.id}, ${title}, ${description}, 1)
      returning id, workspace_id, user_id, title, description, version, created_at, updated_at
    `;
    const notebook = rows[0];
    if (!notebook) {
      throw new Error("created notebook was not returned");
    }
    await tx`
      insert into notebook_pages (notebook_id, workspace_id, title, order_index)
      values (${notebook.id}, ${workspaceId}, ${firstPageTitle ?? "第 1 页"}, 0)
    `;
    return notebookOut(tx, notebook);
  });
  return jsonResponse(output, 201, context.requestId);
}

async function handleGetNotebook(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const notebookId = requireUuidParam(context.params, "notebookId");
  const output = await withUser(user.id, async (tx) => {
    const notebook = await requireNotebook(tx, user.id, notebookId);
    return detailOut(tx, notebook);
  });
  return jsonResponse(output, 200, context.requestId);
}

async function handlePatchNotebook(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const notebookId = requireUuidParam(context.params, "notebookId");
  const body = await readJsonObject(request);
  const version = expectedVersion(request, body.version);

  const output = await withUser(user.id, async (tx) => {
    const notebook = await requireNotebook(tx, user.id, notebookId, true);
    ensureVersion(notebook.version, version, "笔记本已在其他操作中更新，请刷新后重试");
    let title = notebook.title;
    let description = notebook.description;
    if ("title" in body) {
      title = requireString(body, "title", 1, 200);
    }
    if ("description" in body) {
      description = optionalString(body, "description", 2000);
    }
    const rows = await tx<NotebookRow[]>`
      update notebooks
      set title = ${title}, description = ${description}, version = version + 1, updated_at = now()
      where id = ${notebook.id}
      returning id, workspace_id, user_id, title, description, version, created_at, updated_at
    `;
    const updated = rows[0];
    if (!updated) {
      throw new Error("updated notebook was not returned");
    }
    return notebookOut(tx, updated);
  });
  return jsonResponse(output, 200, context.requestId);
}

async function handleDeleteNotebook(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const notebookId = requireUuidParam(context.params, "notebookId");
  await withUser(user.id, async (tx) => {
    const notebook = await requireNotebook(tx, user.id, notebookId);
    await tx`
      update notebooks
      set deleted_at = now(), version = version + 1, updated_at = now()
      where id = ${notebook.id}
    `;
  });
  return emptyResponse(204, context.requestId);
}

async function handleListPages(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const notebookId = requireUuidParam(context.params, "notebookId");
  const output = await withUser(user.id, async (tx) => {
    await requireNotebook(tx, user.id, notebookId);
    return listPages(tx, notebookId);
  });
  return jsonResponse(output, 200, context.requestId);
}

async function handleCreatePage(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const notebookId = requireUuidParam(context.params, "notebookId");
  const body = await readJsonObject(request);
  const title = requireString(body, "title", 1, 200);
  const parentId = optionalUuid(body.parent_id, "parent_id");
  const requestedOrder =
    typeof body.order_index === "number" &&
    Number.isInteger(body.order_index) &&
    body.order_index >= 0
      ? body.order_index
      : null;

  const output = await withUser(user.id, async (tx) => {
    const notebook = await requireNotebook(tx, user.id, notebookId, true);
    if (parentId) {
      const parents = await tx<{ id: string }[]>`
        select id from notebook_pages
        where id = ${parentId} and notebook_id = ${notebook.id}
        limit 1
      `;
      if (!parents[0]) {
        throw new ApiError(422, "invalid_parent", "父页面不存在于该笔记本");
      }
    }
    let orderIndex = requestedOrder;
    if (orderIndex === null) {
      const rows = await tx<{ max: number | null }[]>`
        select max(order_index) as max from notebook_pages where notebook_id = ${notebook.id}
      `;
      orderIndex = countOf(rows[0]?.max) + 1;
    }
    await tx`
      insert into notebook_pages (notebook_id, workspace_id, parent_id, title, order_index)
      values (${notebook.id}, ${notebook.workspace_id}, ${parentId}, ${title}, ${orderIndex})
    `;
    await bumpNotebook(tx, notebook.id);
    return listPages(tx, notebook.id);
  });
  return jsonResponse(output, 201, context.requestId);
}

async function handlePatchPage(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const pageId = requireUuidParam(context.params, "pageId");
  const body = await readJsonObject(request);

  const output = await withUser(user.id, async (tx) => {
    const { page, notebook } = await requirePage(tx, user.id, pageId);
    let title = page.title;
    let parentId = page.parent_id;
    let orderIndex = page.order_index;
    if ("title" in body) {
      title = requireString(body, "title", 1, 200);
    }
    if ("parent_id" in body) {
      parentId = optionalUuid(body.parent_id, "parent_id");
      if (parentId) {
        const parents = await tx<{ id: string }[]>`
          select id from notebook_pages
          where id = ${parentId} and notebook_id = ${notebook.id}
          limit 1
        `;
        if (!parents[0]) {
          throw new ApiError(422, "invalid_parent", "父页面不存在于该笔记本");
        }
      }
    }
    if ("order_index" in body && typeof body.order_index === "number") {
      if (!Number.isInteger(body.order_index) || body.order_index < 0) {
        failValidation([fieldIssue("order_index", "order_index 必须是非负整数")]);
      }
      orderIndex = body.order_index;
    }
    await tx`
      update notebook_pages
      set title = ${title}, parent_id = ${parentId}, order_index = ${orderIndex}, updated_at = now()
      where id = ${page.id}
    `;
    await bumpNotebook(tx, notebook.id);
    return listPages(tx, notebook.id);
  });
  return jsonResponse(output, 200, context.requestId);
}

async function handleDeletePage(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const pageId = requireUuidParam(context.params, "pageId");
  await withUser(user.id, async (tx) => {
    const { page, notebook } = await requirePage(tx, user.id, pageId);
    const rows = await tx<{ total: number }[]>`
      select count(*) as total from notebook_pages where notebook_id = ${notebook.id}
    `;
    if (countOf(rows[0]?.total) <= 1) {
      throw new ApiError(422, "last_page", "笔记本至少保留一个页面");
    }
    await tx`delete from notebook_pages where id = ${page.id}`;
    await bumpNotebook(tx, notebook.id);
  });
  return emptyResponse(204, context.requestId);
}

function buildNoteItem(item: CollectItem): BlockBuild {
  const content = { ...item.content };
  const text = String(content.markdown || content.text || "");
  const title = String(content.title || firstLine(text));
  content.title = title;
  content.markdown = text;
  content.text = text;
  return {
    blockType: "note",
    recipe: "summary_card",
    title,
    content,
    refType: "note",
    refId: item.id,
    spanId: item.sourceSpanId,
    warning: null,
  };
}

async function buildItem(
  tx: TxSql,
  notebook: NotebookRow,
  item: CollectItem,
): Promise<BlockBuild> {
  const workspaceId = notebook.workspace_id;
  const content = { ...item.content };

  if (item.type === "mindmap_node") {
    if (!item.id) {
      return { blockType: "", recipe: "", title: "", content: {}, refType: null, refId: null, spanId: null, warning: "mindmap_node 缺少 id，已跳过" };
    }
    const rows = await tx<{
      id: string;
      map_id: string;
      workspace_id: string;
      title: string;
      content: string | null;
      node_type: string;
      page_id: string | null;
      source_span_id: string | null;
      mastery: string;
    }[]>`
      select id, map_id, workspace_id, title, content, node_type, page_id, source_span_id, mastery
      from mindmap_nodes where id = ${item.id} limit 1
    `;
    const node = rows[0];
    if (!node || node.workspace_id !== workspaceId) {
      return { blockType: "", recipe: "", title: "", content: {}, refType: null, refId: null, spanId: null, warning: "导图节点不存在或不属于当前工作区" };
    }
    const maps = await tx<{ title: string }[]>`
      select title from mindmaps where id = ${node.map_id} limit 1
    `;
    const edges = await tx<{
      from_node_id: string;
      to_node_id: string;
      relation_type: string;
      label: string | null;
    }[]>`
      select from_node_id, to_node_id, relation_type, label
      from mindmap_edges
      where from_node_id = ${node.id} or to_node_id = ${node.id}
    `;
    const otherIds = Array.from(
      new Set(edges.map((edge) => (edge.from_node_id === node.id ? edge.to_node_id : edge.from_node_id))),
    );
    const related = otherIds.length
      ? await tx<{ id: string; title: string }[]>`
          select id, title from mindmap_nodes where id = any(${otherIds}::uuid[])
        `
      : [];
    const titleById = new Map(related.map((row) => [row.id, row.title]));
    content.title = node.title;
    content.markdown = node.content || node.title;
    content.node_type = node.node_type;
    content.node_type_label = node.node_type;
    content.mastery = node.mastery;
    content.map_id = node.map_id;
    content.map_title = maps[0]?.title ?? null;
    content.page_id = node.page_id;
    content.relations = edges.map((edge) => {
      const otherId = edge.from_node_id === node.id ? edge.to_node_id : edge.from_node_id;
      return {
        relation_type: edge.relation_type,
        label: edge.label,
        title: titleById.get(otherId) ?? otherId,
        direction: edge.from_node_id === node.id ? "out" : "in",
      };
    });
    return {
      blockType: "node",
      recipe: "node_card",
      title: node.title,
      content,
      refType: "mindmap_node",
      refId: node.id,
      spanId: node.source_span_id ?? item.sourceSpanId,
      warning: null,
    };
  }

  if (item.type === "page") {
    if (!item.id) {
      return { blockType: "", recipe: "", title: "", content: {}, refType: null, refId: null, spanId: null, warning: "page 缺少 id，已跳过" };
    }
    const rows = await tx<{
      id: string;
      workspace_id: string;
      title: string;
      summary: string | null;
      deck_id: string;
      page_type: string;
    }[]>`
      select id, workspace_id, title, summary, deck_id, page_type
      from pages where id = ${item.id} limit 1
    `;
    const page = rows[0];
    if (!page || page.workspace_id !== workspaceId) {
      return { blockType: "", recipe: "", title: "", content: {}, refType: null, refId: null, spanId: null, warning: "解读页不存在或不属于当前工作区" };
    }
    const decks = await tx<{ title: string }[]>`
      select title from decks where id = ${page.deck_id} limit 1
    `;
    content.title = page.title;
    content.markdown = page.summary || page.title;
    content.page_id = page.id;
    content.page_title = page.title;
    content.deck_id = page.deck_id;
    content.deck_title = decks[0]?.title ?? null;
    content.page_type = page.page_type;
    return {
      blockType: "note",
      recipe: "summary_card",
      title: page.title,
      content,
      refType: "page",
      refId: page.id,
      spanId: item.sourceSpanId,
      warning: null,
    };
  }

  if (item.type === "page_block") {
    if (!item.id) {
      return { blockType: "", recipe: "", title: "", content: {}, refType: null, refId: null, spanId: null, warning: "page_block 缺少 id，已跳过" };
    }
    const rows = await tx<{
      id: string;
      page_id: string;
      workspace_id: string;
      type: string;
      content: unknown;
      source_span_id: string | null;
    }[]>`
      select id, page_id, workspace_id, type, content, source_span_id
      from page_blocks where id = ${item.id} limit 1
    `;
    const pageBlock = rows[0];
    if (!pageBlock || pageBlock.workspace_id !== workspaceId) {
      return { blockType: "", recipe: "", title: "", content: {}, refType: null, refId: null, spanId: null, warning: "解读页内容块不存在或不属于当前工作区" };
    }
    const pages = await tx<{ id: string; title: string; summary: string | null; deck_id: string }[]>`
      select id, title, summary, deck_id from pages where id = ${pageBlock.page_id} limit 1
    `;
    const page = pages[0];
    const decks = page
      ? await tx<{ id: string; title: string }[]>`select id, title from decks where id = ${page.deck_id} limit 1`
      : [];
    const raw = asJsonObject(pageBlock.content);
    const blockType = TYPE_TO_BLOCK[pageBlock.type] ?? "note";
    const text = String(raw.markdown || raw.text || raw.caption || raw.label || "");
    const body = text || page?.summary || page?.title || "";
    const title =
      String(raw.label || raw.caption || "") ||
      `${page?.title ?? "解读页"} · ${BLOCK_LABELS[blockType] ?? blockType}`;
    content.title = title || firstLine(body);
    content.markdown = body;
    content.text = body;
    content.latex = raw.latex ?? (pageBlock.type === "equation" ? raw.text : null);
    content.caption = raw.caption ?? null;
    content.label = raw.label ?? null;
    content.page_number = raw.page ?? null;
    content.page_id = page?.id ?? null;
    content.page_title = page?.title ?? null;
    content.deck_id = page?.deck_id ?? null;
    content.deck_title = decks[0]?.title ?? null;
    content.block_id = pageBlock.id;
    content.image_span_id =
      pageBlock.source_span_id && ["image", "chart", "table", "diagram"].includes(pageBlock.type)
        ? pageBlock.source_span_id
        : null;
    content.data_note =
      raw.data_note ?? (["chart", "table"].includes(pageBlock.type) ? raw.caption ?? null : null);
    return {
      blockType,
      recipe: RECIPE_BY_BLOCK[blockType] ?? "summary_card",
      title: String(content.title),
      content,
      refType: "page_block",
      refId: pageBlock.id,
      spanId: pageBlock.source_span_id ?? item.sourceSpanId,
      warning: null,
    };
  }

  if (item.type === "source_span") {
    if (!item.id) {
      return { blockType: "", recipe: "", title: "", content: {}, refType: null, refId: null, spanId: null, warning: "source_span 缺少 id，已跳过" };
    }
    const rows = await tx<{
      id: string;
      source_id: string;
      workspace_id: string;
      kind: string;
      quote: string | null;
      locator: unknown;
    }[]>`
      select id, source_id, workspace_id, kind, quote, locator
      from source_spans where id = ${item.id} limit 1
    `;
    const span = rows[0];
    if (!span || span.workspace_id !== workspaceId) {
      return { blockType: "", recipe: "", title: "", content: {}, refType: null, refId: null, spanId: null, warning: "来源锚点不存在或不属于当前工作区" };
    }
    const sources = await tx<{ title: string }[]>`
      select title from sources where id = ${span.source_id} limit 1
    `;
    const blockType =
      span.kind === "equation" ? "equation" : ["figure", "table"].includes(span.kind) ? "chart" : "note";
    const title = `${sources[0]?.title ?? "原文"} · ${span.kind}`;
    const quote = span.quote || title;
    content.title = title;
    content.markdown = quote;
    content.text = quote;
    content.source_title = sources[0]?.title ?? null;
    content.source_id = span.source_id;
    content.page_number = asJsonObject(span.locator).page ?? null;
    return {
      blockType,
      recipe: RECIPE_BY_BLOCK[blockType] ?? "summary_card",
      title,
      content,
      refType: "source_span",
      refId: span.id,
      spanId: span.id,
      warning: null,
    };
  }

  if (item.type === "qa_message") {
    let question = String(content.question || content.q || "");
    let answer = String(content.answer || content.a || "");
    // The ask page only sends `{ type, id }`, so the real text has to be read
    // back from qa_messages (user row = question, assistant row = answer).
    // Without this the block is created with empty content and the notebook
    // card renders “（问题为空）”.
    if (item.id && (!question || !answer)) {
      const rows = await tx<{
        id: string;
        thread_id: string;
        role: string;
        content: string | null;
        content_json: unknown;
      }[]>`
        select id, thread_id, role, content, content_json
        from qa_messages
        where id = ${item.id} and workspace_id = ${workspaceId}
        limit 1
      `;
      const message = rows[0];
      if (message) {
        const messageText = typeof message.content === "string" ? message.content : "";
        const pairs = await tx<{
          id: string;
          role: string;
          content: string | null;
          content_json: unknown;
        }[]>`
          select id, role, content, content_json
          from qa_messages
          where thread_id = ${message.thread_id}
          order by created_at asc, case role when 'user' then 0 else 1 end asc, id asc
          limit 200
        `;
        const index = pairs.findIndex((row) => row.id === message.id);
        let userRow: (typeof pairs)[number] | undefined;
        let assistantRow: (typeof pairs)[number] | undefined;
        if (message.role === "assistant") {
          assistantRow = message;
          for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
            if (pairs[cursor].role === "user") {
              userRow = pairs[cursor];
              break;
            }
          }
        } else if (message.role === "user") {
          userRow = message;
          for (let cursor = index + 1; cursor < pairs.length; cursor += 1) {
            if (pairs[cursor].role === "assistant") {
              assistantRow = pairs[cursor];
              break;
            }
          }
        }
        if (!question) question = userRow?.content ?? messageText;
        if (!answer) answer = assistantRow?.content ?? "";
        const mode = asJsonObject(assistantRow?.content_json ?? message.content_json).mode;
        if (typeof mode === "string") content.mode = mode;
      }
    }
    const title = String(content.title || firstLine(question, 70));
    content.title = title;
    content.question = question;
    content.answer = answer;
    content.markdown = answer;
    return {
      blockType: "qa",
      recipe: "qa_card",
      title,
      content,
      refType: "qa_message",
      refId: item.id,
      spanId: item.sourceSpanId,
      warning: question || answer ? null : "问答条目没有提供 question/answer 内容",
    };
  }

  if (item.type === "citation") {
    const title = String(content.title ?? "未命名参考文献");
    content.title = title;
    return {
      blockType: "citation",
      recipe: "citation_card",
      title,
      content,
      refType: "citation",
      refId: item.id,
      spanId: item.sourceSpanId,
      warning: null,
    };
  }

  if (item.type === "chart" || item.type === "equation" || item.type === "simulation") {
    const fallback = { chart: "图表", equation: "公式", simulation: "实验" }[item.type];
    const title = String(content.title ?? fallback);
    content.title = title;
    return {
      blockType: item.type,
      recipe: RECIPE_BY_BLOCK[item.type],
      title,
      content,
      refType: item.type,
      refId: item.id,
      spanId: item.sourceSpanId,
      warning: null,
    };
  }

  if (item.type === "note") {
    return buildNoteItem(item);
  }

  return {
    blockType: "",
    recipe: "",
    title: "",
    content: {},
    refType: null,
    refId: null,
    spanId: null,
    warning: `暂不支持的收集类型：${item.type}`,
  };
}

async function nextBlockOrder(tx: TxSql, pageId: string): Promise<number> {
  const rows = await tx<{ max: number | null }[]>`
    select max(order_index) as max from note_blocks where notebook_page_id = ${pageId}
  `;
  return countOf(rows[0]?.max) + 1;
}

async function handleCollect(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const notebookId = requireUuidParam(context.params, "notebookId");
  const body = await readJsonObject(request);

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0 || rawItems.length > 50) {
    failValidation([fieldIssue("items", "items 数量需在 1 到 50 之间")]);
  }
  const items: CollectItem[] = rawItems.map((raw) => {
    if (!isJsonObject(raw)) {
      failValidation([fieldIssue("items", "items 必须是对象数组")]);
    }
    return {
      type: typeof raw.type === "string" ? raw.type : "",
      id: optionalUuid(raw.id, "items.id"),
      content: isJsonObject(raw.content) ? raw.content : {},
      sourceSpanId: optionalUuid(raw.source_span_id, "items.source_span_id"),
      tags: cleanTags(raw.tags),
    };
  });
  const target = isJsonObject(body.target) ? body.target : {};
  const position = typeof target.position === "string" ? target.position : "end";
  const targetPageId = optionalUuid(target.page_id, "target.page_id");
  const anchorBlockId = optionalUuid(target.anchor_block_id, "target.anchor_block_id");
  const newPageTitle = optionalString(target, "new_page_title", 200);

  const output = await withUser(user.id, async (tx) => {
    const notebook = await requireNotebook(tx, user.id, notebookId, true);
    const pages = await tx<PageRow[]>`
      select id, notebook_id, workspace_id, parent_id, title, order_index, created_at, updated_at
      from notebook_pages where notebook_id = ${notebook.id}
      order by order_index asc, created_at asc
    `;

    let anchor: BlockRow | null = null;
    let anchorPage: PageRow | null = null;
    if (anchorBlockId) {
      const found = await requireBlock(tx, user.id, anchorBlockId);
      if (found.notebook.id !== notebook.id) {
        throw new ApiError(422, "invalid_anchor", "锚点条目不属于该笔记本");
      }
      anchor = found.block;
      anchorPage = found.page;
    }

    let page: PageRow | null = null;
    if (position === "new_section") {
      const maxOrder = pages.reduce((max, item) => Math.max(max, item.order_index), -1);
      const rows = await tx<PageRow[]>`
        insert into notebook_pages (notebook_id, workspace_id, title, order_index)
        values (${notebook.id}, ${notebook.workspace_id}, ${newPageTitle ?? "新章节"}, ${maxOrder + 1})
        returning id, notebook_id, workspace_id, parent_id, title, order_index, created_at, updated_at
      `;
      page = rows[0] ?? null;
    } else if (position === "after_block" || position === "replace_block") {
      page = anchorPage;
      if (!page) {
        throw new ApiError(422, "invalid_anchor", "该投放位置需要 anchor_block_id");
      }
    } else if (targetPageId) {
      page = pages.find((item) => item.id === targetPageId) ?? null;
      if (!page) {
        throw new ApiError(422, "invalid_page_reference", "投放页面不存在");
      }
    } else {
      page = pages[0] ?? null;
      if (!page) {
        const rows = await tx<PageRow[]>`
          insert into notebook_pages (notebook_id, workspace_id, title, order_index)
          values (${notebook.id}, ${notebook.workspace_id}, '第 1 页', 0)
          returning id, notebook_id, workspace_id, parent_id, title, order_index, created_at, updated_at
        `;
        page = rows[0] ?? null;
      }
    }
    if (!page) {
      throw new Error("collect target page was not resolved");
    }

    let nextOrder = await nextBlockOrder(tx, page.id);
    const created: BlockRow[] = [];
    const warnings: string[] = [];
    let replaced = false;

    if (position === "after_block" && anchor) {
      await tx`
        update note_blocks set order_index = order_index + 1
        where notebook_page_id = ${page.id} and order_index >= ${anchor.order_index + 1}
      `;
      nextOrder = anchor.order_index + 1;
    }

    for (const item of items) {
      const built = await buildItem(tx, notebook, item);
      if (built.warning) {
        warnings.push(built.warning);
      }
      if (!built.blockType) {
        continue;
      }
      if (position === "replace_block" && anchor && !replaced) {
        const rows = await tx<BlockRow[]>`
          update note_blocks
          set block_type = ${built.blockType}, recipe = ${built.recipe},
              content = ${jsonParam(tx, built.content)}, ref_type = ${built.refType},
              ref_id = ${built.refId}, source_span_id = ${built.spanId},
              tags = ${item.tags.length ? item.tags : anchor.tags}, updated_at = now()
          where id = ${anchor.id}
          returning *
        `;
        if (rows[0]) {
          created.push(rows[0]);
        }
        replaced = true;
        continue;
      }
      const rows = await tx<BlockRow[]>`
        insert into note_blocks
          (notebook_page_id, workspace_id, block_type, order_index, content, recipe,
           ref_type, ref_id, source_span_id, tags)
        values
          (${page.id}, ${notebook.workspace_id}, ${built.blockType}, ${nextOrder},
           ${jsonParam(tx, built.content)}, ${built.recipe}, ${built.refType},
           ${built.refId}, ${built.spanId}, ${item.tags})
        returning *
      `;
      if (rows[0]) {
        created.push(rows[0]);
      }
      nextOrder += 1;
    }

    if (position === "new_section" && created.length > 0) {
      const fallbackTitle = String(
        (asJsonObject(created[0].content).title ?? null) ?? "",
      ).trim();
      if (!page.title.trim() && fallbackTitle) {
        await tx`update notebook_pages set title = ${fallbackTitle} where id = ${page.id}`;
      }
    }

    const notebookVersion = await bumpNotebook(tx, notebook.id);
    const outputs: JsonObject[] = [];
    for (const block of created) {
      outputs.push(await blockOut(tx, block, notebook));
    }
    return {
      created_blocks: outputs,
      warnings,
      page_id: page.id,
      notebook_version: notebookVersion,
    };
  });
  return jsonResponse(output, 200, context.requestId);
}

async function handleCreateBlock(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const pageId = requireUuidParam(context.params, "pageId");
  const body = await readJsonObject(request);

  const output = await withUser(user.id, async (tx) => {
    const { page, notebook } = await requirePage(tx, user.id, pageId);
    const blockType = typeof body.block_type === "string" ? body.block_type : "note";
    if (!BLOCK_TYPES.has(blockType)) {
      failValidation([fieldIssue("block_type", "条目类型不受支持")]);
    }
    const content = isJsonObject(body.content) ? { ...body.content } : {};
    const title = optionalString(body, "title", 300);
    if (title) {
      content.title = title;
    } else if (!content.title) {
      content.title = firstLine(String(content.markdown ?? content.text ?? ""));
    }
    const tags = cleanTags(body.tags);
    const recipe =
      typeof body.recipe === "string" && body.recipe
        ? body.recipe
        : RECIPE_BY_BLOCK[blockType] ?? null;
    const sourceSpanId = optionalUuid(body.source_span_id, "source_span_id");
    const requestedOrder =
      typeof body.order_index === "number" &&
      Number.isInteger(body.order_index) &&
      body.order_index >= 0
        ? body.order_index
        : null;
    let orderIndex = requestedOrder;
    if (orderIndex === null) {
      orderIndex = await nextBlockOrder(tx, page.id);
    } else {
      await tx`
        update note_blocks set order_index = order_index + 1
        where notebook_page_id = ${page.id} and order_index >= ${orderIndex}
      `;
    }
    const rows = await tx<BlockRow[]>`
      insert into note_blocks
        (notebook_page_id, workspace_id, block_type, order_index, content, recipe, tags, source_span_id)
      values
        (${page.id}, ${notebook.workspace_id}, ${blockType}, ${orderIndex},
         ${jsonParam(tx, content)}, ${recipe}, ${tags}, ${sourceSpanId})
      returning *
    `;
    const block = rows[0];
    if (!block) {
      throw new Error("created note block was not returned");
    }
    await bumpNotebook(tx, notebook.id);
    return blockOut(tx, block, notebook);
  });
  return jsonResponse(output, 201, context.requestId);
}

async function handleReorderBlocks(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const pageId = requireUuidParam(context.params, "pageId");
  const body = await readJsonObject(request);
  const rawIds = Array.isArray(body.block_ids) ? body.block_ids : [];
  const blockIds = rawIds.filter((value): value is string => isUuid(value));
  if (blockIds.length !== rawIds.length || blockIds.length === 0) {
    failValidation([fieldIssue("block_ids", "block_ids 必须是非空 UUID 数组")]);
  }

  const output = await withUser(user.id, async (tx) => {
    const { page, notebook } = await requirePage(tx, user.id, pageId);
    const rows = await tx<BlockRow[]>`
      select * from note_blocks where notebook_page_id = ${page.id}
    `;
    const byId = new Map(rows.map((row) => [row.id, row]));
    if (byId.size !== blockIds.length || blockIds.some((id) => !byId.has(id))) {
      const missing = Array.from(byId.keys()).filter((id) => !blockIds.includes(id));
      const extra = blockIds.filter((id) => !byId.has(id));
      throw new ApiError(422, "invalid_reorder", "排序列表必须包含该页全部条目", {
        missing,
        extra,
      });
    }
    for (let index = 0; index < blockIds.length; index += 1) {
      await tx`
        update note_blocks set order_index = ${index}, updated_at = now()
        where id = ${blockIds[index]}
      `;
    }
    await bumpNotebook(tx, notebook.id);
    const ordered = blockIds.map((id) => byId.get(id)).filter((row): row is BlockRow => Boolean(row));
    const outputs: JsonObject[] = [];
    for (const block of ordered) {
      outputs.push(await blockOut(tx, block, notebook));
    }
    return outputs;
  });
  return jsonResponse(output, 200, context.requestId);
}

async function handlePatchBlock(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const blockId = requireUuidParam(context.params, "blockId");
  const body = await readJsonObject(request);

  const output = await withUser(user.id, async (tx) => {
    const { block, notebook } = await requireBlock(tx, user.id, blockId, true);
    let blockType = block.block_type;
    let recipe = block.recipe;
    let content = { ...asJsonObject(block.content) };
    let tags = Array.isArray(block.tags) ? block.tags : [];
    let sourceSpanId = block.source_span_id;
    let pageId = block.notebook_page_id;
    let orderIndex = block.order_index;

    if ("block_type" in body && typeof body.block_type === "string") {
      if (!BLOCK_TYPES.has(body.block_type)) {
        failValidation([fieldIssue("block_type", "条目类型不受支持")]);
      }
      blockType = body.block_type;
      if (!recipe) {
        recipe = RECIPE_BY_BLOCK[blockType] ?? null;
      }
    }
    if ("recipe" in body && typeof body.recipe === "string") {
      recipe = body.recipe;
    }
    if ("content" in body && isJsonObject(body.content)) {
      content = { ...body.content };
      if (!("title" in content)) {
        content.title = asJsonObject(block.content).title ?? null;
      }
    }
    if ("title" in body) {
      content.title = optionalString(body, "title", 300) ?? "";
    }
    if ("tags" in body) {
      tags = cleanTags(body.tags);
    }
    if ("source_span_id" in body) {
      sourceSpanId = optionalUuid(body.source_span_id, "source_span_id");
    }
    if ("notebook_page_id" in body) {
      const nextPageId = optionalUuid(body.notebook_page_id, "notebook_page_id");
      if (nextPageId && nextPageId !== block.notebook_page_id) {
        const target = await requirePage(tx, user.id, nextPageId, notebook.id);
        pageId = target.page.id;
        orderIndex = await nextBlockOrder(tx, target.page.id);
      }
    } else if ("order_index" in body && typeof body.order_index === "number") {
      if (!Number.isInteger(body.order_index) || body.order_index < 0) {
        failValidation([fieldIssue("order_index", "order_index 必须是非负整数")]);
      }
      orderIndex = body.order_index;
    }

    const rows = await tx<BlockRow[]>`
      update note_blocks
      set block_type = ${blockType}, recipe = ${recipe}, content = ${jsonParam(tx, content)},
          tags = ${tags}, source_span_id = ${sourceSpanId},
          notebook_page_id = ${pageId}, order_index = ${orderIndex}, updated_at = now()
      where id = ${block.id}
      returning *
    `;
    const updated = rows[0];
    if (!updated) {
      throw new Error("updated note block was not returned");
    }
    await bumpNotebook(tx, notebook.id);
    return blockOut(tx, updated, notebook);
  });
  return jsonResponse(output, 200, context.requestId);
}

async function handleDeleteBlock(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const blockId = requireUuidParam(context.params, "blockId");
  await withUser(user.id, async (tx) => {
    const { block, notebook } = await requireBlock(tx, user.id, blockId);
    await tx`delete from note_blocks where id = ${block.id}`;
    await bumpNotebook(tx, notebook.id);
  });
  return emptyResponse(204, context.requestId);
}

async function handleSearch(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const notebookId = requireUuidParam(context.params, "notebookId");
  const url = new URL(request.url);
  const query = (url.searchParams.get("q") ?? "").trim().slice(0, 200);
  const rawLimit = Number(url.searchParams.get("limit") ?? "50");
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, Math.trunc(rawLimit))) : 50;

  const output = await withUser(user.id, async (tx) => {
    const notebook = await requireNotebook(tx, user.id, notebookId);
    if (!query) {
      return { query, items: [], total: 0 };
    }
    const pattern = `%${query}%`;
    const rows = await tx<{
      id: string;
      notebook_page_id: string;
      block_type: string;
      content: unknown;
      tags: string[];
      page_id: string;
      page_title: string;
      score: number;
    }[]>`
      select b.id, b.notebook_page_id, b.block_type, b.content, b.tags,
             p.id as page_id, p.title as page_title,
             similarity(b.content::text, ${query}) as score
      from note_blocks b
      join notebook_pages p on p.id = b.notebook_page_id
      where p.notebook_id = ${notebook.id}
        and (
          b.content::text ilike ${pattern}
          or array_to_string(b.tags, ' ') ilike ${pattern}
          or p.title ilike ${pattern}
          or b.content::text % ${query}
        )
      order by score desc, p.order_index asc, b.order_index asc
      limit ${limit}
    `;
    const lowered = query.toLowerCase();
    const items = rows.map((row) => {
      const content = asJsonObject(row.content);
      const title = String(content.title ?? "");
      const haystack = ["title", "markdown", "text", "question", "answer", "caption", "excerpt"]
        .map((key) => String(content[key] ?? ""))
        .join(" ");
      const index = haystack.toLowerCase().indexOf(lowered);
      let snippet = haystack.slice(0, 180);
      if (index >= 0) {
        const start = Math.max(0, index - 50);
        snippet = haystack.slice(start, start + 180);
        if (start > 0) {
          snippet = `…${snippet}`;
        }
        if (start + 180 < haystack.length) {
          snippet = `${snippet}…`;
        }
      }
      return {
        block_id: row.id,
        page_id: row.page_id,
        page_title: row.page_title,
        block_type: row.block_type,
        title: title || row.page_title,
        snippet,
        tags: Array.isArray(row.tags) ? row.tags : [],
      };
    });
    return { query, items, total: items.length };
  });
  return jsonResponse(output, 200, context.requestId);
}

function markdownSource(block: JsonObject): string {
  const source = block.source;
  if (!isJsonObject(source)) {
    return "";
  }
  const label = String(source.label ?? "").replace(/\[/g, "\\[").replace(/\]/g, "\\]");
  const href = String(source.workspace_href ?? source.href ?? "");
  if (href) {
    return `\n\n> 来源：[${label}](${href})`;
  }
  return `\n\n> 来源：${label}`;
}

function markdownBlock(block: JsonObject): string {
  const content = isJsonObject(block.content) ? block.content : {};
  const title = String(block.title ?? "");
  const blockType = String(block.block_type ?? "note");
  const tags = Array.isArray(block.tags) ? block.tags : [];
  const lines: string[] = [];
  if (blockType === "divider") {
    return "---";
  }
  lines.push(`### ${title}`);
  if (tags.length > 0) {
    lines.push("");
    lines.push(tags.map((tag) => `\`#${tag}\``).join(" "));
  }
  if (blockType === "equation") {
    const latex = content.latex ?? content.text ?? content.markdown ?? "";
    lines.push("");
    lines.push("```latex");
    lines.push(String(latex));
    lines.push("```");
    if (content.variables) {
      lines.push("");
      lines.push(`变量说明：${String(content.variables)}`);
    }
  } else if (blockType === "qa") {
    lines.push("");
    lines.push(`**Q：** ${String(content.question ?? "")}`);
    lines.push("");
    lines.push(`**A：** ${String(content.answer ?? content.markdown ?? "")}`);
  } else if (blockType === "citation") {
    const authors = String(content.authors ?? content.author ?? "");
    const venue = String(content.source ?? content.venue ?? "");
    const urlValue = String(content.url ?? content.link ?? "");
    lines.push("");
    lines.push(`- **${String(content.title ?? title)}** — ${authors} ${venue}`.trim());
    if (content.excerpt) {
      lines.push(`  > ${String(content.excerpt)}`);
    }
    if (urlValue) {
      lines.push(`  - 链接：${urlValue}`);
    }
  } else if (blockType === "chart") {
    const caption = String(content.caption ?? content.label ?? title);
    lines.push("");
    if (block.source_span_id) {
      lines.push(
        `![${caption}](/api/v1/source-spans/${String(block.source_span_id)}/image?dpi=150&crop=true)`,
      );
    } else {
      lines.push(`*${caption}*`);
    }
    if (content.data_note) {
      lines.push("");
      lines.push(`数据说明：${String(content.data_note)}`);
    }
  } else if (blockType === "node") {
    lines.push("");
    lines.push(`节点类型：${String(content.node_type_label ?? content.node_type ?? "—")}`);
    if (content.markdown) {
      lines.push("");
      lines.push(String(content.markdown));
    }
    const relations = Array.isArray(content.relations) ? content.relations : [];
    if (relations.length > 0) {
      lines.push("");
      lines.push("关系：");
      for (const relation of relations) {
        if (isJsonObject(relation)) {
          lines.push(`- ${String(relation.relation_type)} → ${String(relation.title)}`);
        }
      }
    }
  } else if (blockType === "simulation") {
    lines.push("");
    if (content.config) {
      lines.push(`配置：${String(content.config)}`);
    }
    if (content.metrics) {
      lines.push(`关键指标：${String(content.metrics)}`);
    }
    if (content.log_tail) {
      lines.push("```");
      lines.push(String(content.log_tail));
      lines.push("```");
    }
  } else {
    const text = String(content.markdown ?? content.text ?? "");
    if (text) {
      lines.push("");
      lines.push(text);
    }
  }
  if (content.annotation) {
    lines.push("");
    lines.push(`> 批注：${String(content.annotation)}`);
  }
  return `${lines.join("\n")}${markdownSource(block)}`;
}

async function handleExport(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const notebookId = requireUuidParam(context.params, "notebookId");

  const output = await withUser(user.id, async (tx) => {
    const notebook = await requireNotebook(tx, user.id, notebookId);
    const detail = await detailOut(tx, notebook);
    const pages = Array.isArray(detail.pages) ? (detail.pages as JsonObject[]) : [];
    const blocks = Array.isArray(detail.blocks) ? (detail.blocks as JsonObject[]) : [];
    const toc = Array.isArray(detail.toc) ? (detail.toc as JsonObject[]) : [];

    const lines: string[] = [`# ${notebook.title}`, ""];
    lines.push(`> 工作区链接：/w/${notebook.workspace_id}/notes?notebook=${notebook.id}`);
    if (notebook.description) {
      lines.push("");
      lines.push(notebook.description);
    }
    lines.push("");
    lines.push("## 目录");
    for (const item of toc) {
      const label = String(item.label ?? item.key ?? "");
      const ids = Array.isArray(item.block_ids) ? item.block_ids : [];
      lines.push(`- ${label}（${ids.length} 条）`);
    }
    lines.push("");
    const blocksByPage = new Map<string, JsonObject[]>();
    for (const block of blocks) {
      const pageId = String(block.notebook_page_id ?? "");
      const list = blocksByPage.get(pageId) ?? [];
      list.push(block);
      blocksByPage.set(pageId, list);
    }
    for (const page of pages) {
      lines.push(`## ${String(page.title ?? "未命名章节")}`);
      lines.push("");
      for (const block of blocksByPage.get(String(page.id ?? "")) ?? []) {
        lines.push(markdownBlock(block));
        lines.push("");
      }
    }
    const content = `${lines.join("\n").replace(/\s+$/, "")}\n`;
    const safeTitle = notebook.title.replace(/[\\/:*?"<>|]+/g, "-").trim() || "notebook";
    return {
      filename: `${safeTitle}.md`,
      content,
      block_count: blocks.length,
    };
  });
  return jsonResponse(output, 200, context.requestId);
}

export const notesModuleRoutes: ModuleRoute[] = [
  { method: "GET", pattern: "/api/v1/notebooks", handler: handleListAllNotebooks },
  { method: "GET", pattern: "/api/v1/workspaces/:workspaceId/notebooks", handler: handleListWorkspaceNotebooks },
  { method: "POST", pattern: "/api/v1/workspaces/:workspaceId/notebooks", handler: handleCreateNotebook },
  { method: "GET", pattern: "/api/v1/notebooks/:notebookId/pages", handler: handleListPages },
  { method: "POST", pattern: "/api/v1/notebooks/:notebookId/pages", handler: handleCreatePage },
  { method: "GET", pattern: "/api/v1/notebooks/:notebookId/search", handler: handleSearch },
  { method: "POST", pattern: "/api/v1/notebooks/:notebookId/collect", handler: handleCollect },
  { method: "POST", pattern: "/api/v1/notebooks/:notebookId/export", handler: handleExport },
  { method: "GET", pattern: "/api/v1/notebooks/:notebookId", handler: handleGetNotebook },
  { method: "PATCH", pattern: "/api/v1/notebooks/:notebookId", handler: handlePatchNotebook },
  { method: "DELETE", pattern: "/api/v1/notebooks/:notebookId", handler: handleDeleteNotebook },
  { method: "POST", pattern: "/api/v1/notebook-pages/:pageId/blocks/reorder", handler: handleReorderBlocks },
  { method: "POST", pattern: "/api/v1/notebook-pages/:pageId/blocks", handler: handleCreateBlock },
  { method: "PATCH", pattern: "/api/v1/notebook-pages/:pageId", handler: handlePatchPage },
  { method: "DELETE", pattern: "/api/v1/notebook-pages/:pageId", handler: handleDeletePage },
  { method: "PATCH", pattern: "/api/v1/note-blocks/:blockId", handler: handlePatchBlock },
  { method: "DELETE", pattern: "/api/v1/note-blocks/:blockId", handler: handleDeleteBlock },
];

export function matchNotesRoute(
  method: string,
  path: string,
): ((request: Request, context: DispatchContext) => Promise<Response>) | null {
  return matchModuleRoute(notesModuleRoutes, method, path);
}
