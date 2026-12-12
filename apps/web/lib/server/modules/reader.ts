import { randomUUID } from "node:crypto";

import { requireUser } from "@/lib/server/auth";
import {
  setCurrentUser,
  withTransaction,
  type TxSql,
} from "@/lib/server/db";
import {
  ApiError,
  emptyResponse,
  jsonResponse,
  validationError,
} from "@/lib/server/errors";
import { requireUuidParam } from "@/lib/server/modules/common";
import { toIso } from "@/lib/server/serialize";

import { isPlainObject, readJsonObject, requireUuid } from "./http";
import type { ModuleRoute, RouteContext } from "./types";

/**
 * Smart-reader routes backed by the real `decks` / `pages` / `page_blocks`
 * tables. Every query runs with `app.user_id` set so the existing FORCE RLS
 * policies provide tenant isolation on top of the explicit membership joins.
 */

type DeckRow = {
  id: string;
  workspace_id: string;
  source_id: string | null;
  source_version_id: string | null;
  title: string;
  template: string;
  status: string;
  version: number;
  cover_page_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  page_count: number;
  evidence_count: number;
  favorite_count: number;
};

type PageRow = {
  id: string;
  deck_id: string;
  workspace_id: string;
  order_index: number;
  page_type: string;
  title: string;
  summary: string | null;
  speaker_notes: string | null;
  status: string;
  evidence_count: number;
  version: number;
  meta: Record<string, unknown> | null;
  created_at: Date | string;
  updated_at: Date | string;
};

type BlockRow = {
  id: string;
  page_id: string;
  type: string;
  order_index: number;
  content: Record<string, unknown> | null;
  layout: Record<string, unknown> | null;
  source_span_id: string | null;
};

type SpanRow = {
  id: string;
  source_id: string;
  source_version_id: string;
  workspace_id: string;
  kind: string;
  locator: Record<string, unknown> | null;
  quote: string | null;
  hash: string | null;
  confidence: string | number | null;
  created_at: Date | string;
};

type ProgressRow = {
  deck_id: string;
  page_id: string | null;
  page_index: number;
  total_pages: number;
  percent: number;
  updated_at: Date | string;
};

type CountRow = { page_id: string; count: number };

type SourceRow = {
  id: string;
  workspace_id: string;
  title: string;
  status: string;
  current_version_id: string | null;
};

type SourceSpanRow = {
  id: string;
  source_id: string;
  source_version_id: string;
  workspace_id: string;
  locator: Record<string, unknown> | string | null;
  quote: string | null;
  created_at: Date | string;
};

const DECK_TEMPLATES = new Set([
  "paper",
  "textbook",
  "video",
  "product",
  "device",
  "drawing",
  "ai_task",
  "custom",
]);

/** How much of an original page is copied into a reader block. */
const MAX_BLOCK_CHARS = 6000;
const MAX_SUMMARY_CHARS = 180;
const MAX_TITLE_CHARS = 80;

function pageOut(page: PageRow) {
  const meta = page.meta ?? {};
  return {
    id: page.id,
    deck_id: page.deck_id,
    workspace_id: page.workspace_id,
    order_index: page.order_index,
    page_type: page.page_type,
    title: page.title,
    summary: page.summary,
    speaker_notes: page.speaker_notes,
    status: page.status,
    evidence_count: page.evidence_count,
    version: page.version,
    favorite: meta.favorite === true || meta.favorite === "true",
    meta,
    updated_at: toIso(page.updated_at),
  };
}

function blockOut(block: BlockRow, span: SpanRow | undefined) {
  return {
    id: block.id,
    page_id: block.page_id,
    type: block.type,
    order_index: block.order_index,
    content: block.content ?? {},
    layout: block.layout ?? {},
    source_span_id: block.source_span_id,
    source_span: span
      ? {
          id: span.id,
          source_id: span.source_id,
          source_version_id: span.source_version_id,
          workspace_id: span.workspace_id,
          kind: span.kind,
          locator: asObject(span.locator),
          quote: span.quote,
          hash: span.hash,
          confidence: span.confidence === null ? null : Number(span.confidence),
          created_at: toIso(span.created_at),
        }
      : null,
  };
}

