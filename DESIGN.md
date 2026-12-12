---
name: 知研 · 可溯源 AI 文献研读平台
description: 面向大学生与研究生的文献研读工作台，视觉语言为「墨与仪器」，一切结论必须能回到原文位置。
colors:
  paper: "#f8fafc"
  surface: "#ffffff"
  surface-hover: "#f1f5f9"
  ink: "#111827"
  ink-muted: "#5b6b80"
  ink-faint: "#64748b"
  hairline: "#e5e7eb"
  hairline-strong: "#cbd5e1"
  indigo-signal: "#4f46e5"
  indigo-deep: "#4338ca"
  indigo-wash: "#eef2ff"
  iris-research: "#6366f1"
  sage-confirm: "#16a34a"
  amber-pending: "#d97706"
  cinnabar-conflict: "#dc2626"
  sky-evidence: "#0284c7"
typography:
  display:
    fontFamily: "Inter, Geist, Segoe UI, Noto Sans SC, Source Han Sans SC, PingFang SC, Microsoft YaHei, system-ui, sans-serif"
    fontSize: "34px"
    fontWeight: 600
    lineHeight: "46px"
    letterSpacing: "0em"
  h1:
    fontFamily: "Inter, Geist, Segoe UI, Noto Sans SC, Source Han Sans SC, PingFang SC, Microsoft YaHei, system-ui, sans-serif"
    fontSize: "32px"
    fontWeight: 600
    lineHeight: "44px"
    letterSpacing: "0em"
  h2:
    fontFamily: "Inter, Geist, Segoe UI, Noto Sans SC, Source Han Sans SC, PingFang SC, Microsoft YaHei, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: "34px"
    letterSpacing: "0em"
  h3:
    fontFamily: "Inter, Geist, Segoe UI, Noto Sans SC, Source Han Sans SC, PingFang SC, Microsoft YaHei, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: "30px"
    letterSpacing: "0em"
  body:
    fontFamily: "Inter, Geist, Segoe UI, Noto Sans SC, Source Han Sans SC, PingFang SC, Microsoft YaHei, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: "26px"
    letterSpacing: "0em"
  small:
    fontFamily: "Inter, Geist, Segoe UI, Noto Sans SC, Source Han Sans SC, PingFang SC, Microsoft YaHei, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "21px"
    letterSpacing: "0em"
  caption:
    fontFamily: "Inter, Geist, Segoe UI, Noto Sans SC, Source Han Sans SC, PingFang SC, Microsoft YaHei, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: "19px"
    letterSpacing: "0.01em"
  micro:
    fontFamily: "Inter, Geist, Segoe UI, Noto Sans SC, Source Han Sans SC, PingFang SC, Microsoft YaHei, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: "17px"
    letterSpacing: "0.01em"
  mono:
    fontFamily: "Geist Mono, JetBrains Mono, Cascadia Code, Consolas, monospace"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: "20px"
    letterSpacing: "0em"
rounded:
  xs: "6px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
spacing:
  hair: "2px"
  xs: "4px"
  sm: "8px"
  md: "12px"
  base: "16px"
  lg: "24px"
  xl: "32px"
  2xl: "48px"
  3xl: "64px"
components:
  button-primary:
    backgroundColor: "{colors.indigo-signal}"
    textColor: "#ffffff"
    rounded: "{rounded.sm}"
    height: "36px"
    padding: "0 16px"
    typography: "{typography.small}"
  button-primary-hover:
    backgroundColor: "{colors.indigo-deep}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    height: "36px"
    padding: "0 16px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-muted}"
    height: "36px"
    padding: "0 16px"
  button-danger:
    backgroundColor: "{colors.cinnabar-conflict}"
    textColor: "#ffffff"
    rounded: "{rounded.sm}"
    height: "36px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    height: "40px"
    padding: "0 12px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "20px"
  badge:
    backgroundColor: "{colors.indigo-wash}"
    textColor: "{colors.indigo-signal}"
    rounded: "{rounded.xs}"
    height: "22px"
    padding: "0 8px"
---

# Design System: 知研（可溯源 AI 文献研读平台）

> 适用分支：`design-skills-integration`（基线 `ui-redesign@c5808b9`，本文件落于 `0c011dd`）。
> 本文件与 `apps/web/tailwind.config.ts`、`apps/web/app/globals.css` 同一套令牌，**不新起命名**；凡与代码现状有差异，均登记在「附录 A」，并按「现状 → 目标」标注，未标注即为代码已有值。
> 结构：impeccable `document` 规范的前置 YAML 令牌 + 用户指定的 16 章。对应关系见每章标题括号内的规范章节名。
> 产品事实来源：`PRODUCT.md`（同目录）。视觉裁决依据：Hallmark 2.0.0「The Floor」`gates.md`、Open Design `craft/anti-ai-slop.md` 与 `craft/typography.md`。

---

## 1. 品牌定位（Brand & Positioning）

**一句话**：知研不是「AI 帮你写论文」，而是**把每一条结论钉回原文那一页**的研读工作台。

| 维度 | 内容 |
| --- | --- |
| 用户 | 大学生、研究生（个人研究者），单人或小组在比赛/课程/开题场景下使用 |
| 核心闭环 | PDF 上传 → 页级文本与证据锚点 `source_span` → 带原文引用的问答 → 解读页与知识图谱 → 笔记沉淀 |
| 差异化机制 | 引用必然绑定真实原文位置；点击引用可跳到对应页并高亮；无模型 Key 时明示「演示模式」，绝不把拼装文本伪装成模型输出 |
| 技术约束 | Next.js 16 + Supabase + RLS；零额外托管成本；比赛截止 2026-12-25 |
| 品牌资产 | 蓝发 AI 老师吉祥物（`TeacherMascot`），克制使用：只出现在首屏引导、空状态、助手入口三处 |

