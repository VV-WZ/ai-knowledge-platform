# 设计审查报告（design-audit）

> 分支 `design-skills-integration`，基线 `ui-redesign@c5808b9`，审查落点 `0c011dd`。
> **本轮不改任何页面代码**，只做研究、审查与规范沉淀。配套规范见同目录 [DESIGN.md](DESIGN.md)，产品事实见 [PRODUCT.md](PRODUCT.md)。
> 审查对象：工作台首页、资料管理、智能阅读器、AI 文献问答、知识图谱、笔记、用户设置。
> 工具：Hallmark 2.0.0 `scripts/sloplint.mjs`（实跑）、Impeccable `impeccable context`（实跑）、Open Design `craft/*`（只读查阅）、Taste（**本轮未运行**，见 §1.3）。

---

## 1. 方法与工具实测

### 1.1 扫描命令与口径

```powershell
node .trae/skills/hallmark/scripts/sloplint.mjs "<路径>" --scope app
```

- 17 个扫描目标，覆盖 49 个 tsx 文件（含页面与其组合组件）。
- 扫描的是**工作树**状态：`0c011dd` + 未提交的 18 个改动文件（`git diff --stat` 显示 +2623/−1328）。因此结果比`design-baseline` 截图对应的线上版本（`c5808b9`）更新，两者不完全同源。
- 汇总：**59 FAIL / 4 REFLEX / 18 WARN**。

### 1.2 逐目标真实输出（已省略重复行，未改写结论）

| 目标 | FAIL | REFLEX | WARN | 结论 |
| --- | --- | --- | --- | --- |
| `app/(app)/w`（工作台首页 + overview） | 5 | 0 | 0 | 有 FAIL |
| `app/(app)/w/[workspaceId]/overview` | 2 | 0 | 0 | 有 FAIL |
| `app/(app)/w/[workspaceId]/sources`（页面壳） | 0 | 0 | 0 | clean |
| `components/sources` | 2 | 1 | 3 | 有 FAIL |
| `app/(app)/w/[workspaceId]/explain`（页面壳） | 0 | 0 | 0 | clean |
| `components/deck` | 20 | 0 | 8 | **最差** |
| `app/(app)/w/[workspaceId]/ask`（页面壳） | 0 | 0 | 0 | clean |
| `components/workspace/AskLens.tsx` | 3 | 1 | 1 | 有 FAIL |
| `app/(app)/w/[workspaceId]/map`（页面壳） | 0 | 0 | 0 | clean |
| `components/mindmap` | 6 | 0 | 1 | 有 FAIL |
| `app/(app)/w/[workspaceId]/notes`（页面壳） | 0 | 0 | 0 | clean |
| `components/notebook` | 11 | 0 | 3 | 有 FAIL |
| `app/(app)/settings` | 0 | 0 | 0 | clean |
| `components/shell` | 9 | 1 | 2 | 有 FAIL |
| `components/ui` | 1 | 1 | 0 | 有 FAIL |
| `app/(app)/layout.tsx` | 0 | 0 | 0 | clean |
| `app/page.tsx`（首页） | 0 | 0 | 0 | clean，但见下 |

**关于「首页已返回 clean」**：`apps/web/app/page.tsx` 只有 6 行，内容是 `redirect("/w")`。它 clean 是因为页面上没有任何视觉元素，**不构成对任何真实页面的通过结论**。同理，`sources` / `explain` / `ask` / `map` / `notes` 这五个 `page.tsx` 都是「取数 + 传给组件」的薄壳，clean 也不代表页面 clean——真正的 UI 全在 `components/*` 里，必须扫组件目录。

**关于 `settings` 返回 clean**：设置页的眉标「E 连接与管理 / 可搜索的控制平面」是通过 `PageHeader` 的 `eyebrow` prop 传入的（`app/(app)/settings/page.tsx:39-47`），sloplint 的静态扫描看不到跨组件组合后的 `<h1>` 前文，因此漏判。**结论：sloplint 是下限守卫，不是审查本身。**

