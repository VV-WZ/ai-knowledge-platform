import { ModuleUnavailable } from "@/components/shell/ModuleUnavailable";

export const dynamic = "force-dynamic";

export default function DatasetsPage() {
  return (
    <ModuleUnavailable
      title="数据集资源中心"
      description="数据集目录、筛选、收藏与详情页依赖的接口尚未在比赛版实现。本页不再发起会返回 501 的请求，也不填充示例数据集。"
      endpoints={[
        "GET /api/v1/datasets",
        "GET /api/v1/datasets/{dataset_id}",
        "POST /api/v1/datasets/{dataset_id}/bookmark",
      ]}
    />
  );
}
