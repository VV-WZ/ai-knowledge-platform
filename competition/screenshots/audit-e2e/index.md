# 线上只读审计（E2E + 前端页面）· 2026-12-12

> 只读审计：未修改任何代码，未改数据库结构，未改 RLS。所有业务操作都是线上真实执行，没有 mock、没有伪造数据。
> 本轮产生的数据仅为一次性测试账号及其工作区（见文末「测试数据」），密码不入档。

## 1. 审计对象与环境

| 项目 | 值 |
| --- | --- |
| 站点 | `https://37oui8aeb5r2kwugzn9.traesite.cn` |
| 部署 | `dep_6b1c14de8f287fe4e377704f`（按任务说明对应 `hotfix/api-connectivity` @ `64232eb`；站点侧只暴露 `readyz.version=0.1.0`，不暴露 commit） |
| 本地未部署改动 | `ui-redesign` @ `785ad32`（37 个文件、+2117/−669）。本文所有结论只描述线上 hotfix 版本；本地改版能力不计入线上结论 |
| 浏览器 | Chromium 131.0.6778.33（headless，Playwright-core 1.49.1 驱动） |
| 视口 | 1920×1080 / 1440×900 / 1366×768 / 1024×768（平板）/ 390×844（手机） |
| 账号甲 | `audit.a09040927@example.com`（一次性） |
| 账号乙 | `audit.b11235292@example.com`（一次性，用于跨租户） |
| 演示资料 | `competition/demo-source.pdf`（4 页、4.3 KB、全合成文本） |
| 工作区 / 资料 / 解读 / 笔记本 | `9fce9e62-ffbf-41bb-9e5d-3cf75a4ab9c2` / `e81859dc-e682-4efc-be54-4a3886a75ee0` / `eaf6fbad-3da6-4a3a-8ec0-285ae2813301` / `5e0535ac-440b-42c6-b2c3-c2e7cf363def` |

路由清单取自 `apps/web/app`（hotfix 分支与本地分支的路由文件一一对应，25 个 page/route 文件）。

## 2. 路由逐页结果

未登录时 23 条业务路由最终 URL 均为 `/login`（`/` 与 `/w` 走 307 重定向，其余由服务端会话判断后跳转），不存在路由 `/this-route-does-not-exist` 返回 404 并渲染统一 not-found。登录后逐页结果与首屏耗时（`domcontentloaded`，含冷启动，实测值）：

| 路由 | 状态 | 首屏 | 内容结论 |
| --- | --- | --- | --- |
| `/w` | 200 | 8.8s | 真实工作区 2 个、镜头计数、最近活动均来自接口 |
| `/workspaces` | 200 | 6.1s | 列表与新建表单正常 |
| `/w/{id}/overview` | 200 | 6.6s | 统计接口 200，计数 sources 2 / decks 1 / pages 4 / mindmap_nodes 1 / notebooks 1 / qa_threads 0 |
| `/w/{id}/sources` | 200 | 6.3s | 资料状态 `parsed_browser`、4 页 / 1828 字符 / 4 锚点 |
| `/w/{id}/explain` | 200 | 14.0s | 阅读器 4 页、目录、进度、证据 chip 正常 |
| `/w/{id}/ask` | 200 | 7.2s | 提问成功，引用来自真实检索 |
| `/w/{id}/map` | 200 | 7.2s | 新建导图 201，1 节点 |
| `/w/{id}/notes` | 200 | 11.1s | 笔记本、笔记卡、搜索可用 |
| `/kb` | 200 | 6.3s | 知识库聚合 200；含 `demo-source`（pending_manual）、0 关联 |
| `/notebooks` | 200 | 4.2s | 200，正常 |
| `/memory` | 200 | 4.9s | 5 个接口 501 → 页面显示「记忆数据加载失败 / 该模块比赛版尚未迁移」 |
| `/datasets` | 200 | 2.4s | 501 → 「数据集加载失败 / 该模块比赛版尚未迁移」 |
| `/channels` | 200 | 2.4s | 501 → 「渠道列表加载失败 / 该模块比赛版尚未迁移」 |
| `/learn/lang`、`/learn/math` | 200 | 4.8s | 正常 |
| `/settings` | 200 | 2.6s | 账号、主题、收藏、Token 空状态正常；`/capabilities` 501（仅管理员矩阵用） |
| `/import` | 200 | 3.4s | 上传流程见第 3 节 |
| `/login`、`/register` | 200 | 1.0s | 表单、原生校验正常 |

请求级记录见 `page-timings.json`（每条含 URL/状态码），逐页截图见 `smoke-01…24`、`authed-*`。

## 3. E2E 主链路（真实执行）

