import { AskLens } from "@/components/workspace/AskLens";
import type { Notebook, SourceList } from "@/lib/contracts";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

export default async function AskLensPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const [sourcesResult, notebooksResult] = await Promise.all([
    serverApi<SourceList>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/sources?limit=100`,
    ),
    serverApi<Notebook[]>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/notebooks`,
    ),
  ]);

  return (
    <AskLens
      workspaceId={workspaceId}
      sources={sourcesResult.ok ? sourcesResult.data.items : []}
      sourcesError={sourcesResult.ok ? null : sourcesResult.error}
      initialNotebooks={notebooksResult.ok ? notebooksResult.data : []}
    />
  );
}
