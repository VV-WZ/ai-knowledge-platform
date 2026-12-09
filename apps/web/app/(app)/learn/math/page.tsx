import { GapPage } from "@/components/shell/GapPage";
import { GLOBAL_GAPS } from "@/lib/gaps";

export const dynamic = "force-dynamic";

export default function LearnMathPage() {
  return (
    <GapPage
      eyebrow="D 沉淀 / 学习中心"
      title="数学学习"
      description="长期学习的数学辅助：分步推导、公式联系图与错误推导纠正。"
      gap={GLOBAL_GAPS.learnMath}
      expectations={[
        "上一步 / 下一步 / 自动播放；每步解释用了什么定理",
        "公式之间的前置 / 依赖 / 推导关系",
        "错误推导精确定位到错误步骤并解释原因",
      ]}
    />
  );
}