| # | 步骤 | 结果 | 证据 |
| --- | --- | --- | --- |
| 1 | 首次打开 `/` | 未登录 → `/login`，200 | `smoke-01-home.png` |
| 2 | 注册新账号 | `POST /auth/register` 201，自动登录进 `/w` | `01`、`02` |
| 3 | 登录 / 退出 / 再登录 | 退出回 `/login`，再登录回 `/w` 且工作区仍在 | `29`、`30` |
| 4 | 创建工作区 | `POST /workspaces` 201 → `/w/{id}/overview` | `04`、`05` |
| 5 | 上传真实 PDF | `POST /uploads` 201 → PUT 200 → `POST /complete` 200 → `POST /sources` 201，状态 `pending_manual` | `06`、`07` |
| 6 | 资料解析 | `POST /sources/{id}/text` 200 → `parsed_browser`，4 页 / 1828 字符 / 4 锚点 / `truncated:false` | `08`、`09` |
| 7 | 生成解读 | `POST /workspaces/{id}/decks` 201 → 阅读器 4 页 | `10`、`11` |
| 8 | 阅读进度 | 第 1 页 25% → 第 2 页 50%，`POST /decks/{id}/progress` 200 | `12` |
| 9 | 刷新恢复 | 刷新后仍停在 `2 / 4`、50% | `13` |
| 10 | 原文命中提问 | `POST /qa` 200（demo 模式，2.6s），引用 1 条、页码 2、`keyword_trgm` | `14`、`15` |
| 11 | 引用与原文一致性 | 引用摘录与 PDF 第 2 页原文逐字一致（`2 Method: Scaled Dot-Product Attention…`） | `core-b.json` → `citation-consistency` |
| 12 | 点击引用跳转 | 跳到 `?source=…&sourcePage=2` → 阅读器 `2 / 4`、页头 `原文 p.2` | `16a/16b/16` |
| 13 | 知识图谱 | `POST /mindmaps` 201，打开后 1 节点 | `17`、`18` |
| 14 | 笔记保存 | 新建笔记本 → 空白笔记卡 → 标题/正文失焦即入库（`GET /notebooks/{id}` 回读一致） | `19`、`20`、`core-c`/`stage2c2` |
| 15 | 笔记搜索 | `GET /notebooks/{id}/search` 200，`total:1`，UI 显示「搜索结果 · 1」 | `21b`、`21c` |
| 16 | 跨租户访问（账号乙） | 10 个接口全 404（workspace/stats/sources/decks/notebooks/mindmaps/source/deck/qa/uploads）；8 个页面均 404 且正文无任何甲方数据 | `27`、`28`、`tenant.json` |

## 4. 边界与异常

| 用例 | 结果 |
| --- | --- |
| 26 MB 文件 | `POST /uploads` 413 `payload_too_large`「文件超过 25MB 限制」，UI 明确报错 | `22` |
| 重复点击提交 | 仅 1 次 `POST /uploads`（busy 期间按钮禁用） | `23` |
| 空工作区名 | 原生校验「请填写此字段。」，0 请求 |
| 非法邮箱 / 短密码 | 原生校验拦截，0 请求；密码不一致提示在密码长度达标后才可达 | `24` |
| 空问题 | 提交按钮 disabled |
| 超长问题（2500 字） | 输入被 `maxLength` 截到 2000 |
| 会话过期（`sid` 置无效） | 页面 307 → `/login`，`/users/me` 401 | `25` |
| 不存在 / 畸形 id | 资料 404、工作区 404、未迁移路由 501 |
| 非 PDF 文件 | **失败，见 P1-1** | `26` |

## 5. 响应式（5 视口 × 12 页面 = 60 组）

- 横向溢出：**0 组**（`document.scrollWidth ≤ clientWidth`）。
- 阅读器分栏：1920/1440/1366 为「目录 + 正文」两栏，无挤压、无换行错位（`rwd-1366x768-reader.png`）；1024 仍为双栏、正文约 590 px 宽、字号可读（`rwd-1024x768-reader.png`）；390 改单栏，目录经「打开目录」抽屉进入（`m-reader-*`）。
- 弹窗/浮层：本轮未发现越界或遮挡操作元素（逐控件 `elementFromPoint` 命中自身或子节点）。
- 手机端唯一命中：固定底部导航（66 px）在初始视口覆盖 8 个页面中各 1 个可交互元素的中心点；滚动到底后无元素被遮挡（内容可滚动到达），记 P3。
- 蓝发吉祥物：**线上不存在**（`TeacherMascot` 仅存在于未部署的 `ui-redesign` 分支），60 组检测 `mascot=0`；无法在线上评估其遮挡，部署后需复检。

## 6. 问题分级

### P0
无。

### P1-1 非 PDF 上传登记必然失败（与页面承诺矛盾）
- 现象：`.txt` 文件 `POST /uploads` 201 → 浏览器 PUT 到 Supabase presigned URL **返回 200 但对象为空** → `POST /uploads/{id}/complete` **409 `file_empty`「对象存储中的文件为空」**；页面在约 10–20s 后显示该错误。
- 对照：同样 72 字节内容以 `application/pdf` 提交，PUT 200 且 complete 200，全链路成功 → 与大小无关，与 mime/对象写入相关。
- 影响：`/import` 文案写明「DOCX / PPTX / XLSX / TXT / MD 可以完成上传登记」，实际全部失败；用户拿不到可登记的资料。
- 复现：登录 → `/import` → 选工作区 → 选任意 `.txt` → 「直传 Storage 并登记」→ 观察 `uploads` 201、PUT 200、`complete` 409。
- 证据：`26-non-pdf-upload.png`、`probe-non-pdf-after-20s.png`、`probe-txt`/`probe-upload2` 日志（PDF_MIME complete 200 vs TXT_MIME complete 409）。

