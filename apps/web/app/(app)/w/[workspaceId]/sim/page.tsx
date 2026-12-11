import { ModuleUnavailable } from "@/components/shell/ModuleUnavailable";

export const dynamic = "force-dynamic";

export default async function SimLensPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  return (
    <ModuleUnavailable
      title="仿真"
      description="仿真引擎能力、可行性检查与运行记录尚未在比赛版迁移，也没有可用的沙箱。本页不再请求会返回 501 的端点，也不会展示伪造的 loss / accuracy 曲线。"
      endpoints={[
        "GET /api/v1/simulation-engine-capabilities",
        "POST /api/v1/workspaces/{workspace_id}/simulations/feasibility",
        "POST /api/v1/workspaces/{workspace_id}/simulations",
      ]}
      backHref={`/w/${workspaceId}/overview`}
      backLabel="返回工作区总览"
    />
  );
}
