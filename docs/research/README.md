# 竞品研究索引与结论摘要

> 对应《项目总需求》第二阶段：研究 DeepTutor、XMind、ProcessOn 等产品，提炼可用于本项目的功能与交互设计。
>
> 研究日期：2026-12-07
> 研究范围：源码/README/官方文档优先；产品官网与用户指南；未运行完整产品、未做浏览器逆向。
> 产出性质：只做研究与文档，不包含产品代码。

## 1. 研究材料与可信度

| 对象 | 主要材料 | 版本/日期 | 证据等级 |
| --- | --- | --- | --- |
| HKUDS/DeepTutor | GitHub 源码、README、`docs-for-dev/` | v1.7.5，commit `a3bbcc70`（2026-12-03） | 高：逐文件阅读源码与文档 |
| XMind | 官网功能页、User Guide 各专题页 | 访问于 2026-12-07 | 高：官方产品文档；未实测客户端 |
| ProcessOn | 官网、使用手册、新手入门指南、更新日志 | 访问于 2026-12-07 | 中高：官方页面，部分功能需登录/付费，未实测 |
| NotebookLM | 官方产品入口、第三方教程/评测 | 访问于 2026-12-07 | 中：官方页面抓取受限，部分细节来自第三方，已标注 |
| Heptabase | 官网、官方 Wiki | 访问于 2026-12-07 | 中高：官方 Wiki 与产品页 |
| Obsidian Canvas | 官方帮助文档 | 访问于 2026-12-07 | 高：官方文档 |

**标记约定**：

- **【事实】**：源码、官方文档或官方页面可直接确认。
- **【推断】**：根据事实推导出的产品判断，未在原文中明示。
- **【建议】**：面向本项目的原创设计建议，不代表参考产品已有做法。

## 2. 文档索引

| 文档 | 内容 |
| --- | --- |
| [01-deeptutor.md](./01-deeptutor.md) | DeepTutor 的架构、功能模块、工作区、知识库、长期记忆、笔记、智能体、多渠道、前端页面与交互、多用户隔离 |
| [02-xmind.md](./02-xmind.md) | XMind 的节点组织、编辑、备注、标签、标记、关系线、主题、附件、公式、视图、协作与导出 |
| [03-processon-and-others.md](./03-processon-and-others.md) | ProcessOn 的协作、演示、导出与模板生态；NotebookLM、Heptabase、Obsidian Canvas 的补充研究 |
| [04-design-proposals.md](./04-design-proposals.md) | 面向本项目的原创功能与交互方案、信息架构、数据模型、视觉规范、MVP 优先级 |

## 3. 十个关键结论

