# 线上验收测试报告（知研 · 比赛版）

- 公开站点：https://37oui8aeb5r2kwugzn9.traesite.cn
- 当前部署：`dep_6b1b1f55fcb2d78a8062979c`（2026-12-11 第三轮线上复验，访问策略：所有人可见）
- 上一轮部署：`dep_6b1b078c911779b9bfe50ca1`（第二轮复验所用版本，记录保留）、`dep_6b1ac55d`（第一轮 14 步走查所用版本，记录保留不改）
- 报告时间：2026-12-11（Asia/Shanghai）
- 第一轮线上走查时段：2026-12-11 00:49–01:41
- 第二轮线上复验时段：2026-12-11 04:29–04:58（结果见「七、第二轮线上复验（live-v2）」）
- 第三轮线上复验时段：2026-12-11 06:31–06:33（结果见「八、第三轮线上复验（live-v3）：原始 PDF 下载与收藏即时刷新已修复」）
- 测试浏览器：Chromium（Playwright 1.49，headless），视口 1440×950；第二轮为 Edge/Chromium headless，主视口 1440×950，另测 1280×900、390×844
- 测试账号（一次性、非真实个人）：`walk091712@example.com`；第二账号 `walk2tail383788@example.com`；第二轮 `livev2-1796934585174@example.com`
- 测试资料：`competition/demo-source.pdf`（4 页、4.3 KB、全合成英文文本，不含真实个人资料或第三方版权内容）
- 原始日志：`var/e2e/walkthrough-2026-12-11.log`、`var/e2e/walkthrough-tail-2026-12-11.json`；第二轮 `var/e2e/live-v2-2026-12-11.json`、`var/e2e/live-v2-stability-2026-12-11.json`
- 截图与逐步索引：第一轮 `competition/screenshots/`（14 张）与 `competition/screenshots/index.md`；第二轮 `competition/screenshots/live-v2/`（18 张）与 `competition/screenshots/live-v2/index.md`；第三轮 `competition/screenshots/live-v3/`（12 张，6 张本地 + 6 张线上，文件名前缀 `live-` 为线上）

## 一、结论摘要

本次从「未登录 + 新账号」开始，在公开站点上完成了注册、建工作区、上传演示 PDF、浏览器页级提取、生成解读、阅读、带页码引用问答、引用回跳、证据面板、导图、笔记保存与搜索、退出、第二账号隔离共 14 个步骤。

- 主链路「页级提取 → 解读页 → 引用页码 → 阅读页 → 知识点/导图 → 笔记」可以走通，问答引用页码与原文页一致。
- **2026-12-11 第二轮线上复验（部署 `dep_6b1b078c911779b9bfe50ca1`）结论**：删除资料后不再返回其引用、历史笔记显示「来源已删除」徽章、工作区总览为真实计数、三档视口无横向溢出、5 分钟内未复现 30 秒假死；同时确认 `GET /api/v1/sources/:id/download` 在线上实测为 **501**，页面上「打开原始 PDF」指向的正是该未迁移端点，无法真正打开 PDF。
- **2026-12-11 第三轮线上复验（部署 `dep_6b1b1f55fcb2d78a8062979c`）结论：上述 501 问题已修复。** Next 版新增 `GET /api/v1/sources/:id/download`，校验会话与工作区访问权后在 RLS 事务内确认资料与文件未软删，返回 302 跳转到 300 秒有效的 Storage 预签名直链。线上两个入口（阅读页证据面板、问答引用）各点一次，新标签页均为真实 PDF：HTTP 200、`content-type: application/pdf`、首字节 `%PDF-`、4352 字节、`#page=2` 片段保留、Chromium 阅读器显示 **2 / 4** 页并落在第 2 页正文。同一轮还修复了「收藏后阅读页 dock 仍显示尚未创建笔记本」的即时刷新问题。详见「八、第三轮线上复验（live-v3）」。原始的 501 记录保留在 §2.3 与 §三 第 6 条，作为「历史问题与修复」。
- 以下 3 条是**第一轮（`dep_6b1ac55d`）**的原始结论，其中第 2 条已在第二轮修复并线上验证，第 1、3 条仍保持当前状态，保留原文以便对照：
  1. **证据面板的页面图像未渲染**：Next 版没有承接 `/api/v1/source-spans/:id/image`，图片加载失败后显示兜底文案；同一锚点的文字摘录、页码正常（第二轮仍如此）。
  2. **工作区总览的分项计数显示「—」**：`GET /api/v1/workspaces/:id/stats` 当前返回 501，页面按能力缺口展示。**第二轮已修复：返回 200 与真实计数。**
  3. **导图节点未关联原文锚点**：本轮只验证到「新建导图 + 中心节点落库」，检查器显示「尚未关联 source_span 证据」；这是本轮操作范围，不代表接口没有关联能力。