**定位对视觉的三条硬约束**（违反即偏离品牌，不是审美偏好）：

1. **可信优先于炫技**。任何装饰如果不能帮助定位证据，就不该出现在阅读器与问答里。
2. **证据要有形状**。`source_span` / 页码 / 引用编号必须是可点击的一等公民控件，不能只是文字。
3. **不假装**。演示模式、解析中、失败、未配置，四种状态各有独立视觉，不许用同一种灰字糊过去。

---

## 2. 视觉方向（Visual Direction / Overview）

**Creative North Star：「纸与仪器」**（Paper & Instrument）。

- **纸**：暖白/浅灰底（`--paper #f8fafc`）、深墨字（`--ink #111827`）、细发丝线（`--line #e5e7eb`）、几乎不用的阴影。阅读区像一页可以落笔的纸。
- **仪器**：目录、页码、证据计数、进度、缩放比例一律用等宽数字（`mono` + `tabular-nums`）。刻度感来自对齐，不来自装饰。
- **信号**：只有四种信号色承担语义（靛蓝=主操作与当前、鸢尾=AI 生成、鼠尾草=已验证、琥珀=进行中、朱砂=冲突/失败），**不许新增第五种语义色**。

明确的反参考（本项目**不**做成）：

- 不做紫色→蓝色渐变英雄区；不做玻璃拟态；不做卡片套卡片；不做 emoji 当图标。
- 不做「Hero → 三个特性 → 定价 → FAQ」式的营销骨架；桌面端不是落地页。
- 不做纯装饰的几何图形（假缩略图、装饰网点、波浪背景）。

**Key Characteristics**

- 浅色为默认，`[data-theme="dark"]` 为夜间工作模式，两套同令牌。
- 布局以「导航 / 内容 / 检查器」三段为骨架，内容区永远有确定的容器宽度与度量。
- 字号有下限：**11px**（正文 15px、注释 12px）。9–10px 只允许作为历史遗留被清理，不允许新增。
- 动效只允许 `transform` 与 `opacity`；`width/height/top/left` 永不参与过渡。

---

## 3. 颜色（Colors）

### 主色 / 次色 / 三级色

- **靛蓝 Signal（`--primary` #4f46e5，hover #4338ca，wash #eef2ff）**：唯一的主操作色。用于主按钮、当前导航项、当前页高亮、焦点环。每屏实心靛蓝面积不超过两处。
- **鸢尾 Iris（`--iris` #6366f1）**：AI 生成物的身份色。仅用于「这是模型产出的」标记（解读页类型胶囊、AI 回答的引用区标题、推断态徽章）。**不用于普通按钮。**
- **鼠尾草 Sage（`--sage` #16a34a）**：已验证 / 已就绪 / 引用命中。与 `--success` 同值，禁止在同一个视图里同时出现两种绿。
- **琥珀 Amber（`--amber` #d97706）**：进行中 / 待处理 / 收藏 / 演示模式警告。
- **朱砂 Cinnabar（`--cinnabar` #dc2626）**：冲突、失败、删除。只用于破坏性动作与错误态，不用来强调「重要」。

### 中性色

| 令牌 | 亮色 | 暗色 | 用途 | 白底对比度 |
| --- | --- | --- | --- | --- |
| `--paper` | `#f8fafc` | `#0b1220` | 页面底 | — |
| `--surface` | `#ffffff` | `#111827` | 卡片、面板、输入框 | — |
| `--surface-hover` | `#f1f5f9` | `#1f2937` | 悬停底、次级块底 | — |
| `--surface-subtle` | `#f8fafc` | `#0f172a` | 引用块、提示条底 | — |
| `--ink` | `#111827` | `#f1f5f9` | 标题与正文 | 16.9:1 |
| `--muted` | `#5b6b80` | `#a8b7c9` | 次级正文、说明 | 5.44:1 |
| `--faint` | `#64748b` | `#94a3b8` | 三级文字、占位符、元信息 | 4.76:1 |
| `--line` | `#e5e7eb` | `#1f2937` | 分隔线、静态卡片边 | 1.24:1（仅装饰） |
| `--line-strong` | `#cbd5e1` | `#334155` | 悬停边、选中边、滚动条 | 1.48:1 |

**图表色**（`--chart-1..7`，色盲友好，形状+颜色双编码）：`#4f46e5` / `#0284c7` / `#16a34a` / `#d97706` / `#dc2626` / `#7c3aed` / `#64748b`。禁止仅靠红绿区分对错。

### 命名规则

**The One Accent Rule.** 一屏只允许一个「正在发生」的强调色。阅读器里正在读的那一页用靛蓝；引用命中用鼠尾草；演示模式用琥珀。三者同屏时，靛蓝必须收敛到只剩页码或进度。

**The Hairline Rule.** 分隔靠 1px `--line`，层次靠底色差一级（`surface` → `surface-hover` → `surface-subtle`），不靠阴影堆叠。1px 边框与 `shadow-lg`/`shadow-xl` 不得同时出现在同一元素上。

**The Contrast Floor Rule.** 正文文字不得低于 4.5:1（`--muted` 5.44:1、`--faint` 4.76:1 合规）；小于 13px 的文字一律用 `--ink` 或 `--muted`，不用 `--faint`。

---

## 4. 字体（Typography）

**Display / Body 字体**：`var(--font-cn-body)`，栈为 `Inter, Geist, Segoe UI, Noto Sans SC, Source Han Sans SC, PingFang SC, Microsoft YaHei, system-ui, sans-serif`。西文优先、中文落 PingFang/思源黑体，避免中英混排时字重跳变。

