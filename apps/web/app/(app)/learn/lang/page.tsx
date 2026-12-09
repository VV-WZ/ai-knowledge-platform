import { GapPage } from "@/components/shell/GapPage";
import { GLOBAL_GAPS } from "@/lib/gaps";

export const dynamic = "force-dynamic";

export default function LearnLangPage() {
  return (
    <GapPage
      eyebrow="D 沉淀 / 学习中心"
      title="外语学习"
      description="从单词、语法、阅读、翻译到听力、口语、写作与间隔复习的完整闭环。"
      gap={GLOBAL_GAPS.learnLang}
      expectations={[
        "学习卡片与间隔复习队列",
        "错题类型、复习紧迫度与掌握度统计",
        "与工作区资料联动的阅读与翻译练习",
      ]}
    />
  );
}
