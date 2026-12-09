# 契约对齐文档

> 版本：v0.1
> 日期：2026-12-07
> 目的：将 PRD 的每个功能点与 [数据模型](../architecture/数据模型.md)（DM）和 [API 契约](../architecture/API契约.md)（API）逐项对应；发现冲突、缺口或未决事项时标出 `⚠️` 并给出建议。

---

## 1. 逐项对应

### 模块 1：首页与个人工作台

| PRD 功能 | DM | API | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| 登录/注册 | `users`、`sessions` | `/auth/register`、`/auth/login` | ✅ | 完整 |
| 继续学习卡 | `workspace_members`、`workspaces.last_activity_at` | `GET /workspaces`（list 按 `last_activity_at desc`） | ✅ | 完整 |
| 收件箱（提案/通知） | `change_proposals`、`notifications` | `GET /notifications`、`GET /workspaces/{id}/proposals` | ✅ | 完整 |
| 学习画像摘要 | `memory_profiles`（L3） | `GET /memory/profile` | ✅ | 完整 |
| 空状态模板 | 种子数据 | — | ✅ | 迁移时种子 |
| 主 CTA 添加入口 | `sources`、`files` | `POST /sources`（可选 `workspace_id`）、`POST /uploads` | ✅ | 完整 |

**缺口**：首页"最近 3 个活动（解读页/问答线程/导图节点）"API 没有统一端点。建议新增 `GET /users/me/recent-activity`，聚合 `pages`、`qa_threads`、`mindmap_nodes`、`notebooks` 各表的最近访问/修改记录。`⚠️ P0 建议补充`

---

### 模块 2：我的工作区

| PRD 功能 | DM | API | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| 网格/列表双视图 | `workspaces` + `stats` 端点 | `GET /workspaces` + `GET /workspaces/{id}/stats` | ✅ | 完整 |
| 模板新建 | `workspaces.template` | `POST /workspaces`（`template` 字段） | ✅ | 完整 |
| 打开工作区 | 路由 | — | ✅ | 前端路由处理 |
| 重命名/归档/恢复 | `workspaces.status` | `PATCH /workspaces/{id}`、`/archive`、`/restore` | ✅ | 完整 |
| 导出工作区 | `jobs`（type=export_workspace） | `POST /workspaces/{id}/export` | ✅ | 完整 |
| 删除工作区 | `workspaces.deleted_at`（软删除） | `DELETE /workspaces/{id}` | ✅ | 完整 |
| 成员邀请（P1） | `workspace_members` | `/workspaces/{id}/members` 系列 | ✅ | 已建模，MVP 只 owner |

**缺口**：工作区"流水线进度环"（parse/index/deck）需要一个聚合端点返回各阶段状态。API 契约 `GET /workspaces/{id}/stats` 已有 `pipeline` 字段，完整。

---

### 模块 3：资料导入中心

| PRD 功能 | DM | API | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| 多类型输入 | `sources.type` | `POST /sources`（`type` + `file_id` 或 `origin_url`） | ✅ | 完整 |
| 自动类型识别 | — | — | ⚠️ | 服务端逻辑，DM 无字段 |
| 解析进度 | `jobs`（type=parse_source） + `source_versions.parse_status` | `GET /jobs/{id}`、SSE `/jobs/{id}/events` | ✅ | 完整 |
| 解析契约面板 | `parse_artifacts.stats` + `warnings` | `GET /source-versions/{vid}/artifact` | ✅ | 完整 |
| 失败原因 | `sources.error`、`jobs.error` | API 错误格式 | ✅ | 完整 |
| 不支持格式降级 | — | `unsupported_source_format` 错误码 | ✅ | 完整 |
| 自动建工作区 | `POST /sources` 未指定 `workspace_id` 时创建默认 | 同上 | ✅ | 完整 |

**缺口**：`⚠️` 数据模型没有定义"资料类型 → 解析器"的映射关系。建议在 `sources.meta` 里存 `parser_used` 和 `parser_fallback`，便于后续追溯。API 契约的 `parse_artifact.parser` 字段已覆盖。