**Mono 字体**：`var(--font-mono)` = `Geist Mono, JetBrains Mono, Cascadia Code, Consolas, monospace`，仅用于数字、页码、ID、LaTeX 源码、快捷键。

当前 `--font-cn-display` 与 body 同栈（历史遗留的宋体方案已废弃）。**解读页标题不再切换衬线**：一页里两种汉字字体是当前最明显的「拼贴感」来源，统一为无衬线 + 字重/字号建立层级。

规则：

- **两种字体族上限**：sans + mono。不引入第三种。
- **三个字重**：400（阅读）、500（UI 标签/按钮/导航）、600（标题）。700 不使用。
- **中文禁止负字距**。`tracking-tight` / `letter-spacing: -0.011em` 只允许作用于纯拉丁标题；中文标题一律 `letter-spacing: 0`。
- **禁止全大写**。标签、表头、分组名、胶囊文字用正常大小写的 11–12px 正文族文字，不加 `uppercase`、不加 `tracking-*`。这是全站最需要清理的一类模板感。

---

## 5. 字号（Type Scale）

8 个字号档，`tailwind.config.ts` 的 `fontSize` 为唯一入口（`text-h1` / `text-body` …），**新增代码不得写任意值 `text-[Npx]`**。

| 角色 | 类名 | 字号 | 行高 | 行高比 | 字重 | 字距 | 用途 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Display | `text-display` | 34px | 46px | 1.35 | 600 | 0 | 工作台问候标题（仅此一处） |
| H1 | `text-h1` | 32px | 44px | 1.375 | 600 | 0 | 页面主标题、解读页标题 |
| H2 | `text-h2` | 24px | 34px | 1.42 | 600 | 0 | 区块标题、笔记章节标题 |
| H3 | `text-h3` | 20px | 30px | 1.5 | 600 | 0 | 卡片标题、小节 |
| Body | `text-body` | 15px | 26px | 1.73 | 400 | 0 | 正文、表单值、列表主文字 |
| Small | `text-small` | 13px | 21px | 1.62 | 400 | 0 | 次级说明、按钮文字、表格正文 |
| Caption | `text-caption` | 12px | 19px | 1.58 | 400 | 0.01em | 元信息、时间、来源、表头 |
| Micro | `text-micro` | 11px | 17px | 1.55 | 500 | 0.01em | 页码、计数、胶囊内文字（**绝对下限**） |
| Mono | `mono` + `text-small` | 13px | 20px | 1.54 | 500 | 0 | 数字、ID、进度百分比 |

**中文行高的硬下限**：≥32px 的标题行高不小于 1.3（32px 标题 → ≥42px 行高）；正文 15px 行高不小于 1.7（≥26px）。依据 Open Design `craft/typography.md`「CJK overrides」。

**阅读器专用档位**（见第 11 章）：正文 16px / 28px（1.75），引用块 13px / 22px，图注 12px / 19px，页码与证据计数 11px。

**The Size Floor Rule.** 任何可见文字不得小于 11px。现有代码里任意字号写法共 **612 处 / 52 个文件**（`text-[9px]`–`text-[14px]`，集中在 `source` / `deck` / `notebook` / `mindmap`），按 P2 逐页替换为 8 档令牌；`sloplint` 的 `uppercase at 9px/10px` 命中即为此类。

---

## 6. 间距（Spacing）

**基线 8px**，4px 为半步（只用于图标与文字之间）：

`2 · 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64`（2px 仅用于发丝线/进度条）。

| 场景 | 值 |
| --- | --- |
| 图标 ↔ 文字 | 6–8px |
| 按钮内左右 | 12px（sm）/ 16px（md）/ 20px（lg） |
| 输入框内左右 | 12px |
| 卡片内边距 | 20px（紧凑卡 16px，阅读卡 24px） |
| 卡片间距 | 16px（同组）/ 24px（跨组） |
| 区块上下间距 | 32px（桌面）/ 24px（移动） |
| 页面左右安全边距 | 16px（<768）/ 24px（≥768） |
| 段落间距 | 16px（正文块之间） |
| 目录项、列表项纵向 | 6px（紧凑）/ 10px（宽松） |

**容器宽度（唯一三个）**

| 令牌 | 值 | 使用 |
| --- | --- | --- |
| `--container-content` | 1400px | 工作台、资料、设置、笔记等常规内容页 |
| `--container-wide` | 1600px | 工作区外壳（`WorkspaceChrome` 顶部镜头条） |
| `--container-reader` | 1720px | 阅读器整屏、AI 问答整屏 |

阅读度量：长文段落 `max-width: 65ch`（中文约 33–36 字/行）；解读正文栏 820px 固定上限（现有值，保留）。

**The Gutter Rule.** 容器到达上限后，多余空间全部给左右外边距，内容与栅格不再变宽（1920px 下也如此）。

---

## 7. 圆角与阴影（Shapes / Elevation & Depth）

### 圆角

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `rounded-xs` | 6px | 胶囊内计数、微型标签、缩略图 |
| `rounded-sm` | 8px | 按钮、输入框、导航项、列表行 |
| `rounded-md` | 12px | 次级面板、引用块、对话框按钮组 |
| `rounded-lg` | 16px | 卡片、抽屉、章节容器 |
| `rounded-xl` | 20px | 大卡、模态、检查器 |
| `rounded-2xl` | 24px | 首屏英雄卡、画布容器 |
| `rounded-full` | — | 仅徽章、头像、状态点、进度条 |

