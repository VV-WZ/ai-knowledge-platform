import { ModuleUnavailable } from "@/components/shell/ModuleUnavailable";

export const dynamic = "force-dynamic";

export default function MemoryPage() {
  return (
    <ModuleUnavailable
      title="长期记忆"
      description="三层记忆（事件 / 事实 / 画像）与整理预览、锁定、导出都还没有在比赛版迁移。侧边栏仍保留入口，但这里会明确说明未开放，而不是先渲染骨架再报 501。"
      endpoints={[
        "GET /api/v1/memory/overview",
        "GET /api/v1/memory/events",
        "GET /api/v1/memory/facts",
        "GET /api/v1/memory/profile",
        "POST /api/v1/memory/consolidate/preview",
      ]}
    />
  );
}
