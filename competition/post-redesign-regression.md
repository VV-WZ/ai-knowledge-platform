# 新版界面线上回归报告（ui-redesign）

- 站点：`https://37oui8aeb5r2kwugzn9.traesite.cn`
- 部署：`dep_6b1cb1418fef9537bf7f57ff`，分支 `ui-redesign`
- 时间：2026-12-12（Asia/Shanghai）
- 方式：Playwright + Chromium 真实浏览器，新建两个一次性账号，全程只走 UI 与只读 GET API；未改代码、未直连数据库/RLS
- 结论：**核心链路可用，未发现数据泄漏；1 个 P1、1 个 P2、5 个 P3，无 P0。本轮按要求未修复。**

## 一、逐项通过/失败清单

| # | 验收项 | 实测 | 耗时 | 判定 |
|---|---|---|---|---|
| 1 | 一次性账号注册并登录 | `/register` 200 → `/w` | 15.4s | 通过 |
| 2 | 新建工作区 | `/w/{ws}/overview` 200 | 14.9s | 通过 |
| 3 | 上传真实 PDF 并解析 | `demo-source.pdf`，`parsed_browser`，4 页 / 1828 字符 | 41.2s | 通过 |
| 4 | 生成解读 deck | `/explain?deck={deck}` 200 | 29.3s | 通过 |
| 5 | 1440 三栏阅读器 | 初始左 272px / 右 356px，中栏自适应 | 20.6s | 通过 |
| 6 | 左右栏调宽 | 左 272→310px；右 356→398px | <1s | 通过 |
| 7 | 阅读进度保存 | 翻到第 2 页触发 `POST /progress` 200 | 5.2s | 通过 |
| 8 | 刷新后恢复进度 | 去掉 page 参数重新进入，恢复 `2 / 4`、50%、源文 p.2 | 19.9s | 通过 |
| 9 | 提一个原文可命中的问题 | “第 2 页如何解释 scaled dot-product attention？”命中 p.2 | 10.7s | 通过 |
| 10 | 引用摘录与原文一致、页码正确 | 摘录与 PDF 第 2 页逐字一致，`page=2` | — | 通过 |
| 11 | 点击引用跳转原文并高亮 | 754ms 内切到「原文」p.2，`border-amber/50 + ring-amber/25` | 0.75s | 通过 |
| 12 | 追问落在同一会话 | 两次 `thread_id` 均为 `d50c2e71-3077-4205-a181-f32e493d8423` | — | 通过 |
| 13 | 从问答把回答存入笔记 | `POST /collect` 200、生成 1 张卡，但卡片内容为空 | 9.2s | **失败（P1）** |
| 14 | 打开笔记确认内容与来源回链 | 回链存在且 href 正确；正文为空（“问题为空/回答为空”） | 13.6s | **部分失败（P1）** |
| 15 | 知识图谱节点定位原文 | 新建图仅中心节点，`page/page_id/source_span_id` 全为 null | 10.7s | **失败（P2）** |
| 16 | 资料搜索 | “demo” 命中 1 条；无结果时显示空状态 | — | 通过 |
| 17 | 资料状态筛选 | “已解析” 过滤出 1 条 | — | 通过 |
| 18 | 资料排序 | 4 个选项可用，切到“标题 A-Z”生效 | — | 通过 |
| 19 | 删除一份资料 | `DELETE` 204；列表约 12s 后才消失 | 8.8s + 12s | 通过（体验 P3） |
| 20 | 删除后问答不再引用已删来源 | 再次提问 `citations=[]`，回答明确“没有检索到可引用的原文片段” | 8.2s | 通过 |
| 21 | 第二账号访问他人工作区/资料/解读/笔记/图谱/问答（页面） | HTTP 200，但页面渲染 404 空态；无数据泄漏 | 43.5s | **部分失败（P3）** |
| 22 | 第二账号直调他人 API | 8 个接口全部 404，错误码 `*_not_found` | — | 通过 |
| 23 | 控制台报错 | 无 JS 异常；9 次 RSC 预取 404、1 次图片 501 | — | **有问题（P3）** |
| 24 | 旧入口/按钮是否丢失 | 全局导航 10 项、阅读器 6 个工具、资料操作均在；导图“从资料生成”入口缺失 | — | **部分失败（P2）** |
| 25 | 证据留存 | 43 张截图（含探针截图）+ `run.json` 逐步 URL/状态/耗时 | — | 通过 |