关键原始命中（节选，未改动文字）：

```
components/deck/DeckReader.tsx
  FAIL 10a :402 transition-all on <div class="h-full rounded-full bg-signal t…">
  FAIL 54 :499 eyebrow "解读工作台" before <h1> (uppercase, tracked 0.18em at 10px)
  FAIL 63 :487 middle-dot meta string "← → 翻页 · F 全屏 · 目录随阅读自动定位"
  FAIL 67 :422 "原文 p." uppercase at 9px tracked 0.14em
components/deck/DeckBlock.tsx
  FAIL 67 ×6（正文/引用/公式/source p./图表/兜底 六处 10px 大写追踪）
components/notebook/NotebookWorkbench.tsx
  FAIL 67 ×9（9px/10px 大写追踪：分隔线、投放区、文献来源、引用证据、卡片构成…）
  WARN 28a :181 lazy-loaded first image (likely LCP)
components/mindmap/layout.ts（未被 sloplint 覆盖的 CSS 取值缺陷）
  rgb(var(--iris)) 等 9 处非法颜色表达式
components/shell/Sidebar.tsx
  FAIL 10a :266 transition-[width]
  FAIL 67 :40 "Research Workspace" uppercase at 10px tracked 0.12em
components/ui/ProgressBar.tsx
  FAIL 10a :51 transition-[width]
```

### 1.3 未运行 / 未验证项

| 项 | 原因 | 处理 |
| --- | --- | --- |
| Taste skill（4 步取色/排版/品味分析） | 依赖 Playwright MCP，本轮未加载 | **待 TRAE 重启后补做**，产出 `{domain}.md` / `{domain}.json` 后回填本文件 §1.3 |
| Impeccable `shot`（渲染截图比对） | 需要 dev server + 浏览器 | 逐页改版时每页改完跑一次 |
| Open Design daemon | 未连通 | 只读使用 `resources\open-design\craft\*`（`anti-ai-slop.md`、`typography.md`、`state-coverage.md`）与 `design-systems\*` 目录作参照 |
| 知识图谱真实渲染 | 基线截图 `17-knowledge-map.png` 捕获的是「导图加载中」占位态 | 本轮只能做代码级审查；渲染层视觉待有数据后补拍 |

### 1.4 `impeccable context` 输出

```json
{"projectRoot":"D:\\快速入门\\apps\\web","repoRoot":"D:\\快速入门","hasVisualImplementation":true}
```

同时返回 `NO_PRODUCT_MD`（无 PRODUCT.md，但已存在视觉实现）。本轮已按给定产品事实补齐 `PRODUCT.md`，未编造任何数字、证言或客户名单；下一次运行 `context` 应不再报该项。

---

## 2. 系统级问题（跨页，先改这些再逐页改）