function progressOut(row: ProgressRow) {
  return {
    deck_id: row.deck_id,
    page_id: row.page_id,
    page_index: row.page_index,
    total_pages: row.total_pages,
    percent: row.percent,
    updated_at: toIso(row.updated_at),
  };
}

function deckOut(deck: DeckRow) {
  return {
    id: deck.id,
    workspace_id: deck.workspace_id,
    source_id: deck.source_id,
    source_version_id: deck.source_version_id,
    title: deck.title,
    template: deck.template,
    status: deck.status,
    version: deck.version,
    cover_page_id: deck.cover_page_id,
    page_count: deck.page_count,
    evidence_count: deck.evidence_count,
    favorite_count: deck.favorite_count,
    created_at: toIso(deck.created_at),
    updated_at: toIso(deck.updated_at),
  };
}

function asObject(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return isPlainObject(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return isPlainObject(value) ? value : {};
}

function locatorPage(locator: unknown): number | null {
  const raw = asObject(locator).page;
  const page = typeof raw === "number" ? raw : Number(raw);
  return Number.isInteger(page) && page > 0 ? page : null;
}

function compactText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function pageTitleOf(text: string, pageNumber: number): string {
  const first = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  const cleaned = compactText(first ?? "");
  return (cleaned || `第 ${pageNumber} 页`).slice(0, MAX_TITLE_CHARS);
}

function pageSummaryOf(text: string): string | null {
  const cleaned = compactText(text);
  if (!cleaned) {
    return null;
  }
  return cleaned.length <= MAX_SUMMARY_CHARS
    ? cleaned
    : `${cleaned.slice(0, MAX_SUMMARY_CHARS - 1)}…`;
}

function blockTextOf(text: string): string {
  const trimmed = text.trim();
  return trimmed.length <= MAX_BLOCK_CHARS
    ? trimmed
    : `${trimmed.slice(0, MAX_BLOCK_CHARS - 1)}…`;
}

function optionalDeckTitle(body: Record<string, unknown>): string | null {
  if (body.title === undefined || body.title === null) {
    return null;
  }
  if (typeof body.title !== "string") {
    throw validationError("请求字段校验失败", [
      { loc: ["body", "title"], msg: "title 必须是字符串", type: "value_error" },
    ]);
  }
  const title = body.title.trim();
  if (title.length < 1 || title.length > 300) {
    throw validationError("请求字段校验失败", [
      { loc: ["body", "title"], msg: "title 长度需在 1 到 300 之间", type: "value_error" },
    ]);
  }
  return title;
}

function optionalDeckTemplate(body: Record<string, unknown>): string | null {
  if (body.template === undefined || body.template === null) {
    return null;
  }
  if (typeof body.template !== "string" || !DECK_TEMPLATES.has(body.template)) {
    throw validationError("请求字段校验失败", [
      { loc: ["body", "template"], msg: "template 不是受支持的解读模板", type: "value_error" },
    ]);
  }
  return body.template;
}

async function loadSourceForDeck(
  tx: TxSql,
  workspaceId: string,
  sourceId: string,
): Promise<SourceRow> {
  const rows = await tx<SourceRow[]>`
    select id, workspace_id, title, status, current_version_id
    from sources
    where id = ${sourceId}
      and workspace_id = ${workspaceId}
      and deleted_at is null
    limit 1
  `;
  const source = rows[0];
  if (!source) {
    throw new ApiError(404, "source_not_found", "资料不存在或无权访问");
  }
  return source;
}

type PopulateResult = { page_count: number; source_version_id: string | null };

/**
 * Rebuild every page of a deck from the parsed pages of one source. Each
 * `source_spans` row with `kind='page'` becomes exactly one reader page, and
 * the original excerpt is stored as a `page_blocks` text block that keeps the
 * same `source_span_id`. Q&A citations point at that span, so jumping back
 * lands on the same original page.
 */
async function populateDeckFromSource(
  tx: TxSql,
  workspaceId: string,
  deckId: string,
  source: SourceRow,
): Promise<PopulateResult> {
  const versionId = source.current_version_id;
  const spans = await tx<SourceSpanRow[]>`
    select id, source_id, source_version_id, workspace_id, locator, quote, created_at
    from source_spans
    where source_id = ${source.id}
      and workspace_id = ${workspaceId}
      and kind in ('page', 'text')
      and quote is not null
      and btrim(quote) <> ''
      ${versionId ? tx`and source_version_id = ${versionId}` : tx``}
  `;

  if (spans.length === 0) {
    throw new ApiError(
      422,
      "source_not_parsed",
      "资料尚未提取可读文本，无法生成解读页",
      { source_id: source.id },
    );
  }

  // Page order comes from `locator.page`, not from insertion order: the
  // browser may submit pages in any order, and old rows may hold the locator
  // as a JSON string scalar. Sort in JS so both encodings behave the same.
  spans.sort((left, right) => {
    const leftPage = locatorPage(left.locator) ?? Number.MAX_SAFE_INTEGER;
    const rightPage = locatorPage(right.locator) ?? Number.MAX_SAFE_INTEGER;
    if (leftPage !== rightPage) {
      return leftPage - rightPage;
    }
    const leftTime = new Date(left.created_at).getTime();
    const rightTime = new Date(right.created_at).getTime();
    if (leftTime !== rightTime) {
      return leftTime - rightTime;
    }
    return left.id.localeCompare(right.id);
  });

  await tx`delete from pages where deck_id = ${deckId}`;
  await tx`
    insert into deck_sources (deck_id, source_id, workspace_id)
    values (${deckId}, ${source.id}, ${workspaceId})
    on conflict (deck_id, source_id) do nothing
  `;

  let firstPageId: string | null = null;
  // Build every page/block row in memory and insert them with two set-based
  // statements. The per-row loop did two round trips per page, which is
  // several seconds over a cross-region pooler and pushed deck creation past
  // the transaction deadline for even a handful of pages.
  const pageRows = spans.map((span, index) => {
    const pageNumber = locatorPage(span.locator) ?? index + 1;
    const text = span.quote ?? "";
    return {
      id: randomUUID(),
      spanId: span.id,
      index,
      pageNumber,
      text,
      meta: JSON.stringify({
        source_pages: [pageNumber],
        source_span_ids: [span.id],
        generator: "source_pages_v1",
      }),
    };
  });
  if (pageRows.length > 0) {
    firstPageId = pageRows[0].id;
  }

  await tx`
    insert into pages (
      id, deck_id, workspace_id, order_index, page_type, title, summary,
      status, evidence_count, version, meta
    )
    select
      v.id::uuid, ${deckId}::uuid, ${workspaceId}::uuid, v.order_index,
      v.page_type, v.title, v.summary, 'ready', v.evidence_count, 1,
      v.meta::jsonb
    from unnest(
      ${tx.array(pageRows.map((row) => row.id))}::uuid[],
      ${tx.array(pageRows.map((row) => row.index))}::int4[],
      ${tx.array(pageRows.map((row) => (row.index === 0 ? "cover" : "concept")))}::text[],
      ${tx.array(pageRows.map((row) => pageTitleOf(row.text, row.pageNumber)))}::text[],
      ${tx.array(pageRows.map((row) => pageSummaryOf(row.text)))}::text[],
      ${tx.array(pageRows.map((row) => (row.text.trim() ? 1 : 0)))}::int4[],
      ${tx.array(pageRows.map((row) => row.meta))}::text[]
    ) as v(id, order_index, page_type, title, summary, evidence_count, meta)
  `;

  const blockRows = pageRows.filter((row) => row.text.trim().length > 0);
  if (blockRows.length > 0) {
    await tx`
      insert into page_blocks (
        page_id, workspace_id, type, order_index, content, layout, source_span_id
      )
      select
        v.page_id::uuid, ${workspaceId}::uuid, 'text', 0, v.content::jsonb,
        '{}'::jsonb, v.span_id::uuid
      from unnest(
        ${tx.array(blockRows.map((row) => row.id))}::uuid[],
        ${tx.array(
          blockRows.map((row) =>
            JSON.stringify({ markdown: blockTextOf(row.text), source_page: row.pageNumber }),
          ),
        )}::text[],
        ${tx.array(blockRows.map((row) => row.spanId))}::uuid[]
      ) as v(page_id, content, span_id)
    `;
  }

  await tx`
    update decks
    set source_id = ${source.id},
        source_version_id = ${versionId},
        cover_page_id = ${firstPageId},
        status = 'ready',
        updated_at = now()
    where id = ${deckId}
  `;

  return { page_count: spans.length, source_version_id: versionId };
}

async function requireWorkspaceMember(
  tx: TxSql,
  userId: string,
  workspaceId: string,
): Promise<void> {
  const rows = await tx<{ workspace_id: string }[]>`
    select workspace_id
    from workspace_members
    where workspace_id = ${workspaceId} and user_id = ${userId}
    limit 1
  `;
  if (rows.length === 0) {
    throw new ApiError(404, "workspace_not_found", "工作区不存在或无权访问");
  }
}

const DECK_SELECT = `
  d.id, d.workspace_id, d.source_id, d.source_version_id, d.title, d.template,
  d.status, d.version, d.cover_page_id, d.created_at, d.updated_at,
  coalesce(stats.page_count, 0)::int as page_count,
  coalesce(stats.evidence_count, 0)::int as evidence_count,
  coalesce(stats.favorite_count, 0)::int as favorite_count
`;

const DECK_STATS_JOIN = `
  left join lateral (
    select count(*)::int as page_count,
           coalesce(sum(p.evidence_count), 0)::int as evidence_count,
           count(*) filter (where (p.meta ->> 'favorite') = 'true')::int as favorite_count
    from pages p
    where p.deck_id = d.id
  ) stats on true
`;

async function findDeck(
  tx: TxSql,
  userId: string,
  deckId: string,
): Promise<DeckRow | null> {
  const rows = await tx.unsafe<DeckRow[]>(
    `
      select ${DECK_SELECT}
      from decks d
      join workspace_members m
        on m.workspace_id = d.workspace_id and m.user_id = $1
      ${DECK_STATS_JOIN}
      where d.id = $2 and d.deleted_at is null
      limit 1
    `,
    [userId, deckId],
  );
  return rows[0] ?? null;
}

async function getDeckProgress(
  tx: TxSql,
  userId: string,
  deckId: string,
): Promise<ProgressRow | null> {
  const rows = await tx<ProgressRow[]>`
    select deck_id, page_id, page_index, total_pages, percent, updated_at
    from deck_reading_progress
    where user_id = ${userId} and deck_id = ${deckId}
    limit 1
  `;
  return rows[0] ?? null;
}

async function pageDetails(
  tx: TxSql,
  pages: PageRow[],
): Promise<Record<string, unknown>[]> {
  if (pages.length === 0) {
    return [];
  }
  const pageIds = pages.map((page) => page.id);
  // These three reads only depend on the page ids, so they are pipelined into
  // one network round trip instead of three.
  const blocksQuery = tx<BlockRow[]>`
    select id, page_id, type, order_index, content, layout, source_span_id
    from page_blocks
    where page_id in ${tx(pageIds)}
    order by page_id, order_index, created_at
  `;
  const revisionQuery = tx<CountRow[]>`
    select page_id, count(*)::int as count
    from page_revisions
    where page_id in ${tx(pageIds)}
    group by page_id
  `;
  const commentQuery = tx<CountRow[]>`
    select page_id, count(*)::int as count
    from page_comments
    where page_id in ${tx(pageIds)}
    group by page_id
  `;
  const [blocks, revisionCounts, commentCounts] = await Promise.all([
    blocksQuery,
    revisionQuery,
    commentQuery,
  ]);
  const spanIds = [
    ...new Set(blocks.map((block) => block.source_span_id).filter((id): id is string => !!id)),
  ];
  const spans = spanIds.length
    ? await tx<SpanRow[]>`
        select id, source_id, source_version_id, workspace_id, kind, locator,
               quote, hash, confidence, created_at
        from source_spans
        where id in ${tx(spanIds)}
      `
    : [];

  const blocksByPage = new Map<string, BlockRow[]>();
  for (const block of blocks) {
    const list = blocksByPage.get(block.page_id) ?? [];
    list.push(block);
    blocksByPage.set(block.page_id, list);
  }
  const spansById = new Map(spans.map((span) => [span.id, span]));
  const revisionsByPage = new Map(revisionCounts.map((row) => [row.page_id, row.count]));
  const commentsByPage = new Map(commentCounts.map((row) => [row.page_id, row.count]));

  return pages.map((page) => ({
    ...pageOut(page),
    blocks: (blocksByPage.get(page.id) ?? []).map((block) =>
      blockOut(block, spansById.get(block.source_span_id ?? "")),
    ),
    revision_count: revisionsByPage.get(page.id) ?? 0,
    comment_count: commentsByPage.get(page.id) ?? 0,
  }));
}

async function listDecks(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const params = context.params;
  const user = await requireUser(request);
  // Path ids that are malformed cannot name an accessible resource: 404, not 422.
  const workspaceId = requireUuidParam(params, "workspaceId");

  const rows = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const membership = requireWorkspaceMember(tx, user.id, workspaceId);
    const listing = tx.unsafe<DeckRow[]>(
      `
        select ${DECK_SELECT}
        from decks d
        join workspace_members m
          on m.workspace_id = d.workspace_id and m.user_id = $1
        ${DECK_STATS_JOIN}
        where d.workspace_id = $2 and d.deleted_at is null
        order by d.created_at desc
      `,
      [user.id, workspaceId],
    );
    const [, decks] = await Promise.all([membership, listing]);
    return decks;
  });

  // An empty array is an explicit empty state: the reader renders its
  // "生成 PPT 式解读" panel instead of inventing sample decks.
  return jsonResponse(rows.map(deckOut), 200, context.requestId);
}