关键请求与状态码（完整明细见 `run.json`）：

- `/register` 200 → `/w` 200（15.4s）
- `/w/{ws}/overview` 200（14.9s）
- `/w/{ws}/sources` 200（7.2s）；PDF 解析 41.2s
- `/w/{ws}/explain?source={sid}` 200（7.8s）→ `/w/{ws}/explain?deck={did}` 200（29.3s）
- `POST /api/v1/decks/{did}/progress` 200（5.2s）
- 清空 page 参数重进 `/explain?deck={did}` 200（19.9s，加载后恢复 p.2 并回写 URL）
- `POST /api/v1/workspaces/{ws}/qa` 200 ×2（阅读器问答 10.7s，追问同 thread）
- `POST /api/v1/notebooks/{nid}/collect` 200（生成 1 张空内容卡）
- `/w/{ws}/notes` 200（13.6s）；`/w/{ws}/map` 200（10.7s）；`/w/{ws}/ask` 200（12.4s）
- `DELETE /api/v1/sources/{sid}` 204（8.8s，列表约 12s 后刷新）
- `GET /api/backend/api/v1/sources/{sid}/download` 302 → Supabase Storage
- 隔离 API 8 个全部 404

## 二、响应式核对（阅读器，宽度沿用拖拽后的持久化值）

| 视口 | 左目录 | 右问答 | 抽屉入口 | 横向溢出 | 助手按钮遮挡 |
|---|---|---|---|---|---|
| 1440×900 | 310px 可见 | 398px 可见 | — | 无（scrollWidth 1440） | 无碰撞 |
| 1024×768 | 310px 可见 | 收起 | “打开 AI 问答”可用，抽屉 448px | 无（1024） | 无碰撞 |
| 390×844 | 收起 | 收起 | 目录 320px / 问答 366.6px，均可开合 | 无（390） | 无碰撞 |

- 左右栏拖拽在 1440 生效，且宽度通过本地存储延续到后续视口（1024 左栏仍为 310px）。
- 390/1024 抽屉打开后 `scrollWidth === innerWidth`，无横向滚动。
- 吉祥物/“AI 助手”按钮位于顶栏（1440 时 x=886,y=10,104×36），三档视口均未与顶栏其他可点元素相交或被遮挡。
- 截图：[1440](screenshots/post-redesign/27-reader-1440x900.png)、[1024 抽屉](screenshots/post-redesign/26-tablet-ask-drawer.png)、[390](screenshots/post-redesign/27-reader-390x844.png)、[390 目录抽屉](screenshots/post-redesign/24-mobile-directory-drawer.png)、[390 问答抽屉](screenshots/post-redesign/25-mobile-ask-drawer.png)。

## 三、跨账号隔离

第二账号（`postredesign-b-*@example.com`）访问第一账号对象：

| 页面 | HTTP | 页面表现 | 数据泄漏 |
|---|---|---|---|
| `/w/{ws}/overview` | 200 | 404 空态 | 否 |
| `/w/{ws}/sources` | 200 | 404 空态 | 否 |
| `/w/{ws}/explain?deck=…` | 200 | 404 空态 | 否 |
| `/w/{ws}/notes` | 200 | 404 空态 | 否 |
| `/w/{ws}/map` | 200 | 404 空态 | 否 |
| `/w/{ws}/ask` | 200 | 404 空态 | 否 |