| # | 问题 | 级别 | 反 AI 模板感 | 依据 | 预期改进 |
| --- | --- | --- | --- | --- | --- |
| S1 | 主色 `--primary #4f46e5` 与 `--iris #6366f1` 正是默认 Tailwind indigo。Open Design `craft/anti-ai-slop.md:18-22` 把它列为 **P0 级 AI 痕迹**（"exactly `#6366f1`, `#4f46e5` … Indigo is the textbook AI tell"） | P1 | **是（系统级最强信号）** | `globals.css:31-32,54`；`anti-ai-slop.md:18-22` | **决策（2026-12-13）：保留靛蓝是有意决策，不换色。** 令牌名与取值一律不动，`DESIGN.md` 的颜色章节继续以 `#4f46e5` / `#6366f1` 为准；本条不再作为待施工项，后续审查不得据此改色。 |
| S2 | 字号令牌未落地：**612 处** `text-[Npx]` 任意值，**52 个文件** | P1 | 是（无级差的字号堆叠是模板感来源） | `Select-String 'text-\[[0-9]' -AllMatches` 统计 | 全部换成 8 档 `text-*`，最小 11px |
| S3 | 大写 + 追踪字距的「眉标 / 标签」遍布全站：全站 `uppercase` **56 处 / 29 文件**，sloplint 判为 `FAIL 54/67` 的 **35 处** | P1 | **是**（Hallmark Floor 第 9 条明令禁止） | §1.2 原始命中 + `Select-String 'uppercase'` | 去掉 `uppercase` 与 `tracking-*`，11–12px 正常大小写 |
| S4 | 中文标题使用负字距且行高低于 CJK 下限（32/40 = 1.25） | P1 | 是（中文行贴行是最典型的「机器排版」） | `globals.css:200`、`ui/PageHeader.tsx:37`（`tracking-tight` + `leading-tight`）；`craft/typography.md:40-56` | 中文标题字距归 0、行高 ≥1.3（32→44px） |
| S5 | 中点点号拼接元信息（`·`）7 处 | P2 | 是（Hallmark Floor 第 10 条） | sloplint `FAIL 63`：`DeckReader:487/818`、`AskLens:678/692`、`MindmapWorkbench:983`、`CommandPalette:240/241` | 换行、竖线或分列 |
| S6 | 玻璃遮罩 `backdrop-blur-[1px]` 13 处 | P2 | 是 | sloplint `WARN 29` | 遮罩用纯色 `bg-ink/30`；仅顶栏保留 `blur(8px)` |
| S7 | 1px 边框 + `shadow-xl/2xl` 并存 3 处 | P2 | 是 | sloplint `WARN F24` | 二选一，统一 `shadow-modal` |
| S8 | 按钮手写化：4 处页面级按钮不走 `buttonClass`，高度 28/32/36 混用 | P1 | 是 | `SourceManager.tsx:468,598,684,691`；`AskLens.tsx:707`；`DeckReader.tsx:521,636`；`NotebookDock.tsx:93` | 统一 `buttonClass`，一屏一个主按钮 |
| S9 | 触控目标过小：24–28px 图标按钮大量存在 | P2 | 否（是工程问题） | `AskLens.tsx:840,850`、`SourceManager.tsx:645,782`、`DeckReader.tsx:691,742` | ≥32px（桌面）/40px（移动） |
| S10 | 两套视觉规范并存且互相冲突：`docs/design/visual-spec.md`（`--ink #101826`、`--signal #2A9D8F`、宋体标题）vs `globals.css`（`--ink #111827`、`--primary #4f46e5`、无衬线） | P1 | — | `docs/design/visual-spec.md:27-37,92-104` | 把 `visual-spec.md` 降级为历史文档并指向 `DESIGN.md` |
| S11 | 卡片套卡片 4 处 | P1 | **是**（Hallmark Floor 第 11 条明令禁止） | 见各页 P1 条目 | 改用发丝线 / 底色差一级 / 缩进 |
| S12 | 空状态文案质量高于主路径：多处只有「暂无内容」类占位 | P3 | 是 | `DeckReader.tsx:517`、`NotebookWorkbench.tsx:1809` | 按 `state-coverage.md:51-60` 补「首次使用 / 无结果 / 已清空」三类 |

---

## 3. 逐页审查

优先级定义：**P0** 正确性缺陷（功能/渲染错误）· **P1** 系统一致性/可读性/品牌偏离 · **P2** 打磨项 · **P3** 建议项。

### 3.1 工作台首页 `/w`

证据：`01-回归测试甲-workbench.png`（空态实拍）、`02-workspace-overview.png`、`app/(app)/w/page.tsx`。

