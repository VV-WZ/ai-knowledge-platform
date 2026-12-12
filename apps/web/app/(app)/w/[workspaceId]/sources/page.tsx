import { SourceManager, type SourceProgress } from "@/components/sources/SourceManager";
import type { Deck, ReadingProgress, SourceList, Workspace } from "@/lib/contracts";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

export default async function SourcesPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const [workspaceResult, sourcesResult, decksResult] = await Promise.all([
    serverApi<Workspace>(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}`),
    serverApi<SourceList>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/sources?limit=100`,
    ),
    serverApi<Deck[]>(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/decks`),
  ]);

  const decks = decksResult.ok ? decksResult.data : [];
  // One batch request instead of one request per deck, which used to fan out to
  // up to forty API calls on this page.
  const progressResult = await serverApi<{ items: ReadingProgress[] }>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/reading-progress`,
  );
  const progressByDeck = new Map(
    (progressResult.ok ? progressResult.data.items : []).map((progress) => [
      progress.deck_id,
      progress,
    ]),
  );

  const progressBySource: Record<string, SourceProgress | null> = {};
  for (const deck of decks) {
    if (!deck.source_id || progressBySource[deck.source_id] !== undefined) continue;
    const progress = progressByDeck.get(deck.id) ?? null;
    progressBySource[deck.source_id] = {
      deckId: deck.id,
      deckTitle: deck.title,
      percent: progress?.percent ?? 0,
      pageIndex: progress?.page_index ?? 0,
      pageTotal: progress?.total_pages || deck.page_count,
    };
  }

  return (
    <SourceManager
      workspaceId={workspaceId}
      workspaceName={workspaceResult.ok ? workspaceResult.data.name : "当前工作区"}
      initialSources={sourcesResult.ok ? sourcesResult.data.items : []}
      progressBySource={progressBySource}
    />
  );
}