async function getDeck(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const params = context.params;
  const user = await requireUser(request);
  const deckId = requireUuidParam(params, "deckId");

  const deck = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const row = await findDeck(tx, user.id, deckId);
    if (!row) {
      throw new ApiError(404, "deck_not_found", "解读不存在或无权访问");
    }
    return row;
  });

  return jsonResponse(deckOut(deck), 200, context.requestId);
}

async function getDeckPages(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const params = context.params;
  const user = await requireUser(request);
  const deckId = requireUuidParam(params, "deckId");

  const result = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const deck = await findDeck(tx, user.id, deckId);
    if (!deck) {
      throw new ApiError(404, "deck_not_found", "解读不存在或无权访问");
    }
    const pagesQuery = tx<PageRow[]>`
      select id, deck_id, workspace_id, order_index, page_type, title, summary,
             speaker_notes, status, evidence_count, version, meta, created_at, updated_at
      from pages
      where deck_id = ${deck.id}
      order by order_index, created_at
    `;
    const progressQuery = getDeckProgress(tx, user.id, deck.id);
    const [pages, progress] = await Promise.all([pagesQuery, progressQuery]);
    return {
      deck: deckOut(deck),
      pages: await pageDetails(tx, pages),
      progress: progress ? progressOut(progress) : null,
    };
  });

  return jsonResponse(result, 200, context.requestId);
}