| # | 问题 | 级别 | 反模板 | 依据 | 预期改进 |
| --- | --- | --- | --- | --- | --- |
| W1 | 同一屏出现三个「上传资料」主按钮（英雄区、上传卡、空状态各一） | P1 | 是 | `w/page.tsx:119`、`:278`、`:417` | 只保留英雄区一个 `primary`；上传卡改 `secondary`，空状态改 `ghost` |
| W2 | 眉标 `WORKSPACE / 12月12日星期六`：10px 大写 + 0.16em 追踪 + 斜杠 | P1 | **是** | `w/page.tsx:88-93`；sloplint `FAIL 67 :89` | 删除眉标，日期并入副标题或右上角 12px `--faint` |
| W3 | 统计项标签 10px 大写 0.08em，与正文同级竞争 | P2 | 是 | `w/page.tsx:392`；sloplint `FAIL 67 :392` | 12px 正常大小写 `--muted`，数字用 14px 等宽 |
| W4 | 三个区块同构：`border + divide-y` 列表卡连排（继续阅读 / 最近资料 / 我的工作区） | P1 | **是** | `w/page.tsx:205`、`:250`、`:302`；截图 `01` 下半屏 | 至少一个区块改为无边框列表（只留发丝线），一个改为表格，形成密度差 |
| W5 | 「三步开始」内的吉祥物提示块是卡片套卡片 | P1 | 是 | `w/page.tsx:471`（`bg-surface-subtle` 圆角块嵌在 `Card` 内） | 改为左缩进 + 无底色，或移到空状态右上角 |
| W6 | 空态与「我的工作区」并排时首屏承载了两套引导（建工作区 + 三步开始 + 吉祥物） | P2 | 是 | 截图 `01` 右侧整列 | 空态只留一条主路径：模板选择 + 一个主按钮，其余折叠 |
| W7 | 元信息用 `·` 连接（`活动类型 · 工作区名`） | P3 | 是 | `w/page.tsx:499,538,578` | 竖线或分列 |
| W8 | 容器宽度四套混用：1400×3 / 1440×6 / 1600×1 / 1720×1 | P3 | 否 | `w/page.tsx:84`、`SourceManager.tsx:424`、`settings:37`、`WorkspaceChrome:37,45`、`DeckReader:535` | 收敛到 `DESIGN.md` §6 的三个容器令牌 |
| W9 | 列表行右侧 chevron 位移 `group-hover:translate-x-0.5` 无 `motion-reduce` 变体 | P2 | 否 | `w/page.tsx:509,546,590`；sloplint `FAIL 27 :506` | 加 `motion-reduce:transition-none` 或去掉位移 |

### 3.2 资料管理 `/w/[id]/sources`

证据：`18-sources-search.png`、`19-sources-filter-sort.png`、`components/sources/SourceManager.tsx`。

| # | 问题 | 级别 | 反模板 | 依据 | 预期改进 |
| --- | --- | --- | --- | --- | --- |
| M1 | 4 张统计卡横排（资料总数/已解析/阅读中/占用空间），与工作台首页的 `dl` 统计行是两套实现 | P2 | **是**（通用仪表盘指标条） | `SourceManager.tsx:488-512`；截图 `19` | 二选一并全局统一；建议保留 `dl` 行内统计，去掉独立卡 |
| M2 | 未使用 `buttonClass`：上传按钮 `h-9 bg-signal`、清空按钮 `h-8`、卡内动作 `h-7` | P1 | 是 | `SourceManager.tsx:468`、`:598`、`:684`、`:691` | 全部改 `buttonClass`，尺寸只留 32/36/44 |
| M3 | 组件内完全没有 `:focus-visible` | P1 | 否 | sloplint `FAIL 26a :1` | 复用 `focus-ring` 类 |
| M4 | 拖拽遮罩：`backdrop-blur-[1px]` + `shadow-2xl` + `border-2 dashed` 三重叠 | P2 | 是 | `SourceManager.tsx:814-815`；sloplint `WARN 29/F24` | 纯色遮罩 + 单一边框，去阴影 |
| M5 | 上传队列浮层 `shadow-xl` + 1px 边框 | P2 | 是 | `SourceManager.tsx:824`；sloplint `WARN F24` | 改 `shadow-modal` 去边框 |
| M6 | 筛选条三套控件混排（搜索框 label、胶囊、原生 select） | P2 | 是 | `SourceManager.tsx:514-570`；截图 `19` | 统一 32px 高、8px 圆角；select 换自定义下拉 |
| M7 | 文案 9px 出现 4 次（文件扩展名、大小胶囊、文件名、进度） | P2 | 否 | `SourceManager.tsx:635,653,739,764` | 提到 11px |
| M8 | 卡片视图在只有 1 份资料时形成 3 列空白网格 | P3 | 是 | 截图 `19` | 少于 3 项时用列表视图兜底 |
| M9 | 空态已有「暂无资料 / 无匹配」两分支（做得好），但无「清空筛选」主 CTA | P3 | 否 | `SourceManager.tsx:581-614` | 无结果分支直接给主按钮 |
| M10 | `README` 式说明文字「支持 PDF / TXT / MD，单文件 25 MB」与拖拽提示重复出现 | P3 | 是 | `SourceManager.tsx:444`、`:818` | 说明只留一处 |