- 另在测试数据清理时复现一个边界问题：删除某份资料后，问答仍能检索到该资料的 `source_spans`，引用会指向已删除的 source，回跳阅读器时显示「暂无可展示的解读页面」。详见「三、本次发现的问题」第 4 条。**第二轮已修复并线上验证不再复现。**
- 未发现数据库 30 秒假死复现；本次连续操作期间没有出现 504。

## 二、本次实测

### 2.1 主流程逐步结果

| # | 步骤 | 结果 | 可见证据 |
| --- | --- | --- | --- |
| 1 | 打开 `/register`，用新邮箱注册 | **通过** | 注册后跳转 `/w`；截图 `01` |
| 2 | 新建工作区「公开走查 2026-12-11」 | **通过**（计数有缺口） | 进入 `/w/{id}/overview`；七个镜头入口正常；分项计数「—」，页面写「统计不可用」；截图 `02` |
| 3 | `/import` 选择该工作区，直传 PDF | **通过** | 状态 `pending_manual`，文件 4.3 KB；截图 `03` |
| 4 | 浏览器 pdf.js 逐页提取（前 10 页） | **通过** | 状态 `parsed_browser`；`4 页 / 1828 字符`；解析器 `browser-pdfjs`；证据锚点 4；`truncated: false`；截图 `04` |
| 5 | 生成解读 | **通过** | 面板预选资料并说明「不调用模型改写」；生成后进入阅读页；截图 `05`、`06` |
| 6 | 阅读页与阅读进度 | **通过** | 目录 4 页、页头「原文 p.1」「结构化解析 · 未调用模型」、阅读进度 25%；截图 `06` |
| 7 | 提问并核对引用页码 | **通过** | 问题含第 2 页与 `scaled dot-product attention`；返回 1 条引用，页码「第 2 页」，摘录含该关键词；检索 `keyword_trgm`，2465 ms，命中 4 个关键词；页面明确标注「演示数据，未调用真实模型」；截图 `07` |
| 8 | 从引用回跳阅读器 | **通过** | 回跳 URL 带 `source`、`sourcePage=2`、`deck`、`page`；页头「原文 p.2」，页码 2/4；截图 `08` |
| 9 | 打开原文证据面板 | **部分通过** | 面板显示 `p.2` 与第 2 页真实摘录，底部有「打开原始 PDF（第 2 页）」按钮；页面图像未渲染并显示兜底文案；截图 `09`。**第一、二轮该按钮实际打开的是 501 错误页，原文「可用」表述不成立；第三轮已修复为真实 PDF 跳转，见 §2.3** |
| 10 | 新建导图并打开画布 | **部分通过** | 导图「公开走查导图」创建成功，画布 1 节点 0 关系线，中心节点可见；检查器显示尚未关联 `source_span` 与解读页；截图 `10` |
| 11 | 新建笔记本、写入并保存笔记 | **通过** | 页面显示「已保存」，正文为「第 2 页用 scaled dot-product attention 说明检索与核对的对应关系。」；截图 `11` |
| 12 | 在笔记本内全文搜索 | **通过** | 页面「搜索结果 · 1」；接口 `GET /notebooks/{id}/search?q=scaled+dot-product+attention` 返回 `total: 1`；截图 `12` |
| 13 | 退出登录 | **通过** | 回到 `/login`；截图 `13` |
| 14 | 第二账号访问第一账号工作区 | **通过** | 页面 HTTP 404「页面不存在或无权访问」；`GET /workspaces/{id}` 404；`GET /sources/{id}` 404；截图 `14` |

### 2.2 本次使用的真实标识

| 对象 | 值 |
| --- | --- |
| 工作区 | `bf8700b6-8e6b-41df-a84f-04ca1e290536` |
| 资料 | `9aedccf3-c554-4680-9890-02625a7ae7d1` |
| 解读 | `26124a79-3867-4727-8a74-8c3e792b45cd` |
| 导图 | `48b81568-c7ea-467e-8e4d-926fa1f85b47`（1 节点 / 0 关系线） |
| 笔记本 | `5c9d05b3-d3e6-496a-b92f-b5367c194281`（1 条目） |

