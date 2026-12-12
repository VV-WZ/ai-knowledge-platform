import { requireUser } from "@/lib/server/auth";
import { type TxSql } from "@/lib/server/db";
import {
  ApiError,
  emptyResponse,
  jsonResponse,
  validationError,
} from "@/lib/server/errors";
import {
  asJsonObject,
  cleanTags,
  countOf,
  ensureVersion,
  expectedVersion,
  failValidation,
  fieldIssue,
  isJsonObject,
  isUniqueViolation,
  iso,
  jsonParam,
  matchModuleRoute,
  notFound,
  normalizeText,
  parseJson,
  optionalString,
  optionalUuid,
  readJsonObject,
  requireString,
  requireUuidParam,
  requireWorkspace,
  truncate,
  withUser,
  type DispatchContext,
  type JsonObject,
  type ModuleRoute,
  type RouteParams,
} from "@/lib/server/modules/common";

const MAP_NOT_FOUND = "mindmap_not_found";
const NODE_NOT_FOUND = "node_not_found";
const EDGE_NOT_FOUND = "edge_not_found";

const NODE_TYPES = new Set([
  "center",
  "topic",
  "subtopic",
  "free",
  "summary",
  "concept",
  "proposition",
  "equation",
  "process",
  "chart",
  "source",
  "issue",
  "finding",
  "simulation",
]);

const MASTERY = new Set(["unread", "fuzzy", "understood", "teachable"]);

const RELATION_TYPES = new Set([
  "contains",
  "prerequisite",
  "causes",
  "contrasts",
  "applies_to",
  "evidence_for",
  "contradicts",
  "related_to",
  "custom",
]);

type MindmapRow = {
  id: string;
  workspace_id: string;
  source_id: string | null;
  deck_id: string | null;
  title: string;
  layout: string;
  version: number;
  created_at: Date;
  updated_at: Date;
};

type NodeRow = {
  id: string;
  map_id: string;
  workspace_id: string;
  parent_id: string | null;
  node_type: string;
  title: string;
  content: string | null;
  page_id: string | null;
  source_span_id: string | null;
  x: number | null;
  y: number | null;
  style: unknown;
  collapsed: boolean;
  order_index: number;
  mastery: string;
  created_at: Date;
  updated_at: Date;
};

type EdgeRow = {
  id: string;
  map_id: string;
  workspace_id: string;
  from_node_id: string;
  to_node_id: string;
  relation_type: string;
  label: string | null;
  style: unknown;
  created_at: Date;
};

type NodeJoinedRow = NodeRow & {
  page_ref_id: string | null;
  page_ref_title: string | null;
  page_ref_order: number | null;
  page_ref_deck: string | null;
  span_ref_id: string | null;
  span_ref_source: string | null;
  span_ref_kind: string | null;
  span_ref_quote: string | null;
  span_ref_locator: unknown;
};

type RevisionRow = {
  id: string;
  map_id: string;
  revision_no: number;
  created_by: string | null;
  created_at: Date;
  node_count: number;
  edge_count: number;
};

type SnapshotNode = {
  id: string;
  parent_id: string | null;
  node_type: string;
  title: string;
  content: string | null;
  page_id: string | null;
  source_span_id: string | null;
  x: number | null;
  y: number | null;
  style: unknown;
  collapsed: boolean;
  order_index: number;
  mastery: string;
  created_at: string;
  updated_at: string;
};

type SnapshotEdge = {
  id: string;
  from_node_id: string;
  to_node_id: string;
  relation_type: string;
  label: string | null;
  style: unknown;
  created_at: string;
};

type Snapshot = {
  map?: { title?: string; layout?: string };
  nodes?: SnapshotNode[];
  edges?: SnapshotEdge[];
};

function mapOut(row: MindmapRow, nodeCount: number, edgeCount: number): JsonObject {
  return {
    id: row.id,
    workspace_id: row.workspace_id,
    source_id: row.source_id,
    deck_id: row.deck_id,
    title: row.title,
    layout: row.layout,
    version: row.version,
    node_count: nodeCount,
    edge_count: edgeCount,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

function styleObject(value: unknown): JsonObject {
  return asJsonObject(value);
}

function styleTags(value: unknown): string[] {
  const style = styleObject(value);
  return Array.isArray(style.tags)
    ? style.tags.filter((item): item is string => typeof item === "string")
    : [];
}

function mergeStyle(base: unknown, body: JsonObject): JsonObject {
  const style = styleObject(base);
  if (isJsonObject(body.style)) {
    for (const [key, value] of Object.entries(body.style)) {
      if (value === null) {
        delete style[key];
      } else {
        style[key] = value;
      }
    }
  }
  if ("color" in body) {
    const color = optionalString(body, "color", 40);
    if (color) {
      style.color = color;
    } else {
      delete style.color;
    }
  }
  if ("tags" in body) {
    const tags = cleanTags(body.tags);
    if (tags.length > 0) {
      style.tags = tags;
    } else {
      delete style.tags;
    }
  }
  if ("link" in body) {
    const link = optionalString(body, "link", 2000);
    if (link) {
      style.link = link;
    } else {
      delete style.link;
    }
  }
  return style;
}

function numberOrNull(value: unknown, field: string): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw validationError("请求字段校验失败", [fieldIssue(field, `${field} 必须是数字`)]);
  }
  return value;
}

function requireNodeType(value: unknown, fallback: string): string {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value !== "string" || !NODE_TYPES.has(value)) {
    throw validationError("请求字段校验失败", [fieldIssue("node_type", "节点类型不受支持")]);
  }
  return value;
}

function requireMastery(value: unknown, fallback: string): string {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value !== "string" || !MASTERY.has(value)) {
    throw validationError("请求字段校验失败", [fieldIssue("mastery", "掌握程度不受支持")]);
  }
  return value;
}

async function loadMap(
  tx: TxSql,
  mapId: string,
  opts: { lock?: boolean } = {},
): Promise<MindmapRow> {
  const rows = opts.lock
    ? await tx<MindmapRow[]>`
        select id, workspace_id, source_id, deck_id, title, layout, version,
               created_at, updated_at
        from mindmaps
        where id = ${mapId} and deleted_at is null
        limit 1
        for update
      `
    : await tx<MindmapRow[]>`
        select id, workspace_id, source_id, deck_id, title, layout, version,
               created_at, updated_at
        from mindmaps
        where id = ${mapId} and deleted_at is null
        limit 1
      `;
  const row = rows[0];
  if (!row) {
    throw notFound("导图不存在或无权访问", MAP_NOT_FOUND);
  }
  return row;
}

async function loadNode(tx: TxSql, nodeId: string, lock = true): Promise<NodeRow> {
  const rows = lock
    ? await tx<NodeRow[]>`
        select * from mindmap_nodes where id = ${nodeId} limit 1 for update
      `
    : await tx<NodeRow[]>`
        select * from mindmap_nodes where id = ${nodeId} limit 1
      `;
  const row = rows[0];
  if (!row) {
    throw notFound("节点不存在或无权访问", NODE_NOT_FOUND);
  }
  return row;
}

async function loadEdge(tx: TxSql, edgeId: string, lock = true): Promise<EdgeRow> {
  const rows = lock
    ? await tx<EdgeRow[]>`
        select * from mindmap_edges where id = ${edgeId} limit 1 for update
      `
    : await tx<EdgeRow[]>`
        select * from mindmap_edges where id = ${edgeId} limit 1
      `;
  const row = rows[0];
  if (!row) {
    throw notFound("关系线不存在或无权访问", EDGE_NOT_FOUND);
  }
  return row;
}

