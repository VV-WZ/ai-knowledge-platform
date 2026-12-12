# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

大学生与研究生（个人研究者为主），在课程论文、开题、组会与比赛场景下需要读懂一篇或多篇论文/教材，并把理解沉淀成可复用的笔记与结论。小组协作属于次要场景。

## Product Purpose

「知研——可溯源 AI 文献研读与知识管理平台」。把一份资料变成可阅读、可提问、可追问、可沉淀的工作区：PDF 上传后先做页级文本解析与证据锚点（`source_span`），再基于锚点生成解读页、知识图谱与带引用的问答，最后把结论收进笔记。成功意味着：用户读到的每一句结论都能一键回到原文那一页。

## Positioning

引用必然绑定真实原文位置：每条引用都指向具体的资料页与文本区间，点击可跳到对应页并高亮。没有模型 Key 时明示「演示模式」，且明确区分「回答由片段拼装」与「引用来自真实检索结果」。一个没有做页级锚点的同类产品无法诚实地复制这一点。

## Operating Context

- 使用设备：桌面浏览器为主（1440×900 验收基线），1024×768 平板与移动端为降级场景。
- 研读节奏：上传 → 生成解读 → 逐页阅读/翻页 → 就当前页提问 → 把关键结论存进笔记 → 在知识图谱里看概念关系。
- 材料形态：学术论文 PDF 为主，辅以 TXT / MD。单文件上限 25 MB。
- 交付节奏：比赛评审需要现场演示与截图，因此界面必须在无网络波动、无 Key 的情况下仍能展示完整链路（演示模式）。

## Capabilities and Constraints

- 已实现：工作区、资料上传/解析、PPT 式解读页阅读器、页级原文摘录、带引用问答、知识图谱（结构化/自由）、笔记与块编辑、研究问题账本、设置与就绪矩阵。
- 技术约束：Next.js 16 + Supabase + RLS；零额外托管成本；比赛截止 2026-12-25。
- 数据诚实性约束：接口不可用时展示错误态而非空态，不展示推测出来的进度、指标或内容。
- 未定项：是否引入除靛蓝外的主色（见 `DESIGN.md` 附录 A2）待产品确认。

## Brand Commitments

- 名称：知研。宣传语方向：可溯源、能回到原文的 AI 研读。
- 保留蓝发 AI 老师吉祥物（`TeacherMascot`），但克制使用：首屏引导、空状态、助手入口三处，不进入对话消息流、不做全屏动画。
- 语气：解释性、克制、不夸张；不使用「10 倍提效」「99.9% 准确」这类未经验证的指标。

## Evidence on Hand

- 页面与路由清单：`competition/screenshots/design-baseline/routes.txt`。
- 线上实拍截图 28 张（工作台、总览、资料、解读、阅读器、问答、笔记、导图、响应式）：`competition/screenshots/design-baseline/*.png`。
- 令牌快照：`competition/screenshots/design-baseline/tailwind.config.snapshot.ts`、`globals.snapshot.css`。
- 设计基线说明：`competition/screenshots/design-baseline/index.md`。
- 不存在的证据（不得编造）：用户量、留存、性能基准、客户 logo、用户证言。

## Product Principles

1. **结论必须可回溯**：任何 AI 产出都附带可点击的来源位置，找不到来源就标注为推断。
2. **不伪装**：演示模式、解析中、失败、未配置各有独立视觉，不用同一种灰字模糊过去。
3. **阅读优先**：阅读器与问答页让内容占屏幕，界面元素只在需要时出现。
4. **真实数据驱动 UI**：能用真实接口就不做假数据，接口缺失就明确说明缺什么。
5. **零成本可交付**：所有设计决策不得引入新的付费托管或外部依赖。

## Accessibility & Inclusion

- 目标：键盘可达（每个交互元素有 `:focus-visible`）、正文对比度 ≥4.5:1、尊重 `prefers-reduced-motion` 与 `prefers-contrast: more`。
- 已知缺口：大量 24–28px 图标按钮低于 40px 触控目标；9–10px 文字低于可读下限。详见 `design-audit.md`。
