# 创新点：把「AI 研读」做成可回溯的闭环

## 主线

知研的主线不是「生成一段更漂亮的总结」，而是让一条知识从进入系统到被复用，全程都能回到原文的那一页：

```
页级提取 → 解读页 → 引用页码 → 阅读页 → 知识点 → 图谱 → 笔记
```

这条链路的每一环都保存同一个 `source_span` 锚点：原文某页的一段文字。解读页用它生成，问答用它做引用，导图节点用它挂接，笔记用它回跳。链路上任何一步都不是「再生成一遍」，而是对同一份已解析文本的不同视图。

下面每条创新点都对应到具体代码或已验证行为，并说明它与常见「AI 总结 / 聊天」工具的区别。

---

## 1. 页级文本是唯一事实源，解读页与原 PDF 页一一对应

**做法**：浏览器用 pdf.js 逐页提取文本，每页写成一条 `source_spans`，`kind='page'`，`locator={page}`；生成解读时，每条 span 对应一个解读页，页面 `meta.source_pages=[page]`。

**代码依据**：
- `apps/web/lib/browser-extract.ts`：`MAX_PDF_PAGES = 10`，逐页 `page.getTextContent()`，返回 `pages[]` 与 `truncated`。
- `apps/web/lib/server/modules/sources.ts`：`submitExtractedText()` 按页写入 `source_spans`，并记录 `parse_artifacts.stats`（页数、字符数、是否截断）。
- `apps/web/lib/server/modules/reader.ts`：`populateDeckFromSource()` 对每条 span 插入一个 `pages` 行和一个 `page_blocks` 文本块，块上保留 `source_span_id`；页面按 `locator.page` 排序，而不是按写入顺序。

**为什么有价值**：解读页不是模型对全文的自由改写，而是「第 N 页 → 第 N 页」的确定性映射。读者看到第 3 页的解读，就能确定它来自原 PDF 第 3 页，不会出现「总结提到的内容找不到出处」。

**与常见工具的区别**：常见工具先把全文切块、丢进向量库，再让模型生成摘要，页码在这个过程里通常被丢弃或重新猜测；知研把页号作为结构化字段保存，解读页与原文页一一对应。

---

## 2. 引用是数据库行，不是模型生成的文本

**做法**：问答检索直接在 `source_spans.quote` 上做关键词与 `pg_trgm` 相似度排序，返回的每条 `citation` 都带 `source_span_id`、`source_id`、`page`、`location`、`quote`；代码中把 `demo` 固定为 `false`，并显式区分「回答是演示」与「引用是演示」。

**代码依据**：
- `apps/web/lib/server/modules/qa.ts`：`retrieveCitations()` 从 `source_spans` 查询，`Citation.demo` 恒为 `false`；响应中 `citations_are_demo: false`、`answer_is_demo`、`demo_notice` 分开返回。
- 同一文件 `demoAnswer()`：未配置模型时，回答首行写明「【演示模式】这是演示数据，未调用真实模型」，然后只摘录真实检索到的片段，不编造答案。

**为什么有价值**：即使没有模型 Key，引用依然可核对。这避免了一个常见问题——演示时用假引用撑场面，评审无法判断哪些是真实数据。知研把「哪些是模型生成、哪些是数据库原文」拆成两个字段，接受评审逐条点开验证。

**与常见工具的区别**：多数问答产品的引用是模型在回答里顺手写出的文本，可能与原文不一致；知研的引用在生成回答之前就已从数据库取出，回答只能使用这些片段。

---

## 3. 一键跳回原文页，核对成本降到一次点击

**做法**：解读页每个内容块带「原文 p.N」按钮，点击打开证据面板，展示该锚点的原文摘录、页码与 bbox（页面图像端点未迁移，图像区显示兜底文案），底部按钮通过服务端签发的短时预签名直链直接打开原 PDF 的第 N 页。

**代码依据**：
- `apps/web/components/deck/DeckBlock.tsx`：`SourceChip` 显示 `原文 p.{page}`，点击回调 `onSource(span)`。
- `apps/web/components/deck/EvidencePanel.tsx`：证据面板展示 `span.quote`、`p.N`、bbox，底部链接为 `/api/backend/api/v1/sources/{source_id}/download#page={page}`；该端点在 2026-12-11 第三轮已实现（`apps/web/lib/server/modules/sources.ts` 的 `downloadSource` + `storage.ts` 的 `presignGetUrl`）：校验会话与工作区访问权、RLS 事务内确认资料与文件未软删后返回 302 到 300 秒预签名直链。线上实测两个入口均打开真实 PDF（200 / `application/pdf` / `#page=2` / 阅读器 2/4），越权与软删一律 404。
- `apps/web/components/deck/DeckReader.tsx`：页头同时显示「原文 p.1,2」与「结构化解析 · 未调用模型」，让读者知道当前页来自哪几页、是否经过模型改写。

**为什么有价值**：研读的核心动作是「怀疑—核对」。如果核对需要自己翻 PDF、搜索关键词，读者会放弃核对；一次点击就能看到原文页，核对才会真正发生。