async function validatePageRef(tx: TxSql, workspaceId: string, pageId: string | null): Promise<void> {
  if (!pageId) {
    return;
  }
  const rows = await tx<{ id: string }[]>`
    select id from pages
    where id = ${pageId} and workspace_id = ${workspaceId}
    limit 1
  `;
  if (!rows[0]) {
    throw new ApiError(422, "invalid_page_reference", "关联的解读页不存在或不属于当前工作区");
  }
}

async function validateSpanRef(
  tx: TxSql,
  workspaceId: string,
  spanId: string | null,
): Promise<void> {
  if (!spanId) {
    return;
  }
  const rows = await tx<{ id: string }[]>`
    select id from source_spans
    where id = ${spanId} and workspace_id = ${workspaceId}
    limit 1
  `;
  if (!rows[0]) {
    throw new ApiError(422, "invalid_span_reference", "关联的证据锚点不存在或不属于当前工作区");
  }
}

async function nextOrder(
  tx: TxSql,
  mapId: string,
  parentId: string | null,
): Promise<number> {
  const rows =
    parentId === null
      ? await tx<{ max: number | null }[]>`
          select max(order_index) as max from mindmap_nodes
          where map_id = ${mapId} and parent_id is null
        `
      : await tx<{ max: number | null }[]>`
          select max(order_index) as max from mindmap_nodes
          where map_id = ${mapId} and parent_id = ${parentId}
        `;
  return countOf(rows[0]?.max) + 1;
}

async function normalizeSiblings(
  tx: TxSql,
  mapId: string,
  parentId: string | null,
): Promise<void> {
  const rows =
    parentId === null
      ? await tx<{ id: string; order_index: number }[]>`
          select id, order_index from mindmap_nodes
          where map_id = ${mapId} and parent_id is null
          order by order_index asc, created_at asc
        `
      : await tx<{ id: string; order_index: number }[]>`
          select id, order_index from mindmap_nodes
          where map_id = ${mapId} and parent_id = ${parentId}
          order by order_index asc, created_at asc
        `;
  for (let index = 0; index < rows.length; index += 1) {
    if (rows[index].order_index !== index) {
      await tx`
        update mindmap_nodes set order_index = ${index}, updated_at = now()
        where id = ${rows[index].id}
      `;
    }
  }
}

async function applyOrder(
  tx: TxSql,
  mapId: string,
  parentId: string | null,
  nodeId: string,
  targetIndex: number,
): Promise<void> {
  const rows =
    parentId === null
      ? await tx<{ id: string }[]>`
          select id from mindmap_nodes
          where map_id = ${mapId} and parent_id is null and id <> ${nodeId}
          order by order_index asc, created_at asc
        `
      : await tx<{ id: string }[]>`
          select id from mindmap_nodes
          where map_id = ${mapId} and parent_id = ${parentId} and id <> ${nodeId}
          order by order_index asc, created_at asc
        `;
  const ids = rows.map((row) => row.id);
  const index = Math.max(0, Math.min(targetIndex, ids.length));
  ids.splice(index, 0, nodeId);
  for (let position = 0; position < ids.length; position += 1) {
    await tx`
      update mindmap_nodes set order_index = ${position}, updated_at = now()
      where id = ${ids[position]}
    `;
  }
}

async function recordRevision(
  tx: TxSql,
  map: MindmapRow,
  userId: string,
): Promise<void> {
  const nodes = await tx<NodeRow[]>`
    select * from mindmap_nodes where map_id = ${map.id}
    order by order_index asc, created_at asc
  `;
  const edges = await tx<EdgeRow[]>`
    select * from mindmap_edges where map_id = ${map.id} order by created_at asc
  `;
  const snapshot: Snapshot = {
    map: { title: map.title, layout: map.layout },
    nodes: nodes.map((node) => ({
      id: node.id,
      parent_id: node.parent_id,
      node_type: node.node_type,
      title: node.title,
      content: node.content,
      page_id: node.page_id,
      source_span_id: node.source_span_id,
      x: node.x,
      y: node.y,
      style: styleObject(node.style),
      collapsed: node.collapsed,
      order_index: node.order_index,
      mastery: node.mastery,
      created_at: iso(node.created_at) ?? new Date().toISOString(),
      updated_at: iso(node.updated_at) ?? new Date().toISOString(),
    })),
    edges: edges.map((edge) => ({
      id: edge.id,
      from_node_id: edge.from_node_id,
      to_node_id: edge.to_node_id,
      relation_type: edge.relation_type,
      label: edge.label,
      style: styleObject(edge.style),
      created_at: iso(edge.created_at) ?? new Date().toISOString(),
    })),
  };
  // One statement: derive the next revision number and write the snapshot, so
  // every mutation saves a round trip against the pooled database.
  await tx`
    insert into mindmap_revisions
      (map_id, workspace_id, revision_no, snapshot, created_by)
    select ${map.id}, ${map.workspace_id},
           coalesce(max(revision_no), 0) + 1, ${jsonParam(tx, snapshot)}, ${userId}
    from mindmap_revisions
    where map_id = ${map.id}
  `;
}async function bumpMap(tx: TxSql, map: MindmapRow, userId: string): Promise<MindmapRow> {
  const rows = await tx<MindmapRow[]>`
    update mindmaps
    set version = version + 1, updated_at = now()
    where id = ${map.id}
    returning id, workspace_id, source_id, deck_id, title, layout, version,
               created_at, updated_at
  `;
  const updated = rows[0] ?? map;
  await recordRevision(tx, updated, userId);
  return updated;
}

async function buildGraph(tx: TxSql, map: MindmapRow): Promise<JsonObject> {
  const nodes = await tx<NodeJoinedRow[]>`
    select
      n.*,
      p.id as page_ref_id,
      p.title as page_ref_title,
      p.order_index as page_ref_order,
      p.deck_id as page_ref_deck,
      s.id as span_ref_id,
      s.source_id as span_ref_source,
      s.kind as span_ref_kind,
      s.quote as span_ref_quote,
      s.locator as span_ref_locator
    from mindmap_nodes n
    left join pages p on p.id = n.page_id
    left join source_spans s on s.id = n.source_span_id
    where n.map_id = ${map.id}
    order by n.order_index asc, n.created_at asc
  `;
  const edges = await tx<EdgeRow[]>`
    select * from mindmap_edges where map_id = ${map.id} order by created_at asc
  `;
  const latest = await tx<{ latest: number }[]>`
    select coalesce(max(revision_no), 0) as latest
    from mindmap_revisions where map_id = ${map.id}
  `;

  const nodeOut = nodes.map((node) => ({
    id: node.id,
    map_id: node.map_id,
    workspace_id: node.workspace_id,
    parent_id: node.parent_id,
    node_type: node.node_type,
    title: node.title,
    content: node.content,
    page_id: node.page_id,
    source_span_id: node.source_span_id,
    x: node.x,
    y: node.y,
    style: styleObject(node.style),
    collapsed: node.collapsed,
    order_index: node.order_index,
    mastery: node.mastery,
    tags: styleTags(node.style),
    link: typeof styleObject(node.style).link === "string" ? styleObject(node.style).link : null,
    color: typeof styleObject(node.style).color === "string" ? styleObject(node.style).color : null,
    page: node.page_ref_id
      ? {
          id: node.page_ref_id,
          title: node.page_ref_title,
          order_index: node.page_ref_order,
          deck_id: node.page_ref_deck,
        }
      : null,
    source_span: node.span_ref_id
      ? {
          id: node.span_ref_id,
          source_id: node.span_ref_source,
          kind: node.span_ref_kind,
          quote: node.span_ref_quote,
          locator: asJsonObject(node.span_ref_locator),
        }
      : null,
    created_at: iso(node.created_at),
    updated_at: iso(node.updated_at),
  }));

  return {
    map: mapOut(map, nodes.length, edges.length),
    nodes: nodeOut,
    edges: edges.map((edge) => ({
      id: edge.id,
      map_id: edge.map_id,
      workspace_id: edge.workspace_id,
      from_node_id: edge.from_node_id,
      to_node_id: edge.to_node_id,
      relation_type: edge.relation_type,
      label: edge.label,
      style: styleObject(edge.style),
      created_at: iso(edge.created_at),
    })),
    version: map.version,
    latest_revision_no: countOf(latest[0]?.latest),
    can_generate: true,
    capabilities: {
      generate: "rule",
      export: "not_implemented",
      proposals: "not_implemented",
    },
  };
}