API 侧全部 404：workspace、source、deck、deck pages、notebook、mindmap graph、sources 列表、mindmaps 列表。页面未出现对方工作区名、资料名、deck 标题或回答内容。
证据：[隔离截图](screenshots/post-redesign/21-isolation-工作区总览.png)、[API 明细](file:///d:/快速入门/var/ui-redesign/post-redesign/run.json)。

## 四、缺陷清单（本轮不修）

### P1｜问答“存入笔记”后卡片内容为空

- 现象：工作区问答点击「存入笔记」提示“已收藏 1 条到笔记本，并自动套用排版”，但笔记里生成的问答卡标题为“未命名条目”，正文显示“（问题为空）”“（回答为空）”，仅保留“问答：问答消息”来源回链。
- 证据：[存入后的笔记](screenshots/post-redesign/16-note-with-source.png)、[收藏后问答页](screenshots/post-redesign/15-ask-saved-to-note.png)；API 读取 `content = {title, answer:"", markdown:"", question:""}`。
- 代码定位：前端只提交 `{ type: "qa_message", id }`，未带 question/answer（[AskLens.tsx](file:///d:/快速入门/apps/web/components/workspace/AskLens.tsx#L563-L565)、[AskLens.tsx](file:///d:/快速入门/apps/web/components/workspace/AskLens.tsx#L613-L619)）；服务端从请求体读取 `content.question/answer` 并落库（[notes.ts](file:///d:/快速入门/apps/web/lib/server/modules/notes.ts#L1070-L1087)），因此写入空值。
- 复现：
  1. `/w/{ws}/ask` 提一个能命中原文的问题；
  2. 回答卡片点「存入笔记」；
  3. 打开 `/w/{ws}/notes`，查看“回归测试笔记本”第一张问答卡。
- 影响：用户以为已保存，实际笔记不可用；来源回链仍可点。

### P2｜知识图谱缺少“从资料生成”入口，自动节点无法定位原文

- 现象：`/w/{ws}/map` 新建导图只生成 1 个中心节点；选中后检查器显示“尚未关联解读页，可在下方「证据与关联」里手动关联”。节点 API 数据为 `page=null, page_id=null, source_span_id=null`，无处可点“定位原文”。
- 证据：[知识图谱](screenshots/post-redesign/17-knowledge-map.png)、[新建前](screenshots/post-redesign/17a-map-before-create.png)、[新建表单](screenshots/post-redesign/17b-map-create-open.png)。
- 代码定位：空状态与创建逻辑只承诺“自动生成中心节点，然后添加分支、关系线与证据”（[MindmapWorkbench.tsx](file:///d:/快速入门/apps/web/components/mindmap/MindmapWorkbench.tsx#L772-L782)）；检查器仅在 `node.page` 存在时显示“定位原文”（[NodeInspector.tsx](file:///d:/快速入门/apps/web/components/mindmap/NodeInspector.tsx#L122-L139)）。服务端虽有 `POST /mindmaps/{id}/generate`，但前端组件中没有任何调用入口。
- 复现：打开知识图谱 → 新建 → 创建并打开 → 选中心节点 → 检查器“证据与关联”上方显示“尚未关联解读页”。
- 影响：与演示脚本“新建导图并选择同一份资料，点生成”的预期不一致；自动生成的知识图谱无法完成“节点→原文”的验收链路（手动关联仍存在）。

### P3｜删除资料后列表约 12 秒才消失

- 现象：确认删除后 `DELETE /api/v1/sources/{id}` 立即返回 204，但资料卡与“资料总数 1”在 0/2/4/8 秒仍存在，约 12 秒后才变为“还没有资料 / 资料总数 0”。
- 证据：[删除后 2s](screenshots/post-redesign/22-source-deleted.png)、[12s 观测](screenshots/post-redesign/31-delete-refresh-observation.png)。
- 复现：资料管理 → 资料操作 → 删除资料 → 确认删除，观察列表与统计。
- 影响：无即时反馈，用户可能重复删除；最终状态正确，服务端已删。

### P3｜笔记的来源回链不定位到原问答消息

- 现象：笔记里“问答：问答消息”的 href 为 `/w/{ws}/ask?message={id}`，但打开后问答页忽略 `message` 参数，停留在“对话历史 0 / 正在加载历史…”，未打开对应 thread，也无高亮。
- 证据：[回链落地页](screenshots/post-redesign/32-ask-message-deeplink.png)。
- 复现：笔记页点击“问答消息”来源 chip。
- 影响：回链只能回到问答首页，不能回到具体回答。

### P3｜跨租户页面 HTTP 状态为 200（UI 显示 404），但无数据泄漏

- 现象：第二账号打开他人 6 个页面，文档响应均为 200，页面渲染“页面不存在或无权访问”404 空态；对应 API 均为 404。
- 证据：[隔离截图](screenshots/post-redesign/21-isolation-工作区总览.png)。
- 复现：账号 B 登录后直接访问账号 A 的 `/w/{ws}/*`。
- 影响：不影响数据隔离，但 HTTP 语义/监控会把越权访问记为成功，建议后续统一为 404。

### P3｜空工作台侧栏预取不存在的 `/workspaces/ask|map|explain`

- 现象：新账号注册后进入 `/w`（0 个工作区）时，侧栏“AI 文献问答/知识图谱/阅读历史”预取 `/workspaces/ask`、`/workspaces/map`、`/workspaces/explain`，产生 9 次 `_rsc` 404（3 个 URL，账号 A/B 空态各触发一轮）与控制台 “Failed to load resource”。创建首个工作区后链接变为 `/w/{ws}/...`，恢复正常。
- 证据：`run.json` 的 `console` 段。
- 复现：新注册账号进入 `/w`，打开控制台。
- 影响：仅空态出现，控制台噪音，易掩盖真实错误。

### P3｜证据面板页面图像仍为 501（既有遗留）

- 现象：打开证据面板触发 `GET /api/backend/api/v1/source-spans/{id}/image?dpi=150&crop=true` 501，页面显示“无法渲染 PDF 页面图像，可打开原始 PDF”；“打开原始 PDF”链接 302 到 Supabase Storage，可正常下载。
- 证据：[证据面板](screenshots/post-redesign/20-evidence-panel.png)。
- 复现：阅读器展开“原文摘录”→ 点「查看」。
- 影响：页图功能不可用，但有兜底入口；非本轮改版引入的旧问题，本轮仍未修复。

## 五、控制台与网络

- 无 JavaScript `pageerror`、无未捕获异常。
- 控制台错误共 10 条：9 条为上述空工作台 `_rsc` 404 的重复输出（3 个 URL），1 条为 `source-spans/*/image` 501。
- 主流程业务接口未见 5xx；隔离场景的 404 均为预期。

## 六、旧入口/按钮核对

- 全局导航 10 项齐全：工作台、我的知识库、文献资料、工作区、AI 文献问答、知识图谱、智能笔记、阅读历史、收藏、设置。
- 阅读器工具齐全：收藏本页、页面批注、版本记录、全屏、上一页、下一页；`AI 解读/原文` 切换、目录、AI 问答、原文摘录均在。
- 资料页：上传、搜索、状态筛选、排序、卡片/表格、下载原文、去问答、删除资料均在；“下载原文”302 正常。
- 缺失：知识图谱的“从资料生成/选择资料生成”入口（见 P2）。

## 七、证据与复跑

- 截图目录：[post-redesign](screenshots/post-redesign)（43 张）
- 机器可读明细：[run.json](file:///d:/快速入门/var/ui-redesign/post-redesign/run.json)（每步 URL、状态码、耗时、检查项、控制台/网络记录）
- 复跑脚本：[run.mjs](file:///d:/快速入门/var/ui-redesign/post-redesign/run.mjs)、[probe2.mjs](file:///d:/快速入门/var/ui-redesign/post-redesign/probe2.mjs)
- 本轮账号：`postredesign-a-*@example.com`（有数据）、`postredesign-b-*@example.com`（空账号，用于隔离）；工作区 `31468dab-56a8-41b0-a096-fdfc3a78db9e`，deck `c7494458-392f-4e76-b4e6-6a3722c1fc73`，notebook `a820a015-9c0d-4187-a3ae-1a3c20368913`，map `4764aa66-2400-4518-9cc1-ce5872b594c6`。
- 基线问题：为验证删除刷新，另外上传并删除了一份 `demo-source.pdf`；未触碰数据库与 RLS。