---

### 模块 4：PPT 式知识解读中心

| PRD 功能 | DM | API | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| 10 种页面类型 | `pages.page_type`（12 个值含 custom） | `pages.page_type` 字段 | ✅ | 完整 |
| 翻页与目录 | `pages.order_index` | `GET /decks/{id}/pages` | ✅ | 完整 |
| 全屏/演示/演讲者 | — | — | ✅ | 前端实现 |
| 证据抽屉 | `source_spans` | `GET /source-spans/{span_id}` | ✅ | 完整 |
| 选中文本操作 | 前端 | — | ✅ | 前端 + 后端各端点 |
| 页面检查 | `pages.evidence_count`（冗余计数） | `pages.evidence_count` | ✅ | UI 用此计数显示"推断页" |
| 重新生成本页 | `change_proposals`（target=page） | `POST /pages/{id}/regenerate` → 生成 proposal | ✅ | 完整 |
| 版本历史 | `page_revisions` | `GET /pages/{id}/revisions`、`/revert` | ✅ | 完整 |
| 收藏重点页 | — | — | ⚠️ | DM/API 均无收藏字段 |
| 页面块编辑 | `page_blocks` + 乐观锁 | `PUT /pages/{id}/blocks`（带 version） | ✅ | 完整 |
| 引用跳转 | `page_blocks.source_span_id` | `GET /source-spans/{span_id}` | ✅ | 完整 |

**缺口**：
1. `⚠️` 页面收藏/星标功能：DM 和 API 都没有。建议在 `pages.meta` 加 `favorite: boolean`，或新增 `page_favorites(user_id, page_id)` 表。MVP 可用 `meta` JSON 字段快速实现，不需要新表。
2. `⚠️` 解读模板多样性（paper/textbook/product/device）目前只在 `decks.template` 和 `workspaces.template` 字符串字段中建模，没有独立模板表。对于 P0 够用，P1 要支持"自定义模板分享"时需新建 `deck_templates` 表。

---

### 模块 5：AI 知识问答中心

| PRD 功能 | DM | API | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| 范围 chip | `qa_threads.scope_type` + `scope_id` | `scope_type` + `scope_id` 字段 | ✅ | 完整 |
| 流式回答 | SSE | `POST /qa/threads/{id}/messages`（`Accept: text/event-stream`） | ✅ | 完整 |
| 简洁回答原则 | — | — | ✅ | 服务端系统提示 + UI 共同保证 |
| 引用卡 | `citations` | `GET /qa/messages/{id}/citations` | ✅ | 完整 |
| 追问上下文 | `qa_messages.content_json`（结构化块） | 同上 | ✅ | 完整 |
| 保存到笔记 | `note_blocks` + `ref_type/ref_id` | `POST /qa/messages/{id}/save-to-notebook` | ✅ | 完整 |
| 加入导图（提案） | `change_proposals`（target=mindmap） | `POST /qa/messages/{id}/add-to-mindmap` → proposal | ✅ | 完整 |
| 创建研究问题 | `research_issues` | `POST /qa/messages/{id}/create-issue` | ✅ | 完整 |
| 联网搜索 | — | 消息里 `web_search: true` | ✅ | 由服务端检索模块实现 |

**完整**。问答模块的 DM + API 契约覆盖充分。

---

### 模块 6：思维导图中心