async function insertNode(
  tx: TxSql,
  map: MindmapRow,
  values: {
    parentId: string | null;
    nodeType: string;
    title: string;
    content: string | null;
    pageId: string | null;
    sourceSpanId: string | null;
    x: number | null;
    y: number | null;
    style: JsonObject;
    collapsed: boolean;
    mastery: string;
    orderIndex: number;
  },
): Promise<NodeRow> {
  const rows = await tx<NodeRow[]>`
    insert into mindmap_nodes
      (map_id, workspace_id, parent_id, node_type, title, content, page_id,
       source_span_id, x, y, style, collapsed, order_index, mastery)
    values
      (${map.id}, ${map.workspace_id}, ${values.parentId}, ${values.nodeType},
       ${values.title}, ${values.content}, ${values.pageId}, ${values.sourceSpanId},
       ${values.x}, ${values.y}, ${jsonParam(tx, values.style)}, ${values.collapsed},
       ${values.orderIndex}, ${values.mastery})
    returning *
  `;
  const row = rows[0];
  if (!row) {
    throw new Error("inserted mindmap node was not returned");
  }
  return row;
}

async function handleListMaps(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const workspaceId = requireUuidParam(context.params, "workspaceId");
  const rows = await withUser(user.id, async (tx) => {
    const membership = requireWorkspace(tx, user.id, workspaceId);
    const listing = tx<MindmapRow[]>`
      select
        m.*,
        (select count(*) from mindmap_nodes n where n.map_id = m.id) as node_count,
        (select count(*) from mindmap_edges e where e.map_id = m.id) as edge_count
      from mindmaps m
      where m.workspace_id = ${workspaceId} and m.deleted_at is null
      order by m.updated_at desc, m.created_at desc
    `;
    const [, maps] = await Promise.all([membership, listing]);
    return maps;
  });
  return jsonResponse(
    rows.map((row) => {
      const record = row as MindmapRow & { node_count: number; edge_count: number };
      return mapOut(record, countOf(record.node_count), countOf(record.edge_count));
    }),
    200,
    context.requestId,
  );
}

async function handleCreateMap(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const workspaceId = requireUuidParam(context.params, "workspaceId");
  const body = await readJsonObject(request);

  const title = requireString(body, "title", 1, 200);
  let layout = "structured";
  if (body.layout !== undefined && body.layout !== null) {
    if (body.layout !== "structured" && body.layout !== "free") {
      failValidation([fieldIssue("layout", "layout 只能是 structured 或 free")]);
    }
    layout = body.layout as string;
  }
  const sourceId = optionalUuid(body.source_id, "source_id");
  const deckId = optionalUuid(body.deck_id, "deck_id");
  const rootTitle = optionalString(body, "root_title", 200);

  const graph = await withUser(user.id, async (tx) => {
    await requireWorkspace(tx, user.id, workspaceId);
    if (sourceId) {
      const rows = await tx<{ id: string }[]>`
        select id from sources
        where id = ${sourceId} and workspace_id = ${workspaceId} and deleted_at is null
        limit 1
      `;
      if (!rows[0]) {
        throw new ApiError(422, "invalid_source_reference", "来源资料不存在或不属于当前工作区");
      }
    }
    if (deckId) {
      const rows = await tx<{ id: string }[]>`
        select id from decks
        where id = ${deckId} and workspace_id = ${workspaceId} and deleted_at is null
        limit 1
      `;
      if (!rows[0]) {
        throw new ApiError(422, "invalid_deck_reference", "解读集不存在或不属于当前工作区");
      }
    }
    const maps = await tx<MindmapRow[]>`
      insert into mindmaps (workspace_id, source_id, deck_id, title, layout, version)
      values (${workspaceId}, ${sourceId}, ${deckId}, ${title}, ${layout}, 1)
      returning id, workspace_id, source_id, deck_id, title, layout, version,
               created_at, updated_at
    `;
    const map = maps[0];
    if (!map) {
      throw new Error("created mindmap was not returned");
    }
    await insertNode(tx, map, {
      parentId: null,
      nodeType: "center",
      title: rootTitle ?? title,
      content: null,
      pageId: null,
      sourceSpanId: null,
      x: null,
      y: null,
      style: {},
      collapsed: false,
      mastery: "unread",
      orderIndex: 0,
    });
    await recordRevision(tx, map, user.id);
    return buildGraph(tx, map);
  });
  return jsonResponse(graph.map, 201, context.requestId);
}

async function handleGetMap(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const mapId = requireUuidParam(context.params, "mapId");
  const graph = await withUser(user.id, async (tx) => {
    const map = await loadMap(tx, mapId);
    return buildGraph(tx, map);
  });
  return jsonResponse(graph.map, 200, context.requestId);
}

async function handleGetGraph(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const mapId = requireUuidParam(context.params, "mapId");
  const graph = await withUser(user.id, async (tx) => {
    const map = await loadMap(tx, mapId);
    return buildGraph(tx, map);
  });
  return jsonResponse(graph, 200, context.requestId);
}

async function handlePatchMap(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const mapId = requireUuidParam(context.params, "mapId");
  const body = await readJsonObject(request);
  const version = expectedVersion(request, body.version);

  const graph = await withUser(user.id, async (tx) => {
    const map = await loadMap(tx, mapId, { lock: true });
    ensureVersion(map.version, version, "导图已在其他操作中更新，请刷新后重试");
    let title = map.title;
    let layout = map.layout;
    if ("title" in body) {
      title = requireString(body, "title", 1, 200);
    }
    if ("layout" in body && body.layout !== null) {
      if (body.layout !== "structured" && body.layout !== "free") {
        failValidation([fieldIssue("layout", "layout 只能是 structured 或 free")]);
      }
      layout = body.layout;
    }
    if (title === map.title && layout === map.layout) {
      return buildGraph(tx, map);
    }
    const rows = await tx<MindmapRow[]>`
      update mindmaps set title = ${title}, layout = ${layout}
      where id = ${map.id}
      returning id, workspace_id, source_id, deck_id, title, layout, version,
               created_at, updated_at
    `;
    const updated = rows[0] ?? map;
    const bumped = await bumpMap(tx, updated, user.id);
    return buildGraph(tx, bumped);
  });
  return jsonResponse(graph, 200, context.requestId);
}

