import { ModuleUnavailable } from "@/components/shell/ModuleUnavailable";

export const dynamic = "force-dynamic";

export default async function ResearchLensPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  return (
    <ModuleUnavailable
      title="研究 · 问题账本"
      description="研究问题、证据矩阵、更新候选与检索记录尚未在比赛版迁移。本页不再发起会返回 501 的请求，也不会用示例问题填充账本。"
      endpoints={[
        "GET /api/v1/workspaces/{workspace_id}/research/issues",
        "GET /api/v1/research/issues/{issue_id}/evidence",
        "POST /api/v1/workspaces/{workspace_id}/research/issues/extract",
      ]}
      backHref={`/w/${workspaceId}/overview`}
      backLabel="返回工作区总览"
    />
  );
}