async function getPage(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const params = context.params;
  const user = await requireUser(request);
  const pageId = requireUuidParam(params, "pageId");

  const result = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const pages = await tx<PageRow[]>`
      select p.id, p.deck_id, p.workspace_id, p.order_index, p.page_type, p.title,
             p.summary, p.speaker_notes, p.status, p.evidence_count, p.version,
             p.meta, p.created_at, p.updated_at
      from pages p
      join workspace_members m
        on m.workspace_id = p.workspace_id and m.user_id = ${user.id}
      where p.id = ${pageId}
      limit 1
    `;
    const page = pages[0];
    if (!page) {
      throw new ApiError(404, "page_not_found", "页面不存在或无权访问");
    }
    const details = await pageDetails(tx, [page]);
    return details[0]!;
  });

  return jsonResponse(result, 200, context.requestId);
}

async function getProgress(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const params = context.params;
  const user = await requireUser(request);
  const deckId = requireUuidParam(params, "deckId");

  const progress = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const deck = await findDeck(tx, user.id, deckId);
    if (!deck) {
      throw new ApiError(404, "deck_not_found", "解读不存在或无权访问");
    }
    return getDeckProgress(tx, user.id, deck.id);
  });

  return jsonResponse(progress ? progressOut(progress) : null, 200, context.requestId);
}