### 2.3 订正（2026-12-11 第二轮实测后）

| 原记录 | 订正后的事实 |
| --- | --- |
| 第 9 步「打开原始 PDF（第 2 页）」可用；§一「原始 PDF 跳转正常」 | **第一/二轮不成立，第三轮已修复。** 历史问题：按钮链接为 `/api/backend/api/v1/sources/{id}/download#page=2`，第二轮线上 `GET /api/backend/api/v1/sources/{id}/download` 返回 **501 `capability_unavailable`**，新标签页只显示 JSON；Next 版路由表未注册该路由，前端也未使用预签名 URL 或 Storage 直链。**修复后事实（部署 `dep_6b1b1f55fcb2d78a8062979c`，2026-12-11 06:31 线上实测）**：证据面板与问答引用两个入口各点一次，新标签页为真实 PDF——HTTP 200、`content-type: application/pdf`、首字节 `%PDF-`、4352 字节，地址保留 `#page=2`，Chromium 阅读器显示 **2 / 4** 且正文即第 2 页。实现为 `GET /api/v1/sources/:id/download` 在校验会话与工作区访问权后，于 RLS 事务内确认资料与文件未软删，返回 302 至 300 秒有效的 Storage 预签名 GET 直链（不代理字节）。 |
| §二 2.1 第 2 步、§三 问题 2「工作区计数不可用」 | 已修复：`GET /api/backend/api/v1/workspaces/{id}/stats` 线上返回 200，总览显示真实数字并标注「统计已加载」。 |
| §三 问题 3「删除资料后其 spans 仍可被检索」 | 已修复：删除后同一问题不再返回该资料引用；历史笔记显示「来源已删除」徽章。 |
| §三 问题 4「笔记卡显示（暂无正文）」 | 已修复：笔记卡按 `answer/excerpt/caption/title` 兜底展示正文。 |
| §三 问题 5「导入页统计徽章在 1440 下被裁切」 | 已修复：1440 / 1280 / 390 三档实测徽章完整、无横向溢出。 |

## 三、本次发现的问题

> 以下均为在公开站点上实际观察到的行为，未做美化；按影响从小到大排列。

1. **P1｜证据面板页面图像不可用**
   - 现象：点击内容块「原文 p.2」，面板正确显示页码与摘录，但图片区域显示「当前环境无法渲染 PDF 页面图像，可打开原始 PDF 查看第 2 页」。
   - 原因（静态核对）：Next 版路由表没有 `/api/v1/source-spans/:id/image` 的承接实现，`EvidencePanel` 请求该地址失败后进入 `onError` 兜底。
   - 影响：不影响「摘录 + 页码」的核对链路（打开原 PDF 的问题已在第三轮修复，见第 6 条），但产品简介里「显示页面图像」的表述需要改成当前实际状态。
   - 证据：`screenshots/09-evidence-panel.png`。

2. **P2｜工作区总览分项计数不可用**（**已修复**：2026-12-11 第二轮线上验证，保留原始记录）
   - 现象：总览的「镜头计数」全部为「—」，右上角标注「统计不可用」。
   - 原因：`GET /api/v1/workspaces/:id/stats` 在当前部署返回 501，页面按缺口如实展示，不伪造数字。
   - 影响：不影响资料、解读、问答、笔记各自页面；但「工作区真实计数」不能作为已完成能力宣传。
   - 证据：`screenshots/02-workspace-overview.png`。

3. **P3｜删除资料后其 spans 仍可被问答检索到**（**已修复**：2026-12-11 第二轮线上验证，保留原始记录）
   - 复现：同一工作区存在两份同内容资料时，对其中一份执行 `DELETE /api/v1/sources/{id}` 返回 204，资料列表只剩一份；随后提问，回答仍返回被删除 source 的引用；点击引用回跳，页面显示「暂无可展示的解读页面」。
   - 影响：属于数据清理边界问题；正常单资料流程不受影响，但会让引用指向已删除对象。
   - 说明：该现象出现在本次测试数据清理阶段，依据当时的 `DELETE 204` 响应、资料列表只剩 1 条、以及随后问答仍返回旧 source 引用与回跳空页面的观察；该轮临时日志已被最终重跑覆盖。