### P2
1. **上传链路慢且无进度**：4.3 KB PDF 的 `init` ≈ 6.7s、`complete` ≈ 8.2s，点击到 `pending_manual` 端到端 8–20s；期间只有「直传对象存储…」与禁用按钮，无阶段/耗时/超时提示。复现：`/import` 上传 PDF 并计时。证据 `07`、`probe-upload-pdf-after-25s.png`。
2. **问答不落库**：`POST /qa` 200 后 `GET /workspaces/{id}/stats` 的 `counts.qa_threads` 仍为 0；仓库内没有 `qa_threads` 写入点 → 总览「问答线程」与「继续学习」永不出现问答记录。复现：提一个命中问题 → 查 stats。证据 `core-b.json`、`stage6` stats。
3. **笔记搜索无加载反馈**：点击「搜索」后按钮不变、无 loading/禁用，本次冷启动下「搜索结果 · 1」7.3s 后才出现（同一会话未预热时该 `/search` 请求可达 20s 级），用户容易判定为按钮失效。复现：`/w/{id}/notes` → 输入关键词 → 点「搜索」并观察 10s。证据 `21c-note-search-click.png`。
4. **一级导航存在 501 死胡同**：`/memory`（5 个 501）、`/datasets`、`/channels`、`/w/*/research`（问题账本 501）、`/w/*/sim`（引擎能力 501）。页面均如实提示「该模块比赛版尚未迁移」，但导航可达、`/memory` 先渲染骨架再报错，观感像故障。证据 `authed-memory-12s.png`、`authed-datasets.png`、`authed-channels.png`、`authed-research.png`、`authed-sim.png`。
5. **SSR 首屏偏慢**：reader 14.0s、notes 11.1s、workbench 8.8s（`domcontentloaded`，含冷启动，重复访问亦在 6–8s）。证据 `page-timings.json`。

### P3
1. `favicon.ico` 与 `icon.svg` 均为 404 → 每次加载 console 一条 404（其余 4xx 均来自预期的 501/409 场景）。复现：任意页面打开 devtools console。
2. 手机端固定底栏（66 px）覆盖初始视口内个别可交互元素，滚动后可达，不阻断。证据 `m-sources-top.png`、`responsive.json`。
3. 文案暴露内部信息：顶栏常驻「会话内数据均来自 8010 API」。
4. 登录页 hero 写「8 镜头」，正文与产品口径为「七个镜头」，数字不一致。
5. 蓝发吉祥物仅存在于未部署的 `ui-redesign`（`components/mascot/TeacherMascot.tsx`），线上不可评估；该分支还改动了 `lib/server/db.ts`，部署前需单独回归。
6. 会话过期无任何提示：`sid` 失效后直接落回 `/login`，页面没有「登录已过期」类提示，正在填写的表单内容无保留。证据 `25-expired-session-redirect.png`。

## 7. 证据文件

| 文件 | 内容 |
| --- | --- |
| `smoke-01…24` | 未登录逐路由整页截图（含 404、畸形 id） |
| `01`–`30` | E2E 主链路与边界用例截图 |
| `authed-*` | 登录后导航页与 501 缺口页面 |
| `probe-*`、`m-*` | 非 PDF 上传、手机端复核截图 |
| `rwd-{视口}-{页面}.png` | 60 张响应式整页截图 |
| `smoke-unauthenticated.json` | 24 条路由状态、最终 URL、耗时、溢出、请求日志 |
| `core-a.json` / `core-a-network.json` | 注册、建档、上传、解析的接口状态 |
| `core-b.json` | 解读、阅读进度、问答、引用一致性、跳转 |
| `core-c.json`、`stage2c2` 输出 | 导图、笔记保存与搜索（含 API 回读） |
| `edge.json` / `edge-b.json` | 25MB、重复提交、空/非法输入、会话过期 |
| `tenant.json` | 跨租户 10 个接口 + 8 个页面 |
| `responsive.json` | 60 组溢出/遮挡/固定元素测量 |
| `page-timings.json` | 17 条路由首屏耗时与接口状态 |

## 8. 测试数据（线上，未清理）

- 账号甲 `audit.a09040927@example.com`：工作区 `9fce9e62…`（资料 2 份、解读 1 套 4 页、导图 1、笔记本 1）、工作区 `ff5b77f1…`（上传复测，资料 1 份）。
- 账号乙 `audit.b11235292@example.com`：无工作区。
- 用于验证 25MB 的 26 MB 伪造文件只存在于本地缓存目录，未写入对象存储（被 413 拦截）。