### 3.3 智能阅读器 `/w/[id]/explain`

证据：`05-reader-1440.png`、`06-reader-three-columns-1440.png`、`27-reader-1024x768.png`、`components/deck/*`。

| # | 问题 | 级别 | 反模板 | 依据 | 预期改进 |
| --- | --- | --- | --- | --- | --- |
| R1 | **1440px 四栏全开时正文栏只剩约 488px**，低于「正文 ≥560px」下限 | P1 | 否 | `DeckReader.tsx:108-109`（目录 272 + 问答 356）、`:535`、`:768`；算式 `1440−264−272−4−356−56 = 488` | <1600px 自动收起问答面板；正文栏设 560px 下限 |
| R2 | 一屏 4 层字号（27/12/11/9），目录与块标签全在 9–11px | P1 | 是 | `DeckReader.tsx:422,461,487`；`DeckBlock.tsx:75,95,122,149,155,170` | 按 `DESIGN.md` §11 改为 16/13/12/11 四档 |
| R3 | 块级标签与「原文 p.N」全部 10px 大写追踪 | P1 | **是** | sloplint `FAIL 54/67` 共 10 处（`DeckReader` 4 + `DeckBlock` 6） | 11px 正常大小写 |
| R4 | 目录项用三条横线伪造「页面缩略图」 | P2 | **是**（装饰性几何） | `DeckReader.tsx:451-458` | 要么真缩略图，要么只留页码 |
| R5 | 进度条 `transition-all` + `width` 动画，两处 | P1 | 否 | `DeckReader.tsx:403`、`:647`；sloplint `FAIL 10a` | `transform: scaleX()` |
| R6 | 眉标「解读工作台」10px 大写 0.18em | P1 | 是 | `DeckReader.tsx:499`；sloplint `FAIL 54` | 删除，直接进 H1 |
| R7 | 底部提示 `← → 翻页 · F 全屏 · 目录随阅读自动定位` 用中点拼接 | P2 | 是 | `DeckReader.tsx:487`；sloplint `FAIL 63` | 分列或竖线 |
| R8 | 顶部控制条 12 个控件横排，含两个隐藏/常显重复的「AI」入口 | P2 | 是 | `DeckReader.tsx:538-643`（收藏、全屏、AI、页码、切换、新建、标签…） | 上限 8 个，其余进「更多」 |
| R9 | 三个遮挡层都用 `backdrop-blur` | P2 | 是 | `DeckReader.tsx:683,1032,1067`；sloplint `WARN 29` ×3 | 改纯色 |
| R10 | 「原文摘录」与正文都是 `--surface` 卡，层次只靠淡紫底与 1px 边框 | P2 | 是 | `DeckReader.tsx:803`；截图 `05` | 摘录块改为 `--surface-subtle` + 左边框，不与正文同权重 |
| R11 | `CommentsPanel` / `RevisionsPanel` / `EvidencePanel` / `ZoomModal` 各有一个 10px 大写眉标 | P2 | 是 | sloplint `FAIL 54/67`：`CommentsPanel:101`、`RevisionsPanel:62`、`EvidencePanel:48`、`ZoomModal:41` | 统一为 12px 正常大小写标题 |
| R12 | 空态只有「暂无可展示的解读页面。」一句 | P3 | 是 | `DeckReader.tsx:517` | 补一句为什么 + 主按钮 |
| R13 | 1024×768 下目录与正文挤压（`27-reader-1024x768.png`） | P2 | 否 | 截图 `27` | 1024 断点目录默认收起为抽屉 |