4. **P3｜笔记卡正文区显示「（暂无正文）」**（**已修复**：2026-12-11 第二轮线上验证，保留原始记录）
   - 现象：笔记正文已写入并显示「已保存」，但卡片标题下方仍显示「（暂无正文）」，正文在下方 Markdown 编辑区可见。
   - 影响：纯展示层问题，数据已保存且搜索可命中。
   - 证据：`screenshots/11-note-saved.png`。

5. **P3｜导入页统计徽章在 1440px 下被裁切**（**已修复**：2026-12-11 第二轮线上验证，保留原始记录）
   - 现象：`pages_extracted / characters / page_total / truncated` 等徽章横向溢出卡片右边界，`truncated:` 的值被裁掉。
   - 影响：不影响数据正确性，窄屏或长值时可读性下降。
   - 证据：`screenshots/04-parsed-browser.png`。

6. **P1｜「打开原始 PDF」指向未迁移端点，实际 501（第二轮新增，第三轮已修复）**
   - 历史现象（第二轮）：证据面板底部「打开原始 PDF（第 2 页）」与问答引用的「打开原始 PDF（第 2 页）」链接都是 `/api/backend/api/v1/sources/{id}/download#page=N`；线上点击后新标签页显示 `{"error":{"code":"capability_unavailable","message":"该模块比赛版尚未迁移",…}}`，HTTP 501。
   - 原因：Next 版路由表（`apps/web/lib/server/modules/registry.ts`）未注册 `GET /api/v1/sources/:id/download`；`<a>` 的 `#page=N` 只是浏览器片段，不会让服务端返回 PDF。
   - 修复（第三轮，部署 `dep_6b1b1f55fcb2d78a8062979c`）：`apps/web/lib/server/modules/sources.ts` 新增 `downloadSource` 并注册 `GET /api/v1/sources/:sourceId/download`——`requireUser` → `loadSource` → `requireWorkspace`，在 RLS 事务内取最新版本并校验 `files.deleted_at is null`；无文件返回 `source_has_no_file` / `file_not_found`（404），未登录 401，越权与软删一律 404，错误体仍为 `{error:{code,message,details,request_id}}` + `x-request-id`。响应是 302 + `location` 预签名 GET（`DOWNLOAD_URL_TTL_SECONDS = 300`）+ `cache-control: no-store`，不经过服务端流式代理，避开网关 30 秒首字节限制。
   - 修复后证据（2026-12-11 06:31–06:33 线上实测）：两个入口均为真实 PDF——200 / `application/pdf` / `%PDF-` / 4352 字节 / `#page=2` 保留 / 阅读器 2/4；截图 `screenshots/live-v3/live-03-evidence-pdf-page2.png`、`live-06-citation-pdf-page2.png`。
   - 历史证据（保留）：`screenshots/live-v2/11-evidence-panel.png`、`screenshots/live-v2/12-download-501.png`。

## 四、此前会话实测（非本次重新执行）

以下项目在之前的会话中已完成并留有截图/日志；本次材料整理直接引用，不声称是本次重新跑出的结果。

| 项目 | 结论 | 证据 |
| --- | --- | --- |
| 注册、登录、会话 Cookie | 可用 | `var/e2e/01-register-filled.png`、`02-workspace.png`，`e2e-run6.log` |
| PDF 预签名直传 Storage | 可用，单文件上限 25MB | `var/e2e/03-uploaded-pending.png`、`upload-probe.log` |
| 浏览器 pdf.js 页级提取 | 可用，前 10 页，逐页 `source_spans` | `var/e2e/04-parsed-browser.png` |
| 解读页生成、阅读进度 | 可用 | `var/e2e/05-create-deck.png`、`06-reader.png` |
| 带页码引用的问答（`mode=demo`） | 可用；引用为真实检索结果，回答明确标注演示 | `var/e2e/07-ask-citation.png` |
| 规则导图与图谱 | 可用（`method: rule`） | `var/e2e/08-mindmap.png` |
| 笔记保存与全文搜索 | 可用 | `var/e2e/09-note-saved.png`、`10-note-search.png` |
| 知识库聚合 | 可用，`embedding_configured: false` 如实返回 | 此前会话接口验收记录 |
| 第二账号隔离 | 工作区/资料/解读/笔记/问答均 404 | 此前会话验收；本轮 `14` 复验工作区与资料 404 |
| 数据库 30 秒假死修复 | 读 10s/写 20s 预算、6s 语句超时、空闲连接探测、10s 鉴权缓存；连续 15 分钟零 504 | 提交 `863b590`、`apps/web/lib/server/db.ts`、`auth.ts` |
| 数据库权限收敛 | Alembic `0007_privilege_lockdown`；51 表、53 条策略、50 张业务表 RLS 并 FORCE；`anon/authenticated` 对 public/extensions 无 USAGE；`service_role` 的 TRUNCATE/REFERENCES/TRIGGER 已撤销 | `services/backend/migrations/versions/0007_privilege_lockdown.py` |
| 线上部署 | Trae 站点公开可访问；第一轮 `dep_6b1ac55d`，第二轮 `dep_6b1b078c911779b9bfe50ca1`，第三轮 `dep_6b1b1f55fcb2d78a8062979c` | 第一轮 14 步线上操作；第二轮见 §七；第三轮见 §八 |