**一页一级 Rule.** 同一嵌套层级只用一种圆角；嵌套时**只降一级**（24 → 20 → 16 → 12 → 8）。禁止 `rounded-full` 与 `rounded-sm` 混在同一层级作为并列卡片（现状：资料卡圆角 16px + 内部徽章 full + 内部分区 8px，属于合法三级；工作台英雄卡 24px 内套 20px 内套 8px，需收敛为 24 → 16 → 8）。

### 阴影

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `shadow-subtle` | `0 1px 2px rgb(15 23 42/.04), 0 1px 3px rgb(15 23 42/.06)` | 卡片默认（可与 1px 边框共存） |
| `shadow-card` | `0 1px 2px rgb(15 23 42/.04), 0 8px 24px -16px rgb(15 23 42/.18)` | 悬浮卡片、可拖拽块 |
| `shadow-pop` | `0 12px 32px -12px rgb(15 23 42/.22)` | 下拉、浮层、检查器 |
| `shadow-modal` | `0 24px 64px -16px rgb(15 23 42/.32)` | 模态、全屏抽屉 |

**The Flat-by-Default Rule.** 默认无阴影，1px `--line` 即可。`shadow-xl` / `shadow-2xl` 不在令牌内，禁止使用（现状：`SourceManager` 拖拽遮罩、`DeckReader` 抽屉、`RevisionsPanel` 共 3 处需改为 `shadow-modal`，同时移除多余的 1px 边框）。

---

## 8. 按钮与表单（Components / Controls）

### 按钮

唯一实现：`components/ui/Button.tsx` 的 `buttonClass(variant, size)`。禁止在页面里手写 `h-9 rounded-sm bg-signal` 这类按钮（现状：`SourceManager`、`AskLens`、`DeckReader`、`NotebookDock` 各有手写版本）。

| 变体 | 底 | 文字 | 边框 | 悬停 |
| --- | --- | --- | --- | --- |
| `primary` | `#4f46e5` | `#ffffff` | 透明 | 底 `#4338ca` |
| `secondary` | `#ffffff` | `#111827` | `1px #e5e7eb` | 边 `#cbd5e1` + 底 `#f1f5f9` |
| `ghost` | 透明 | `#5b6b80` | 透明 | 底 `#f1f5f9` + 文字 `#111827` |
| `accent` | `#eef2ff` | `#4f46e5` | `1px rgba(79,70,229,.15)` | 底 `rgba(79,70,229,.15)` |
| `danger` | `#dc2626` | `#ffffff` | 透明 | 底 `rgba(220,38,38,.9)` |

| 尺寸 | 高 | 左右 | 字号 | 圆角 | 图标 |
| --- | --- | --- | --- | --- | --- |
| `sm` | 32px | 12px | 13px | 8px | 14px |
| `md`（默认） | 36px | 16px | 13px | 8px | 16px |
| `lg` | 44px | 20px | 15px | 12px | 18px |
| `icon` | 36×36 | — | — | 8px | 16px |

**状态必须齐 8 个**：默认、悬停、按下（`active`）、聚焦（`:focus-visible` 2px `rgba(79,70,229,.55)` + 2px offset）、禁用（`opacity .5` + `pointer-events:none`）、加载中（文字换「处理中…」并锁定）、选中（`aria-pressed` 用 `accent` 变体）、危险二次确认（`danger`）。

**The One Primary Rule.** 一屏只有一个主按钮。同一动作在同一屏出现两次即为缺陷（现状：工作台首页 hero、上传卡、空状态各有一个「上传资料」）。

**触控目标**：可点击元素最小 40×40px（移动端），桌面端图标按钮最小 32×32px。现状存在大量 `h-6`(24px)/`h-7`(28px) 图标按钮，是 P2 无障碍问题。

### 表单

| 项 | 规格 |
| --- | --- |
| 高度 | 40px（输入框、选择器）；文本域最小 96px |
| 边框 | `1px var(--line)`，悬停 `var(--line-strong)` |
| 聚焦 | 边框 `rgba(79,70,229,.5)` + `ring 2px rgba(79,70,229,.15)` |
| 圆角 | 8px |
| 标签 | 13px / `--muted`，置于输入框上方 6px |
| 帮助文字 | 12px / `--faint`，置于下方 6px，常驻 |
| 错误 | 边框 `#dc2626` + 12px 错误文案 + `role="alert"`，焦点移到该字段 |
| 校验时机 | **失焦（blur）**，不在首次按键时校验；错误解除即时清空 |
| 禁用 | 底 `--surface-subtle`、文字 `--muted`、`cursor:not-allowed` |

搜索框单独规格：高 32px、内嵌 13px 图标、无边框（外层容器出边框）、`placeholder` 用 `--faint`。

---

## 9. 卡片（Cards）

| 类型 | 结构 | 内边距 | 圆角 |
| --- | --- | --- | --- |
| 标准卡 `Card` | `1px --line` + `--surface` + `shadow-subtle` | 20px | 16px |
| 紧凑卡（资料卡、节点卡） | 同上，无阴影 | 12–16px | 12px |
| 提示卡（空状态、错误） | `1px dashed --line` 或语义色 20% 边 + 5% 底 | 24px | 16px |
| 可拖拽卡（笔记块） | `1px --line` + `shadow-card` on hover | 12px | 12px |
| 英雄卡（仅工作台首屏） | `1px --line` + `--surface` | 24–32px | 24px |

**卡片内容秩序**（从上到下，不允许调换）：标题（15px/600）→ 一句说明（13px/`--muted`）→ 主体 → 底部操作区（`1px --line` 分隔，12px 上下）。

**The No-Nested-Card Rule.** 卡片内不再放卡片。需要分组时用：① 发丝线分隔；② 底色差一级；③ 左缩进 + 小标题。现状违规：工作台「三步开始」内的吉祥物提示块、AI 回答里的引用卡内再套 `bg-surface` 引用区、笔记章节卡内再套块卡、设置页能力明细卡。