async function saveProgress(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const params = context.params;
  const user = await requireUser(request);
  const deckId = requireUuidParam(params, "deckId");
  const body = await readJsonObject(request);
  const pageId = requireUuid(body.page_id, "page_id");

  const progress = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const deck = await findDeck(tx, user.id, deckId);
    if (!deck) {
      throw new ApiError(404, "deck_not_found", "解读不存在或无权访问");
    }
    const pages = await tx<{ id: string; order_index: number }[]>`
      select id, order_index
      from pages
      where id = ${pageId} and deck_id = ${deck.id}
      limit 1
    `;
    const page = pages[0];
    if (!page) {
      throw new ApiError(404, "page_not_found", "页面不存在或不属于当前解读");
    }
    const totals = await tx<{ total: number; before: number }[]>`
      select count(*)::int as total,
             count(*) filter (where order_index < ${page.order_index})::int as before
      from pages
      where deck_id = ${deck.id}
    `;
    const total = totals[0]?.total ?? 0;
    const index = totals[0]?.before ?? 0;
    const percent = total > 0 ? Math.round(((index + 1) / total) * 100) : 0;

    const rows = await tx<ProgressRow[]>`
      insert into deck_reading_progress
        (user_id, deck_id, workspace_id, page_id, page_index, total_pages, percent, updated_at)
      values
        (${user.id}, ${deck.id}, ${deck.workspace_id}, ${page.id}, ${index}, ${total}, ${percent}, now())
      on conflict (user_id, deck_id) do update set
        page_id = excluded.page_id,
        page_index = excluded.page_index,
        total_pages = excluded.total_pages,
        percent = excluded.percent,
        updated_at = now()
      returning deck_id, page_id, page_index, total_pages, percent, updated_at
    `;
    return rows[0]!;
  });

  return jsonResponse(progressOut(progress), 200, context.requestId);
}

