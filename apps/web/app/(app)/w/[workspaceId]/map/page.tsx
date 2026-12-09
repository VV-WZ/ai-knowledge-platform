import { MindmapWorkbench } from "@/components/mindmap/MindmapWorkbench";
import type { Mindmap, MindmapGraph, Notebook } from "@/lib/contracts";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

export default async function MapLensPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ map?: string; node?: string }>;
}) {
  const { workspaceId } = await params;
  const { map: mapParam, node: nodeParam } = await searchParams;
  const [mapsResponse, notebooksResponse] = await Promise.all([
    serverApi<Mindmap[]>(`/api/v1/workspaces/${workspaceId}/mindmaps`),
    serverApi<Notebook[]>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/notebooks`,
    ),
  ]);
  const notebooks = notebooksResponse.ok ? notebooksResponse.data : [];

  if (!mapsResponse.ok) {
    return (
      <MindmapWorkbench
        workspaceId={workspaceId}
        initialMaps={[]}
        initialMapId={null}
        initialGraph={null}
        initialError={`导图列表加载失败：${mapsResponse.error}`}
        initialNotebooks={notebooks}
      />
    );
  }

  const maps = mapsResponse.data;
  const selectedMap =
    (mapParam && maps.find((item) => item.id === mapParam)) || maps[0] || null;
  let initialGraph: MindmapGraph | null = null;
  let initialError: string | undefined;
  if (selectedMap) {
    const graphResponse = await serverApi<MindmapGraph>(
      `/api/v1/mindmaps/${selectedMap.id}/graph`,
    );
    if (graphResponse.ok) {
      initialGraph = graphResponse.data;
    } else {
      initialError = `导图加载失败：${graphResponse.error}`;
    }
  }

  return (
    <MindmapWorkbench
      workspaceId={workspaceId}
      initialMaps={maps}
      initialMapId={selectedMap?.id ?? null}
      initialGraph={initialGraph}
      initialError={initialError}
      initialNotebooks={notebooks}
      initialNodeId={nodeParam ?? null}
    />
  );
}