## 五、未覆盖 / 未接入

| 项目 | 状态 | 说明 |
| --- | --- | --- |
| 真实 AI 模型回答 | **未覆盖** | 线上无模型 Key，问答为 `mode=demo`；回答文本由检索片段拼装，页面明确标注，不冒充模型 |
| 向量语义检索 | **未接入** | 当前为关键词 + `pg_trgm`；`retrieval.method = keyword_trgm` |
| `users/me/recent-activity`、`capabilities` | **501** | 页面有兜底提示 |
| `workspaces/:id/stats` | **已实现** | 2026-12-11 第二轮线上验证返回 200 与真实计数；不再属于缺口 |
| 证据面板页面图像端点 | **未接入** | `/api/v1/source-spans/:id/image` 未在 Next 版实现，面板显示兜底文案；仅影响导出 Markdown 的图表/图片链接与面板配图 |
| 原始 PDF 下载 | **已实现** | 2026-12-11 第三轮线上验证：`GET /api/backend/api/v1/sources/{id}/download` 返回 302 至 300 秒预签名直链，两个入口均打开真实 PDF（200 / `application/pdf` / 4352 字节 / `#page=2` / 阅读器 2/4）；不再属于缺口 |
| 预签名下载链接的有效期 | **设计限制** | 直链 300 秒过期，超时需重新点一次入口；属有意设计，避免长时有效直链外泄 |
| `notes.ts` 原文 href 前缀 | **已实测，不修** | 2026-12-11 07:05–07:06 线上实测：该字段 `/api/v1/sources/{id}/download#page=1` 直接访问为 **404**（网关只分发、不兜底）；但 UI（`apps/web/lib/notebook.ts` 的 `sourceHref`）与导出 Markdown（`notes.ts` 的 `markdownSource`）都优先取 `workspace_href`，而原文分支的 `workspace_href` 恒非空，因此当前没有可达入口去触发这个坏地址。决定不改代码，理由与实测数据见 §九 |
| 笔记 Markdown 导出 | **已实测（2026-12-11）** | `POST /api/backend/api/v1/notebooks/{id}/export` 线上返回 200；来源行输出的是 `workspace_href`（`/w/{ws}/sources?source={sid}`）。但图表配图行用的是 `/api/v1/source-spans/{id}/image?...`：线上 404，且该端点本身仍是 501，图片不会显示。见 §九 |
| DOCX / PPTX / XLSX 文本解析 | **未覆盖** | 可上传登记，解析请求按设计返回 415，不假装成功 |
| 超过 10 页的 PDF 截断提示 | **未覆盖** | 本轮演示 PDF 为 4 页，`truncated: false`，未触发截断分支 |
| 扫描件 / 无文本层 PDF | **未覆盖** | 代码会报「未提取到文本」，本轮未造样本验证 |
| 导图节点关联 `source_span`、版本回滚 | **未覆盖** | 本轮只创建了中心节点；检查器显示尚未关联 |
| 后台 ARQ Worker 与定时任务 | **未部署** | 比赛版导入为同步前端流程 |
| 知识库「模型总结」 | **503** | 项目主动拒绝用规则拼接冒充模型总结 |
| 移动端 / Firefox / Safari | **未覆盖** | 本轮只测 Chromium 桌面视口 |
| 演示视频 | **待录制** | 脚本见 `competition/demo-script.md` |

## 六、结论与提交建议