async function handleDeleteMap(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const mapId = requireUuidParam(context.params, "mapId");
  await withUser(user.id, async (tx) => {
    const map = await loadMap(tx, mapId, { lock: true });
    await tx`update mindmaps set deleted_at = now(), updated_at = now() where id = ${map.id}`;
  });
  return emptyResponse(204, context.requestId);
}

type GeneratedItem = {
  level: number;
  title: string;
  content: string;
  nodeType: string;
  sourceSpanId: string | null;
  pageId: string | null;
  heading: boolean;
};

function locatorNumber(locator: unknown, key: string): number {
  const value = asJsonObject(locator)[key];
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function firstSentence(value: string, limit: number): string {
  const cleaned = normalizeText(value);
  if (!cleaned) {
    return "未命名节点";
  }
  const match = cleaned.match(/^(.{1,120}?)[。！？.!?](\s|$)/);
  return truncate(match ? match[1] : cleaned, limit);
}

function headingLevelFromLocator(locator: unknown): number | null {
  const value = asJsonObject(locator);
  if (value.role !== "heading" && value.level === undefined) {
    return null;
  }
  const level = Number(value.level ?? 1);
  return Number.isFinite(level) && level >= 1 ? Math.min(level, 6) : 1;
}

function itemsFromPlainText(rootTitle: string, text: string): GeneratedItem[] {
  const items: GeneratedItem[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let paragraph: string[] = [];
  let seenContent = false;

  const flushParagraph = () => {
    const value = normalizeText(paragraph.join(" "));
    paragraph = [];
    if (!value) {
      return;
    }
    items.push({
      level: 1,
      title: firstSentence(value, 80),
      content: truncate(value, 4000),
      nodeType: "concept",
      sourceSpanId: null,
      pageId: null,
      heading: false,
    });
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushParagraph();
      continue;
    }
    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      seenContent = true;
      items.push({
        level: heading[1].length,
        title: truncate(normalizeText(heading[2]), 100),
        content: normalizeText(heading[2]),
        nodeType: "topic",
        sourceSpanId: null,
        pageId: null,
        heading: true,
      });
      continue;
    }
    paragraph.push(trimmed);
  }
  flushParagraph();
  if (items.length === 0 && seenContent) {
    items.push({
      level: 1,
      title: rootTitle,
      content: "",
      nodeType: "concept",
      sourceSpanId: null,
      pageId: null,
      heading: false,
    });
  }
  return items;
}

function itemsFromSpans(
  spans: Array<{ id: string; kind: string; quote: string | null; locator: unknown }>,
  pageBySpan: Map<string, string> = new Map(),
): GeneratedItem[] {
  const ordered = [...spans].sort((left, right) => {
    const leftPage = locatorNumber(left.locator, "page");
    const rightPage = locatorNumber(right.locator, "page");
    if (leftPage !== rightPage) {
      return leftPage - rightPage;
    }
    const leftParagraph = locatorNumber(left.locator, "paragraph");
    const rightParagraph = locatorNumber(right.locator, "paragraph");
    if (leftParagraph !== rightParagraph) {
      return leftParagraph - rightParagraph;
    }
    return locatorNumber(left.locator, "index") - locatorNumber(right.locator, "index");
  });

  const items: GeneratedItem[] = [];
  for (const span of ordered) {
    const text = normalizeText(span.quote);
    if (!text) {
      continue;
    }
    const level = headingLevelFromLocator(span.locator);
    if (level !== null) {
      items.push({
        level,
        title: truncate(text, 100),
        content: text,
        nodeType: level <= 1 ? "topic" : "subtopic",
        sourceSpanId: span.id,
        pageId: pageBySpan.get(span.id) ?? null,
        heading: true,
      });
      continue;
    }
    const nodeType =
      span.kind === "equation" ? "equation" : span.kind === "figure" || span.kind === "table" ? "chart" : "concept";
    items.push({
      level: 1,
      title: firstSentence(text, 80),
      content: truncate(text, 4000),
      nodeType,
      sourceSpanId: span.id,
      pageId: pageBySpan.get(span.id) ?? null,
      heading: false,
    });
  }
  return items;
}

async function itemsFromDeck(
  tx: TxSql,
  workspaceId: string,
  deckId: string,
): Promise<GeneratedItem[]> {
  const pages = await tx<{
    id: string;
    title: string;
    summary: string | null;
    order_index: number;
  }[]>`
    select id, title, summary, order_index from pages
    where deck_id = ${deckId} and workspace_id = ${workspaceId}
    order by order_index asc, created_at asc
    limit 40
  `;
  if (pages.length === 0) {
    return [];
  }
  const blocks = await tx<{
    page_id: string;
    type: string;
    content: unknown;
    source_span_id: string | null;
    order_index: number;
  }[]>`
    select page_id, type, content, source_span_id, order_index from page_blocks
    where page_id = any(${pages.map((page) => page.id)}::uuid[])
    order by order_index asc, created_at asc
    limit 400
  `;
  type BlockLink = {
    page_id: string;
    type: string;
    content: unknown;
    source_span_id: string | null;
    order_index: number;
  };
  const blocksByPage = new Map<string, BlockLink[]>();
  for (const block of blocks) {
    const list = blocksByPage.get(block.page_id) ?? [];
    list.push(block);
    blocksByPage.set(block.page_id, list);
  }

  const items: GeneratedItem[] = [];
  for (const page of pages) {
    const pageBlocks = blocksByPage.get(page.id) ?? [];
    const firstSpan = pageBlocks.find((block) => block.source_span_id)?.source_span_id ?? null;
    items.push({
      level: 1,
      title: page.title,
      content: page.summary ?? page.title,
      nodeType: "topic",
      sourceSpanId: firstSpan,
      pageId: page.id,
      heading: true,
    });
    for (const block of pageBlocks) {
      const raw = asJsonObject(block.content);
      const text = normalizeText(
        String(raw.markdown || raw.text || raw.caption || raw.label || ""),
      );
      if (!text) {
        continue;
      }
      const nodeType =
        block.type === "equation"
          ? "equation"
          : ["image", "chart", "table", "diagram"].includes(block.type)
            ? "chart"
            : "concept";
      items.push({
        level: 2,
        title: firstSentence(text, 80),
        content: truncate(text, 4000),
        nodeType,
        sourceSpanId: block.source_span_id,
        pageId: page.id,
        heading: false,
      });
    }
  }
  return items;
}

