# 创新点：把「AI 研读」做成可回溯的闭环

## 主线

知研的主线不是「生成一段更漂亮的总结」，而是让一条知识从进入系统到被复用，全程都能回到原文的那一页：

```
页级提取 → 解读页 → 引用页码 → 阅读器原文摘录/高亮 → 知识图谱 → 块笔记
```

这条链路的每一环都保存同一个 `source_span` 锚点：原文某页的一段文字。解读页用它生成，问答用它做引用，图谱节点用它挂接，笔记用它回跳。链路上任何一步都不是「再生成一遍」，而是对同一份已解析文本的不同视图。

下面每条创新点都对应到具体代码或已验证行为，并说明它与常见「AI 总结 / 聊天」工具的区别。

---

## 1. 页级文本是唯一事实源，解读页与原 PDF 页一一对应

**做法**：浏览器用 pdf.js 逐页提取文本，每页写成一条 `source_spans`，`kind='page'`，`locator={page}`；生成解读时，每条 span 对应一个解读页，页面 `meta.source_pages=[page]`。TXT / MD 按 3000 字符分页，保持同样的页结构。

**代码依据**：
- `apps/web/lib/browser-extract.ts`：`MAX_PDF_PAGES = 10`，逐页 `page.getTextContent()`；`TEXT_READ_LIMIT_BYTES = 600_000`，大文本只读头部并标记截断。
- `apps/web/lib/server/modules/sources.ts`：`submitExtractedText()` 按页写入 `source_spans`，并记录 `parse_artifacts.stats`（页数、字符数、是否截断）；`SUPPORTED_SOURCE_EXTENSIONS` 只含 `.pdf`、`.txt`、`.md`、`.markdown`。
- `apps/web/lib/server/modules/reader.ts`：`populateDeckFromSource()` 对每条 span 插入一个 `pages` 行和一个 `page_blocks` 文本块，块上保留 `source_span_id`；页面按 `locator.page` 排序。
- 单文件上限 25MB（`storage.ts` 的 `MAX_UPLOAD_BYTES`，较上一版 22MB 上调），客户端与服务端双重校验。

**为什么有价值**：解读页不是模型对全文的自由改写，而是「第 N 页 → 第 N 页」的确定性映射。读者看到第 3 页的解读，就能确定它来自原 PDF 第 3 页。

**与常见工具的区别**：常见工具先把全文切块、丢进向量库，再让模型生成摘要，页码在这个过程里通常被丢弃或重新猜测；知研把页号作为结构化字段保存。代价也明确：只解析 PDF / TXT / MD，PDF 只取前 10 页。

---

## 2. 引用是数据库行，不是模型生成的文本

**做法**：问答检索直接在 `source_spans.quote` 上做关键词与 `pg_trgm` 相似度排序，返回的每条 `citation` 都带 `source_span_id`、`source_id`、`page`、`location`、`quote`；响应把「回答是否为演示」与「引用是否为演示」拆成两个字段。

**代码依据**：
- `apps/web/lib/server/modules/qa.ts`：`retrieveCitations()` 从 `source_spans` 查询，`Citation.demo` 恒为 `false`；响应中 `citations_are_demo: false`、`answer_is_demo`、`demo_notice` 分开返回。
- 同一文件 `demoAnswer()`：未配置模型时，回答首行写明「【演示模式】这是演示数据，未调用真实模型」，然后只摘录真实检索到的片段。
- 2026-12-13 线上抽验：`mode=demo`、`persisted=true`、引用 1 条、`citations_are_demo=false`、`thread_list.total=1`（`competition/screenshots/final/qa-check.json`）。

**为什么有价值**：即使没有模型 Key，引用依然可核对。知研把「哪些是模型生成、哪些是数据库原文」拆成两个字段，接受评审逐条点开验证。

**与常见工具的区别**：多数问答产品的引用是模型在回答里顺手写出的文本，可能与原文不一致；知研的引用在生成回答之前就已从数据库取出。

**边界**：检索是关键词 + trigram，不是向量语义检索。中文-only 提问在英文资料上会命中不到；演示问题需要带英文原文关键词。

---

## 3. 一次点击跳回原文页，并在原文摘录中高亮

**做法**：解读页每个内容块带「原文 p.N」按钮，点击打开证据面板；问答引用链接带 `sourcePage=N`，落地阅读器后自动切到「原文」视图、滚动到对应页摘录并高亮该页。