1. **【事实】DeepTutor 的核心不是“多个功能页”，而是一套统一的 turn 运行时。** CLI、WebSocket、SDK 都汇入 `TurnApplicationService`，再由 `TurnEngine → ChatOrchestrator → Capability → Agent Loop/Tools → StreamBus` 执行。不同学习模式只是不同的 capability。[架构文档](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/ARCHITECTURE.md)
2. **【事实】DeepTutor 的工作区是“磁盘目录 + 注册表 + 资源分配”的组合。** 工作区可绑定 Skills、MCP、知识库；学习数据落在工作区 `.deeptutor/data/`，账号设置、凭据、记忆仍留在运行时根目录。[工作区文档](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/docs-for-dev/workspaces.md)
3. **【事实】DeepTutor 的记忆是文件化的 L1/L2/L3 三层，可读、可编辑、可审计，但按账号共享，不按工作区隔离。** L1 是 append-only 事件，L2 是按 surface 的事实，L3 是跨 surface 的画像/偏好/范围/近期综合。[memory/paths.py](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/services/memory/paths.py) 这正好暴露了本项目必须改进的点：**记忆要可管理，也要能按工作区限定作用域**。
4. **【事实】DeepTutor 的知识库支持“本地索引”和“连接型指针”两类。** 索引型用 LlamaIndex/GraphRAG/LightRAG 等；连接型包括 Obsidian、已建索引目录、LightRAG Server、腾讯 IMA、WeKnora、MarginNote 4、Kiwix，不复制、不重建索引。[kb_types.py](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/knowledge/kb_types.py)
5. **【事实】DeepTutor 的笔记是 BlockNote 风格的块编辑器，和“收藏夹”“题库”是三个不同概念。** 笔记支持页面树、块、来源收藏、AI 提议修改（pending suggestion）、逐块接受/拒绝、Markdown/Word/Anki 导出。[notes/blocks.py](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/notes/blocks.py) [notes/proposals.py](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/notes/proposals.py)
6. **【事实】DeepTutor 的智能体调用是“能力路由 + 有预算的 agent loop + 授权工具注册表”。** 工具是否可用由账号授权、工作区策略、能力激活、模块开关共同决定；子智能体通过 `consult_subagent` 被调用，并把过程流式写入 Activity。[agent_loop.py](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/agents/loop/agent_loop.py) [tool_registry.py](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/runtime/registry/tool_registry.py)
7. **【事实】DeepTutor 的多渠道采用 `BaseChannel` + `MessageBus` 适配器，源码中有 16 个渠道模块。** 每条入站消息被当作一次普通 chat turn；“Partner 是一个有性格、有电话号码的 chat”。[channels/base.py](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/partners/channels/base.py) [channels/registry.py](https://github.com/HKUDS/DeepTutor/blob/a3bbcc70b34bd19d603fd1c702cc40c5936105a7/deeptutor/partners/channels/registry.py)
8. **【事实】XMind 的价值在“节点语义 + 轻量富内容 + 演示交付”。** 除了中心/分支/子/自由/概要主题，还有备注、标签、标记、任务、网页/主题/本地文件链接、附件、音频备注、LaTeX 公式、编号、外框、概要、关系线；视图层有折叠、筛选、大纲、Pitch Mode、Presenter View；导出覆盖 PNG/JPEG/SVG/PDF/Office/OPML/Markdown/PPT。[XMind Basics](https://xmind.com/user-guide/xmind-basics) [Export](https://xmind.com/user-guide/export-new)
9. **【事实】ProcessOn 的核心是“低门槛作图 + 多画布 + 节点级演示 + 分享/协作双轨”。** 任何一个节点/区域都能成为演示的一页；分享链接与协作邀请分开，支持密码、有效期、查看/编辑权限；导出覆盖 PNG/JPG/SVG/PDF/Word/Excel/PPT/POS/XMind/FreeMind。[ProcessOn 新手入门](https://www.processon.com/knowledge/xinshourumen)
10. **【建议】本项目不应复制任何一家的页面，而应把“证据链”作为第一等公民。** 用统一的知识对象 ID 把“原文位置 → 解读页 → 导图节点 → 问答 → 研究结论 → 笔记块 → 仿真结果”串起来；所有 AI 生成物都可追溯、可审阅、可回退。这是 DeepTutor 的溯源能力、XMind 的节点编辑、ProcessOn 的演示交付三者结合后，我们最值得做的原创方向。

## 4. 对本项目最直接的五条设计约束

1. **【建议】先定“统一 turn/run 协议”，再定页面。** 否则问答、解读、研究、仿真会各自长出一套任务系统，无法共享上下文与流式状态。
2. **【建议】工作区是权限与数据的边界，记忆必须有作用域。** 至少区分“账号级偏好”和“工作区级知识记忆”，并允许用户把某条记忆锁定为“不可自动删除”。
3. **【建议】思维导图不是图片，而是带证据的知识图谱视图。** 节点要有稳定 ID、类型、来源、关联页面、关联问答、版本；关系线要有语义类型。
4. **【建议】解读页要同时服务“阅读”和“讲解”。** 阅读态强调证据与跳转；讲解态强调一页一个观点、演讲者备注、全屏演示；两者共用同一份页面数据。
5. **【建议】笔记本要“先识别内容类型，再排版”。** 不是把拖入内容按顺序堆叠，而是按公式、问答、引用、图表、仿真报告等类型套用版式配方，并保留来源锚点。

## 5. 未验证与限制

- DeepTutor 未实际启动运行；界面行为来自源码、README 与 `docs-for-dev/`，未验证真实浏览器中的细节动效、响应式表现和性能。
- XMind / ProcessOn 未登录实测；协作权限、付费功能、导出细节以官方文档为准，实际版本可能变化。
- NotebookLM 官方帮助页抓取受限，部分功能描述来自第三方教程，文中已标注为“二手来源”。
- 本目录中的“事实”均附来源链接；“推断”和“建议”不附来源，因为它们是本研究的新增判断。