| PRD 功能 | DM | API | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| 自动生成导图 | `mindmaps` + `mindmap_nodes` | `POST /mindmaps/{id}/generate` | ✅ | 完整 |
| 节点基本操作 | `mindmap_nodes` 自引用 + `order_index` | `POST /mindmaps/{id}/batch` | ✅ | 批量事务 |
| 语义关系线 | `mindmap_edges.relation_type`（9 个值 + custom） | `POST /mindmaps/{id}/edges` | ✅ | 完整 |
| 节点护照 | `mindmap_nodes` 全字段 + 关联 `page_id`/`source_span_id` | 节点详情聚合查询 | ✅ | 护照各部分跨多张表 |
| AI 提案 | `change_proposals`（target=mindmap） | `GET /workspaces/{id}/proposals` + accept/reject | ✅ | 完整 |
| 大纲视图 | 前端渲染 `mindmap_nodes` 树 | `GET /mindmaps/{id}/graph` | ✅ | 完整 |
| 筛选 | 前端 + 服务端可选过滤 | 同上（可加 query params） | ✅ | 可在 API 层加 `?node_type=concept` 等 |
| 版本历史 | `mindmap_revisions` | `GET /mindmaps/{id}/revisions` + `/revert` | ✅ | 完整 |
| 导出 | — | `POST /mindmaps/{id}/export` | ✅ | 异步 job |

**完整**。导图模块覆盖充分。

---

### 模块 7：问题研究与现有成果检索

| PRD 功能 | DM | API | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| 问题账本 | `research_issues`（6 种状态） | `GET/POST /research/issues` | ✅ | 完整 |
| 证据 | `research_evidence` + `stance` | `POST /research/issues/{id}/evidence` | ✅ | 完整 |
| 检索执行 | `research_search_runs`（异步 job） | `POST /research/issues/{id}/search` | ✅ | 完整 |
| 更新候选 | `research_update_candidates` | `GET /research/issues/{id}/updates` + approve/reject | ✅ | 完整 |
| 检索历史 | `research_search_runs` | `GET /research/issues/{id}/search-runs` | ✅ | 完整 |
| 不把搜索不到当全新方向 | — | — | ✅ | 服务端业务规则，DM 状态值已固定 |

**完整**。问题研究模块覆盖充分。

---

### 模块 8：仿真与数据可视化

| PRD 功能 | DM | API | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| 可行性检查 | `simulation_runs.engine` | `POST /simulations/feasibility` | ✅ | 完整 |
| 沙箱安全限制 | `simulation_runs.limits`（cpu/memory/timeout/disk/network） | 同上 | ✅ | 完整 |
| 实时指标/日志 | `run_metrics`（bigserial） + `run_logs`（bigserial） | SSE `/simulations/{id}/events` | ✅ | 完整 |
| 运行报告 | `run_artifacts`（kind=report） | `POST /simulations/{id}/report` | ✅ | 完整 |
| 取消运行 | `simulation_runs.status=canceled` | `POST /simulations/{id}/cancel` | ✅ | 完整 |
| Docker 未就绪降级 | `engine=container` → 503 | API 错误码 `capability_unavailable` | ✅ | 完整 |

**缺口**：`⚠️` `simulation_runs.engine` 当前可选值包括 `python/notebook/container/threejs`，但 DM 中没有定义各 engine 对应的 requirements（需要的依赖、能否联网、能否读文件）。建议在 `limits` JSON 里补充，服务端用 `engine + limits` 共同决定实际运行环境。

---

### 模块 9：数据集资源中心

| PRD 功能 | DM | API | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| 筛选卡片 | `datasets` + `dataset_bookmarks` | `GET /datasets`（query params 过滤） | ✅ | 完整 |
| "自制索引"标注 | — | — | ⚠️ | API 返回需 `is_custom=true` 字段 |
| 快速实验徽章 | `datasets.quick_experiment`（boolean） | `GET /datasets?quick_experiment=true` | ✅ | 完整 |
| 许可可见 | `datasets.license` | 同上 | ✅ | 完整 |

**缺口**：`⚠️` `datasets` 表没有显式区分"自制索引"和"外部目录"的字段。建议加 `source: 'custom' | 'imported' | 'huggingface'`，或直接用 `is_custom: boolean`。前端渲染时根据此字段显示"自制索引"标识。

---

### 模块 10：个人知识库

| PRD 功能 | DM | API | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| MVP 形态 | `embedding_chunks` + 各来源表 | `GET /workspaces/{id}/knowledge/status` | ✅ | 完整 |
| 索引状态 | `sources.index_status`（none/pending/indexing/ready/failed） | 同上 | ✅ | 完整 |
| 版本化重建 | `embedding_chunks` + 重建时标记旧版本 | `POST /sources/{id}/index` | ✅ | 完整 |
| 检索评估（P1） | — | `GET /workspaces/{id}/knowledge/eval` | ✅ | P1 已留接口 |
| 连接型知识库（P1） | — | — | ⚠️ | DM 注明 P1 新增 `knowledge_bases` 表 |

