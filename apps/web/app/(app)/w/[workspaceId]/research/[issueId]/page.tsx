import Link from "next/link";

import { ResearchDetail } from "@/components/research/ResearchDetail";
import { buttonClass } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/States";
import type {
  ResearchEvidence,
  ResearchIssue,
  ResearchRevisionList,
  ResearchSearchRun,
  SourceDetail,
} from "@/lib/contracts";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

export default async function ResearchIssuePage({
  params,
}: {
  params: Promise<{ workspaceId: string; issueId: string }>;
}) {
  const { workspaceId, issueId } = await params;
  const issueResponse = await serverApi<ResearchIssue>(`/api/v1/research/issues/${issueId}`);

  if (!issueResponse.ok) {
    return (
      <div className="mx-auto max-w-2xl py-12">
        <ErrorState
          title="问题加载失败"
          message={issueResponse.error}
          action={
            <Link href={`/w/${workspaceId}/research`} className={buttonClass("secondary", "sm")}>
              返回问题账本
            </Link>
          }
        />
      </div>
    );
  }

  const [evidenceResponse, runsResponse, revisionsResponse, sourceResponse] = await Promise.all([
    serverApi<ResearchEvidence[]>(`/api/v1/research/issues/${issueId}/evidence`),
    serverApi<ResearchSearchRun[]>(`/api/v1/research/issues/${issueId}/searches`),
    serverApi<ResearchRevisionList>(`/api/v1/research/issues/${issueId}/revisions`),
    issueResponse.data.source_id
      ? serverApi<SourceDetail>(`/api/v1/sources/${issueResponse.data.source_id}`)
      : Promise.resolve(null),
  ]);

  const errors: string[] = [];
  if (!evidenceResponse.ok) errors.push(`证据矩阵加载失败：${evidenceResponse.error}`);
  if (!runsResponse.ok) errors.push(`检索历史加载失败：${runsResponse.error}`);
  if (!revisionsResponse.ok) errors.push(`历史版本加载失败：${revisionsResponse.error}`);

  return (
    <ResearchDetail
      workspaceId={workspaceId}
      initialIssue={issueResponse.data}
      initialEvidence={evidenceResponse.ok ? evidenceResponse.data : []}
      initialRuns={runsResponse.ok ? runsResponse.data : []}
      initialRevisions={revisionsResponse.ok ? revisionsResponse.data.items : []}
      sourceTitle={sourceResponse?.ok ? sourceResponse.data.title : null}
      initialError={errors.length ? errors.join("；") : undefined}
    />
  );
}
