import { LensPlaceholder } from "@/components/workspace/LensPlaceholder";
import { LENS_GAPS } from "@/lib/gaps";

export const dynamic = "force-dynamic";

export default async function AskLensPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  return (
    <LensPlaceholder
      workspaceId={workspaceId}
      title="问答"
      description="问什么答什么：先直接回答，再给一个例子或公式，每条关键事实附带可点击来源。"
      gap={LENS_GAPS.ask}
      expectations={[
        "范围 chip：当前页面 / 当前工作区 / 知识库 / 联网搜索",
        "SSE 流式回答与随时停止",
        "引用卡：来源标题、页码、摘录、置信度",
        "回答动作：保存到笔记 / 加入导图提案 / 创建研究问题",
      ]}
    />
  );
}