### 3.4 AI 文献问答 `/w/[id]/ask`

证据：`14-ask-answer-citation.png`、`15-ask-saved-to-note.png`、`components/workspace/AskLens.tsx`、`components/deck/ReaderAskPanel.tsx`。

| # | 问题 | 级别 | 反模板 | 依据 | 预期改进 |
| --- | --- | --- | --- | --- | --- |
| Q1 | 引用卡内再套一层 `bg-surface` 引用块（卡中卡） | P1 | **是** | `AskLens.tsx:873`（外卡）+ `:890`（内引用块 `bg-surface`） | 内层只用左边框 + 底色差一级 |
| Q2 | 底部输入区提示 9px + 两个 `·` | P2 | 是 | `AskLens.tsx:692-694`、`:678`；sloplint `FAIL 63` ×2 | 12px，竖线分隔 |
| Q3 | 「引用证据 · 真实检索结果」9px 大写 0.12em | P2 | 是 | `AskLens.tsx:867`；sloplint `FAIL 67` | 12px 正常大小写 |
| Q4 | 空态是 3 张并排建议问题卡（标准 AI 模板三卡） | P2 | **是** | `AskLens.tsx:505-518` | 改为一行可点的示例问题文本，或按当前资料真实生成 1 条 |
| Q5 | 提交按钮 `bg-signal` 手写、高 32px，与 `Button md` 36px 不一致 | P1 | 是 | `AskLens.tsx:707` | 走 `buttonClass("primary","md")` |
| Q6 | 无 `:active` 态 | P2 | 否 | sloplint `REFLEX 26b :1` | 补按下态 |
| Q7 | 演示模式横幅字号 10px，是本页最重要的信任信息却最弱 | P1 | 否 | `AskLens.tsx:823-829` | 标题 13px/600，正文 12px |
| Q8 | 120 秒超时、Enter/Shift+Enter 只写在 9px 灰字里，无超时状态视觉 | P2 | 否 | `AskLens.tsx:692-694`；`state-coverage.md:91-105` | 超时后独立状态：保留问题 + 重试按钮 |
| Q9 | 取消按钮仅在 `loading` 时出现且 28px 高 | P2 | 否 | `AskLens.tsx:695-703` | 32px，生成中常显 |
| Q10 | 历史条目时间用 9px 等宽 | P2 | 否 | `AskLens.tsx:401` | 11px |

### 3.5 知识图谱 `/w/[id]/map`

证据：`17-knowledge-map.png`（**仅加载态**）、`17a/17b`（创建面板）、`components/mindmap/*`。

