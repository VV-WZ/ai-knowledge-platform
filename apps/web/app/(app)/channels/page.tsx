import { ModuleUnavailable } from "@/components/shell/ModuleUnavailable";

export const dynamic = "force-dynamic";

export default function ChannelsPage() {
  return (
    <ModuleUnavailable
      title="渠道"
      description="IM 渠道清单、绑定与凭据配置尚未在比赛版迁移。由于拿不到真实的渠道状态，本页不会展示任何“已连接”的示意卡片。"
      endpoints={[
        "GET /api/v1/channels",
        "GET /api/v1/channels/{channel}/bindings",
        "POST /api/v1/channels/{channel}/bindings",
      ]}
    />
  );
}
