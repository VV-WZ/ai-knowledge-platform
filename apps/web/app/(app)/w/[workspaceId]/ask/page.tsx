import { AskLens } from "@/components/workspace/AskLens";
import type { SourceList } from "@/lib/contracts";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

export default async function AskLensPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const sourcesResult = await serverApi<SourceList>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/sources?limit=100`,
  );

  return (
    <AskLens
      workspaceId={workspaceId}
      sources={sourcesResult.ok ? sourcesResult.data.items : []}
      sourcesError={sourcesResult.ok ? null : sourcesResult.error}
    />
  );
}