**卡片密度**：卡片首页（工作台、资料）每屏不超过 6 张卡；超过则说明应该用列表或表格。

---

## 10. 导航（Navigation）

### 全局侧栏 `Sidebar`

- 宽度 264px，折叠 72px；`--kb-sidebar-w` 驱动，CSS 过渡只动 `padding`（现状为 `transition-[width]`，见附录 A）。
- 分组标题：11px / 500 / `--faint` / 正常大小写 / 不跟踪字距（现状为 10px 大写 0.14em，属待改项）。
- 导航项：高 36px、左右 10px、圆角 8px、图标 16px、文字 13px/500。
- 选中：底 `#eef2ff`、文字 `#4f46e5`、字重 500；悬停：底 `--surface-hover`、文字 `--ink`。
- 未开放项：文字保持 `--muted`，右侧「未开放」用 11px `--amber`，不加删除线、不加锁形装饰。

### 顶栏 `Topbar`

高 56px，`1px --line` 下边线，`--surface/95` + `blur(8px)`（唯一允许的玻璃态，因为它在滚动内容之上）。内含：面包屑、全局搜索（`Ctrl/⌘ K`）、通知、工作区切换、用户菜单。

### 工作区镜头条 `WorkspaceChrome`

- 高 48px，粘性固定 `top: 56px`。
- 镜头项：高 32px、圆角 8px、图标 15px、文字 12px；选中 `--signal/10` 底 + `--signal` 文字。
- 焦点态页面（资料/解读/导图/问答/笔记）收起页头，只留镜头条 + 检查器开关，让内容独占屏幕。
- 「未开放」标记只出现一次，不用彩色胶囊。

### 面包屑

13px / `--muted`，分隔符为 `/`（1px 竖线亦可），层级不超过 3 级，末级用 `--ink` 且不可点击。

---

## 11. 阅读器专用组件（Reader Components）

阅读器是全站唯一「内容优先」的界面，规格独立于常规内容页。

### 布局

| 区域 | 宽度 | 说明 |
| --- | --- | --- |
| 全局侧栏 | 264px | 可折叠；折叠后左栏让位给目录 |
| 目录 | 272px（可拖 224–360，持久化 `kb.reader.outline`） | 拖拽手柄宽 4px，悬停 `--signal/25` |
| 正文栏 | 弹性，内容上限 **820px**，居中 | 左右内边距 28px（≥768） |
| 阅读问答面板 | 356px（可拖 300–480，`kb.reader.ask`） | ≥1280px 常显，<1280 收为抽屉 |

**可读性下限**：1440px 屏 + 四栏全开时，正文栏不得小于 560px；不足时自动收起问答面板。按现有宽度令牌计算：`1440 − 264(侧栏) − 272(目录) − 4(手柄) − 356(问答) = 544`，再扣正文左右内边距 56px 后仅剩 **约 488px**（即当前基线状态，属 P1）。

### 正文排版

| 元素 | 规格 |
| --- | --- |
| 页标题 | 24px / 34px / 600 / `--ink`，最多 2 行，超出截断并保留 `title` |
| 一句话摘要 | 13px / 22px / `--muted`，最多 2 行 |
| 正文段落 | 16px / 28px / `--ink`（`--ink` 的 92% 不透明度可接受），段间距 16px，`text-pretty` |
| 块标题 | 20px / 30px / 600，上下间距 24px |
| 引用块 | 13px / 22px，左边框 2px `--sage/50`，底 `--surface-subtle`，内边距 10px 12px |
| 公式块 | 15–22px 等宽居中，底 `--iris/4%`，边 `--iris/25` |
| 图表/图片 | 无边框容器，图注 12px / `--faint`，左下 `源文 p.N` |
| 块级标签 | **11px 正常大小写**，`--faint`，与证据胶囊同行，悬停才到 100% 不透明度 |

**The Evidence-Inline Rule.** 每个内容块的证据胶囊（`原文 p.N`）与其内容同屏可见，不得折叠进「更多」；胶囊高 28px、圆角 full、边 `--line`、悬停变 `--signal`。

### 目录

- 章节标签（`原文 p.N`）：11px / `--faint` / 正常大小写，只在源页变化时出现一次。
- 目录项：高 ≥36px，两行（类型 11px `--faint` + 标题 12px `--muted`/`--ink`），选中底 `--signal/10`。
- 禁止用三条横线伪造「页面缩略图」——要么是真缩略图，要么只留页码。
- 阅读进度：条高 2px、底 `--line`、填充 `--signal`；文字 11px 等宽。进度只允许用 `transform: scaleX()` 动画，不得动 `width`。
- 底部快捷键提示：11px `--faint`，用换行或竖线分隔，不用「·」。

### 顶部控制条

高 48px，容纳：阅读/原文切换（32px 分段控件）、解读选择器、新建、证据计数、页码、收藏、全屏、AI 开关。**控件数上限 8**，超出部分进「更多」。页码用等宽 13px。

---

## 12. AI 对话组件（AI Conversation）

### 结构

| 区域 | 规格 |
| --- | --- |
| 会话栏（历史） | 256px，仅 ≥768px 显示；<768 为抽屉 |
| 消息区 | 内容上限 820px，居中；消息间距 20px |
| 提问框 | 底部粘性，圆角 12px，`1px --line`；聚焦时边框 `--signal/45` |
| 输入 | 文本域 2 行起，13px / 24px，最多 2000 字，右下角显示 `字数/2000`（11px） |

### 消息气泡