async function createDeck(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const params = context.params;
  const user = await requireUser(request);
  const workspaceId = requireUuidParam(params, "workspaceId");
  const body = await readJsonObject(request);
  if (typeof body.source_id !== "string" || !body.source_id) {
    throw validationError("请求字段校验失败", [
      { loc: ["body", "source_id"], msg: "source_id 不能为空", type: "value_error" },
    ]);
  }
  const sourceId = requireUuid(body.source_id, "source_id");
  const titleInput = optionalDeckTitle(body);
  const template = optionalDeckTemplate(body) ?? "paper";

  const deck = await withTransaction(
    async (tx) => {
      await setCurrentUser(tx, user.id);
      await requireWorkspaceMember(tx, user.id, workspaceId);
      const source = await loadSourceForDeck(tx, workspaceId, sourceId);
    const title = (titleInput ?? `${source.title} · 解读`).slice(0, 300) || "解读";
    const created = await tx<{ id: string }[]>`
      insert into decks (
        workspace_id, source_id, source_version_id, title, template, status, version
      )
      values (
        ${workspaceId}, ${source.id}, ${source.current_version_id},
        ${title}, ${template}, 'generating', 1
      )
      returning id
    `;
    const deckId = created[0]?.id;
    if (!deckId) {
      throw new Error("created deck row was not returned");
    }
    await populateDeckFromSource(tx, workspaceId, deckId, source);
    const row = await findDeck(tx, user.id, deckId);
    if (!row) {
      throw new Error("created deck could not be reloaded");
    }
    return row;
    },
    { timeoutMs: 20_000 },
  );

  return jsonResponse(deckOut(deck), 201, context.requestId);
}

async function patchDeck(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const params = context.params;
  const user = await requireUser(request);
  const deckId = requireUuidParam(params, "deckId");
  const body = await readJsonObject(request);
  const title = optionalDeckTitle(body);
  const template = optionalDeckTemplate(body);

  const deck = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const existing = await findDeck(tx, user.id, deckId);
    if (!existing) {
      throw new ApiError(404, "deck_not_found", "解读不存在或无权访问");
    }
    if (title !== null) {
      await tx`
        update decks
        set title = ${title}, updated_at = now()
        where id = ${existing.id}
      `;
    }
    if (template !== null) {
      await tx`
        update decks
        set template = ${template}, updated_at = now()
        where id = ${existing.id}
      `;
    }
    if (title === null && template === null) {
      return existing;
    }
    const row = await findDeck(tx, user.id, existing.id);
    return row ?? existing;
  });

  return jsonResponse(deckOut(deck), 200, context.requestId);
}