| # | 问题 | 级别 | 反模板 | 依据 | 预期改进 |
| --- | --- | --- | --- | --- | --- |
| G0 | **关系线颜色取值非法**：`rgb(var(--iris))`，而 `--iris` 是 hex `#6366f1`，`rgb(#6366f1)` 是无效 CSS，9 种关系色全部失效 | **P0** | 否（但导致「无颜色」的图谱） | `components/mindmap/layout.ts:183-193` vs `globals.css:54` | 改 `rgb(var(--iris-rgb))` 等 9 处；颜色输出后立即补一张渲染截图 |
| G1 | 节点 = 圆角 12px 卡 + 左侧 3px 彩色条，正是 anti-ai-slop 第 5 条点名的「AI 仪表盘块」形状 | P1 | **是** | `MindmapCanvas.tsx:493-501`；`anti-ai-slop.md:33-35` | 允许作为图谱专用形状（见 DESIGN.md §13），但其他页面禁止复用；或换类型图标 |
| G2 | 节点类型标签 9px 大写追踪 | P1 | 是 | `MindmapCanvas.tsx:503-510`；sloplint `FAIL 67 :503` | 11px 正常大小写 |
| G3 | 画布组件无 `:focus-visible`，键盘无法遍历节点 | P1 | 否 | sloplint `FAIL 26a :1` | 节点加 `tabIndex` + 焦点环 |
| G4 | `animate-pulse` 无 `motion-reduce` 变体 | P2 | 否 | `MindmapWorkbench.tsx:889`；sloplint `FAIL 27` | 加变体 |
| G5 | 操作提示 `拖拽画布平移 · 滚轮缩放 · Enter 同级 · Tab 子级 …` 长串中点 | P2 | 是 | `MindmapWorkbench.tsx:983`；sloplint `FAIL 63` | 拆成两行或键盘提示面板 |
| G6 | 「收藏节点」「关系线」等分组标题大写 | P2 | 是 | `MindmapWorkbench.tsx:1082,1225`；sloplint `FAIL 67` | 正常大小写 |
| G7 | 所有关系线统一虚线 `5 4`，线型不承载语义 | P2 | 否 | `MindmapCanvas.tsx:402` | 按 DESIGN.md §13 线型表区分 |
| G8 | 节点固定 196×62，标题两行截断，长中文标题信息丢失 | P3 | 否 | `layout.ts:3-6` | 提供 `title` 全文 + 悬停浮层 |
| G9 | 基线截图只捕获加载态，渲染层从未被视觉验收 | P2 | — | `17-knowledge-map.png` | 有数据后补拍 1440/1024 各一张 |

### 3.6 笔记 `/w/[id]/notes` + `/notebooks`

证据：`13-notes-notebook-ready.png`、`16-note-with-source.png`、`components/notebook/*`。

| # | 问题 | 级别 | 反模板 | 依据 | 预期改进 |
| --- | --- | --- | --- | --- | --- |
| N1 | 两层卡片：章节 `section` 有边框底色，内部每张笔记卡再各有边框 | P1 | **是** | `NotebookWorkbench.tsx:1503-1508`（章节卡）+ `:1539`（块卡） | 章节改为无边框小标题 + 发丝线 |
| N2 | 章节标题 15px 与卡片标题 15px 同级，层级失效 | P1 | 是 | `NotebookWorkbench.tsx:1525` | 章节 20px / 卡片 15px |
| N3 | 9px 标签 6 处、10px 6 处（分隔线/投放区/Q/A/条数…） | P1 | 是 | sloplint `FAIL 67` ×9：`:114,217,223,408,457,1599,1673,1731,1790` | 全部 ≥11px，去掉大写 |
| N4 | 拖放入口只支持鼠标拖拽，无键盘/按钮等价路径 | P2 | 否 | `NotebookWorkbench.tsx:1486-1502`（仅 `onDragOver/onDrop`） | 每个卡片加「收藏到笔记」按钮 |
| N5 | `NotebookDock` 用 `transition-all` + `scale(1.01)` | P2 | 否 | `NotebookDock.tsx:36-39`；sloplint `FAIL 10a/27` | 只过渡 `border-color`、`background-color`；缩放用 `transform` + `motion-safe` |
| N6 | 首屏图片无 `fetchpriority`，可能是 LCP | P2 | 否 | `NotebookWorkbench.tsx:181`；sloplint `WARN 28a` | 加 `fetchpriority="high"` 或用文字占位替代 |
| N7 | 「分隔线」块带 9px 文字标签 | P3 | 是 | `NotebookWorkbench.tsx:457` | 只画线，不加字 |
| N8 | 搜索结果块与主列表同权重同样式 | P3 | 是 | `NotebookWorkbench.tsx:1431-1467` | 结果用浮层或顶部条，不与正文并列 |

### 3.7 用户设置 `/settings`