| 角色 | 样式 |
| --- | --- |
| 用户 | 底 `--ink`、文字 `--paper`、圆角 12px（右下 4px）、右对齐、最大宽度 88% |
| 助手 | 底 `--surface`、`1px --line`、圆角 12px（左上 4px）、左对齐、`padding 14px` |
| 助手正文 | 15px / 26px；列表 14px；代码 12px 等宽 `--paper` 底 |
| 操作行 | 复制 / 存入笔记，11px `--faint`，位于气泡下方 6px，不占独立卡片 |

**禁止左右对称的「头像 + 气泡」双栏**。角色只靠底色与圆角方向区分；吉祥物不进入消息流。

### 引用组件（本产品最重要的组件）

```
[1] 标题（11px 600，最多 1 行截断）        第 2 页（胶囊，sage）
┌ 原文片段：11px / 20px，最多 4 行，左边框 2px sage/50，底 surface ─┐
[在阅读器定位第 2 页]（按钮 24px 高，图标 11px）
```

- 容器：`1px --line`、圆角 12px、底 `--surface`、内边距 12px；引用片段**不使用第二层卡片**，只用左边框 + 底色差。
- 序号徽章：等宽 11px、底 `--ink`、文字 `--paper`、圆角 6px、`[n]` 带方括号。
- 无页码的引用显示「历史引用」，11px `--faint`，不显示空胶囊。
- **引用必须可点**，点击跳转 `/w/{id}/explain?source=…&sourcePage=N` 并高亮目标段落（高亮底 `--primary/15`，持续 2s 渐隐）。

### 演示模式

- 横幅：底 `--amber/10`、边 `--amber/35`、圆角 8px、12px 文字；标题「演示数据，未调用真实模型」13px 600。
- 位置：回答正文上方，**不可折叠、不可关闭**。
- 措辞：必须同时说明「回答由片段拼装」与「下方引用仍是真实检索结果」。

### 生成态

- 生成中：助手气泡内三行骨架（`shimmer`），并显示「正在检索原文…」12px。
- 超时：120s 上限，到点显示「已超时」+「重新提问」按钮（保留原问题文本）。
- 取消：生成中提供 32px 高的「取消」按钮，点击后保留已产出文本并标注「已中断」。

---

## 13. 知识图谱视觉规范（Knowledge Graph）

### 画布

| 项 | 值 |
| --- | --- |
| 背景 | `--paper` + 20px 点阵（`--line` 圆点 r=1），不使用渐变/网格图片 |
| 缩放 | 0.28–2.4，步进 0.1；显示比例 11px 等宽 |
| 平移 | 拖拽背景；`Space` 拖拽与背景拖拽等效 |
| 缩放控件 | 右下角竖排 3 个 32×32 按钮 + 适应画布（`fit`） |

### 节点

| 项 | 值 |
| --- | --- |
| 尺寸 | 叶子 196×62；根 216×68；两行文本 + 类型标签 |
| 圆角 | 12px |
| 层级 | 列间距 88px，行间距 18px，根组间距 48px |
| 默认 | 底 `--surface`、边 `--line`、文字 `--ink` |
| 根节点 | 底 `--ink`、文字 `--paper`、边 `--ink/30` |
| 类型标识 | **左侧 3px 竖条**（`--amber` 主题 / `--signal` 概念 / `--iris` 公式 / `--sage` 图表 / `--cinnabar` 问题 / `--muted` 来源） |
| 有证据 | 右上 12px 圆点，边 `--signal/40`，`title="已关联证据 source_span"` |
| 选中 | `2px --signal` 环 + 2px `--paper` 偏移 |
| 搜索命中 | `2px --amber` 环 |
| 拖放目标 | `2px --iris` 环 |
| 连线起点 | `2px --cinnabar` 环 |
| 类型标签 | 11px / 500 / `--faint`，正常大小写（现为 9px 大写，须改） |

**The Left-Bar Exception Rule.** 「圆角卡 + 左侧彩色条」是被点名的 AI 仪表盘形状，因此允许它**只在图谱节点上**出现，且必须满足两个条件：① 竖条只表示类型，不表示状态；② 全页面其他卡片不得使用该形状。若后续改用类型图标，则竖条整体移除。

### 连线

| 关系 | 颜色 | 线型 |
| --- | --- | --- |
| `contains` 包含 | `--signal` #4f46e5 | 实线 1.4px |
| `prerequisite` 前置 | `--iris` #6366f1 | 实线 1.4px |
| `causes` 因果 | `--amber` #d97706 | 实线 1.4px |
| `applies_to` 应用 | `--sage` #16a34a | 实线 1.4px |
| `evidence_for` 证据 | `--signal` | **点线** 2 4 |
| `contrasts` 对比 | `--cinnabar` #dc2626 | 虚线 5 4 |
| `contradicts` 冲突 | `--cinnabar` #dc2626 | 虚线 5 4（更短 3 3） |
| `related_to` 相关 | `--muted` | 曲线，无箭头 |
| `custom` 自定义 | `--faint` | 实线 |

- 选中线：线宽 ×1.4、不透明度 1；未选中 0.8。
- 关系标签：11px、底 `--paper/95`、边为关系色、圆角 6px，最多 84px 宽后截断。
- 颜色取值必须写成 `rgb(var(--x-rgb) / 1)`（**现有 `rgb(var(--iris))` 是非法 CSS，见附录 A 的 P0**）。
- 方向不只靠颜色：所有有向关系绘制终点箭头 6×6px。

### 必须存在的状态

空图谱（一句解释 + 「从资料生成图谱」按钮）、生成中（骨架节点）、节点超限（>200 节点给「聚焦根节点」提示）、孤立节点（不隐藏，弱化为 `--faint` 边）。

---

