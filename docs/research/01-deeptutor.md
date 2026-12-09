# DeepTutor 深度研究

> 研究对象：[HKUDS/DeepTutor](https://github.com/HKUDS/DeepTutor)
> 版本：v1.7.5，commit `a3bbcc70b34bd19d603fd1c702cc40c5936105a7`（2026-12-03）
> 方法：克隆源码逐文件阅读 + README/`docs-for-dev/` 交叉验证；未启动完整应用，未做浏览器逆向。
> 说明：本文以“源码确认”为主；产品判断统一标为 **【推断】**，面向本项目的建议标为 **【建议】**。

## 1. 一句话定位

**【事实】** DeepTutor 是一个“agent-native learning workspace”：把 Chat、Quiz、Research、Visualize、Solve、Mastery Path、Reading、Book、Video Lesson 等学习模式，统一到同一套 turn 运行时、同一个工作区、同一套知识库与记忆之上。[README](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/README.md)

**【推断】** 它真正值得研究的不是“功能多”，而是三件事：

1. 如何让不同学习任务共享同一个会话上下文和流式执行协议；
2. 如何让知识库、记忆、笔记、智能体都围绕“可追溯的学习记录”组织；
3. 如何把大量能力做成可插拔模块，而不是写死在一个巨型应用里。

## 2. 技术架构与代码结构

### 2.1 入口与执行链

**【事实】** CLI（Typer）、WebSocket 适配器、Python SDK 都汇入 `TurnApplicationService`，再进入 `TurnEngine → ChatOrchestrator → Capability → Agent Loop/Tools → StreamBus → 持久化与回放`。[ARCHITECTURE.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/ARCHITECTURE.md)

```text
CLI / WebSocket / SDK
        ↓
TurnApplicationService（持久化受理、执行、重放）
        ↓
TurnEngine（单 turn 执行入口）
        ↓
ChatOrchestrator（按 active_capability 路由）
        ↓
TurnCapability（chat / book / reading / research / ...）
        ↓
Agent Loop（LLM + 工具调用迭代）
        ↓
Authorized Tool Registry（授权工具）
        ↓
StreamBus（逐 turn 流式事件）→ Session Store → 适配器回放
```

关键源码：

- [`deeptutor/app/service.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/app/service.py)：持久化受理、执行与重放。
- [`deeptutor/runtime/turn_engine.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/runtime/turn_engine.py)：`TurnEngine.execute()` 懒加载 orchestrator，逐个 yield `StreamEvent`。
- [`deeptutor/runtime/orchestrator.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/runtime/orchestrator.py)：`ChatOrchestrator.handle()` 读取 `context.active_capability`，默认 `"chat"`，从 `CapabilityRegistry` 取能力并调用 `capability.run(context, bus)`。
- [`deeptutor/runtime/registry/capability_registry.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/runtime/registry/capability_registry.py)：capability 注册、解析、贡献开关与插件权限检查。
- [`deeptutor/agents/loop/agent_loop.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/agents/loop/agent_loop.py)：组装 capability briefing、KB seed、工具清单，进入探索式工具调用循环。

**【事实】** `UnifiedContext` 是执行上下文；持久化、提交身份、重放、取消、恢复都属于共享 application/runtime 路径，入口不应绕过 application service 自行实例化 orchestrator。[ARCHITECTURE.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/ARCHITECTURE.md)

### 2.2 两套契约：Tool 与 Capability

**【事实】** DeepTutor 用两个协议区分“一个操作”和“一个完整 turn”：

| 契约 | 职责 | 源码 |
| --- | --- | --- |
| `BaseTool` / `ToolDefinition` / `ToolResult` | 一个由模型选择的原子操作；校验参数、执行、返回内容与结构化 metadata/error | [`core/tool_protocol.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/core/tool_protocol.py) |
| `TurnCapability` / `CapabilityManifest` | 拥有一个完整 turn 的能力；消费 `UnifiedContext`，发出流事件 | [`core/capability_protocol.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/core/capability_protocol.py) |

**【事实】** capability 目录由 `modules/manifests/` 派生，模块 manifest 负责包路径、依赖、capability、router、CLI group、导航、生命周期回调；“已安装 / 已启用 / 已就绪”是三个不同状态。[TOOLS_AND_CAPABILITIES.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/TOOLS_AND_CAPABILITIES.md)

### 2.3 技术栈与存储

**【事实】** 前端是 Next.js App Router；后端是独立打包的 Python 模块；默认安装不要求 PostgreSQL/MySQL，持久化状态写在单一 runtime-home 目录：SQLite（会话、消息、turn、题库、练习数据）+ 普通文件（设置、生成物、知识库索引、缓存、导入源文件）。[DATA_STORAGE.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/DATA_STORAGE.md)

**【事实】** 可选 PocketBase 只存部分会话集合，且当前是单用户模式；设置 `DATABASE_URL` 不会把存储切到 PostgreSQL。[DATA_STORAGE.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/DATA_STORAGE.md)

**【建议】** 本项目要求“公开部署 + 真多用户隔离”，不应照搬“单机文件优先”的存储策略。可借鉴其“runtime home 单树可备份”的思想，但主数据必须落在 PostgreSQL + 对象存储，文件只做缓存与导出。

## 3. 功能地图

**【事实】** 从 `modules/manifests/` 可确认的 capability 至少包括：

| 类别 | Capability | 用户可感知的功能 |
| --- | --- | --- |
| 对话 | `chat`、`ask_questions` | 普通问答、主动提问、工具调用、附件、知识库 grounding |
| 学习 | `book`、`mastery_path`、`immersive_reading`、`video_lesson` | 活书、掌握路径、沉浸式阅读、视频课 |
| 练习 | `deep_question`、`notebook`（练习/题库相关） | 出题、题库、复习 |
| 研究 | `deep_research` | 带引用的深度研究报告 |
| 解题 | `deep_solve` | 分步推理与讲解 |
| 创作 | `visualize`、`math_animator`、`audio_overview` | 交互式图表/HTML、数学动画、音频概览 |
| 连接 | `partner`、`kb`、`memory` | 持久伙伴、知识库、记忆工作台 |

**【推断】** 这是一张“学习全流程”能力地图：输入资料 → 阅读/构建知识 → 练习 → 研究问题 → 可视化/仿真 → 沉淀为书、笔记、题库、记忆。对本项目而言，最值得对标的是它的“能力分层”，而不是逐个功能复刻。

## 4. 工作区模型

### 4.1 工作区是什么

**【事实】** 普通对话在输入框选择或新建工作区；书籍、掌握路径、沉浸式阅读在开始弹窗选择工作区。任务的资料、会话、进度、练习记录和生成文件都保存在所选工作区；未选择时使用“默认工作区”。[workspaces.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/workspaces.md#L5-L7)

**【事实】** 工作区有两种形态：

- 默认工作区：兼容历史路径，数据在 `data/user/workspace/`、`data/user/chat_history.db` 等。
- 自建工作区：工作区文件夹内的 `.deeptutor/data/`，包含独立会话数据库、学习资料、进度和缓存。

聊天上传附件在 `chat/attachments/<会话 ID>/`；便于查看的生成文件在 `outputs/`，按功能、会话、轮次组织；设置、凭据、工作区登记信息属于账号，切换工作区不改变。[workspaces.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/workspaces.md#L9-L21)

### 4.2 工作区注册与切换

**【事实】** 工作区通过 `data/user/.runtime/workspaces.sqlite3` 注册，记录绝对路径；迁移部署时如果直接复制注册表，容器路径可能在宿主机不存在，导致 “The selected workspace folder does not exist.”。[DATA_STORAGE.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/DATA_STORAGE.md)

**【事实】** 切换工作区会重新加载当前页面、清空旧工作区界面缓存；已启动的回复和资料处理任务继续写入启动时的工作区。跨工作区打开记录前，未发送的文字及附件暂存于浏览器原工作区草稿。[workspaces.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/workspaces.md#L27-L29)

**【推断】** 这是一个很实用的细节：**“工作区切换”不是简单的 UI 过滤，而是执行上下文、草稿、缓存、任务写入目标的整体切换**。我们的工作区切换也必须定义清楚“进行中的任务归属哪个工作区”。

### 4.3 资源分配

**【事实】** 工作区可以分别为 Skills、MCP 服务和知识库选择“继承原有可用资源”或“仅使用所选资源”；选择后者但不勾选任何项目，表示该工作区停用这一类资源。取消分配不删除资源、凭据、已有对话或学习记录，更改从后续轮次生效。[workspaces.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/workspaces.md#L80-L87)

**【事实】** 工作区专属技能保存在该工作区 `skills/` 下，在已启用的同名技能中优先于账户共享、管理员分配和内置版本；MCP 连接配置及凭据由账号管理，工作区只保存服务引用，不能扩大管理员授予的权限。[workspaces.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/workspaces.md#L86-L87)

**【建议】** 本项目可以直接采用“工作区 = 资源作用域”的思想，但要把资源类型扩展为：资料源、知识库、模型策略、工具权限、记忆作用域、导出模板。这样“工作区”就不只是文件夹，而是“一个学习项目的完整运行环境”。

### 4.4 工作区提示词、归档、迁移

**【事实】** 工作区提示词最多 10,000 字符，自动应用于该工作区内的对话、解题、主动提问、引导学习、沉浸式阅读和常规可视化；每轮开始时固定当前内容，编辑从下一轮生效。Deep Research、出题和 Manim 动画流程暂不使用这部分提示词。[workspaces.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/workspaces.md#L31-L35)

**【事实】** 工作区可重命名、归档、恢复；归档保留内容并阻止新写入。迁移以功能存储为单位，先预览文件数量、体积、相关会话、自动依赖和不能迁移的原因；迁移保留源数据快照，使用 SQLite 备份接口复制数据库并校验，全部目标内容验证完成后才清理源数据；中断可“恢复迁移”。导出 ZIP 包含所选数据、依赖与校验清单，不包含账号设置和凭据；**记忆不属于迁移范围**。[workspaces.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/workspaces.md#L43-L53)

**【建议】** 我们的“工作区导出”应比 DeepTutor 更完整：把记忆作用域、自动化任务、研究问题账本、仿真配置、渠道绑定一起纳入可导出清单，并明确“哪些是账号级、哪些是工作区级”。

## 5. 知识库

### 5.1 两类知识库

**【事实】** `kb_types.py` 明确区分“索引型”和“连接型指针”：

| 类型 | 行为 |
| --- | --- |
| 默认 indexed | 上传文档 → 解析 → 分块 → 嵌入 → 检索 |
| `linked` | 指向用户已在外部建好的索引目录，原地检索，不复制、不重建 |
| `obsidian` | 指向 Markdown vault，无索引，由 Obsidian capability 直接导航实时文件 |
| `subagent` | 指向本地 agent CLI（Claude Code / Codex）或 Partner，无磁盘路径，由 `consult_subagent` 驱动 |
| `lightrag_server` | 指向外部 LightRAG Server，检索走 `/query` |
| `ima` | 指向腾讯 IMA 知识库，检索走 OpenAPI |
| `weknora` | 指向自托管 WeKnora，检索走其 API |
| `marginnote4` | 指向 MarginNote 4 学习数据，由官方 Add-on 同步 |
| `kiwix` | 指向 kiwix-serve 上的 ZIM 归档，按需搜索 |

来源：[`kb_types.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/knowledge/kb_types.py)

**【推断】** 这个“指针型知识库”设计非常重要：它把“知识来源”从“必须上传并索引”解放出来，允许接入用户已有的 Obsidian、IMA、WeKnora、LightRAG、MarginNote。对本项目而言，这意味着“知识库”应该是一个**来源适配器层**，而不是一个上传桶。

### 5.2 检索引擎与解析引擎

**【事实】** README 列出的检索引擎包括：LlamaIndex（默认，混合向量 + BM25，可选 cross-encoder 重排，FAISS exact-flat 或 HNSW）、PageIndex（推理式检索 + 页级引用）、GraphRAG、LightRAG、LightRAG Server、WeKnora、腾讯 IMA、MarginNote 4、Kiwix、Obsidian vault。每个 KB 绑定一个引擎。[README](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/README.md)

**【事实】** 文档解析引擎包括 Text-only、MinerU、Docling（本地或远程 Docling Serve）、Tika（仅远程）、markitdown、PyMuPDF4LLM、LiteParse；可在 Settings → Knowledge & documents 选择，也可用环境变量配置 Docling。[README](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/README.md)

### 5.3 索引版本与评估

**【事实】** 重建索引会写入新的扁平 `version-N` 目录并保留旧版本，避免重建过程中破坏可用索引；单个文档即使处于 error 状态也可以单独移除，不必删库重建。[README](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/README.md)

**【事实】** `deeptutor kb eval` 支持用 QA 集评估检索质量，输出 Recall@k / Precision@k / nDCG@k / MRR / MAP / Hit@k；`kb eval-diff` 比较两次报告。指标是排名的纯函数，不由模型裁判；PageIndex 因返回推理结果而非 ranked chunks，被排除在评估之外。[README](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/README.md)

**【建议】** 我们的知识库第一版不要同时上 8 种引擎。建议：

1. 默认：pgvector + 全文检索 + 可选重排；
2. 连接型：先支持“本地文件夹/Obsidian/网页站点”三种指针；
3. 评估：从第一天就记录 `retrieval_run`（query、命中的 chunk、分数、所用索引版本），否则后续无法解释“为什么答错”。

## 6. 长期记忆

### 6.1 三层结构

**【事实】** 记忆是文件化的三层系统，路径在每用户 memory root 下：

```text
trace/<surface>/<YYYY-MM-DD>.jsonl          L1，append-only 事件
L2/<surface>.md                             L2，按 surface 的事实
L3/<recent|profile|scope|preferences>.md    L3，跨 surface 综合
backup/<timestamp>/...                      v1 迁移归档
```

来源：[`memory/paths.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/services/memory/paths.py#L1-L12)

**【事实】** 七个 surface：`chat`、`notebook`、`quiz`、`kb`、`book`、`partner`、`cowriter`。L3 四个 slot：`recent`、`profile`、`scope`、`preferences`。[`memory/paths.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/services/memory/paths.py#L48-L60)

**【推断】** 这是“事件溯源 + 分层摘要”的记忆实现：L1 保留原始事实，L2 按使用场景提炼，L3 做跨场景画像。它的好处是**可审计**——每条 L2/L3 都能回指 L1 证据；坏处是**文件化存储不适合多用户高并发**，且默认按账号共享。

### 6.2 写入、编辑与整理

**【事实】** `MemoryStore` 是唯一门面：API router、LLM 工具、surface 事件钩子都通过它读写。L1 用 `emit()` 追加；L2/L3 支持读取、用户手动 `overwrite_doc()`、`delete_entry()`，自动整理通过 `update_l2/update_l3` 调用 consolidator。[`memory/store.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/services/memory/store.py#L1-L7)

**【事实】** 批量操作是原子的：`add` / `edit` / `delete` 作为一个批次整体校验，任何一条失败则整批拒绝；同一批次里对同一 id 同时 edit 和 delete 会被拒绝；文本、section、ref 必须单行；add/edit 的文本上限 240 字符；delete 原因限定为 `contradicted` / `superseded` / `stale` / `low-signal`。[`memory/ops.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/services/memory/ops.py#L1-L21)

**【事实】** consolidator 有 update / audit / dedup / merge 四种模式；可调预算默认 update L2/L3 各 20/10、audit 各 20/10、dedup 迭代 3 次且 update 后自动执行、merge 在 update/audit/dedup 后自动执行；chunk 重叠 0.10、按段落切分、1000–64000 字符。[`memory/settings.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/services/memory/settings.py#L21-L69)

**【事实】** 记忆前端有总览、L1 工作台、L2、L3、Memory Graph、Run Panel。Memory Graph 展示 L3 综合、L2 中间环、L1 外层，并画出 L2 → L1 证据边和 L3 → 贡献 surface 的链接。[`web/components/memory`](https://github.com/HKUDS/DeepTutor/tree/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/web/components/memory)

### 6.3 关键缺口

**【事实】** 工作区文档明确写道：“记忆仍由账号共享，本次不按工作区隔离。”数据迁移也明确“记忆不属于迁移范围”。[workspaces.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/workspaces.md#L18-L18)

**【建议】** 本项目必须补上三个能力：

1. **作用域**：账号级偏好（语言、讲解风格、无障碍设置）与工作区级知识记忆分开；
2. **保护**：用户“主动保存”的记忆默认锁定，自动整理不得删除，只能标记“待确认”；
3. **可解释**：每条记忆卡片显示“来自哪次对话/哪一页/哪个来源”，并提供“为什么记住”的一句话。

## 7. 笔记系统

### 7.1 三个容易混淆的概念

**【事实】** DeepTutor 里至少有三类“看起来像笔记”的东西：

| 名称 | 实际职责 | 存储 |
| --- | --- | --- |
| Learning notebook（页面/块） | 用户自己的写作、整理、AI 提议修改 | `co-writer/documents/doc_<id>/manifest.json` 等 |
| Favorites（收藏夹） | 保存原始对话、结果、来源记录，可插入笔记 | `workspace/notebook/` 下的 JSON |
| Question Bank（题库） | 题目、答案、解析、错题、练习 | SQLite，旧表名 `notebook_entries` |

来源：[DATA_STORAGE.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/DATA_STORAGE.md#L26-L47)

**【推断】** 这是 DeepTutor 的一个明显命名债务：`notebook_entries` 实际是题库，`notebook/` 实际是收藏夹，真正的笔记在 `co-writer/`。本项目应避免这种命名混乱。

### 7.2 笔记数据模型

**【事实】** 笔记页面使用可移植的 BlockNote JSON。支持的块类型包括：`paragraph`、`heading`、`bulletListItem`、`numberedListItem`、`checkListItem`、`toggleListItem`、`quote`、`codeBlock`、`table`、`image`、`video`、`audio`、`file`、`divider`、`math`、`clip`、`learning`、`noteUpload`、`callout`、`toggleHeading`、`noteColumn`、`noteColumns`、`tableOfContents`、`webCard`、`htmlEmbed`、`taskView`。校验限制：页面 ≤ 4 MB、块数 ≤ 10,000、嵌套 ≤ 16 层、块 id 唯一。[`notes/blocks.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/notes/blocks.py#L10-L117)

**【事实】** `clip` 块区分来源：如果带有 `favoriteType` 或 notebook 来源 URL，前端渲染为 `NoteFavoriteBlock`，否则渲染普通摘录/来源链接。[`NoteEditor.tsx`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/web/features/notes/components/NoteEditor.tsx#L159-L215)

### 7.3 AI 提议修改

**【事实】** AI 修改笔记不是直接写入，而是生成 pending suggestion：`propose()` 校验操作类型、加载文档、定位目标块、规范化资源、校验块、写入 `suggestions.json`；`review()` 在用户接受时再次校验当前块是否变化，应用替换/插入/删除，重新校验块树，更新 Markdown、版本号与已应用记录。[`notes/proposals.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/notes/proposals.py#L64-L201)

**【推断】** 这是本项目最应该借鉴的交互之一：**AI 对用户知识资产的修改必须是“提案”，而不是“静默覆盖”**。尤其适用于思维导图自动补充节点、笔记自动排版、解读页重新生成。

### 7.4 Dito 与导出

**【事实】** 笔记页可以把一段文字或一个块交给 Dito 讨论：解释、举例、改写、出练习题；对话附着在页面和行上；可以审阅提议后再接受，或把答案插入该行下方继续写。[README](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/README.md)

**【事实】** 笔记可导出 Markdown 或 Word；交互内容在 Word 中变为静态；带 Flash Cards 的页面可导出 Anki `.txt`，牌组名为 `DeepTutor::<note title>`，保留正反面、标签和数学公式，重复导入会更新而非重复创建。[README](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/README.md)

**【建议】** 我们的笔记本应把“来源锚点”做成块级属性，而不是只存一个 URL：`source_id + page + bbox + quote + captured_at`。这样导出 Markdown 时仍能生成可点击的回源链接。

## 8. 智能体与工具调用

### 8.1 路由与循环

**【事实】** 一个 turn 的路由由 `context.active_capability` 决定；orchestrator 从 `CapabilityRegistry` 获取 `TurnCapability`，注册 `StreamBus`，执行 `capability.run(context, bus)`。[`orchestrator.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/runtime/orchestrator.py#L103-L168)

**【事实】** agent loop 有探索预算、结算预算、推理恢复预算，控制一轮 turn 内的工具调用迭代；pipeline 拥有 LLM client、round/token 预算、工具面、消息列表、工具分发与 capability hooks。[`agent_loop.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/agents/loop/agent_loop.py#L336-L357) [`pipeline.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/agents/loop/pipeline.py#L3-L20)

**【推断】** “预算”是 agent 产品化的关键：没有预算，模型会无限调用工具；预算太大，延迟和成本不可控。我们的问答/研究/仿真都应该有显式的“步数/时间/token/费用”上限，并在界面上显示当前阶段。

### 8.2 工具面

**【事实】** 用户可开关的工具有 `brainstorm`、`web_search`、`paper_search`、`zotero_search`、`reason`、`geogebra_analysis`，配置生成模型后还有 `imagegen`、`videogen`。上下文工具包括 `rag`、`kb_files`、`knowledge_frontier`、`read_source`、`read_memory`、`write_memory`、`read_skill`、`load_tools`、`exec`、`web_fetch`、`ask_user`、`list_favorites`、`save_favorite`、`write_note`、`search_notes`、`question_bank`、`github`、`consult_subagent`、`workspace_list`、`workspace_read`、`workspace_search`、`workspace_present`、`workspace_export`。[README](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/README.md)

**【事实】** 工具是否可用由账号授权、工作区资源策略、模块选择、capability 激活共同决定；UI 或 manifest 里的工具名不能绕过这些检查。MCP/CLI 的延迟发现必须走现有 loader，不能另建平行注册表。[TOOLS_AND_CAPABILITIES.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/TOOLS_AND_CAPABILITIES.md)

**【建议】** 我们的工具层至少分四类：

| 类别 | 例子 | 默认可见性 |
| --- | --- | --- |
| 只读检索 | `search_sources`、`read_source`、`read_memory` | 自动挂载 |
| 写入资产 | `write_note`、`add_mindmap_node`、`save_research_issue` | 需要用户确认或提案 |
| 外部副作用 | `web_fetch`、`search_web`、`run_code` | 显式开关 + 审计 |
| 子智能体 | `consult_agent` | 仅在工作区授权时可见 |

### 8.3 子智能体与扩展

**【事实】** 可以连接 Claude Code、Codex、Grok CLI、Antigravity、Kimi、opencode、MiMo Code、Hermes Agent、OpenClaw、DeepSeek Harness、ACP agent 或 Partner；通过 `consult_subagent` 在 Chat turn 中调用，过程流式写入 Activity；Agent chip 或 `@` 把连接附着到会话。[README](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/README.md)

**【事实】** 还可以导入 ChatGPT 的 `conversations.json`、Claude 按项目/工作目录、Codex 按日期导入历史对话，作为可搜索、可继续的参考；Personas 复用语气/教学风格；Skills 以 `SKILL.md` 打包工作流；MCP Services 授权外部工具；CLI Apps 通过执行沙箱暴露已安装程序。[README](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/README.md)

**【建议】** 本项目第一版不要做“所有 CLI agent 都能接”。先做“一个通用子智能体协议 + 一个官方示例”，把权限、工作目录、超时、日志、产物回收做扎实，再扩展。

## 9. 多渠道接入

### 9.1 适配器结构

**【事实】** `BaseChannel` 定义渠道抽象：`name`、`display_name`、`send_progress`、`send_tool_hints`、`partner_id`、`MessageBus`、`media_dir()`、`state_dir()`、`set_setup_state()`。渠道状态（bot token、poll cursor）按 Partner 隔离，不能共享。[`channels/base.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/partners/channels/base.py#L38-L120)

**【事实】** 内置渠道模块 16 个：`dingtalk`、`discord`、`email`、`feishu`、`matrix`、`mattermost`、`mochat`、`msteams`、`napcat`、`qq`、`slack`、`telegram`、`wecom`、`weixin`、`whatsapp`、`zulip`。另有 `entry_points` 外部插件发现；内置渠道优先，插件不能覆盖同名内置。[`channels/registry.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/partners/channels/registry.py#L27-L97)

**【推断】** README 的 v1.4.3 发布说明写“15 channels”，源码目录是 16 个模块，差异可能来自 email/weixin 的计入方式或后续新增。做竞品结论时应以“源码目录 16 个模块”为准，并注明版本差异。

### 9.2 消息如何变成 turn

**【事实】** 每条入站 Web 或 IM 消息都变成一次普通 `ChatOrchestrator` turn；Partner 被描述为“一个有性格和电话号码的 chat”。[README](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/README.md)

**【事实】** Partner 有独立 `SOUL.md`、模型选择、工具策略、资料库；私有 Partner 工作区复制分配的知识库、技能、收藏；绑定工作区则共享当前文件与资源；Soul、对话、关系记忆始终独立。Partner Groups 支持多个 Partner 同场讨论、不同席位、可选讨论模式与共享记忆模式。认证用户即使共享同一个 Partner，也保留私有会话和关系记忆。[README](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/README.md)

**【建议】** 我们的渠道层应把“渠道身份”和“站点账号”分开建模：`ChannelAccount`（平台、外部 ID、凭据、状态）→ `UserChannelBinding`（绑定到本站用户、默认工作区、权限范围）→ `ChannelSession`（对话线程）。不要让渠道直接持有用户密码或绕过工作区权限。

### 9.3 合规边界

**【事实】** README 提到浏览器 WeChat QR 登录、QQ/NapCat 等渠道，但也说明渠道能力取决于安装的 extras 与凭据。[README](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/README.md)

**【建议】** 本项目只承诺官方开放平台或明确合规的接口：企业微信、飞书、Telegram Bot、Discord Bot、Slack App 优先；个人微信不承诺“已接入”，只做“研究/待评估”。这与总需求的合规原则一致。

## 10. 前端页面与交互

### 10.1 路由与导航

**【事实】** `web/app/` 使用 Next.js App Router，主要路由组：

- `(workspace)`：首页、chat、calendar、kanban、co-writer、learning（books/mastery/practice/reading/watching）、partners、whisper。
- `(utility)`：agents、knowledge-bases、memory（含 graph/l1/l2/l3/resolve）、notebooks、personalization、profile、session-handoff、settings/progress、space（chat-history/cli-apps/journal/mcp/personas/questions/skills）。
- `(settings)`：settings 及分节。
- `(auth)`：login/register；`(admin)`：admin/users。

来源：[`web/app`](https://github.com/HKUDS/DeepTutor/tree/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/web/app)

**【事实】** 默认主导航是 Home、Partners、Personalized Learning、Learning Space、Calendar、Task Board、Co-Writer、My Agents、Settings；用户可以重排侧栏、把不用的折叠到 More；导航项可以声明所需 capability 与可见 surface。[`nav-entries.ts`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/web/components/sidebar/nav-entries.ts#L41-L90)

**【推断】** 这套导航的优点是“能力驱动”——没有模型能力时入口直接锁定；缺点是“功能密度过高”，首次使用容易迷失。本项目应在“功能完整”和“首屏清晰”之间做更强的取舍。

### 10.2 Chat 输入区

**【事实】** ChatComposer 集成：附件、知识库选择、模型选择、Space 菜单、记忆/书籍/阅读/笔记本/题库/Persona 引用、语音输入、上下文预算 chip、能力模式、起始提示、任务关联、引用段落、答案附件等。[`ChatComposer.tsx`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/web/components/chat/home/ChatComposer.tsx#L1-L110)

**【推断】** 这是“重输入区”设计：所有上下文都从输入区挂载。优点是强大；缺点是认知负担高。本项目可以采用“默认精简 + 高级抽屉”的方式：默认只显示附件、知识库、发送；工具、记忆、引用、模型放进 `+` 或右侧抽屉。

### 10.3 选中文本操作

**【事实】** 在回答中选中文本会出现浮动工具栏：朗读仅播放选中内容；“Add to chat”把段落作为引用加入主输入框；“Ask”打开侧边对话，默认 Dito，也可选择 Partner、Partner Group 或已连接 Agent；在用户写下问题前不会发送。[`SelectionActions.tsx`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/web/features/chat/components/SelectionActions.tsx#L3-L13)

**【建议】** 这个交互可以直接借鉴，但要加上“保存到笔记 / 加入导图 / 标记为疑问”三个动作，让“阅读中的即时理解”能沉淀为知识资产。

### 10.4 阅读标注

**【事实】** 阅读器选中文本后出现标注工具条：高亮、下划线、写备注、引用、提问、朗读；桌面端浮动定位并夹紧到窗口边缘，移动端变成底部卡片，支持下拉关闭、Escape、点击外部关闭；备注编辑器与额外 AI 动作可滚动。[`AnnotationPopover.tsx`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/web/components/reading/AnnotationPopover.tsx#L22-L73)

**【推断】** 这是“阅读即操作”的典范：标注不是附属功能，而是问答、笔记、引用的入口。本项目应把标注层做成独立数据层，而不是阅读器内部状态。

### 10.5 记忆与笔记本界面

**【事实】** Memory Hub 用一张总览卡显示 L2/L3 文档数、L1 事件总数、最近备份，并可进入 L1/L2/L3 工作台与 Memory Graph。[`MemoryHub.tsx`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/web/components/memory/MemoryHub.tsx#L40-L95)

**【事实】** Notebooks 列表支持颜色、搜索、新建、导出 Markdown、删除；打开后是页面树 + 块编辑器 + 来源收藏选择器 + 页面菜单 + 大纲。[`NotebookConsole.tsx`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/web/components/notebook/NotebookConsole.tsx#L74-L95)

### 10.6 视觉与主题

**【事实】** 四套主题：Default、Cream、Dark、Glass；颜色用 CSS 变量承载完整颜色值，Tailwind 通过 `color-mix()` 支持透明度修饰；字体栈为 Latin + 中文黑体/宋体回退，避免中文落到浏览器默认字体。[`tailwind.config.js`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/web/tailwind.config.js#L1-L56)

**【推断】** “CSS 变量 + 多主题 + 明确 CJK 字体回退”是成熟 SaaS 的做法，值得直接采用；但 DeepTutor 的信息密度偏高，本项目应通过更大的留白、更少的同屏控件、更清晰的内容层级来提升舒适感。

## 11. 多用户与隔离

**【事实】** 多用户是可选层，角色为 `admin` / `teacher` / `student` / `user`，账号 preset 为 `standard` / `learner` / `custom`；未知角色按最小权限回退到 `user`。[`multi_user/models.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/multi_user/models.py#L9-L25)

**【事实】** 用户身份存于 `data/system/auth/users.json`，密码哈希；auth secret 单独存文件；本地多用户开启时，每个用户有独立 `data/users/<user-id>/` 工作区根。[DATA_STORAGE.md](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/DATA_STORAGE.md#L18-L33)

**【事实】** 授权拆成多个模块：`book_access`、`knowledge_access`、`model_access`、`partner_access`、`skill_access`、`tool_access`、`learning_access`、`device_credentials`、`guardians`、`learner_profile` 等。[`deeptutor/multi_user`](https://github.com/HKUDS/DeepTutor/tree/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/multi_user)

**【事实】** 注册写入用线程锁串行化，防止并发注册时多个请求都把自己提升为 admin；注释明确说单进程 FastAPI 部署被覆盖，多 worker 仍会竞争，必须依赖外部用户存储（如 PocketBase）。[`identity.py`](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/multi_user/identity.py#L30-L43)

**【建议】** 本项目从第一天就用 PostgreSQL 的用户表 + 会话表 + 工作区所有权表，所有 API/DB/对象存储查询都带 `user_id` 或 `workspace_id` 条件；不要用 JSON 文件做用户库，也不要把权限检查只放在前端。

## 12. 可借鉴与不可照搬

### 12.1 值得借鉴

| 模式 | 为什么值得 |
| --- | --- |
| Turn / Capability / Tool 三层协议 | 让问答、解读、研究、仿真共享执行、流式、取消、恢复、计费 |
| 工作区 = 资源作用域 | 知识库、技能、MCP、模型策略可以按项目隔离 |
| 版本化知识库 + 检索评估 | 索引可回滚，回答质量可量化 |
| 连接型知识库指针 | 不复制用户已有知识资产，尊重来源系统 |
| 可审计的三层记忆 | 记忆不是黑箱，能看、能改、能追证 |
| 块笔记 + AI 提议修改 | AI 不静默覆盖用户资产 |
| 渠道适配器 + 消息总线 | 新渠道是插件，不是改核心 |
| 选中文本即操作 | 阅读、问答、笔记、导出的最短路径 |
| 多主题 + CJK 字体回退 | 成熟 SaaS 的视觉基础 |

### 12.2 不应照搬

| 做法 | 问题 | 我们的替代 |
| --- | --- | --- |
| 文件优先、SQLite 为唯一后端 | 多用户并发、权限、备份、横向扩展都受限 | PostgreSQL + 对象存储 + Redis 任务队列 |
| 记忆按账号共享 | 无法满足“工作区知识隔离” | 账号级偏好 + 工作区级记忆 + 明确作用域 |
| 可选 JSON 多用户 | 多 worker 竞争、审计弱 | 正式认证/授权服务 + 数据库约束 |
| 一次支持 8 种检索引擎 | 维护成本高、行为不一致 | 先 1 套默认检索 + 适配器接口 |
| 一次支持 16 个渠道 | 合规、测试、运维成本高 | 先 2–3 个官方渠道，逐个验收 |
| 三个“笔记”概念混用 | 用户和开发者都困惑 | 明确区分“素材收藏 / 智能笔记 / 题库” |
| 首页即 Chat、功能密度高 | 新用户迷失 | 工作台式首页 + 任务导向入口 |

## 13. 事实 / 推断清单

| 编号 | 结论 | 类型 | 来源 |
| --- | --- | --- | --- |
| D1 | 所有入口汇入统一 turn 运行时 | 事实 | ARCHITECTURE.md |
| D2 | capability 与 tool 是两个不同契约 | 事实 | TOOLS_AND_CAPABILITIES.md |
| D3 | 默认存储是 SQLite + 文件，不要求 PostgreSQL | 事实 | DATA_STORAGE.md |
| D4 | 工作区可分配 Skills/MCP/KB，专属技能优先生效 | 事实 | workspaces.md |
| D5 | 记忆三层可编辑、可审计，但按账号共享 | 事实 | memory/paths.py, workspaces.md |
| D6 | 笔记是 BlockNote 块模型，AI 修改走提案 | 事实 | notes/blocks.py, notes/proposals.py |
| D7 | 工具有账号/工作区/能力/模块四重授权 | 事实 | TOOLS_AND_CAPABILITIES.md |
| D8 | 源码中有 16 个渠道适配器 | 事实 | channels/ |
| D9 | 多用户是可选层，JSON 用户库，单进程写锁 | 事实 | multi_user/identity.py |
| D10 | “首页即 Chat”导致功能密度高 | 推断 | 路由与导航结构 |
| D11 | 本项目应把证据链作为一等公民 | 建议 | 本研究 |
| D12 | 本项目应先做统一 run 协议，再做页面 | 建议 | 本研究 |
