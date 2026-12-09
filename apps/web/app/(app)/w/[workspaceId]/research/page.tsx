import { ResearchWorkbench } from "@/components/research/ResearchWorkbench";
import type { ResearchIssueList, SourceList } from "@/lib/contracts";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

export default async function ResearchLensPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const [issuesResponse, sourcesResponse] = await Promise.all([
    serverApi<ResearchIssueList>(`/api/v1/workspaces/${workspaceId}/research/issues`),
    serverApi<SourceList>(`/api/v1/workspaces/${workspaceId}/sources?limit=50`),
  ]);

  const emptyIssues: ResearchIssueList = { items: [], total: 0, status_counts: {} };
  const errors: string[] = [];
  if (!issuesResponse.ok) errors.push(`问题账本加载失败：${issuesResponse.error}`);
  if (!sourcesResponse.ok) errors.push(`资料列表加载失败：${sourcesResponse.error}`);

  return (
    <ResearchWorkbench
      workspaceId={workspaceId}
      initialIssues={issuesResponse.ok ? issuesResponse.data : emptyIssues}
      initialSources={sourcesResponse.ok ? sourcesResponse.data.items : []}
      initialError={errors.length ? errors.join("；") : undefined}
    />
  );
}