**代码依据**：
- `apps/web/components/deck/DeckBlock.tsx`：`SourceChip` 显示 `原文 p.{page}`，点击回调 `onSource(span)`。
- `apps/web/components/deck/DeckReader.tsx`：`jumpToSourcePage()` 找到包含目标原文页的解读页，`setDocView("source")`、`setHighlightPage(target)`，随后滚动到 `source-page-{target}`；原文摘录按页分组，命中页加 `border-amber/50 + ring-amber/25` 高亮。
- `apps/web/components/deck/EvidencePanel.tsx`：展示 `span.quote`、页码、bbox、置信度；底部「打开原始 PDF」指向 `GET /api/backend/api/v1/sources/{id}/download#page=N`。
- 同日线上抽验：引用落地 URL 带 `sourcePage=2`，`highlightedCount=1`，高亮文本以「原文 p.2 …」开头（`competition/screenshots/design-round3/online-verify.json`）。

**为什么有价值**：研读的核心动作是「怀疑—核对」。如果核对需要自己翻 PDF、搜索关键词，读者会放弃核对；一次点击就能看到原文页与高亮摘录，核对才会真正发生。

**与常见工具的区别**：常见工具的「来源」通常是一个链接或一段无法定位的摘录；知研的「原文 p.N」是结构化页码，能直接落到原文页并标出命中的摘录。

---

## 4. 知识点沿用同一锚点，图谱从资料或解读生成

**做法**：`/w/{id}/map` 提供「从资料生成」与「从解读生成」两个入口；生成时按页序和标题层级把已解析文本转成节点，节点保存 `page_id`、`source_span_id`，检查器可「定位原文」。关系线有明确类型（`prerequisite`、`causes`、`evidence_for` 等），每次修改写入版本快照。

**代码依据**：
- `apps/web/components/mindmap/MindmapWorkbench.tsx`：`generateOpen` / `generateKind` / `generateId`，调用 `POST /api/v1/mindmaps/{id}/generate`，提示「已从资料原文/解读页生成 N 个节点，节点均带真实原文定位」。
- `apps/web/lib/server/modules/mindmap.ts`：`handleGenerateMap()` 从 `source_spans` 或解读页生成节点，响应中 `method: "rule"`、`generation.strategy`、`generated_nodes`、`warnings` 均为真实字段；`buildGraph()` 返回节点的 `page` 与 `source_span` 关联。
- `apps/web/components/mindmap/NodeInspector.tsx`：节点有 `page` 时显示「定位原文」；没有时明确写「尚未关联解读页」。
- `recordRevision()` 与 `handleRevertMap()`：节点和关系线变更后写入 `mindmap_revisions`，可按版本号回滚。

**为什么有价值**：图谱最容易变成「看起来很厉害但没法核对」的示意图。知研的生成入口直接消费真实资料，节点保留原文锚点，关系线是可编辑、可回滚的数据结构。

**与常见工具的区别**：常见工具的思维导图多为模型一次生成、不可追溯；知研的导图节点与原文、解读页、笔记共享同一套 ID。生成是规则生成，不冒充模型生成。

---

## 5. 笔记是 Notion 式块编辑器，也是可回跳的知识沉淀

**做法**：笔记以块卡片组织，支持摘要卡、公式卡、问答卡、结论卡、图表卡、实验卡、参考文献卡、节点卡、图像卡与分隔线；块可拖拽重排，阅读器内容块 / 图谱节点可拖入笔记，支持内联编辑、排版配方、标签、批注、全文搜索与 Markdown 导出。

**代码依据**：
- `apps/web/components/notebook/NotebookWorkbench.tsx`：`BlockCard` 支持拖拽重排（`NOTE_BLOCK_MIME`）与外部拖入（`NOTE_DRAG_MIME`），标题与正文 `onBlur` 保存，`RECIPE_OPTIONS` 切换配方，`addBlock("note" | "divider")` 新增块。
- `apps/web/lib/notebook.ts`：`BLOCK_LABELS` 列出 9 类卡片 + 分隔线；`sourceHref()` 优先使用 `workspace_href`；`evidenceImageSrc()` 生成 `source-spans/{id}/image` 地址。
- `apps/web/lib/server/modules/notes.ts`：内容块、问答消息、图谱节点、原文片段都可 `collect` 进笔记；`handleExport()` 与 `markdownSource()` 在每条块后追加「> 来源：[...](...)」；搜索使用 `ilike` + `pg_trgm`。
- 同日线上抽验：问答收藏后笔记块 4 张，回答正文 1281 字符非空；新增分隔线成功，配方列表完整（`extra-verify-2.json`）。

**为什么有价值**：笔记的价值在于以后还能找到出处。知研让每条笔记在页面与导出中都带来源链接，几个月后回看仍能点回解读页或原文页。