**与常见工具的区别**：常见工具的「来源」通常是一个链接或一段无法定位的摘录；知研的「原文 p.N」是结构化页码，能直接落到 PDF 的指定页。

---

## 4. 知识点沿用同一锚点，图谱不是装饰

**做法**：思维导图节点可保存 `page_id` 与 `source_span_id`，生成时按标题层级和页序把已解析文本转成节点；关系线有明确类型（`prerequisite`、`causes`、`evidence_for` 等），每次修改写入版本快照。

**代码依据**：
- `apps/web/lib/server/modules/mindmap.ts`：`handleGenerateMap()` 从 `source_spans` 生成节点，响应中 `method: "rule"`、`generation.strategy`、`generated_nodes`、`warnings` 均为真实字段；`buildGraph()` 返回节点的 `page` 与 `source_span` 关联。
- 同一文件 `recordRevision()` 与 `handleRevertMap()`：节点和关系线变更后写入 `mindmap_revisions`，可按版本号回滚。
- `apps/web/lib/server/modules/notes.ts`：从导图节点收集到笔记时，`mindmap_node` 类型会带出节点关联的 `source_span_id`，并生成回到导图的链接。

**为什么有价值**：图谱最容易变成「看起来很厉害但没法核对」的示意图。知研的节点保留原文锚点，点击节点仍能回到原文页；关系线是用户可编辑、可回滚的结构，不是一次性生成的图片。

**与常见工具的区别**：常见工具的思维导图多为模型一次生成、不可追溯；知研的导图是可编辑的数据结构，节点与原文、解读页、笔记共享同一套 ID。

---

## 5. 笔记是可回跳的知识沉淀，而不是复制粘贴

**做法**：解读页的内容块、导图节点、原文片段都能收藏进笔记本；每条笔记保存 `ref_type` / `ref_id` / `source_span_id`，导出 Markdown 时自动附「来源」链接。

**代码依据**：
- `apps/web/lib/server/modules/notes.ts`：`sourceForBlock()` 根据引用类型生成回跳地址——解读页为 `/w/{workspaceId}/explain?deck=...&page=...`，导图节点为 `/w/{workspaceId}/map?map=...&node=...`，原文为 `/api/v1/sources/{sourceId}/download#page=N`（该斜杠路径缺 `/api/backend` 前缀，属已知隐患；页面侧已优先使用 `workspace_href`，导出 Markdown 中的原文链接待复验）。
- 同一文件 `handleExport()` 与 `markdownSource()`：导出内容包含章节、标签、问答、引用，并在每条块后追加「> 来源：[...](...)」。
- 搜索使用 `ilike` + `pg_trgm`（`handleSearch()`），支持中英文关键词，不谎称语义检索。

**为什么有价值**：笔记的价值在于以后还能找到出处。知研让每条笔记在导出后仍带来源链接，读者几个月后回看，仍能点到原文页，而不是面对一段无出处的文字。

**与常见工具的区别**：常见笔记工具的「来源」是手动粘贴的 URL；知研的来源是结构化外键，页面改名或换工作区后仍能按 ID 定位。

---

## 6. 知识库聚合如实标注能力边界

**做法**：知识库把资料、解读页、笔记聚合成统一列表，生成 `derived_from` 关系；没有向量模型时，`embedding_configured` 固定为 `false`；模型总结端点直接返回 503，不用规则拼接冒充。

**代码依据**：
- `apps/web/lib/server/modules/knowledge.ts`：`collectItems()` 汇总三类条目，`buildLinks()` 生成「解读页来自资料」「笔记来自解读页」的关系；`buildStatus()` 中 `embedding_configured: false`。
- 同一文件 `summarize()`：抛出 `503 capability_unavailable`，`hint` 写明「竞赛版没有模型调用；系统不会用规则拼接冒充模型总结」。

**为什么有价值**：比赛版没有向量检索和模型总结，这是事实。把「没有」明确展示出来，比用规则结果伪装成 AI 总结更可信，也让评审能准确判断产品当前能力。

**与常见工具的区别**：不少演示版会把所有能力都标成「已支持」；知研在接口和界面上都保留能力缺口说明，评审可以按缺口逐项验证。

---

## 边界与取舍

- **不是语义检索**：关键词 + `pg_trgm` 对同义词和改写句召回有限，这是比赛版的明确取舍，已在接口 `retrieval.method: "keyword_trgm"` 中标注。
- **不是万能解析器**：只对 PDF 做浏览器文本提取，且只取前 10 页；DOCX / PPTX / XLSX 返回 415，扫描件返回空提取错误。
- **不是全自动 Agent**：没有后台 Worker 和定时任务，导入、提取、生成都由用户在当前页面触发，链路的每一步都能看到状态。
- **不是模型秀**：没有真实模型 Key 时，问答就是演示模式，引用真实、回答标注演示；不把演示包装成模型效果。

这些取舍共同指向一个目标：让「可溯源」不是宣传语，而是每条数据上都能验证的字段。