async function handleGenerateMap(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const mapId = requireUuidParam(context.params, "mapId");
  const url = new URL(request.url);
  let body: JsonObject = {};
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const text = await request.text();
    if (text.trim()) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        failValidation([fieldIssue("body", "请求体必须是合法 JSON")]);
      }
      if (!isJsonObject(parsed)) {
        failValidation([fieldIssue("body", "请求体必须是 JSON 对象")]);
      }
      body = parsed;
    }
  }
  const requestedSource = optionalUuid(body.source_id, "source_id") ?? optionalUuid(url.searchParams.get("source_id"), "source_id");
  const deckId = optionalUuid(body.deck_id, "deck_id") ?? optionalUuid(url.searchParams.get("deck_id"), "deck_id");

  const result = await withUser(user.id, async (tx) => {
    const map = await loadMap(tx, mapId, { lock: true });
    const requestedDeck = deckId ?? map.deck_id;
    const sourceId = requestedSource ?? map.source_id;
    if (!sourceId && !requestedDeck) {
      throw new ApiError(422, "source_required", "请先指定要生成导图的来源资料或解读");
    }
    // One round trip covers the non-empty guard, the existing centre node and
    // both reference checks: against the pooled database each extra round trip
    // costs seconds.
    const statsRows = await tx<{
      total: number;
      root: { id: string; page_id: string | null } | null;
      deck_ok: boolean;
      source_ok: boolean;
    }[]>`
      select
        (select count(*) from mindmap_nodes where map_id = ${map.id}) as total,
        (select row_to_json(n)
         from (select id, page_id from mindmap_nodes
               where map_id = ${map.id} and parent_id is null
               order by order_index asc, created_at asc
               limit 1) n) as root,
        (${requestedDeck}::uuid is not null and exists (
           select 1 from decks d
           where d.id = ${requestedDeck}::uuid
             and d.workspace_id = ${map.workspace_id}
             and d.deleted_at is null)) as deck_ok,
        (${sourceId}::uuid is not null and exists (
           select 1 from sources s
           where s.id = ${sourceId}::uuid
             and s.workspace_id = ${map.workspace_id}
             and s.deleted_at is null)) as source_ok
    `;
    const stats = statsRows[0];
    if (countOf(stats?.total) > 1) {
      throw new ApiError(409, "mindmap_not_empty", "导图已有内容，请先清空节点或新建导图再生成");
    }
    if (requestedDeck && !stats?.deck_ok) {
      throw new ApiError(422, "invalid_deck_reference", "解读不存在或不属于当前工作区");
    }
    if (sourceId && !stats?.source_ok) {
      throw new ApiError(422, "invalid_source_reference", "来源资料不存在或不属于当前工作区");
    }
    const existingRoot = stats?.root ?? null;

    let items: GeneratedItem[] = [];
    let strategy: "deck" | "heading" | "paragraph" | "empty" = "paragraph";
    const warnings: string[] = [];

    if (requestedDeck && stats?.deck_ok) {
      items = await itemsFromDeck(tx, map.workspace_id, requestedDeck);
      strategy = items.length > 0 ? "deck" : "empty";
      if (items.length === 0) {
        warnings.push("该解读还没有页面内容，已仅保留中心主题");
      }
    } else if (sourceId) {
      // Each span also resolves the deck page that cites it, so a generated
      // node can open “定位原文” instead of carrying a null page_id.
      const spans = await tx<{
        id: string;
        kind: string;
        quote: string | null;
        locator: unknown;
        page_id: string | null;
      }[]>`
        select s.id, s.kind, s.quote, s.locator,
               (select pb.page_id
                from page_blocks pb
                join pages p on p.id = pb.page_id
                join decks d on d.id = p.deck_id
                where pb.source_span_id = s.id
                  and d.source_id = ${sourceId}
                  and d.workspace_id = ${map.workspace_id}
                limit 1) as page_id
        from source_spans s
        where s.source_id = ${sourceId}
        order by s.created_at asc
      `;
      const pageBySpan = new Map<string, string>();
      for (const span of spans) {
        if (span.page_id) pageBySpan.set(span.id, span.page_id);
      }
      items = itemsFromSpans(spans, pageBySpan);
      if (items.length === 0) {
        const sources = await tx<{ meta: unknown }[]>`
          select meta from sources
          where id = ${sourceId} and workspace_id = ${map.workspace_id} and deleted_at is null
          limit 1
        `;
        const meta = asJsonObject(sources[0]?.meta);
        const raw =
          (typeof meta.text === "string" && meta.text) ||
          (typeof meta.markdown === "string" && meta.markdown) ||
          (typeof meta.content === "string" && meta.content) ||
          "";
        items = itemsFromPlainText(map.title, raw);
        strategy = "heading";
        if (items.length === 0) {
          strategy = "empty";
          warnings.push("来源资料暂无可解析的文本，已仅保留中心主题");
        }
      } else if (items.some((item) => item.heading)) {
        strategy = "heading";
      }
    }

    // One bulk insert instead of one round trip per node: against the pooled
    // database a per-node loop took longer than the gateway timeout.
    const orderByParent = new Map<string, number>();
    const nextFor = (parentId: string): number => {
      const next = orderByParent.get(parentId) ?? 0;
      orderByParent.set(parentId, next + 1);
      return next;
    };

    type PendingNode = {
      id: string;
      parentId: string | null;
      nodeType: string;
      title: string;
      content: string | null;
      pageId: string | null;
      sourceSpanId: string | null;
      orderIndex: number;
    };
    const newNodes: PendingNode[] = [];
    const firstPage = items.find((item) => item.pageId)?.pageId ?? null;
    if (!existingRoot) {
      newNodes.push({
        id: crypto.randomUUID(),
        parentId: null,
        nodeType: "center",
        title: map.title,
        content: null,
        // Anchor the centre on the first page so “定位原文” also works on it.
        pageId: firstPage,
        sourceSpanId: null,
        orderIndex: 0,
      });
    }
    const rootId = existingRoot?.id ?? newNodes[0].id;
    const stack: Array<{ level: number; id: string }> = [{ level: 0, id: rootId }];
    for (const item of items.slice(0, 60)) {
      if (item.heading) {
        while (stack.length > 1 && stack[stack.length - 1].level >= item.level) {
          stack.pop();
        }
      }
      const parentId = stack[stack.length - 1].id;
      const node = {
        id: crypto.randomUUID(),
        parentId,
        nodeType: item.nodeType,
        title: item.title,
        content: item.content || null,
        pageId: item.pageId,
        sourceSpanId: item.sourceSpanId,
        orderIndex: nextFor(parentId),
      };
      newNodes.push(node);
      if (item.heading) {
        stack.push({ level: item.level, id: node.id });
      }
    }
    // The map reference, the optional centre-node anchor and the node batch all
    // travel in one statement: every extra round trip against the pooled
    // database costs seconds and used to push generation past the gateway
    // timeout.
    await tx`
      with upd as (
        update mindmaps
        set source_id = coalesce(source_id, ${sourceId}),
            deck_id = coalesce(deck_id, ${requestedDeck}),
            updated_at = now()
        where id = ${map.id}
      ), anchor as (
        update mindmap_nodes
        set page_id = ${firstPage}::uuid, updated_at = now()
        where id = ${existingRoot?.id ?? null}::uuid
          and page_id is null
          and ${firstPage}::uuid is not null
      )
      insert into mindmap_nodes
        (id, map_id, workspace_id, parent_id, node_type, title, content, page_id,
         source_span_id, x, y, style, collapsed, order_index, mastery)
      select
        t.id::uuid, ${map.id}::uuid, ${map.workspace_id}::uuid, t.parent_id::uuid,
        t.node_type, t.title, nullif(t.content, ''), nullif(t.page_id, '')::uuid,
        nullif(t.source_span_id, '')::uuid, null::double precision,
        null::double precision, '{}'::jsonb, false, t.order_index::integer, 'unread'
      from unnest(
        ${newNodes.map((node) => node.id)}::text[],
        ${newNodes.map((node) => node.parentId ?? "")}::text[],
        ${newNodes.map((node) => node.nodeType)}::text[],
        ${newNodes.map((node) => node.title)}::text[],
        ${newNodes.map((node) => node.content ?? "")}::text[],
        ${newNodes.map((node) => node.pageId ?? "")}::text[],
        ${newNodes.map((node) => node.sourceSpanId ?? "")}::text[],
        ${newNodes.map((node) => String(node.orderIndex))}::text[]
      ) as t(id, parent_id, node_type, title, content, page_id, source_span_id, order_index)
    `;
    const generated = existingRoot ? newNodes.length : Math.max(newNodes.length - 1, 0);

    await bumpMap(tx, map, user.id);
    return {
      generation: {
        method: "rule" as const,
        source_id: sourceId,
        deck_id: requestedDeck ?? null,
        strategy,
        generated_nodes: generated,
        warnings,
      },
    };
  });

  return jsonResponse(
    { map_id: mapId, method: "rule", graph: null, generation: result.generation },
    200,
    context.requestId,
  );
}