证据：`components/shell/ThemeToggle.tsx`、`app/(app)/settings/page.tsx`。

| # | 问题 | 级别 | 反模板 | 依据 | 预期改进 |
| --- | --- | --- | --- | --- | --- |
| U1 | 眉标「E 连接与管理 / 可搜索的控制平面」：路由字母 + 10px 大写 0.18em + 斜杠，是全站模板感最强的一处 | P1 | **是** | `settings/page.tsx:39-47` | 整段删除，只留 `设置` + 一句描述 |
| U2 | 把内部实现写进用户界面：「令牌实现：--ink / --paper / --surface / --signal …」 | P1 | 是 | `settings/page.tsx:117-120` | 删除；开发者信息进 `docs/`，不进设置页 |
| U3 | 4 张卡纵向堆叠，右上角各挂一个 Badge（管理员/即时生效/N 个/N 个） | P2 | 是 | `settings/page.tsx:69,106,133,223` | 至少一张卡去掉右上角 Badge，信息并入正文 |
| U4 | 就绪矩阵右侧「能力明细」是卡中卡 | P2 | 是 | `settings/page.tsx:194` | 改为表格或发丝线分组 |
| U5 | 只读字段呈现为 `dl`，但没说「为什么不能改」 | P2 | 否 | `settings/page.tsx:73-96`、`:272-287`（`GapNotice` 在页面最底部） | `GapNotice` 上移到相关卡片内 |
| U6 | 账号信息里暴露完整用户 UUID（11px 等宽） | P3 | 否 | `settings/page.tsx:94` | 折叠到「高级」 |
| U7 | sloplint 对本页 clean，但 U1/U2 都是明显的模板感 | — | — | §1.2 | 记录为方法论结论：lint ≠ 审查 |

---

## 4. 优先级汇总与建议执行顺序

| 优先级 | 数量 | 条目 |
| --- | --- | --- |
| **P0** | 1 | G0（图谱关系色非法 CSS） |
| **P1** | 29 | S1 S2 S3 S4 S8 S10 S11；W1 W2 W4 W5；M2 M3；R1 R2 R3 R5 R6；Q1 Q5 Q7；G1 G2 G3；N1 N2 N3；U1 U2 |
| **P2** | 36 | S5 S6 S7 S9；W3 W9；M1 M4 M5 M6 M7；R4 R7 R8 R9 R10 R11 R13；Q2 Q3 Q4 Q6 Q8 Q9 Q10；G4 G5 G6 G7 G9；N4 N5 N6；U3 U4 U5 |
| **P3** | 12 | S12；W6 W7 W8；M8 M9 M10；R12；G8；N7 N8；U6 |
| 合计 | 78 | 其中标注为「反 AI 模板感」的 31 条 |

**建议顺序（一轮一页，改完即跑验收）**

1. **先修 P0 + S 系列**（G0 → S8 → S3/S6/S7 → S2 → S4）。理由：S 系列是全局样式与组件层，逐页改会被反复返工。
2. **阅读器（R）**：它是产品核心闭环，且 P1 最多（6 条），改完收益最大。
3. **AI 问答（Q）→ 资料管理（M）→ 笔记（N）→ 工作台首页（W）→ 知识图谱（G）→ 设置（U）**。
4. 每页完成后跑 `sloplint <该页路径> --scope app` + 1440/1024 双截图，把结果回填到本文件对应表下方。
5. 全部完成后补做 §1.3 的 Taste 分析与图谱渲染截图，再把本文件版本号提一档。

---

## 5. 本轮明确未做的事

- 未修改任何页面、组件、样式或令牌取值（`git status` 中的 18 个改动文件为本轮之前既存的工作树状态，非本次产出）。
- 未运行 Taste（Playwright MCP 未加载），未伪造其输出。
- 未运行 Impeccable `shot` / `live`，未连接 Open Design daemon。
- 未对 A2（主色换值）与 A14（输入框边界对比）做决定，二者均需产品确认后再动代码。
