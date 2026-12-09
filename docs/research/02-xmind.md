# XMind 思维导图研究

> 研究对象：[XMind 功能页](https://xmind.com/features)、[XMind User Guide](https://xmind.com/user-guide)
> 访问日期：2026-12-07
> 方法：官方功能页 + 官方 User Guide 专题页；未登录客户端实测。
> 说明：XMind 桌面端、Web、移动端能力不完全一致，下文会标注平台差异。

## 1. 产品定位

**【事实】** XMind 将自身定位为“从头脑风暴到执行”的思维导图与项目管理工具：AI 生成与编辑、项目任务、实时协作、多端同步、导出分享。[XMind Features](https://xmind.com/features)

**【推断】** XMind 的核心竞争力不是“画布”，而是三层能力的组合：

1. **结构化表达**：主题、层级、关系、概要、外框；
2. **轻量富内容**：备注、标签、标记、任务、链接、附件、公式、音频；
3. **交付能力**：Pitch Mode、Presenter View、多格式导出、分享与评论。

这三层正好对应本项目思维导图中心的“编辑—理解—交付”闭环。

## 2. 结构模型

### 2.1 Sheet 与主题类型

**【事实】** 一个 `.xmind` 文件可以包含多个 Sheet；当一张图过于拥挤时，可以拆到不同 Sheet 以提高清晰度。[Sheet](https://xmind.com/user-guide/sheet-new)

**【事实】** XMind 的主题类型包括：

| 类型 | 含义 |
| --- | --- |
| Central Topic（中心主题） | 整张图的核心概念 |
| Main Topic（主主题） | 从中心主题延伸的一级分支 |
| Subtopic（子主题） | 主主题下的层级节点 |
| Floating Topic（自由主题） | 不挂在中心主题或现有分支上的独立主题，可放在画布任意位置 |
| Summary Topic（概要主题） | 对一组主题的总结，可继续拥有子主题 |

来源：[XMind Basics](https://xmind.com/user-guide/xmind-basics)、[Floating Topic](https://xmind.com/user-guide/floating-topic)、[Summary](https://xmind.com/user-guide/summary-new)

### 2.2 多种结构混排

**【事实】** XMind 支持多种思维导图结构；同一张图里可以共存多个结构，每个结构是一棵独立的分支图，用父子关系组织主题。[Structure](https://xmind.com/user-guide/structure-new)

**【事实】** 官方功能页还提到 timeline、matrix、Zones 等结构，用于按不同思维方式组织信息。[XMind Features](https://xmind.com/features)

**【推断】** “一张图里混排多种结构”非常适合知识解读：主体用思维导图，时间线讲发展史，矩阵做方法对比，Zones 做主题分区。本项目可以直接把“结构”做成页面级模板，而不是让用户从零拖拽。

## 3. 节点编辑

### 3.1 基础操作

**【事实】** 新建主题、分支、子主题、自由主题都有多种入口；选中主题后，画布附近会出现 `+` 按钮，一键添加子主题或同级主题。[Add Topic Button](https://xmind.com/user-guide/add-topic-button)

**【事实】** 选中内容后会出现 Floating Toolbar，把常用格式与插入操作放在选区附近，避免鼠标在画布和右侧面板之间来回移动。[Floating Toolbar](https://xmind.com/user-guide/floating-toolbar)

**【事实】** 拖拽主题可以调整其及子主题的位置，也可以把整个后续部分断开并与其他部分重组；Smart Guideline 在拖动时提供对齐辅助。[XMind Basics](https://xmind.com/user-guide/xmind-basics)、[Smart Guideline](https://xmind.com/user-guide/smart-guideline)

### 3.2 折叠、聚焦与查找

**【事实】** 折叠/展开子主题可以控制信息密度；Topic Filtering 可以按主题、备注、标记、标签、任务、优先级筛选；Find and Replace 支持查找与替换；View All Notes 把所有备注集中到一个视图；Zoom In/Out 调整画布比例；Topic Count 统计主题、词、字符数量。[Browsing and Viewing](https://xmind.com/user-guide/browse-and-view)

**【推断】** 这些“视图层能力”比“编辑能力”更容易被忽视，但对大图体验至关重要。本项目的思维导图如果超过 100 个节点，必须默认提供折叠、筛选、搜索、缩放到适配、当前分支聚焦。

## 4. 内容增强

### 4.1 备注（Note）

**【事实】** Note 是主题的富文本注释，支持有序/无序列表、加粗、斜体、下划线；用于在不弄乱导图的前提下详细展开；快捷键 Windows `Ctrl+Shift+N`、Mac `⇧+⌘+N`；删除备注可直接清空内容或右键删除。[Note](https://xmind.com/user-guide/note-new)

**【事实】** Audio Note 在桌面端支持录音并插入，显示为一个子主题；包含 Audio Note 的主题不支持插入链接。[Audio Note](https://xmind.com/user-guide/audio-note-new)

**【建议】** 本项目的节点备注不应只是富文本，而应支持“结构化备注块”：定义、要点、例子、易错点、来源。这样备注才能被问答和复习复用。

### 4.2 标签、标记、任务

**【事实】** Label 用于分类，适合给具有共同特征的主题打标签。[Label](https://xmind.com/user-guide/label-new)

**【事实】** Marker 用于优先级、进度、任务状态、角色、标签等“一眼识别”的信息；内置优先级、任务进度、旗标、星标、箭头、符号等；支持显示/隐藏图例、重命名图例、自定义标记组（桌面端 + Premium）。[Marker](https://xmind.com/user-guide/marker-new)

**【事实】** XMind 2026 年度版本把任务系统重构为 To-Do 与 Task 两套：To-Do 适合快速记录，Task 支持优先级、开始/截止日期、进度跟踪；任务可导出到 Notion 或 Google Calendar。[Enriching a Topic](https://xmind.com/user-guide/enrich-a-topic)、[To-Do vs Task](https://xmind.com/user-guide/to-do-vs-task)、[Export Task](https://xmind.com/user-guide/export-task)

**【建议】** 本项目不要把“学习状态”做成单一颜色。至少区分：

- 认知状态：未读 / 似懂非懂 / 已理解 / 可讲解；
- 学习动作：待复习 / 待查证 / 待补充例子；
- 重要性：核心 / 支撑 / 拓展；
- 证据状态：有来源 / 来源待核 / AI 推断。

### 4.3 链接与附件

**【事实】** Link 支持网页链接、主题链接（支持双向链接，可在同一 Sheet 或跨 Sheet 跳转）、本地文件链接（macOS 不支持）、本地文件夹链接。[Link](https://xmind.com/user-guide/link-new)

**【事实】** Attachment 支持插入另一张思维导图或多种文件格式；插入后附件变成一个新的主题，点击即可预览/打开。[Attachment](https://xmind.com/user-guide/attachment-new)

**【建议】** 本项目的“附件”应该区分两种语义：

1. **证据附件**：原始 PDF 页、图片、数据表、代码文件，必须能内联预览并定位到具体页码/区域；
2. **产物附件**：用户上传的任意文件，作为节点资料挂载。

XMind 的“附件变成子主题”很直观，但会让导图膨胀；本项目可以做成“节点护照”里的附件页签，而不是直接生成子节点。

### 4.4 公式、编号、图片

**【事实】** Equation 支持 LaTeX 数学与化学公式；双击可编辑，拖动边框可调整大小。[Equation](https://xmind.com/user-guide/equation-new)

**【事实】** Numbering 可以给节点加编号，展示层级、顺序或重要性。[Numbering](https://xmind.com/user-guide/numbering-new)

**【事实】** Local Image 与 Sticker/Illustration 可以为主题添加本地图片和插画；官方称有近 500 个贴纸/插画。[Local Image](https://xmind.com/user-guide/pic-new)、[Sticker and Illustration](https://xmind.com/user-guide/sticker-illustration-new)

**【建议】** 公式节点应支持“渲染态 / LaTeX 源码态”切换，并允许从解读页的公式块一键生成导图节点。公式不要作为图片存储，否则无法搜索、无法复制、无法被 AI 解析。

### 4.5 关系线

**【事实】** Relationship 是任意两个主题之间的自定义连接线，用于表达特殊关系，可添加文字描述；支持线条形状、粗细、样式、颜色、两端箭头、文字字体/颜色/大小；可“Reset Style”恢复模板样式；可开启“Line Color Follows Topic”。[Relationship](https://xmind.com/user-guide/relationship-new)

**【事实】** 关系线有端点（endpoints）和控制点（control points）：端点控制连接位置，控制点控制线条形状；拖动端点可以改变关联主题；手动定位过的端点不再自动移动。[Relationship](https://xmind.com/user-guide/relationship-new)

**【推断】** XMind 的关系线是“自由语义”：用户画一条线，再写一段文字说明。这对人来说灵活，对机器来说不可计算。本项目应该把关系线升级为“语义关系”：

| 关系类型 | 含义 | 视觉建议 |
| --- | --- | --- |
| `prerequisite` | 前置知识 | 虚线箭头，指向被依赖节点 |
| `contains` | 包含/组成 | 实线，默认父子关系 |
| `causes` | 因果 | 橙色箭头 |
| `contrasts` | 对比 | 双向细线 |
| `applies_to` | 应用 | 绿色箭头 |
| `evidence_for` | 证据支持 | 灰色点线，连接来源节点 |
| `contradicts` | 冲突/反例 | 红色虚线 |
| `related_to` | 一般相关 | 浅灰曲线 |

这样关系线不仅是视觉元素，还能被问答、研究和复习利用。

### 4.6 概要、外框、标注

**【事实】** Summary 用于给一个或多个主题添加总结文字；同一分支的多个主题会归入同一个概要，不同分支会分别生成概要；中心主题和多个自由主题不能添加概要；概要可以继续添加子主题；拖动蓝色边框可调整概要范围；可修改概要形状、线条、颜色、文字、分支样式。[Summary](https://xmind.com/user-guide/summary-new)

**【事实】** Boundary 是围绕一组主题的框，用于强调或标注某个区域；Callout 是附加在主题旁的补充文字/注释。[XMind Basics](https://xmind.com/user-guide/xmind-basics)

**【建议】** 本项目的“概要”可以升级为“本节小结卡”，自动汇总该分支的：

- 一句话结论；
- 关键公式/定义；
- 易错点；
- 关联问题；
- 来源数量。

这比单纯一段文字更有学习价值。

## 5. 视图、演示与交付

### 5.1 大纲与演示

**【事实】** Outliner 可以把思维导图一键切换为大纲视图，适合管理列表、组织事实与想法、任务管理。[XMind Mind Mapping](https://xmind.app/mindmapping/)

**【事实】** Pitch Mode 把思维导图的内容与结构转成演示；Presenter View 在演示时显示思维导图导航，让演讲者知道自己在哪里，并可自由控制演示顺序。[The New Era of Presentation](https://xmind.com/blog/the-new-era-of-presentation)

**【事实】** PDF 导出时可以选择导出思维导图、Outliner 或 Pitch Mode，选择当前图或当前文件，并决定是否保留背景色与水印。[Export](https://xmind.com/user-guide/export-new)

**【推断】** XMind 的演示逻辑是“结构即幻灯片”：导图的分支顺序就是演讲顺序，Presenter View 用导图做导航。本项目可以借鉴这个“结构导航”的思想，但不应把解读页做成“节点放大”。我们的解读页应该有独立的页面叙事、版式、图表和演讲者备注。

### 5.2 分享、协作与评论

**【事实】** XMind Web 支持通过邮件邀请协作，设置查看/编辑权限；可分享给整个团队；可发布公共链接，允许访客查看或编辑，并可设置密码；可生成嵌入代码，选择当前 Sheet 或当前文件嵌入网站。[Sharing & Collaborating](https://xmind.com/user-guide/sharing-and-collaborating)

**【事实】** 权限层级为 Viewer（只读）、Editor（可编辑）、No access（无权限）；Free 计划只能分享查看，实时协作需要 Premium/Business；可以随时修改或撤销权限，也可以停止发布。[Sharing & Collaborating](https://xmind.com/user-guide/sharing-and-collaborating)

**【事实】** 评论支持：在画布任意位置或主题上添加评论、`@` 提及、编辑/删除、悬停预览、拖动位置、标记已读/未读、全部已读、解决/恢复评论、隐藏评论、按日期/未读排序、只看自己的线程、显示已解决评论、通知设置（全部/仅提及与回复/无）、Pin 多个讨论线程、Slack 通知。[Comment](https://xmind.com/user-guide/comment)

**【建议】** 本项目的协作第一版可以只做“工作区成员 + 评论 + @ + 解决”，不要一上来做实时多人光标。实时协作的复杂度很高，而学习场景更常见的是“讲解者批注、学习者提问、事后讨论”。

## 6. 主题与样式

**【事实】** XMind 支持自定义颜色主题；主题、分支、线条、文字、概要、外框、关系线都可以单独设置样式；关系线和概要都提供“Reset Style”恢复模板样式。[XMind Features](https://xmind.com/features)、[Relationship](https://xmind.com/user-guide/relationship-new)、[Summary](https://xmind.com/user-guide/summary-new)

**【推断】** XMind 的样式系统是“局部覆盖 + 全局主题”：先选主题，再对个别节点做覆盖。本项目应采用同样的模型，但要把“语义色”固定下来（例如前置=蓝、因果=橙、证据=灰、冲突=红），避免用户自定义后失去可读性。

## 7. 文件、导入与导出

### 7.1 导入

**【事实】** 可以打开 `.xmind` 文件，也可以导入 `.xmind` 及其他思维导图格式。[Import](https://xmind.com/user-guide/import-new)

**【事实】** 可以把多个 `.xmind` 文件合并到同一 Sheet 或不同 Sheet；可以为文件设置密码；桌面端有文件缓存自动备份；支持打印；可分享到 Xmind Gallery、博客、社交媒体、邮件、Evernote。[Working with Files](https://xmind.com/user-guide/working-with-files)

**【事实】** XMind 桌面端当前不支持自动保存，需要手动保存。[Save File](https://xmind.com/user-guide/save-file-new)

### 7.2 导出矩阵

**【事实】** XMind 支持导出：

| 格式 | 说明 |
| --- | --- |
| PNG / JPEG | 2x/3x 清晰度；可按主分支拆分；可透明背景；可去水印；可加图片边框（6 种样式、比例、背景色、内边距） |
| SVG | 无损打印/专业绘图；需安装图中使用的字体 |
| PDF | 可导出思维导图 / Outliner / Pitch Mode；当前图或当前文件；保留背景色/水印 |
| Excel / Word | 结构化内容导出 |
| OPML / TextBundle / Markdown | 与其他大纲/笔记工具交换 |
| PowerPoint | 演示交付 |

来源：[Export](https://xmind.com/user-guide/export-new)

**【建议】** 本项目的导出不应只追求“格式多”，而要按场景设计：

1. **学习交付**：PDF（带来源附录）、Markdown（可回链）、PNG（分享）；
2. **再编辑**：JSON（本项目原生）、OPML（大纲）、XMind/FreeMind（迁移）；
3. **演示交付**：PPTX（讲解页 + 演讲者备注）；
4. **复习交付**：Anki/CSV（问答卡）。

## 8. AI 能力

**【事实】** XMind AI 相关能力包括：

- **Xmind Agent**：从想法/资料创建导图、对导图提问、编辑与重组分支、项目规划、调整布局与样式、管理 Sheet、与 Notion 协作。
- **Create with AI**：从想法、文本、文件、网页、YouTube 视频生成可编辑导图、工作拆解或待办列表。
- **Grow Ideas**：扩展任意主题/子主题，补充新角度。
- **AI Work Breakdown**：把项目想法拆成子任务、优先级和时间线。
- **AI-generated To-Do**：把导图转成待办列表。
- **Pitch Video**：把导图转成结构化视频。
- **Image to Mind Map**：把照片/图片转成可编辑导图。
- **Xmind ChatGPT Plugin / MCP Server / Skill & CLI**：让外部 AI 助手创建、查找、读取、编辑导图。
- **Map Refine / Reorganize / Quick Explain / Thinking / Brainstorming Hub**：补全、整理、解释、深度推理、头脑风暴。

来源：[Mind Mapping with Xmind AI](https://xmind.com/user-guide/xmind-ai)

**【推断】** XMind 的 AI 是“围绕画布的操作员”：生成、扩展、整理、解释、转视频。它没有把“来源证据”作为核心。本项目的 AI 应该更强调“从资料到知识”的 grounded 生成，而不是“从一句话生成一张图”。

## 9. 对本项目思维导图的启示

### 9.1 直接采用

| XMind 能力 | 本项目做法 |
| --- | --- |
| Central / Main / Sub / Floating / Summary | 保留五类节点，但增加“来源节点”“问题节点”“公式节点”“仿真节点” |
| Note / Label / Marker / Task | 合并为“节点护照”：备注、标签、状态、任务、来源 |
| Relationship + 文本说明 | 升级为语义关系（前置/包含/因果/对比/应用/证据/冲突） |
| Fold / Filter / Find / Zoom | 默认提供，且筛选维度加入“来源、掌握度、疑问状态” |
| Outliner | 提供“大纲视图”，用于快速整理和导出 |
| Pitch Mode + Presenter View | 改为“讲解态 + 演播态”，页面独立叙事，导图只做导航 |
| 评论 + @ + 解决 + Pin | 保留，并增加“AI 提议”线程 |
| 导出矩阵 | 保留 PDF/PNG/SVG/Markdown/OPML/PPTX，增加 JSON 原生格式 |

### 9.2 明确不照搬

- **不照搬“无自动保存”**：本项目必须自动保存 + 版本历史 + 撤销/重做。
- **不照搬“附件变成子主题”**：附件放到节点护照，避免导图膨胀。
- **不照搬“自定义标记仅桌面端 Premium”**：Web 端也应允许用户定义学习标记。
- **不照搬“自由关系线无类型”**：关系必须有语义，否则无法被 AI 和研究模块利用。
- **不照搬“导图即演示”**：解读页和导图是两种视图，不能互相替代。

### 9.3 原创机会

**【建议】** 把思维导图做成“带证据的知识图谱视图”，而不是“画布”：

1. **节点护照**：每个节点有定义、证据、关联问答、关联页面、掌握状态、版本历史。
2. **关系语义**：关系线有类型、可筛选、可被问答引用。
3. **AI 变更提案**：AI 新增/移动/合并节点时，生成 diff，用户逐条接受/拒绝。
4. **知识时间线**：记录节点何时因哪次问答/哪份资料被添加，支持回滚到某个时间点。
5. **学习热力**：用颜色/透明度表示掌握度、复习紧迫度、证据充分度，而不是只表示重要性。
6. **双视图同步**：导图节点 ↔ 解读页 ↔ 原文位置，三向跳转并保持上下文。

## 10. 事实 / 推断清单

| 编号 | 结论 | 类型 | 来源 |
| --- | --- | --- | --- |
| X1 | 五类主题：中心/主/子/自由/概要 | 事实 | XMind Basics |
| X2 | 一个文件多 Sheet，一张图可混排多种结构 | 事实 | Sheet, Structure |
| X3 | 备注是富文本，音频备注显示为子主题 | 事实 | Note, Audio Note |
| X4 | 标记支持优先级/进度/旗标/星标等，可自定义 | 事实 | Marker |
| X5 | 链接支持网页/主题双向/本地文件/文件夹 | 事实 | Link |
| X6 | 附件插入后成为新主题 | 事实 | Attachment |
| X7 | 公式支持 LaTeX 数学与化学 | 事实 | Equation |
| X8 | 关系线可加文字、调样式、拖端点/控制点 | 事实 | Relationship |
| X9 | 概要支持多主题、可带子主题、可调范围 | 事实 | Summary |
| X10 | Pitch Mode + Presenter View 用导图做演示导航 | 事实 | XMind Blog |
| X11 | 分享权限 Viewer/Editor/No access，支持公共链接密码与嵌入 | 事实 | Sharing & Collaborating |
| X12 | 评论支持 @、解决、Pin、筛选、通知 | 事实 | Comment |
| X13 | 导出 PNG/JPEG/SVG/PDF/Excel/Word/OPML/TextBundle/PPT/Markdown | 事实 | Export |
| X14 | 桌面端不支持自动保存 | 事实 | Save File |
| X15 | 自由关系线对机器不可计算 | 推断 | 关系线设计分析 |
| X16 | 本项目应做“语义关系 + 节点护照” | 建议 | 本研究 |