async function handleCreateNode(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const mapId = requireUuidParam(context.params, "mapId");
  const body = await readJsonObject(request);
  const version = expectedVersion(request, body.version);

  const graph = await withUser(user.id, async (tx) => {
    const map = await loadMap(tx, mapId, { lock: true });
    ensureVersion(map.version, version, "导图已在其他操作中更新，请刷新后重试");
    const parentId = optionalUuid(body.parent_id, "parent_id");
    if (parentId) {
      const parents = await tx<{ id: string }[]>`
        select id from mindmap_nodes where id = ${parentId} and map_id = ${map.id} limit 1
      `;
      if (!parents[0]) {
        throw new ApiError(422, "invalid_parent", "父节点不存在于当前导图");
      }
    }
    const title = requireString(body, "title", 1, 300);
    const pageId = optionalUuid(body.page_id, "page_id");
    const sourceSpanId = optionalUuid(body.source_span_id, "source_span_id");
    await validatePageRef(tx, map.workspace_id, pageId);
    await validateSpanRef(tx, map.workspace_id, sourceSpanId);
    const requestedOrder =
      typeof body.order_index === "number" && Number.isInteger(body.order_index) && body.order_index >= 0
        ? body.order_index
        : null;
    if (requestedOrder !== null) {
      if (parentId === null) {
        await tx`
          update mindmap_nodes set order_index = order_index + 1
          where map_id = ${map.id} and parent_id is null and order_index >= ${requestedOrder}
        `;
      } else {
        await tx`
          update mindmap_nodes set order_index = order_index + 1
          where map_id = ${map.id} and parent_id = ${parentId} and order_index >= ${requestedOrder}
        `;
      }
    }
    await insertNode(tx, map, {
      parentId,
      nodeType: requireNodeType(body.node_type, "topic"),
      title,
      content: optionalString(body, "content", 20000),
      pageId,
      sourceSpanId,
      x: numberOrNull(body.x, "x"),
      y: numberOrNull(body.y, "y"),
      style: mergeStyle({}, body),
      collapsed: body.collapsed === true,
      mastery: requireMastery(body.mastery, "unread"),
      orderIndex: requestedOrder ?? (await nextOrder(tx, map.id, parentId)),
    });
    const bumped = await bumpMap(tx, map, user.id);
    return buildGraph(tx, bumped);
  });
  return jsonResponse(graph, 200, context.requestId);
}

async function handlePatchNode(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const nodeId = requireUuidParam(context.params, "nodeId");
  const body = await readJsonObject(request);
  const version = expectedVersion(request, body.version);

  const graph = await withUser(user.id, async (tx) => {
    const node = await loadNode(tx, nodeId);
    const map = await loadMap(tx, node.map_id, { lock: true });
    ensureVersion(map.version, version, "导图已在其他操作中更新，请刷新后重试");

    let title = node.title;
    let content = node.content;
    let nodeType = node.node_type;
    let mastery = node.mastery;
    let collapsed = node.collapsed;
    let x = node.x;
    let y = node.y;
    let pageId = node.page_id;
    let sourceSpanId = node.source_span_id;

    if ("title" in body) {
      title = requireString(body, "title", 1, 300);
    }
    if ("content" in body) {
      content = optionalString(body, "content", 20000);
    }
    if ("node_type" in body) {
      nodeType = requireNodeType(body.node_type, node.node_type);
    }
    if ("mastery" in body) {
      mastery = requireMastery(body.mastery, node.mastery);
    }
    if ("collapsed" in body && body.collapsed !== null) {
      if (typeof body.collapsed !== "boolean") {
        failValidation([fieldIssue("collapsed", "collapsed 必须是布尔值")]);
      }
      collapsed = body.collapsed;
    }
    if ("x" in body) {
      x = numberOrNull(body.x, "x");
    }
    if ("y" in body) {
      y = numberOrNull(body.y, "y");
    }
    if ("page_id" in body) {
      pageId = optionalUuid(body.page_id, "page_id");
      await validatePageRef(tx, map.workspace_id, pageId);
    }
    if ("source_span_id" in body) {
      sourceSpanId = optionalUuid(body.source_span_id, "source_span_id");
      await validateSpanRef(tx, map.workspace_id, sourceSpanId);
    }
    const styleTouched = ["style", "color", "tags", "link"].some((key) => key in body);
    const style = styleTouched ? mergeStyle(node.style, body) : styleObject(node.style);

    await tx`
      update mindmap_nodes
      set title = ${title}, content = ${content}, node_type = ${nodeType},
          mastery = ${mastery}, collapsed = ${collapsed}, x = ${x}, y = ${y},
          page_id = ${pageId}, source_span_id = ${sourceSpanId},
          style = ${jsonParam(tx, style)}, updated_at = now()
      where id = ${node.id}
    `;
    const bumped = await bumpMap(tx, map, user.id);
    return buildGraph(tx, bumped);
  });
  return jsonResponse(graph, 200, context.requestId);
}

async function handleDeleteNode(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const nodeId = requireUuidParam(context.params, "nodeId");
  const url = new URL(request.url);
  const reparent = (url.searchParams.get("reparent") ?? "").toLowerCase() === "true";
  const version = expectedVersion(request, null);

  const graph = await withUser(user.id, async (tx) => {
    const node = await loadNode(tx, nodeId);
    const map = await loadMap(tx, node.map_id, { lock: true });
    ensureVersion(map.version, version, "导图已在其他操作中更新，请刷新后重试");
    const parentId = node.parent_id;

    if (reparent) {
      let start = await nextOrder(tx, map.id, parentId);
      const kids = await tx<{ id: string }[]>`
        select id from mindmap_nodes
        where map_id = ${map.id} and parent_id = ${node.id}
        order by order_index asc, created_at asc
      `;
      for (const child of kids) {
        await tx`
          update mindmap_nodes set parent_id = ${parentId}, order_index = ${start}, updated_at = now()
          where id = ${child.id}
        `;
        start += 1;
      }
      await tx`delete from mindmap_nodes where id = ${node.id}`;
      await normalizeSiblings(tx, map.id, parentId);
    } else {
      await tx`
        with recursive subtree as (
          select id from mindmap_nodes where id = ${node.id}
          union all
          select n.id from mindmap_nodes n
          join subtree s on n.parent_id = s.id
        )
        delete from mindmap_nodes where id in (select id from subtree)
      `;
      await normalizeSiblings(tx, map.id, parentId);
    }
    const bumped = await bumpMap(tx, map, user.id);
    return buildGraph(tx, bumped);
  });
  return jsonResponse(graph, 200, context.requestId);
}

async function isDescendant(
  tx: TxSql,
  mapId: string,
  ancestorId: string,
  candidateId: string,
): Promise<boolean> {
  if (ancestorId === candidateId) {
    return true;
  }
  const rows = await tx<{ id: string }[]>`
    with recursive subtree as (
      select id from mindmap_nodes where id = ${ancestorId} and map_id = ${mapId}
      union all
      select n.id from mindmap_nodes n
      join subtree s on n.parent_id = s.id
    )
    select id from subtree where id = ${candidateId} limit 1
  `;
  return Boolean(rows[0]);
}