## 14. 笔记编辑器规范（Note Editor）

### 布局

| 区域 | 规格 |
| --- | --- |
| 笔记本列表 | 248px，可收起；项高 36px，选中底 `#eef2ff` |
| 编辑区 | 内容上限 820px，居中；章节之间 32px |
| 关联文献面板 | 320px，仅 ≥1280px 显示；<1280 为抽屉 |

### 块（Block）

| 块类型 | 规格 |
| --- | --- |
| 章节标题 | 20px / 30px / 600，可原地编辑（无边框输入框） |
| 笔记卡 | 底 `--surface`、`1px --line`、圆角 12px、内边距 12px；悬停升 `shadow-card` |
| 卡片标题 | 15px / 26px / 600 |
| 卡片正文 | 15px / 26px / 400；段落间距 12px |
| 文献来源条 | 11px `--faint`，前缀图标 12px，整行可点击跳到原文 |
| 引用证据条 | 底 `--surface-subtle`、左边框 2px `--sage/50`、13px / 22px、最多 4 行 |
| 分隔线 | 1px `--line`，上下 12px；不显示「分隔线」文字标签 |
| 公式卡 | 等宽 15px，底 `--iris/4%`，可展开 LaTeX 源码 |
| 投放区 | `1px dashed --line`，拖拽悬停时边 `--signal` + 底 `--signal/6%` + `scale(1.01)` |

**禁止**：章节容器再包一层带边框的卡（现状 `NotebookWorkbench` 的 section 卡内再放块卡，属两层卡片，须改为章节只用小标题 + 发丝线分隔）。

**The Same-Size Rule.** 章节标题必须比卡片标题大至少一级（20px vs 15px）。当前章节标题 15px 与卡片标题 15px 同级，层级失效。

### 编辑态与保存

- 自动保存：失焦 600ms 防抖，保存中不显示 spinner，只在标题右侧显示 11px「保存中 / 已保存」。
- 空块：显示 `placeholder` 引导语（11px `--faint`），不显示空卡边框。
- 拖拽：只允许从阅读器/图谱拖入，拖入时投放区高亮；键盘用户通过「收藏」按钮完成同一动作（**必须有非拖拽路径**）。

---

## 15. 动效（Motion）

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| 曲线 | `cubic-bezier(0.2, 0.8, 0.2, 1)`（`ease-signal`） | 全部过渡 |
| `120ms` | 悬停变色、按下 | 微交互 |
| `180ms` | 抽屉、下拉、面板展开 | 结构变化 |
| `260ms` | 视图切换（镜头条、解读翻页） | 场景变化 |
| `380ms` | 全屏进出、模态 | 大过渡 |

**允许动画的属性只有两个**：`transform`、`opacity`。进度条用 `scaleX()`；手风琴用 `grid-template-rows` 之外的方式或直接不做高度动画。

**明令禁止**（每条都有现状命中）：

1. `transition: all` / `transition-all`（`DeckReader` 进度条、`NotebookDock`、多处）。
2. 动画 `width` / `height` / `top` / `left`（`Sidebar` 的 `transition-[width]`、`ProgressBar` 的 `transition-[width]`）。
3. 没有 `motion-reduce:` / `motion-safe:` 变体的位移动画（`animate-pulse`、`animate-fade-in`、`group-hover:translate-x-0.5`）。
4. 同一操作重复播放进入动画；路由切换不重播。

**入场动效**：每页最多一次 `lens-in`（4px 上移 + 淡入，260ms）。列表项不做逐条延迟动画。

**降级**：`prefers-reduced-motion: reduce` 下全部动画时长归零（`globals.css` 已实现，新组件必须沿用同一策略，不得另写）。

---

## 16. 响应式（Responsive）

断点沿用 Tailwind 默认：`sm 640 / md 768 / lg 1024 / xl 1280 / 2xl 1536`。

| 断点 | 导航 | 阅读器 | 问答 | 笔记 | 资料 |
| --- | --- | --- | --- | --- | --- |
| <640 | 全屏抽屉侧栏，顶栏仅面包屑 + 汉堡 | 单栏正文；目录与问答均为抽屉（宽 86vw，max 320px） | 单栏，历史抽屉 | 单栏，列表抽屉 | 单列卡片 |
| 640–1023 | 折叠侧栏 72px | 正文 + 目录（目录可收） | 问答抽屉 | 正文 + 关联抽屉 | 2 列卡片 |
| 1024–1279 | 侧栏 264px | 目录 + 正文（三栏去问答） | 问答抽屉 | 正文 + 关联（窄） | 2 列卡片 |
| 1280–1535 | 侧栏 264px | 目录 + 正文 + 问答 356px | 常显 | 常显 320px | 3 列卡片 |
| ≥1536 | 同上，容器 1400/1600/1720 封顶 | 正文 ≥560px 保底 | 常显 | 常显 | 列表/表格优先 |

**The One-Scroll Rule.** 桌面端主内容区只允许一层纵向滚动（阅读器正文、笔记编辑区各自独立滚动），禁止页面与内层同时出现滚动条。

**触控**：移动端所有可点击目标 ≥40×40px；表格在 <1024 退化为卡片列表，不做横向滚动。

**打印**：解读页提供只读打印样式（隐藏导航、目录、问答，正文 16px/28px，页边距 16mm）。

---

## 附录 A：令牌差异清单（现状 → 目标）

> 本清单是逐页改版的施工单。P0 为正确性缺陷，P1 为系统级不一致，P2 为打磨项。**本轮未改任何页面代码。**