**边界**：图表卡的「查看裁剪图」仍指向未实现的页图接口，点击不会得到图片；核对版式应使用「打开原始 PDF」。这一点不包装成可用。

---

## 6. 问答不是一次性聊天：线程、消息、引用一起落库

**做法**：每次提问把用户消息、助手回答、引用写入 `qa_threads` / `qa_messages`，返回 `thread_id`；追问落在同一线程；问答页可加载历史线程与消息；笔记里的问答来源可深链回对应消息。

**代码依据**：
- `apps/web/lib/server/modules/qa.ts`：`persistExchange()` 写 `qa_threads`、`qa_messages` 与引用；响应返回 `thread_id`、`message_id`、`persisted`；`listThreads()` 与消息接口读取历史。
- `apps/web/components/workspace/AskLens.tsx`：线程列表、历史消息加载、引用跳转、收藏入口。
- 线上抽验：两次追问 `thread_id` 相同；`qa_threads` 计数从 0 变 1；线程列表返回 1 条（`qa-check.json`、`post-redesign-regression.md`）。

**为什么有价值**：研读是连续的，用户需要回看上次问过什么、引用过哪一页。把问答当临时 UI 状态，刷新就丢；落库后，问答与解读、笔记共享同一工作区上下文。

**与常见工具的区别**：常见聊天工具的会话与文档引用是脱节的；知研的线程属于工作区，消息里的引用仍指向 `source_span`，可以继续回跳。

---

## 7. 跨区域数据库往返治理：把「语句数」压成「往返数」

**做法**：会话解析从 6–7 次往返降到 4 次（缓存命中 0 次）；同一事务内独立的读语句并发发出、在同一连接上管线化；笔记本列表的 N+1 改为两条聚合 SQL；新增工作区级阅读进度批量接口，资料页不再按解读数量发起最多 40 次请求。

**代码依据**：
- `apps/web/lib/server/auth.ts`：`resolveSessionUncached()` 把 `set_config` 与 SELECT 成对管线化；`globalThis` 上的会话缓存与 single-flight 让同一 cookie 的并发请求共享一次解析；登录/注册成功预热缓存。
- `apps/web/lib/server/db.ts`：连接槽位与 `PoolQueueTimeoutError` 区分「排队」与「连接损坏」；`APP_DB_DIAG=1` 时暴露 `x-db-statements` / `x-db-ms` / `x-db-session`。
- `apps/web/lib/server/modules/notes.ts`、`reader.ts`、`sources.ts`、`qa.ts`、`mindmap.ts`、`handlers.ts`：独立查询改为同批 `Promise.all`，`stats` 四读合并，`deck pages` 从 10 条语句压到 6 次往返。

**实测效果**（部署 `dep_6b1d9b57e48a30ad4c8436b6`，2026-12-13）：
- 端点 P50 最慢（reader pages）从 8 865ms 降到 4 021ms（-55%），P95 从 9 903ms 降到 6 518ms（-34%）；
- 页面 P50：`/w` 7 938ms、notes 7 716ms、reader 7 908ms；页面 P95：`/w` 8 401ms、notes 8 227ms、reader 8 052ms；
- 42 并发三轮 P95 为 11.3 / 13.1 / 13.2 秒，503/504 为 0/0。

**为什么有价值**：比赛版是跨区域数据库 + 单进程 Next.js，单次往返成本约 470–930ms。把 11–19 条逐条等待压成 3–6 次往返，是不改变数据模型就能拿到的真实收益；但它把页面从 13–14 秒降到 5–8 秒，并没有变成「瞬时打开」。

**边界**：会话未命中仍加 4 次往返；页面扇出仍分阶段。下一步需要页面级聚合端点，而不是继续加缓存 TTL。

---

## 边界与取舍

- **不是语义检索**：关键词 + `pg_trgm` 对同义词和改写句召回有限，接口 `retrieval.method: "keyword_trgm"` 已标注；中文-only 问题在英文资料上会命中不到。
- **不是万能解析器**：只对 PDF / TXT / MD 做提取；PDF 只取前 10 页，TXT / MD 只读前 600 KB；DOCX / PPTX / XLSX 直接 415。
- **不是页图查看器**：`source-spans/:id/image` 未实现，证据面板只保证摘录、页码与 bbox；笔记「查看裁剪图」不可用。
- **不是真实模型**：无模型 Key 时回答标注演示，引用真实；五个未开放入口如实说明，不填充示例数据。
- **不是低延迟产品**：页面端到端 5–8 秒，并发 P95 11–13 秒；这是当前跨区域部署的真实表现。

这些取舍共同指向一个目标：让「可溯源」不是宣传语，而是每条数据上都能验证的字段。