async function handleMoveNode(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const nodeId = requireUuidParam(context.params, "nodeId");
  const body = await readJsonObject(request);
  const version = expectedVersion(request, body.version);

  const graph = await withUser(user.id, async (tx) => {
    const node = await loadNode(tx, nodeId);
    const map = await loadMap(tx, node.map_id, { lock: true });
    ensureVersion(map.version, version, "导图已在其他操作中更新，请刷新后重试");

    let parentId = node.parent_id;
    let parentChanged = false;
    if ("parent_id" in body) {
      const nextParent = optionalUuid(body.parent_id, "parent_id");
      if (nextParent === node.id) {
        throw new ApiError(422, "cycle_detected", "节点不能成为自己的父节点");
      }
      if (nextParent) {
        const parents = await tx<{ id: string }[]>`
          select id from mindmap_nodes where id = ${nextParent} and map_id = ${map.id} limit 1
        `;
        if (!parents[0]) {
          throw new ApiError(422, "invalid_parent", "父节点不存在于当前导图");
        }
        if (await isDescendant(tx, map.id, node.id, nextParent)) {
          throw new ApiError(422, "cycle_detected", "不能把节点移动到自己的后代节点下");
        }
      }
      parentChanged = nextParent !== node.parent_id;
      parentId = nextParent;
    }

    let x = node.x;
    let y = node.y;
    if ("x" in body) {
      x = numberOrNull(body.x, "x");
    }
    if ("y" in body) {
      y = numberOrNull(body.y, "y");
    }

    await tx`
      update mindmap_nodes
      set parent_id = ${parentId}, x = ${x}, y = ${y}, updated_at = now()
      where id = ${node.id}
    `;

    const requestedOrder =
      typeof body.order_index === "number" && Number.isInteger(body.order_index) && body.order_index >= 0
        ? body.order_index
        : null;
    if (parentChanged || requestedOrder !== null) {
      const target = requestedOrder ?? (await nextOrder(tx, map.id, parentId)) - 1;
      await applyOrder(tx, map.id, parentId, node.id, target);
      if (parentChanged) {
        await normalizeSiblings(tx, map.id, node.parent_id);
      }
    }

    const bumped = await bumpMap(tx, map, user.id);
    return buildGraph(tx, bumped);
  });
  return jsonResponse(graph, 200, context.requestId);
}

async function insertEdge(
  tx: TxSql,
  map: MindmapRow,
  values: {
    fromNodeId: string;
    toNodeId: string;
    relationType: string;
    label: string | null;
    style: JsonObject;
  },
): Promise<EdgeRow> {
  if (values.fromNodeId === values.toNodeId) {
    throw new ApiError(422, "self_loop", "关系线不能连接同一个节点");
  }
  for (const nodeId of [values.fromNodeId, values.toNodeId]) {
    const rows = await tx<{ id: string }[]>`
      select id from mindmap_nodes where id = ${nodeId} and map_id = ${map.id} limit 1
    `;
    if (!rows[0]) {
      throw new ApiError(422, "invalid_edge_node", "关系线引用的节点不存在于当前导图");
    }
  }
  const existing = await tx<{ id: string }[]>`
    select id from mindmap_edges
    where map_id = ${map.id}
      and from_node_id = ${values.fromNodeId}
      and to_node_id = ${values.toNodeId}
      and relation_type = ${values.relationType}
    limit 1
  `;
  if (existing[0]) {
    throw new ApiError(409, "edge_exists", "同类型关系线已存在");
  }
  const rows = await tx<EdgeRow[]>`
    insert into mindmap_edges
      (map_id, workspace_id, from_node_id, to_node_id, relation_type, label, style)
    values
      (${map.id}, ${map.workspace_id}, ${values.fromNodeId}, ${values.toNodeId},
       ${values.relationType}, ${values.label}, ${jsonParam(tx, values.style)})
    returning *
  `;
  const edge = rows[0];
  if (!edge) {
    throw new Error("inserted mindmap edge was not returned");
  }
  return edge;
}

function requireRelationType(value: unknown, fallback = "related_to"): string {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value !== "string" || !RELATION_TYPES.has(value)) {
    throw validationError("请求字段校验失败", [fieldIssue("relation_type", "关系类型不受支持")]);
  }
  return value;
}

async function handleCreateEdge(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const mapId = requireUuidParam(context.params, "mapId");
  const body = await readJsonObject(request);
  const version = expectedVersion(request, body.version);

  const graph = await withUser(user.id, async (tx) => {
    const map = await loadMap(tx, mapId, { lock: true });
    ensureVersion(map.version, version, "导图已在其他操作中更新，请刷新后重试");
    const fromNodeId = optionalUuid(body.from_node_id, "from_node_id");
    const toNodeId = optionalUuid(body.to_node_id, "to_node_id");
    if (!fromNodeId || !toNodeId) {
      failValidation([fieldIssue("from_node_id", "关系线需要起点和终点节点")]);
    }
    try {
      await insertEdge(tx, map, {
        fromNodeId: fromNodeId as string,
        toNodeId: toNodeId as string,
        relationType: requireRelationType(body.relation_type),
        label: optionalString(body, "label", 200),
        style: mergeStyle({}, body),
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(409, "edge_exists", "同类型关系线已存在");
      }
      throw error;
    }
    const bumped = await bumpMap(tx, map, user.id);
    return buildGraph(tx, bumped);
  });
  return jsonResponse(graph, 200, context.requestId);
}

async function handlePatchEdge(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const edgeId = requireUuidParam(context.params, "edgeId");
  const body = await readJsonObject(request);
  const version = expectedVersion(request, body.version);

  const graph = await withUser(user.id, async (tx) => {
    const edge = await loadEdge(tx, edgeId);
    const map = await loadMap(tx, edge.map_id, { lock: true });
    ensureVersion(map.version, version, "导图已在其他操作中更新，请刷新后重试");

    let relationType = edge.relation_type;
    let label = edge.label;
    let style = styleObject(edge.style);
    if ("relation_type" in body) {
      relationType = requireRelationType(body.relation_type, edge.relation_type);
      if (relationType !== edge.relation_type) {
        const duplicate = await tx<{ id: string }[]>`
          select id from mindmap_edges
          where map_id = ${map.id}
            and from_node_id = ${edge.from_node_id}
            and to_node_id = ${edge.to_node_id}
            and relation_type = ${relationType}
            and id <> ${edge.id}
          limit 1
        `;
        if (duplicate[0]) {
          throw new ApiError(409, "edge_exists", "同类型关系线已存在");
        }
      }
    }
    if ("label" in body) {
      label = optionalString(body, "label", 200);
    }
    if ("style" in body && isJsonObject(body.style)) {
      style = mergeStyle(style, body);
    }
    await tx`
      update mindmap_edges
      set relation_type = ${relationType}, label = ${label}, style = ${jsonParam(tx, style)}
      where id = ${edge.id}
    `;
    const bumped = await bumpMap(tx, map, user.id);
    return buildGraph(tx, bumped);
  });
  return jsonResponse(graph, 200, context.requestId);
}

async function handleDeleteEdge(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const edgeId = requireUuidParam(context.params, "edgeId");
  const version = expectedVersion(request, null);

  const graph = await withUser(user.id, async (tx) => {
    const edge = await loadEdge(tx, edgeId);
    const map = await loadMap(tx, edge.map_id, { lock: true });
    ensureVersion(map.version, version, "导图已在其他操作中更新，请刷新后重试");
    await tx`delete from mindmap_edges where id = ${edge.id}`;
    const bumped = await bumpMap(tx, map, user.id);
    return buildGraph(tx, bumped);
  });
  return jsonResponse(graph, 200, context.requestId);
}

async function handleListRevisions(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const mapId = requireUuidParam(context.params, "mapId");
  const url = new URL(request.url);
  const rawLimit = Number(url.searchParams.get("limit") ?? "50");
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, Math.trunc(rawLimit))) : 50;

  const items = await withUser(user.id, async (tx) => {
    await loadMap(tx, mapId);
    return tx<RevisionRow[]>`
      select id, map_id, revision_no, created_by, created_at,
        jsonb_array_length(coalesce(snapshot->'nodes', '[]'::jsonb)) as node_count,
        jsonb_array_length(coalesce(snapshot->'edges', '[]'::jsonb)) as edge_count
      from mindmap_revisions
      where map_id = ${mapId}
      order by revision_no desc
      limit ${limit}
    `;
  });
  return jsonResponse(
    {
      items: items.map((row) => ({
        id: row.id,
        map_id: row.map_id,
        revision_no: row.revision_no,
        created_by: row.created_by,
        created_at: iso(row.created_at),
        node_count: countOf(row.node_count),
        edge_count: countOf(row.edge_count),
      })),
    },
    200,
    context.requestId,
  );
}

