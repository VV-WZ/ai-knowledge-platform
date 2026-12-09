# ProcessOn 与其它知识产品研究

> 研究对象：ProcessOn、NotebookLM、Heptabase、Obsidian Canvas
> 访问日期：2026-12-07
> 方法：官方产品页、官方使用手册、官方 Wiki；NotebookLM 官方帮助页抓取受限，部分细节来自第三方教程，已标注。
> 说明：未登录实测；付费/团队功能以官方文档为准。

## 1. ProcessOn

### 1.1 定位

**【事实】** ProcessOn 定位为“免费在线流程图思维导图”，支持多人实时在线协作，可用于甘特图、ER 图、UML、网络拓扑图、鱼骨图、组织结构图等多种图形；强调“兼容思维导图主流操作、键控灵活、Markdown、LaTeX、一键转化大纲/Word/PPT/Excel、多格式导入导出、多人协作、云端存储、历史版本”。[ProcessOn 官网](https://www.processon.com/)

**【推断】** ProcessOn 的核心不是“最专业的思维导图”，而是“低门槛 + 多图形 + 交付”：让非设计用户快速画出一张能分享、能演示、能导出的图。

### 1.2 编辑器结构

**【事实】** 思维导图编辑器包含：标题栏、菜单栏、编辑区、多画布管理栏、页面导航栏、右侧工具栏、顶部功能按钮。[ProcessOn 新手入门](https://www.processon.com/knowledge/xinshourumen)

**【事实】** 思维导图有四种主题：中心主题、分支主题、子主题、自由主题；逻辑关系上还有父主题、同级主题。`Enter` 新增分支主题，`Tab` 新增子主题；拖拽主题可调整其及子主题位置，甚至断开后与其他部分重组；画布会随内容自动扩展。[ProcessOn 新手入门](https://www.processon.com/knowledge/xinshourumen)

**【推断】** 这套键盘模型（Enter/Tab）已经成为思维导图用户的肌肉记忆。本项目应保留，同时增加 `Shift+Enter` 添加备注、`/` 打开插入菜单、`Cmd/Ctrl+K` 插入链接等现代编辑器快捷键。

### 1.3 右侧工具栏

**【事实】** 右侧工具栏包括：

| 工具 | 能力 |
| --- | --- |
| AI 助手 | 一键生成思维导图/流程图；7 个场景：思维导图、会议提纲、待办列表、优缺点列表、SWOT、文章大纲、PEST；支持风格美化、语法修复、中英翻译 |
| 样式 | 画布、主题、文字样式；页面背景、分支/子主题间距、文件水印（≤15 字符） |
| 结构 | 14 种思维结构，覆盖思维导图、逻辑图、树状结构图、组织结构图、鱼骨图、时间轴、树形图、括号图八大基础结构 |
| 风格 | 44 款系统风格；自定义结构、字体、线条、颜色并保存复用 |
| 图标 | 表示重要程度、完成进度、任务优先级；可改颜色、替换 |
| 图片 | 本地图片、网络链接图片、在线搜索图片；可调位置/大小 |
| 标签 | 分类与标记；可改颜色/内容，收藏为常用标签 |

来源：[ProcessOn 新手入门](https://www.processon.com/knowledge/xinshourumen)

**【事实】** 右侧工具栏元素可以通过拖拽调整位置。[ProcessOn 新手入门](https://www.processon.com/knowledge/xinshourumen)

**【建议】** “可拖拽的右侧工具栏”是一个被低估的交互：不同用户的工作流不同，固定工具栏总有人不顺手。本项目可以让用户把高频工具（公式、来源、标签、关系线）固定到右侧或底部。

### 1.4 菜单栏与结构增强

**【事实】** 菜单栏支持撤销/恢复、格式刷、关联线、概要、外框：

- **关联线**：说明任意两个节点之间的关系，可加文字描述，拖成直线或曲线，设置终点、颜色、粗细。
- **概要**：对一个或多个节点总结概括；可拖动方框选择更多节点。
- **外框**：对一个或多个节点特别强调，可在外框上方加文字注释。
- **格式刷**：把某个主题的样式快速应用到其他主题，支持多选批量调整。

来源：[ProcessOn 新手入门](https://www.processon.com/knowledge/xinshourumen)

**【推断】** ProcessOn 的“概要/外框/关联线”与 XMind 高度相似，说明这些是思维导图用户的共同心智模型。本项目的差异化不应在“有没有这些功能”，而在“这些结构能否被 AI 理解和复用”。

### 1.5 演示与会议

**【事实】** 演示功能可以让思维导图以 PPT 幻灯片形式分页演示，每个节点/区域就像一张幻灯片，适合工作汇报和内容分享。[ProcessOn 新手入门](https://www.processon.com/knowledge/xinshourumen)

**【事实】** 编辑器内可授权登录腾讯会议，被协作用户会收到视频会议邀请弹窗；未协作用户可通过会议 ID 邀请。[ProcessOn 新手入门](https://www.processon.com/knowledge/xinshourumen)

**【建议】** “节点即幻灯片”非常适合快速汇报，但不适合知识解读。本项目可以提供两种演示：

1. **快速演示**：按导图分支逐节点放大，适合 5 分钟过一遍结构；
2. **讲解演示**：使用独立解读页，每页有标题、观点、证据、图表、演讲者备注，适合 20–40 分钟讲解。

### 1.6 多画布与视图导航

**【事实】** ProcessOn 支持一个文件多个画布：底部 `+` 新增画布，可重命名、复制、删除；下载时可“导出全部画布”。页面导航栏支持预览和定位画布，内容多时可点击目标位置或拖动视图导航区域。[ProcessOn 新手入门](https://www.processon.com/knowledge/xinshourumen)

**【建议】** 本项目可以把“多画布”映射为“同一工作区的多个知识视图”：总览图、章节图、问题图、时间线。它们共享节点 ID，但布局不同。

### 1.7 分享与协作

**【事实】** ProcessOn 把“协作”和“分享”分开：

- **协作**：填写对方绑定过 ProcessOn 账号的邮箱或手机号；可设置编辑/查看权限、协作期限、协作方式（链接/二维码）；可批量移除协作者或修改权限。
- **分享**：复制分享链接，任何人可直接查看；可设置密码、有偿下载、有效期。

来源：[ProcessOn 新手入门](https://www.processon.com/knowledge/xinshourumen)

**【事实】** 评论功能支持创作者/协作者对图形或节点评论，可更改评论状态，思维导图评论内支持 `@` 相关人员，可用于任务管理、协作批注。[ProcessOn 更新日志](https://www.processon.com/updatelog)

**【事实】** 历史版本可回溯；云端多端同步、实时存储；编辑器提供手动保存入口。团队空间支持成员权限管理、离职交接、二级回收站；企业版支持团队水印、自定义团队组件库、私有化部署、单点登录。[ProcessOn 官网](https://www.processon.com/)、[ProcessOn 企业版](https://www.processon.com/enterprise)、[ProcessOn 新手入门](https://www.processon.com/knowledge/xinshourumen)

**【建议】** “协作”和“分享”分开建模非常重要：

- 协作 = 有账号、有角色、可编辑、有期限；
- 分享 = 无账号或轻身份、只读为主、可密码/有效期/水印。

本项目还应增加第三种：**课堂/评审链接**，允许访客以“学生/评审”身份提问和评论，但不能修改内容。

### 1.8 导入导出

**【事实】** ProcessOn 支持导入 `xmind`、`mmap`、`mm`、`km`、`opml`、`pos`、`vsdx`、`csv`，还可通过幕布文档链接导入。[ProcessOn 新手入门](https://www.processon.com/knowledge/xinshourumen)

**【事实】** 下载格式：

- 流程图：PNG、高清 PNG、JPG、SVG、高清 PDF、POS。
- 思维导图：Word、PPT、Excel、PNG、高清 PNG、JPG、SVG、高清 PDF、POS、FreeMind、XMind。

来源：[ProcessOn 下载说明](https://www.processon.com/support/file-download)

**【事实】** 下载 PPT 时可切换风格，官方称有 7 种风格、约 80 套 PPT 模板；内容较多的导图可以只导出选中主题为图片。[ProcessOn 新手入门](https://www.processon.com/knowledge/xinshourumen)

**【推断】** ProcessOn 的导出策略是“覆盖办公交付”：Word/Excel/PPT/PDF/图片全都要。本项目不必追求同样的格式数量，但必须覆盖三条主线：**分享（图片/PDF）→ 再编辑（JSON/OPML/Markdown）→ 演示（PPTX）**。

### 1.9 模板与社区

**【事实】** ProcessOn 有模板库、模板社区、专题库；模板可克隆；发布模板可获取曝光与收益；模板需审核。[ProcessOn 官网](https://www.processon.com/)、[ProcessOn 新手入门](https://www.processon.com/knowledge/xinshourumen)

**【建议】** 本项目的“模板”不应只是视觉模板，而应是“解读框架模板”：论文解读、教材章节、产品拆解、设备装配、论文复现、问题研究。模板要带页面类型、每页要回答的问题、推荐图表和证据要求。

## 2. NotebookLM（补充）

> 说明：NotebookLM 官方帮助页在本次抓取中返回空内容；以下“产品能力”部分来自官方产品入口与第三方教程/评测，已标注二手来源，建议后续用浏览器实测确认。

**【事实（官方入口）】** NotebookLM 是 Google 的 AI 笔记本产品，用户添加资料后获得基于资料的问答、摘要与生成物。[NotebookLM](https://notebooklm.google.com/)

**【二手来源】** 第三方教程/评测描述的能力包括：

- 上传 PDF、Docs、网页、YouTube 等来源；回答带引用，可点击跳到来源位置；
- Audio Overview：把资料转成双人播客式对话，可打断提问；
- Video Overview：把资料转成旁白视频；
- Mind Map：自动生成可点击的主题/层级图；
- Reports、Study Guide、FAQ、Quiz、Slides 等 Studio 输出；
- 多来源综合，跨资料寻找联系与矛盾。

来源：[NotebookLM Field Guide](https://learn.techwithdarin.com/guides/notebooklm/)、[NotebookLM Guide](https://notebooklm.link/)、[2026 Complete Guide](https://teachaitools.blog/blog/notebooklm-complete-guide-2026)

**【推断】** NotebookLM 最强的心智是“**来源面板 + 引用**”：用户始终知道答案来自哪一段。它的生成物（音频/视频/思维导图/测验）都是“同一组来源的不同视图”。这与本项目“一份资料 → 多种学习产物”的理念高度一致。

**【建议】** 本项目应借鉴：

1. 每个回答必须能展开“来源段落”，而不是只给链接；
2. 解读页、思维导图、问答、测验共享同一组 `source_span`；
3. 可以提供“音频概览/视频概览”作为可选学习模态，但第一版不必做；
4. Studio 式“生成物面板”可以改为“学习产物面板”：解读、导图、测验、研究、笔记。

## 3. Heptabase（补充）

**【事实】** Heptabase 定位为“visual knowledge base”，强调“不是收集知识，而是理解与创造知识”；支持把 PDF、网页、YouTube、播客、Readwise、Zotero 等来源拆成卡片，在白板上阅读与连接，并通过引用深入原文。[Heptabase](https://heptabase.com/)

**【事实】** 卡片是笔记，也是知识与想法的容器；卡片库包含 Note Card、Journal Card、Highlight Card，以及 PDF/Video/Audio/Image 等文件卡；卡片编辑器支持标题、列表、待办、折叠、表格、图片、音频、视频、文件、PDF、代码、数学公式、日期等块。[Heptabase Wiki: Fundamental Elements](https://wiki.heptabase.com/fundamental-elements?lang=zh-Hant)

**【事实】** PDF 卡片支持直接选中文本高亮，或按住 `Cmd/Ctrl` 拖拽框选区域高亮；高亮会存为 Highlight Card；也支持 Readwise 导入。[Heptabase Wiki: PDF Annotation](https://wiki.heptabase.com/pdf-annotation)

**【事实】** Heptabase AI 提供 `read_object`、`read_pdf`、`read_whiteboard`、`create_object` 等能力；可以把一本书/一章拆成带引用的白板内容。[Heptabase](https://heptabase.com/)、[Heptabase Help: Long PDF](https://support.heptabase.com/en/articles/16762580-how-do-i-use-a-whole-book-or-long-pdf-with-heptabase-ai)

**【事实】** 白板工具支持选择、连线、新卡片、文字、Mindmap 工具；Note Card 也支持高亮与批注，并可把选中文本变成 Highlight Card 放到白板上。[Heptabase Wiki: Keyboard Shortcuts](https://wiki.heptabase.com/keyboard-shortcuts)、[Heptabase Updates](https://wiki.heptabase.com/newsletters/2026-03-24)

**【推断】** Heptabase 的核心是“**原子卡片 + 空间白板 + 引用**”：先把资料拆成可复用的小卡片，再通过空间位置和连线表达理解。它比 XMind 更自由，比 Obsidian Canvas 更强调阅读与引用。

**【建议】** 本项目的思维导图可以吸收“卡片”思想：

- 每个节点本质是一张“知识卡”，可以独立存在、被多张图引用；
- 导图只是知识卡的一种布局；
- 同一张知识卡可以同时出现在“章节图”“问题图”“复习图”中；
- 卡片之间的连线有语义，位置可自由，但自动布局提供“整理建议”。

## 4. Obsidian Canvas（补充）

**【事实】** Obsidian Canvas 是可视化笔记工具：在无限画布上放置笔记和其他资源，并用线连接；可以利用大小、位置等视觉属性表达含义，把相关笔记分组。[Obsidian Help: Canvas](https://help.obsidian.md/plugins/canvas)

**【事实】** 卡片来源包括：Markdown 笔记、图片、音频、PDF、未知文件类型、纯文本卡、网页、文件夹（拖入文件夹会加入其中所有文件）；文本卡支持 Markdown、链接、代码块；可以把文本卡转换为文件。[Obsidian Help: Canvas](https://help.obsidian.md/plugins/canvas)

**【事实】** 连接线可以有方向、颜色和标签；支持分组、缩放、平移、缩放到适配、缩放到选区；画布数据以 `.canvas` 文件保存，使用开放的 JSON Canvas 格式。[Obsidian Help: Canvas](https://help.obsidian.md/plugins/canvas)

**【推断】** Obsidian Canvas 的价值在“开放格式 + 本地优先 + 卡片嵌入”。它没有强制的层级结构，适合自由思考，但不适合作为知识体系的唯一结构。

**【建议】** 本项目的画布导出应提供开放 JSON 格式，字段至少包括：`nodes`（id、type、x、y、width、height、content、source_ref）、`edges`（from、to、type、label、color）。这样未来可以导入/导出 Obsidian Canvas、XMind、ProcessOn，而不是把用户锁死。

## 5. 横向对比

| 维度 | XMind | ProcessOn | NotebookLM | Heptabase | Obsidian Canvas |
| --- | --- | --- | --- | --- | --- |
| 核心隐喻 | 思维导图 | 在线作图 | 来源笔记本 | 卡片白板 | 无限画布 |
| 基本单元 | Topic | Topic/Shape | Source + Note | Card | Card |
| 层级结构 | 强 | 强 | 弱/自动 | 中 | 弱 |
| 自由布局 | 中（自由主题） | 中（自由主题） | 无 | 强 | 强 |
| 关系线 | 自由关系线 + 文字 | 关联线 + 文字 | 无 | 连线 | 连线 + 标签/颜色 |
| 来源引用 | 链接/附件 | 链接/附件 | 强（引用到段落） | 强（引用到 PDF） | 链接/嵌入 |
| AI | 生成/扩展/整理/解释 | 生成/美化/翻译 | 问答/音频/视频/导图/测验 | 读 PDF/白板/建卡 | 无原生 AI |
| 实时协作 | 有（付费） | 强 | 有限/未确认 | 未确认 | 未确认 |
| 演示 | Pitch Mode + Presenter View | 节点/区域分页演示 | 音频/视频概览 | 白板演示/未确认 | 无原生演示 |
| 导出 | PNG/SVG/PDF/Office/OPML/MD/PPT | PNG/JPG/SVG/PDF/Office/POS/XMind/FreeMind | 未确认 | 未确认 | JSON Canvas |
| 开放性 | `.xmind` | POS | 封闭 | 封闭 | 开放 JSON |

> 表中“未确认”表示本次资料未覆盖，不应视为“没有”。

**【推断】** 五家产品分别代表五种能力：

- XMind：**结构化编辑**；
- ProcessOn：**低门槛交付**；
- NotebookLM：**来源 grounding**；
- Heptabase：**原子卡片 + 空间理解**；
- Obsidian Canvas：**开放画布**。

本项目的思维导图中心应该把五者合成一个“**证据驱动的知识图谱工作台**”：结构像 XMind，交付像 ProcessOn，引用像 NotebookLM，卡片像 Heptabase，格式像 Obsidian Canvas 一样开放。

## 6. 对本项目的直接建议

### 6.1 功能层

1. **双模式编辑器**：结构模式（自动布局、父子层级、折叠）与自由模式（卡片、自由位置、连线）。两模式共享同一份节点/边数据。
2. **节点护照**：定义、备注、标签、标记、任务、来源、关联问答、关联页面、掌握状态、版本历史。
3. **语义关系线**：前置/包含/因果/对比/应用/证据/冲突；可筛选、可被问答引用。
4. **演示双轨**：快速演示（节点放大）+ 讲解演示（独立页面 + 演讲者备注）。
5. **分享双轨**：协作（账号/角色/期限）与分享（只读/密码/有效期/水印）。
6. **开放导出**：JSON（原生）、Markdown、OPML、PDF、PNG/SVG、PPTX；可选 XMind/FreeMind 兼容。
7. **评论与提议**：人类评论 + AI 提议分开；AI 提议必须逐条接受/拒绝。

### 6.2 交互层

- `Enter` 同级、`Tab` 子级、`Shift+Tab` 提升、`Delete` 删除、`Space` 编辑、`/` 插入、`Cmd/Ctrl+K` 链接、`Cmd/Ctrl+F` 搜索、`Cmd/Ctrl+Z/Y` 撤销重做。
- 选中节点显示浮动工具条；拖拽显示对齐辅助线；多选显示批量操作。
- 右侧检查器（Inspector）显示节点护照；底部显示大纲/关系/来源三个页签。
- 画布左上角显示“当前视图：结构/自由/大纲/演示”；右上角显示“分享/导出/版本”。
- 移动端：底部工具条 + 抽屉式检查器，避免浮动面板遮挡画布。

### 6.3 数据层

- `knowledge_node`：id、workspace_id、type、title、content、source_ref、mastery、status、created_by、version。
- `knowledge_edge`：id、from_node_id、to_node_id、relation_type、label、style、created_by。
- `node_evidence`：node_id、source_id、locator（page/bbox/timestamp）、quote、confidence。
- `node_revision`：node_id、version、diff、actor、created_at。
- `presentation`：workspace_id、node_id/page_id、order、speaker_notes、transition。

**【建议】** 不要用“导图文件”作为唯一存储单位。节点和边要独立存储，导图只是“某个视图的布局”。这样同一批知识可以在不同工作区、不同视图、不同导出中复用。

## 7. 事实 / 推断清单

| 编号 | 结论 | 类型 | 来源 |
| --- | --- | --- | --- |
| P1 | ProcessOn 四类主题、Enter/Tab、自动扩展画布 | 事实 | ProcessOn 新手入门 |
| P2 | 14 种结构、44 款系统风格、自定义风格 | 事实 | ProcessOn 新手入门 |
| P3 | 节点/区域可分页演示 | 事实 | ProcessOn 新手入门 |
| P4 | 协作与分享双轨，支持权限/期限/密码/二维码 | 事实 | ProcessOn 新手入门 |
| P5 | 评论支持节点级、@、状态 | 事实 | ProcessOn 更新日志 |
| P6 | 导出覆盖 Office/图片/PDF/POS/XMind/FreeMind | 事实 | ProcessOn 下载说明 |
| P7 | NotebookLM 强调来源引用、音频/视频概览、思维导图 | 二手来源 | 第三方教程；官方入口 |
| P8 | Heptabase 以卡片/白板/引用组织知识 | 事实 | Heptabase Wiki |
| P9 | Obsidian Canvas 使用开放 JSON Canvas 格式 | 事实 | Obsidian Help |
| P10 | 五家分别代表结构/交付/grounding/卡片/开放 | 推断 | 对比分析 |
| P11 | 本项目应做“证据驱动的知识图谱工作台” | 建议 | 本研究 |