**完整**。

---

### 模块 11：智能笔记本

| PRD 功能 | DM | API | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| 多入口收集 | `note_blocks` + `block_type` | `POST /notebooks/{id}/collect` | ✅ | 完整 |
| 自动排版配方 | `note_blocks.recipe`（字符串） | 同上（服务端识别类型自动填充 recipe） | ✅ | 完整 |
| 来源锚点 | `note_blocks.ref_type/ref_id` + `source_span_id` | 同上 | ✅ | 完整 |
| 反向链接 | `ref_type/ref_id` 反向查询 | `GET /notebooks/{id}/backlinks` | ✅ | 完整 |
| 块级编辑 | `note_blocks` + `order_index` | `POST /notebook-pages/{id}/blocks` 系列 | ✅ | 完整 |
| 全文搜索 | — | `GET /notebooks/{id}/search?q=` | ✅ | 完整 |
| 导出 | — | `POST /notebooks/{id}/export` | ✅ | 完整 |
| AI 提议修改 | `change_proposals`（target=notebook） | 复用 proposals 端点 | ✅ | 完整 |

**完整**。

---

### 模块 12：学习中心

| PRD 功能 | DM | API | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| 数学分步推导 | — | — | ⚠️ | DM 注明 P2 新增 `learning_items` 等表 |
| 外语学习闭环 | — | — | ⚠️ | P2，本轮不建表 |

**完整**，按原定优先级。

---

### 模块 13：长期记忆管理

| PRD 功能 | DM | API | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| 三层可视化 | `memory_events`（L1）、`memory_facts`（L2）、`memory_profiles`（L3） | `GET /memory/events`、`/facts`、`/profile` | ✅ | 完整 |
| 作用域筛选 | `memory_facts.scope` + CHECK 约束 | 同上 | ✅ | 完整 |
| 锁定保护 | `memory_facts.locked`（默认 true 对用户主动保存） | `POST /memory/facts/{id}/lock`、`/unlock` | ✅ | 完整 |
| 整理预览 | `change_proposals`（target=memory） | `POST /memory/consolidate/preview` | ✅ | 完整 |

**完整**。

---

### 模块 14：聊天渠道接入

| PRD 功能 | DM | API | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| 渠道卡片/绑定 | `channel_bindings` | `GET /channels`、`POST /channels/{ch}/bindings` | ✅ | 完整 |
| 权限矩阵 | `channel_bindings.scopes`（jsonb） | `PATCH /channel-bindings/{id}` | ✅ | 完整 |
| 合规提示 | — | — | ✅ | 前端展示；服务端对未支持渠道返回错误 |
| 测试消息 | — | `POST /channel-bindings/{id}/test` | ✅ | 完整 |
| 日志 | — | `GET /channel-bindings/{id}/logs` | ✅ | 完整 |

**缺口**：`⚠️` `channel_bindings.scopes` 是 jsonb，但没有定义具体的 scope 枚举值。建议定义：`{ qa_read: true, qa_write: false, notebook_read: true, notebook_write: false, research_trigger: false }` 这样的结构，并写入 API 契约文档。

---

### 模块 15：设置与系统管理

| PRD 功能 | DM | API | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| 搜索式设置 | `users.settings`（jsonb） | `GET/PATCH /users/me/settings` | ✅ | 完整 |
| 就绪矩阵 | `/readyz` | `GET /readyz` | ✅ | 完整 |
| 审计日志 | `audit_logs` | `GET /admin/audit-logs` | ✅ | 完整 |
| 用户/角色/配额 | `users.status`、`is_admin`、管理员功能 | `GET /admin/users`、`PATCH /admin/users/{id}` | ✅ | 完整 |
| 任务日志 | `jobs` | `GET /workspaces/{id}/jobs` | ✅ | 完整 |