1. 可对外宣称：页级提取、解读页与原文页一一对应、引用带真实页码、引用可回跳阅读器、证据摘录可核对、点击可打开原始 PDF 第 N 页（第三轮线上实测）、删除资料后不再引用、工作区真实计数、笔记可保存与搜索、跨账号 404 隔离。
2. 不应宣称：证据面板有页面图像、真实模型问答、向量检索、DOCX 解析、原始 PDF 直链长期有效（预签名 300 秒）。
3. 提交前建议补「导图节点关联原文」的实测（代码已存在，本轮未覆盖）；「笔记 Markdown 导出」已于 2026-12-11 实测通过，见 §九。
4. 本报告没有使用任何密钥；测试账号为一次性 `example.com` 邮箱，演示 PDF 为全合成文本，可随材料公开。

## 七、第二轮线上复验（live-v2，2026-12-11）

- 部署：`dep_6b1b078c911779b9bfe50ca1`（分支 `trae-contest-zero-cost`，提交 `2b99370`；构建 34 秒完成，状态 Succeeded）
- 站点：https://37oui8aeb5r2kwugzn9.traesite.cn
- 账号：`livev2-1796934585174@example.com`（新账号，注册后自动登录）
- 工作区：`d20c4522-8cf3-4426-b78f-5f826d2b162f`；资料：`88b23b73-ae21-478f-92ff-c9d7e6c3ee6e`；解读：`ef78bcdf-25c5-4770-96cb-d851fe0ef826`
- 截图：`competition/screenshots/live-v2/`（18 张），索引 `competition/screenshots/live-v2/index.md`
- 原始记录：`var/e2e/live-v2-2026-12-11.json`、`var/e2e/live-v2-stability-2026-12-11.json`

### 7.1 逐项结果

| # | 复验项 | 结果 | 可见证据 |
| --- | --- | --- | --- |
| 1 | 新账号注册登录 → 上传 PDF 到 Storage → 解析成 `parsed_browser` → 生成解读页 → 提问拿到引用并核对页码 | **通过** | 注册后进入 `/w`；上传后 `pending_manual`（4.3 KB）；解析后 `parsed_browser · 4 页 / 1828 字符`、`browser-pdfjs`、4 个证据锚点；解读页 4 页、页头「原文 p.1」；提问返回 1 条引用、页码「第 2 页」、摘录含 `scaled dot-product attention`，`keyword_trgm` 2036 ms；回跳后页头「原文 p.2」；截图 `01`–`10` |
| 2 | 删除资料后用同一问题再问；历史笔记打开看「来源已删除」徽章 | **通过** | `DELETE /api/backend/api/v1/sources/{id}` 返回 204；再问显示「0 份资料可选」「没有检索到引用」，命中 0 条；笔记页来源芯片显示「来源已删除：原资料已删除」，正文正常、不白屏；截图 `15`、`16` |
| 3 | 工作区总览分项计数为真实数字 | **通过** | `GET /api/backend/api/v1/workspaces/{id}/stats` 返回 200，`counts` 为 `sources 1 / decks 1 / pages 4 / mindmap_nodes 0 / qa_threads 0 / research_issues 0 / notebooks 1`；总览显示同样数字并标注「统计已加载」；删除后 `sources` 变 0；截图 `14`、`17` |
| 4 | 「打开原始 PDF」是否 501、实际走哪条路径 | **本轮确认为 501（第三轮已修复）** | 本轮页面链接为 `/api/backend/api/v1/sources/{id}/download#page=2`；线上 `GET` 该路径返回 501 `capability_unavailable`（`migrated:false`），新标签页只显示 JSON；`/api/v1/sources/{id}/download` 返回 Next 404；截图 `11`、`12`。**修复后结果见 §八：两个入口均打开真实 PDF。** |
| 5 | 1440 / 1280 / 390 无横向溢出，导入页统计徽章完整 | **通过** | 三档实测 `scrollWidth == innerWidth`（1440/1280/390），4 个统计徽章均未超出卡片右边界；截图 `03`–`05` |
| 6 | 连续观察 readyz 与首屏，确认无 30 秒假死 | **通过** | 5 分钟内 15 次 `GET /api/backend/readyz` 全部 200（292–676 ms）；5 次 `GET /w` 首屏 HTTP 200，DOM 完成 8.0–8.5 秒，均远低于 30 秒，无 504；截图 `18` |

### 7.2 本轮明确说明

- 首屏 8 秒左右偏慢，但稳定且可交互，不属于此前 30 秒假死问题。
- 页面没有删除资料的 UI；本轮删除用同源接口完成（204），未伪造界面操作。
- 点击「收藏」后阅读页的笔记本 dock 仍显示「尚未创建笔记本」（未即时刷新），但 `stats` 与笔记页确认已创建笔记本并写入 1 条记录。**第三轮已修复：点击后立即显示「正在创建笔记本…」，创建成功后 dock 直接变为已创建状态，无需刷新页面（见 §八）。**
- 证据面板页面图像仍未实现，与上一轮一致，本轮未改变（第三轮仍未改变）。

