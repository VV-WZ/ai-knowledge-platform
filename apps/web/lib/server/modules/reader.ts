import { requireUser } from "@/lib/server/auth";
import {
  setCurrentUser,
  withTransaction,
  type TxSql,
} from "@/lib/server/db";
import { ApiError, jsonResponse } from "@/lib/server/errors";
import { requireUuidParam } from "@/lib/server/modules/common";
import { toIso } from "@/lib/server/serialize";

import { readJsonObject, requireUuid } from "./http";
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
          locator: span.locator ?? {},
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
  const blocks = await tx<BlockRow[]>`
    select id, page_id, type, order_index, content, layout, source_span_id
    from page_blocks
    where page_id in ${tx(pageIds)}
    order by page_id, order_index, created_at
  `;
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
  const revisionCounts = await tx<CountRow[]>`
    select page_id, count(*)::int as count
    from page_revisions
    where page_id in ${tx(pageIds)}
    group by page_id
  `;
  const commentCounts = await tx<CountRow[]>`
    select page_id, count(*)::int as count
    from page_comments
    where page_id in ${tx(pageIds)}
    group by page_id
  `;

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
    await requireWorkspaceMember(tx, user.id, workspaceId);
    return tx.unsafe<DeckRow[]>(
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
    const pages = await tx<PageRow[]>`
      select id, deck_id, workspace_id, order_index, page_type, title, summary,
             speaker_notes, status, evidence_count, version, meta, created_at, updated_at
      from pages
      where deck_id = ${deck.id}
      order by order_index, created_at
    `;
    const progress = await getDeckProgress(tx, user.id, deck.id);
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

export const readerRoutes: ModuleRoute[] = [
  { method: "GET", pattern: "/api/v1/workspaces/:workspaceId/decks", handler: listDecks },
  { method: "GET", pattern: "/api/v1/decks/:deckId", handler: getDeck },
  { method: "GET", pattern: "/api/v1/decks/:deckId/pages", handler: getDeckPages },
  { method: "GET", pattern: "/api/v1/decks/:deckId/progress", handler: getProgress },
  { method: "POST", pattern: "/api/v1/decks/:deckId/progress", handler: saveProgress },
  { method: "GET", pattern: "/api/v1/pages/:pageId", handler: getPage },
];
