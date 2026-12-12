import { DeckReader } from "@/components/deck/DeckReader";
import { ErrorState } from "@/components/ui/States";
import type {
  Deck,
  DeckPages,
  Notebook,
  PageDetail,
  SourceList,
  User,
} from "@/lib/contracts";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

export default async function ExplainLensPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{
    deck?: string;
    page?: string;
    source?: string;
    sourcePage?: string;
  }>;
}) {
  const { workspaceId } = await params;
  const {
    deck: deckIdParam,
    page: pageIdParam,
    source: sourceIdParam,
    sourcePage: sourcePageParam,
  } = await searchParams;

  const [decksResult, sourcesResult, userResult, notebooksResult] = await Promise.all([
    serverApi<Deck[]>(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/decks`),
    serverApi<SourceList>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/sources?limit=100`,
    ),
    serverApi<User>("/api/v1/users/me"),
    serverApi<Notebook[]>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/notebooks`,
    ),
  ]);

  const decks = decksResult.ok ? decksResult.data : [];
  const sources = sourcesResult.ok ? sourcesResult.data.items : [];
  const notebooks = notebooksResult.ok ? notebooksResult.data : [];

  let selectedDeckId = deckIdParam && decks.some((deck) => deck.id === deckIdParam)
    ? deckIdParam
    : null;
  if (!selectedDeckId && sourceIdParam) {
    selectedDeckId =
      decks.find((deck) => deck.source_id === sourceIdParam)?.id ?? null;
  }
  let legacyPage: PageDetail | null = null;
  let pageError: string | null = null;

  // Deep links from the mindmap inspector still use ?page=<page id>.
  if (!selectedDeckId && pageIdParam) {
    const pageResult = await serverApi<PageDetail>(
      `/api/v1/pages/${encodeURIComponent(pageIdParam)}`,
    );
    if (pageResult.ok) {
      legacyPage = pageResult.data;
      selectedDeckId = pageResult.data.deck_id;
    } else {
      pageError = pageResult.error;
    }
  }
  // A `?source=` link without an existing deck opens the create panel with
  // that source preselected instead of silently showing another deck.
  if (!selectedDeckId && !sourceIdParam && decks.length > 0) {
    selectedDeckId = decks[0].id;
  }

  // A `?deck=` id this workspace does not own must not silently fall back to
  // another deck or to the create panel: it is a cross-account or stale link.
  if (
    decksResult.ok &&
    deckIdParam &&
    !sourceIdParam &&
    !decks.some((deck) => deck.id === deckIdParam)
  ) {
    return (
      <ErrorState
        title="解读不存在或无权访问"
        message="该解读不属于当前工作区，或已被删除。请从资料重新生成解读。"
      />
    );
  }

  const deckPagesResult = selectedDeckId
    ? await serverApi<DeckPages>(`/api/v1/decks/${encodeURIComponent(selectedDeckId)}/pages`)
    : null;

  // Q&A citations link back with `?source=<id>&sourcePage=<pdf page>`. Each
  // reader page keeps its original page number in `meta.source_pages`, so the
  // link lands on the real page that citation was excerpted from.
  let initialPageId = legacyPage?.id ?? pageIdParam ?? null;
  const sourcePage = Number(sourcePageParam);
  if (
    !initialPageId &&
    Number.isInteger(sourcePage) &&
    sourcePage > 0 &&
    deckPagesResult?.ok
  ) {
    const pages = deckPagesResult.data.pages;
    const matched = pages.find((page) => {
      const sourcePages = page.meta.source_pages;
      return (
        Array.isArray(sourcePages) &&
        sourcePages.some((value) => Number(value) === sourcePage)
      );
    });
    initialPageId = matched?.id ?? pages[sourcePage - 1]?.id ?? null;
  }

  if (decksResult.ok === false) {
    return (
      <ErrorState
        title="解读列表加载失败"
        message={decksResult.error}
        action={
          <a
            href={`/w/${workspaceId}/explain`}
            className="inline-flex h-9 items-center rounded-sm border border-line bg-surface px-4 text-body text-ink hover:bg-surface-hover"
          >
            重试
          </a>
        }
      />
    );
  }

  if (deckPagesResult && !deckPagesResult.ok) {
    return <ErrorState title="解读加载失败" message={deckPagesResult.error} />;
  }

  return (
    <DeckReader
      workspaceId={workspaceId}
      decks={decks}
      sources={sources}
      initialDeckPages={deckPagesResult?.ok ? deckPagesResult.data : null}
      initialPageId={initialPageId}
      initialSourceId={sourceIdParam ?? null}
      initialSourcePage={
        Number.isInteger(sourcePage) && sourcePage > 0 ? sourcePage : null
      }
      currentUserId={userResult.ok ? userResult.data.id : null}
      loadError={pageError}
      initialNotebooks={notebooks}
    />
  );
}