## 八、第三轮线上复验（live-v3，2026-12-11）：原始 PDF 下载与收藏即时刷新已修复

- 部署：`dep_6b1b1f55fcb2d78a8062979c`（分支 `trae-contest-zero-cost`，状态 Succeeded）
- 站点：https://37oui8aeb5r2kwugzn9.traesite.cn
- 验证时间：2026-12-11 06:31–06:33（Asia/Shanghai），Chromium headless（Playwright 1.49），视口 1440×950
- 账号：`docktest-1796939729087@example.com`（一次性测试账号）
- 工作区：`e288cef3-cb8c-4ce2-b282-5c4987526266`；资料：`13322dea-5267-4360-9c73-f2fa4f247f35`；解读：`13eaa83b-d4fc-4545-b097-7cf73c4ee7a0`；第 2 页：`fee58a2f-56d2-4297-91d7-8aeee2b98351`
- 截图：`competition/screenshots/live-v3/`（12 张；前缀 `live-` 的 6 张为线上截图，其余 6 张为同构建本地生产模式截图）

### 8.1 修复内容

| 项 | 改动 |
| --- | --- |
| 原始 PDF 下载 | `apps/web/lib/server/modules/sources.ts` 新增 `downloadSource` 并注册 `GET /api/v1/sources/:sourceId/download`；`apps/web/lib/server/modules/storage.ts` 新增 `DOWNLOAD_URL_TTL_SECONDS = 300` 与 `presignGetUrl()`。流程：`requireUser`（未登录 401）→ `loadSource` → `requireWorkspace`（越权 404），RLS 事务内取最新版本并校验 `files.deleted_at is null`；无文件 `source_has_no_file`、文件缺失 `file_not_found`（均 404）。响应 302 + `location` 预签名 GET + `cache-control: no-store` + `x-request-id`，不做服务端流式代理，避开网关 30 秒首字节限制。 |
| 收藏后 dock 不刷新 | `apps/web/components/notebook/useNotebookCollect.ts` 新增 `creating` 状态（创建前置位、`finally` 复位）；`NotebookDock.tsx` 在未创建时按该状态显示「正在创建笔记本…」，新建按钮在创建期间禁用。 |

### 8.2 逐项结果

| # | 复验项 | 结果 | 可见证据 |
| --- | --- | --- | --- |
| 1 | 阅读页证据面板「打开原始 PDF（第 2 页）」 | **通过** | 链接 `/api/backend/api/v1/sources/13322dea…/download#page=2`；点击后新标签页落到 Storage 预签名直链，HTTP 200、`application/pdf`、首字节 `%PDF-`、4352 字节，地址保留 `#page=2`，阅读器显示 **2 / 4** 且正文为「2 Method: Scaled Dot-Product Attention」；截图 `live-02`、`live-03` |
| 2 | 问答引用「打开原始 PDF（第 2 页）」 | **通过** | 同一资料、同一响应特征（200 / `application/pdf` / `%PDF-` / 4352 字节 / `#page=2` / 阅读器 2/4）；截图 `live-05`、`live-06` |
| 3 | 收藏后 dock 即时刷新 | **通过** | 点击前「尚未创建笔记本」→ 0s/1s/4s 显示「正在创建笔记本…」→ 8s 变为「快速收集笔记本」，12s 稳定；期间未刷新页面；截图 `live-04` |
| 4 | 越权与软删返回 404（本地生产构建 + 同源 API） | **通过** | owner 302；匿名 401；他人账号 404 `source_not_found`；删除资料后 404；预签名直链实测 200 `application/pdf` |
| 5 | 片段行为 | **确认** | 302 到预签名地址后 `#page=N` 片段由浏览器保留，Chromium 阅读器据此落在第 N 页，前端无需拼接 |

### 8.3 本轮之后仍未覆盖

- `GET /api/backend/api/v1/source-spans/:id/image` 仍无 Next 版实现（线上返回 501），仅影响证据面板页面图像与导出 Markdown 的图表配图。
- `notes.ts` 生成的原文回跳字段缺 `/api/backend` 前缀：无前缀地址线上为 404，但该字段当前没有可达消费方（UI 与导出都走 `workspace_href`）。2026-12-11 已实测，结论与取舍见 §九。
- 预签名直链 300 秒过期，超时需重新点击入口。
- 本轮未覆盖：Firefox / Safari / 移动端、导图节点关联原文。