**完整**。

---

## 2. 跨模块通用契约检查

### 2.1 异步任务统一

| 要求 | DM | API | 状态 |
| --- | --- | --- | --- |
| 所有耗时操作走 jobs | `jobs` + `job_events` | SSE `/jobs/{id}/events` | ✅ |
| 进度不伪造 | `jobs.progress`（smallint 0–100） | `job.progress` 事件 | ✅ |
| 幂等 | `jobs.idempotency_key` + 唯一索引 | 请求头 `Idempotency-Key` | ✅ |

### 2.2 证据链

| 要求 | DM | API | 状态 |
| --- | --- | --- | --- |
| 所有生成物挂 source_span | `source_spans` | `GET /source-spans/{span_id}` | ✅ |
| 证据置信度 | `source_spans.confidence` | 同上 | ✅ |
| 证据过期标记 | `sources.current_version_id` + `source_versions` | 重新解析后旧版本标记 | ✅ |

### 2.3 AI 写入提案

| 写入类型 | target_type | DM 字段 | API | 状态 |
| --- | --- | --- | --- | --- |
| 导图节点 | `mindmap` | `change_proposals` | accept/reject | ✅ |
| 页面重写 | `page` | `change_proposals` | accept/reject | ✅ |
| 笔记排版 | `notebook` | `change_proposals` | accept/reject | ✅ |
| 记忆整理 | `memory` | `change_proposals` | `consolidate/apply` | ✅ |
| 研究更新 | — | `research_update_candidates` | approve/reject | ✅ |

### 2.4 租户隔离

| 要求 | DM | API | 状态 |
| --- | --- | --- | --- |
| 所有业务表强制带 workspace_id | 通用字段约定 | 所有端点带 workspace 参数 | ✅ |
| RLS + FORCE RLS | 15 节清单 | 不暴露实现 | ✅ |
| 对象存储路径隔离 | `files.workspace_id` | 预签名 URL 不暴露真实路径 | ✅ |
| 管理员不能读正文 | — | 管理端 API 过滤 | ✅ |

---

## 3. 汇总：冲突与建议

| # | 位置 | 类型 | 说明 | 建议 | 优先级 |
| --- | --- | --- | --- | --- | --- |
| 1 | 首页-最近活动 | 缺口 | 无统一端点聚合各模块最近活动 | 新增 `GET /users/me/recent-activity` | P0 |
| 2 | 资料收藏/星标 | 缺口 | DM/API 均无字段 | 在 `pages.meta` 加 `favorite: boolean` 快速实现，或新增 `page_favorites` 表 | P0 |
| 3 | datasets.is_custom | 缺口 | DM 无此字段区分自制/外部 | 加 `is_custom: boolean` 字段（默认 false） | P1 |
| 4 | channel scopes 枚举 | 不明确 | `channel_bindings.scopes` jsonb 无枚举 | 定义结构并写入 API 契约 | P1 |
| 5 | deck_templates | 范围 | 无独立模板表 | P0 用字符串字段；P1 新增表支持模板分享 | 范围管理 |
| 6 | simulation engine requirements | 不明确 | `engine` 可选值存在但依赖/限制未建模 | 在 `limits` JSON 扩展或新建 `engine_capabilities` 辅助表 | P0 |
| 7 | 中文全文检索方案 | 待决 | MVP pg_trgm 对中文效果有限 | 明确 MVP 只做向量 + 三元组相似度，P1 评估分词扩展 | 技术决策 |
| 8 | Docker 未就绪降级（多处） | 范围 | 仿真、WebGL、CAD 转换均依赖环境 | 所有功能在能力不可用时必须返回明确 503 + 提示，绝不能伪装成功 | 全局原则 |

**结论**：核心实体、权限模型、证据链、提案机制、任务系统、向量检索 —— 这六大支柱在 DM 和 API 中已经对齐，支撑 P0 闭环没有结构性阻塞。上述 8 项需要在开发前补充明确。