function parseSnapshotDate(value: string | undefined): Date {
  if (!value) {
    return new Date();
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

async function handleRevertMap(
  request: Request,
  context: { requestId: string; params: RouteParams },
): Promise<Response> {
  const user = await requireUser(request);
  const mapId = requireUuidParam(context.params, "mapId");
  const body = await readJsonObject(request);
  const version = expectedVersion(request, body.version);
  const revisionNo = Number(body.revision_no);
  if (!Number.isInteger(revisionNo) || revisionNo < 1) {
    failValidation([fieldIssue("revision_no", "revision_no 必须是正整数")]);
  }

  const graph = await withUser(user.id, async (tx) => {
    const map = await loadMap(tx, mapId, { lock: true });
    ensureVersion(map.version, version, "导图已在其他操作中更新，请刷新后重试");
    const revisions = await tx<{ snapshot: unknown }[]>`
      select snapshot from mindmap_revisions
      where map_id = ${map.id} and revision_no = ${revisionNo}
      limit 1
    `;
    if (!revisions[0]) {
      throw notFound("历史版本不存在", "revision_not_found");
    }
    const snapshot = asJsonObject(revisions[0].snapshot) as Snapshot;
    const nodes = Array.isArray(snapshot.nodes) ? snapshot.nodes : [];
    const edges = Array.isArray(snapshot.edges) ? snapshot.edges : [];

    await tx`delete from mindmap_nodes where map_id = ${map.id}`;

    const pending = new Map(nodes.map((node) => [node.id, node]));
    const inserted = new Set<string>();
    while (pending.size > 0) {
      let progressed = false;
      for (const [id, node] of Array.from(pending.entries())) {
        if (node.parent_id && pending.has(node.parent_id) && !inserted.has(node.parent_id)) {
          continue;
        }
        await tx`
          insert into mindmap_nodes
            (id, map_id, workspace_id, parent_id, node_type, title, content, page_id,
             source_span_id, x, y, style, collapsed, order_index, mastery, created_at, updated_at)
          values
            (${id}, ${map.id}, ${map.workspace_id}, ${node.parent_id}, ${node.node_type},
             ${node.title}, ${node.content}, ${node.page_id}, ${node.source_span_id},
             ${node.x}, ${node.y}, ${jsonParam(tx, parseJson(node.style) ?? {})}, ${Boolean(node.collapsed)},
             ${Number(node.order_index ?? 0)}, ${node.mastery ?? "unread"},
             ${parseSnapshotDate(node.created_at)}, ${parseSnapshotDate(node.updated_at)})
        `;
        pending.delete(id);
        inserted.add(id);
        progressed = true;
      }
      if (!progressed) {
        throw new ApiError(500, "invalid_snapshot", "历史版本快照包含无法恢复的父子环");
      }
    }

    for (const edge of edges) {
      await tx`
        insert into mindmap_edges
          (id, map_id, workspace_id, from_node_id, to_node_id, relation_type, label, style, created_at)
        values
          (${edge.id}, ${map.id}, ${map.workspace_id}, ${edge.from_node_id}, ${edge.to_node_id},
           ${edge.relation_type}, ${edge.label}, ${jsonParam(tx, parseJson(edge.style) ?? {})},
           ${parseSnapshotDate(edge.created_at)})
      `;
    }

    const meta = snapshot.map ?? {};
    const nextTitle = typeof meta.title === "string" && meta.title ? meta.title : map.title;
    const nextLayout =
      meta.layout === "structured" || meta.layout === "free" ? meta.layout : map.layout;
    const rows = await tx<MindmapRow[]>`
      update mindmaps set title = ${nextTitle}, layout = ${nextLayout}
      where id = ${map.id}
      returning id, workspace_id, source_id, deck_id, title, layout, version,
               created_at, updated_at
    `;
    const updated = rows[0] ?? map;
    const bumped = await bumpMap(tx, updated, user.id);
    return buildGraph(tx, bumped);
  });
  return jsonResponse(graph, 200, context.requestId);
}

export const mindmapModuleRoutes: ModuleRoute[] = [
  { method: "GET", pattern: "/api/v1/workspaces/:workspaceId/mindmaps", handler: handleListMaps },
  { method: "POST", pattern: "/api/v1/workspaces/:workspaceId/mindmaps", handler: handleCreateMap },
  { method: "GET", pattern: "/api/v1/mindmaps/:mapId/graph", handler: handleGetGraph },
  { method: "GET", pattern: "/api/v1/mindmaps/:mapId/revisions", handler: handleListRevisions },
  { method: "POST", pattern: "/api/v1/mindmaps/:mapId/generate", handler: handleGenerateMap },
  { method: "POST", pattern: "/api/v1/mindmaps/:mapId/revert", handler: handleRevertMap },
  { method: "POST", pattern: "/api/v1/mindmaps/:mapId/nodes", handler: handleCreateNode },
  { method: "POST", pattern: "/api/v1/mindmaps/:mapId/edges", handler: handleCreateEdge },
  { method: "GET", pattern: "/api/v1/mindmaps/:mapId", handler: handleGetMap },
  { method: "PATCH", pattern: "/api/v1/mindmaps/:mapId", handler: handlePatchMap },
  { method: "DELETE", pattern: "/api/v1/mindmaps/:mapId", handler: handleDeleteMap },
  { method: "POST", pattern: "/api/v1/nodes/:nodeId/move", handler: handleMoveNode },
  { method: "PATCH", pattern: "/api/v1/nodes/:nodeId", handler: handlePatchNode },
  { method: "DELETE", pattern: "/api/v1/nodes/:nodeId", handler: handleDeleteNode },
  { method: "PATCH", pattern: "/api/v1/edges/:edgeId", handler: handlePatchEdge },
  { method: "DELETE", pattern: "/api/v1/edges/:edgeId", handler: handleDeleteEdge },
];

export function matchMindmapRoute(
  method: string,
  path: string,
): ((request: Request, context: DispatchContext) => Promise<Response>) | null {
  return matchModuleRoute(mindmapModuleRoutes, method, path);
}