async function deleteDeck(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const params = context.params;
  const user = await requireUser(request);
  const deckId = requireUuidParam(params, "deckId");

  await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const deck = await findDeck(tx, user.id, deckId);
    if (!deck) {
      throw new ApiError(404, "deck_not_found", "解读不存在或无权访问");
    }
    await tx`
      update decks
      set deleted_at = now(), updated_at = now()
      where id = ${deck.id}
    `;
  });

  return emptyResponse(204, context.requestId);
}

async function generateDeck(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const params = context.params;
  const user = await requireUser(request);
  const deckId = requireUuidParam(params, "deckId");
  const body = await readJsonObject(request);
  let sourceIdInput: string | null = null;
  if (body.source_id !== undefined && body.source_id !== null && body.source_id !== "") {
    sourceIdInput = requireUuid(body.source_id, "source_id");
  }
  const title = optionalDeckTitle(body);
  const template = optionalDeckTemplate(body);

  const result = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const existing = await findDeck(tx, user.id, deckId);
    if (!existing) {
      throw new ApiError(404, "deck_not_found", "解读不存在或无权访问");
    }
    const sourceId = sourceIdInput ?? existing.source_id;
    if (!sourceId) {
      throw new ApiError(
        422,
        "source_required",
        "解读没有来源资料，无法生成页面",
      );
    }
    const source = await loadSourceForDeck(tx, existing.workspace_id, sourceId);
    const summary = await populateDeckFromSource(
      tx,
      existing.workspace_id,
      existing.id,
      source,
    );
    if (title !== null || template !== null) {
      await tx`
        update decks
        set title = ${title ?? existing.title},
            template = ${template ?? existing.template},
            updated_at = now()
        where id = ${existing.id}
      `;
    }
    const row = await findDeck(tx, user.id, existing.id);
    if (!row) {
      throw new Error("generated deck could not be reloaded");
    }
    return { deck: row, summary };
    },
    { timeoutMs: 20_000 },
  );

  return jsonResponse(
    {
      deck: deckOut(result.deck),
      page_count: result.summary.page_count,
      source_version_id: result.summary.source_version_id,
    },
    200,
    context.requestId,
  );
}

/**
 * Batch projection of the caller's reading progress for one workspace. The
 * sources page used to issue one progress request per deck (up to forty); this
 * returns the same data in a single query while the per-deck endpoint keeps its
 * existing semantics for the reader.
 */
async function listWorkspaceProgress(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const user = await requireUser(request);
  const workspaceId = requireUuidParam(context.params, "workspaceId");
  const rows = await withTransaction(async (tx) => {
    await setCurrentUser(tx, user.id);
    const membership = requireWorkspaceMember(tx, user.id, workspaceId);
    const listing = tx<ProgressRow[]>`
      select p.deck_id, p.page_id, p.page_index, p.total_pages, p.percent, p.updated_at
      from deck_reading_progress p
      join decks d
        on d.id = p.deck_id and d.workspace_id = ${workspaceId} and d.deleted_at is null
      where p.user_id = ${user.id}
      order by p.updated_at desc
    `;
    const [, items] = await Promise.all([membership, listing]);
    return items;
  });
  return jsonResponse({ items: rows.map(progressOut) }, 200, context.requestId);
}

export const readerRoutes: ModuleRoute[] = [
  { method: "GET", pattern: "/api/v1/workspaces/:workspaceId/decks", handler: listDecks },
  {
    method: "GET",
    pattern: "/api/v1/workspaces/:workspaceId/reading-progress",
    handler: listWorkspaceProgress,
  },
  { method: "POST", pattern: "/api/v1/workspaces/:workspaceId/decks", handler: createDeck },
  { method: "GET", pattern: "/api/v1/decks/:deckId", handler: getDeck },
  { method: "PATCH", pattern: "/api/v1/decks/:deckId", handler: patchDeck },
  { method: "DELETE", pattern: "/api/v1/decks/:deckId", handler: deleteDeck },
  { method: "POST", pattern: "/api/v1/decks/:deckId/generate", handler: generateDeck },
  { method: "GET", pattern: "/api/v1/decks/:deckId/pages", handler: getDeckPages },
  { method: "GET", pattern: "/api/v1/decks/:deckId/progress", handler: getProgress },
  { method: "POST", pattern: "/api/v1/decks/:deckId/progress", handler: saveProgress },
  { method: "GET", pattern: "/api/v1/pages/:pageId", handler: getPage },
];