## 九、原文回跳链接前缀实测（2026-12-11）

- 站点：https://37oui8aeb5r2kwugzn9.traesite.cn；部署 `dep_6b1b1f55fcb2d78a8062979c`
- 实测时间：2026-12-11 07:05–07:06（Asia/Shanghai），命令行 `curl`（Windows），带登录 Cookie 的同源真实请求
- 账号：`hrefcheck-1796943920@example.com`（一次性 `example.com` 邮箱）；工作区 `e36fe2d6-b26b-4f0d-8c94-a45e7a82ac62`；资料 `47e39401-3b90-411f-9c91-1877c839b7af`；`source_span` `930e67a4-2a10-4f45-9650-3450438531d9`；笔记本 `3dfc8e42-143c-4530-b73d-0572a9896831`
- 原始记录：`var/e2e/notes-href-2026-12-11.log`、`var/e2e/notes-href-2026-12-11.json`；导出样本 `var/e2e/notes-href-export-2026-12-11.md`（均在 `var/` 下，不进仓库）

### 9.1 实测路径

注册 → 建工作区 → 预签名直传 `demo-source.pdf` → 登记资料 → `POST /sources/{id}/text` 提交 4 页提取文本（写入 4 条 `source_span`）→ 生成解读 → 从解读页取 `source_span` → `POST /notebooks/{id}/collect`（`type=source_span`）→ `POST /notebooks/{id}/export` 取导出 Markdown。

### 9.2 实测结果

| 项 | 实测值 |
| --- | --- |
| 收藏响应里的 `block.source.href` | `/api/v1/sources/{sourceId}/download#page=1`（缺 `/api/backend` 前缀） |
| 同一响应里的 `block.source.workspace_href` | `/w/{workspaceId}/sources?source={sourceId}` |
| 导出 Markdown 里的来源行 | `> 来源：[demo-source-href · p.1](/w/{workspaceId}/sources?source={sourceId})` |
| `GET /api/v1/sources/{id}/download`（无前缀，带 Cookie） | **404** `text/html`（Next 未匹配路由） |
| `GET /api/backend/api/v1/sources/{id}/download`（带前缀，同 Cookie） | **302** `application/octet-stream` → 300 秒预签名直链 |
| `GET /api/v1/source-spans/{id}/image`（导出 Markdown 图表配图用的就是这种无前缀地址） | **404** `text/html` |
| `GET /api/backend/api/v1/source-spans/{id}/image`（补上前缀） | **501** `capability_unavailable` |

### 9.3 结论

1. 缺前缀的地址是**实打实的 404**，网关（响应头 `hecate-site`）只做站点分发，不会把 `/api/v1/**` 重写到 `/api/backend/**`；唯一后端入口是 `apps/web/app/api/backend/[...path]/route.ts`。
2. 但这处 `href` 当前**不可达**：`notes.ts` 的 `markdownSource()` 与 `apps/web/lib/notebook.ts` 的 `sourceHref()` 都是 `workspace_href ?? href`，而原文分支的 `workspace_href` 恒非空，所以 UI 与导出 Markdown 都只输出 `/w/.../sources?source=...`。
3. 因此原先「导出 Markdown 里生成的原文 href 缺前缀」的表述不成立：导出并没有生成该地址，它只是 API 响应里一个当前无人消费的字段。
4. **未改代码**：补前缀只需改 `notes.ts` 两行字符串，但会改变 API 响应字段，需要重新构建并重新部署（新部署 ID 牵动全部材料中的部署记录），而修复收益为零（没有可达入口）。若以后有客户端直接消费 `href`，在这两行前补 `/api/backend` 即可。
5. 导出真正受影响的是图表配图：`markdownBlock()` 里写的是 `/api/v1/source-spans/{id}/image?...`，线上 404；即使补上前缀，该端点本身仍是 501（未实现），所以导出的图表图片在任何情况下都不会显示——这一点已在 §五 与 §8.3 如实标注，材料中不宣称「导出包含图表配图」。
6. 导出 Markdown 的来源链接是站点相对路径：贴回站内可用，脱离站点（例如本地预览下载的 .md）会失效；属设计取舍，材料中以「站内可回跳」表述，不写成「导出后离线可跳转」。