| # | 项 | 现状（可核验位置） | 目标 | 级别 |
| --- | --- | --- | --- | --- |
| A1 | 图谱关系色 | `components/mindmap/layout.ts:183-193` 使用 `rgb(var(--iris))`，而 `globals.css:54` 的 `--iris` 是 `#6366f1`（hex），`rgb(#6366f1)` 为非法值 | 改为 `rgb(var(--iris-rgb))` 等 9 处 | **P0** |
| A2 | 主色即默认靛蓝 | `--primary #4f46e5`、`--iris #6366f1` 与 Open Design `craft/anti-ai-slop.md` 判定的 P0「AI 痕迹色」完全重合 | 见 §3 与 `design-audit.md` 的 S1：保留令牌名，把 `--primary` 调整为 `#3f3fbd` 系或改用墨蓝 `#1e3a8a`+朱砂点缀，需产品确认后一次性换值 | **P1（待确认）** |
| A3 | 字号令牌未落地 | **612 处** `text-[Npx]` 任意值，分布在 **52 个文件** | 全部替换为 8 档 `text-*` 令牌，最小 11px | P1 |
| A4 | 大写追踪标签 | 全站 `uppercase` **56 处 / 29 个文件**；其中 sloplint 判为 `FAIL 54/67` 的 **35 处** | 去掉 `uppercase` 与 `tracking-*`，11–12px 正常大小写 | P1 |
| A5 | 中文负字距 | `globals.css:200` `letter-spacing:-0.011em` 作用于全部 h1–h4；`PageHeader` 用 `tracking-tight` | 中文标题字距归 0；负字距仅用于拉丁标题 | P1 |
| A6 | 标题行高低于中文下限 | `text-h1` 32/40 = 1.25；`PageHeader` 26px + `leading-tight` = 1.29 | 32/44（1.375）；26px 用 36px 行高 | P1 |
| A7 | 按钮未统一 | `SourceManager.tsx:468` 等 4 处手写按钮（h-7/h-8/h-9 混用、直接用 `bg-signal`） | 统一走 `buttonClass` | P1 |
| A8 | 过渡属性越界 | `Sidebar.tsx:266` `transition-[width]`；`ProgressBar.tsx:51`、`DeckReader.tsx:403/647` `transition-all`/`width` | `transform` + `scaleX` | P1 |
| A9 | 玻璃遮罩 | sloplint `WARN 29` 共 13 处 `backdrop-blur-[1px]` 覆盖层 | 遮罩用 `bg-ink/30` 纯色；仅顶栏保留 `blur(8px)` | P2 |
| A10 | 边框 + 大阴影 | sloplint `WARN F24` 3 处（`SourceManager:815`、`RevisionsPanel:59`、`ZoomModal`） | 二选一；统一 `shadow-modal` 并去边框 | P2 |
| A11 | 非令牌字号 9/10px | 240+ 处（`DeckBlock`、`SourceManager`、`NotebookWorkbench`、`MindmapWorkbench`） | 全部 ≥11px | P2 |
| A12 | 触控目标过小 | 大量 `h-6`/`h-7` 图标按钮（`AskLens:840/850`、`SourceManager:645/782`） | ≥32px（桌面）/ 40px（移动） | P2 |
| A13 | 容器宽度四套 | 1400×3（`w/page.tsx:84`、`SourceManager.tsx:424`、`app/(app)/loading.tsx:5`）、1440×6（`settings:37`、`workspaces:48`、`LensBar:21`、`WorkspaceChrome:37`、`WorkspaceHeader:19`、`GapPage:24`）、1600×1（`WorkspaceChrome:45`）、1720×1（`DeckReader:535`） | 收敛为 §6 的三个令牌 | P2 |
| A14 | 输入框边界对比不足 | `--line #e5e7eb` 对白底 1.24:1，低于 WCAG 1.4.11 的 3:1 | 交互边界改用 `--line-strong`（1.48:1）仍不达标，需 `#94a3b8`（2.56:1）或更深的 `#64748b`（4.76:1）；待产品在「视觉轻」与「合规」间决策 | P2（待决策） |
| A15 | 两套视觉规范并存 | `docs/design/visual-spec.md`（v0.1「墨与信号」：`--ink #101826`、`--signal #2A9D8F`、宋体标题）与 `globals.css` 完全冲突 | 把 `visual-spec.md` 降级为历史文档并指向本文件 | P1 |

## 附录 B：验证方式与工具状态

| 工具 | 状态 | 说明 |
| --- | --- | --- |
| Hallmark `scripts/sloplint.mjs` | **可用** | `node .trae/skills/hallmark/scripts/sloplint.mjs <路径> --scope app`；结果见 `design-audit.md` §1 |
| Impeccable `impeccable context` | **可用** | 在 `apps/web` 下运行返回 `NO_PRODUCT_MD`；本文件与 `PRODUCT.md` 落库后再跑应变为可路由状态 |
| Impeccable `impeccable shot` | 未验证（需 dev server + 浏览器） | 逐页改版时逐页运行 |
| Taste skill | **本轮未运行** | Playwright MCP 未加载；待 TRAE 重启后补做，前后结果记入 `design-audit.md` §1.3 |
| Open Design daemon | 未连通 | 仅只读查阅 `resources\open-design\craft\*` 与 `design-systems\*` |

**逐页验收口径**（改完一页即跑一遍，全绿才进入下一页）：

1. `sloplint` 该页路径 0 FAIL、REFLEX 已处理或书面豁免。
2. 该页 `text-[Npx]` 数量为 0（`grep` 校验）。
3. 该页主按钮数量 ≤1，按钮全部走 `buttonClass`。
4. 该页无 `uppercase`、无 `·` 拼接元信息、无 `transition-all`。
5. 1440×900 与 1024×768 两张截图上，正文行宽 ≤65ch 且正文栏 ≥560px（阅读器）。
