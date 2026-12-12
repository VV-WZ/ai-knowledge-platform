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
  const progressEntries = await Promise.all(
    decks
      .filter((deck) => Boolean(deck.source_id))
      .slice(0, 40)
      .map(async (deck) => {
        const response = await serverApi<ReadingProgress>(
          `/api/v1/decks/${encodeURIComponent(deck.id)}/progress`,
        );
        return {
          deck,
          progress: response.ok ? response.data : null,
        };
      }),
  );

  const progressBySource: Record<string, SourceProgress | null> = {};
  for (const { deck, progress } of progressEntries) {
    if (!deck.source_id || progressBySource[deck.source_id] !== undefined) continue;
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
