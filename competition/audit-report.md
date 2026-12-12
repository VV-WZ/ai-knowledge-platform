# 线上故障修复与全项目审计报告（知研 · 比赛版）

- 公开站点：<https://37oui8aeb5r2kwugzn9.traesite.cn>
- 当前部署：`dep_6b1c5e8a81c37875af0ed45d`，对应修复分支 `fix/audit-round1` @ `47ec11b`
- 上一轮部署：`dep_6b1c14de8f287fe4e377704f`，对应 `hotfix/api-connectivity` @ `64232eb`
- 未合并分支：`ui-redesign` @ `785ad32`（已推送，未合入本轮部署）
- 报告时间：2026-12-12（Asia/Shanghai）
- 本轮线上实测时段：05:01–05:18（截图、接口、数据库只读查询均在该时段内完成）
- 本轮未修改任何应用代码：只新增截图与证据 JSON，仓库工作区仅多出未跟踪的 `competition/screenshots/**`

> 关于「部署 ↔ 提交」的对应：站点自身只暴露 `readyz.version = 0.1.0`，不暴露 commit。本报告采用的对应关系来自任务给定的部署 ID，并有行为侧佐证（`ModuleUnavailable` 说明页、DOCX 415、安全响应头、favicon 200、问答落库这些能力只存在于 `47ec11b`，线上全部可观测到），见 E 节。

## 结论摘要

1. 冷启动首屏 503（`database_unavailable`）的根因是「2 秒 stale 探测」在首次 Supabase 建连完成前销毁连接池，已在 `64232eb` 修复：`COLD_START_GRACE_MS = 8_000` + `hasCompletedQuery()` 跳过冷启动探测。本轮线上连测 21 轮全部 200，登录后首屏不再出现「无法连接后端 API」错误卡片。
2. 第二轮 P1「TXT/MD 上传必然 409 `file_empty`」的根因是 Storage 对 `text/*` 自动 gzip，HEAD 无 `content-length` 导致 size=0；已在 `47ec11b` 改为 `Range: bytes=0-0` 读 `Content-Range`。本轮线上真实跑通 TXT 全链路（201/200/200/201/200），资料状态 `parsed_browser`、解析器 `browser-text`、181 字符、1 个证据锚点。
3. 仍有多项问题**未解决**：线上 AI 为演示模式、上传无进度条、笔记搜索冷启动 7 秒级、DOCX/PPTX/XLSX 不支持、`supabase_admin` 默认 ACL 过宽、`storage.objects` 对 `anon/authenticated` 授权过宽、Alembic `0007`/`0008` 双 head（线上仅到 `0007`）、未迁移端点深链仍返回 501。详见 B 节。

---

## A. 线上故障

### A-1 首屏 503 `database_unavailable`（冷启动连接池被探测销毁）

| 项目 | 事实 |
| --- | --- |
| 原始表现 | 登录后进入 `(app)` 外壳时首屏渲染错误卡片「无法连接后端 API」（`apps/web/app/(app)/layout.tsx:30`）；所有依赖数据库的接口同时失败。该卡片只存在于登录后的 `(app)` 布局，因此未登录的 `/`、`/login` 不展示它。 |
| 真实根因 | 冷实例上 `/readyz` 先于业务查询到达，连接池尚无已建立的 socket。`ensureLive()` 把 2 秒 stale socket 探测预算花在首次跨区域 Supavisor 握手（实测约 2.8–3 秒）上，超时后销毁仍在建连的连接池；调用方随即收到 `CONNECTION_DESTROYED`，接口按错误映射返回 503 `database_unavailable`。 |
| 出错文件与位置 | `apps/web/lib/server/db.ts`：`COLD_START_GRACE_MS`（第 39 行）、`hasCompletedQuery()`（第 41–43 行）、`healthTimeoutMs()` 冷启动预算（第 60–66 行）、`ensureLive()` 冷启动提前返回（第 244–255 行）。错误映射见 `apps/web/lib/server/db.ts:235`、`apps/web/lib/server/handlers.ts:480`。 |
| 请求 URL | 错误卡片的直接来源是 `(app)` 布局里的 `GET /api/v1/users/me`（同源实际路径 `GET /api/backend/api/v1/users/me`）：只要该请求不是 401 就渲染卡片（`layout.tsx:17-42`）。冷启动时进程内第一个打到连接池的调用者是平台探测 `GET /api/backend/readyz`，它把池销毁后，后续 `users/me` 才拿到 503。 |
| 真实 HTTP 状态码 | **503**，`{"error":{"code":"database_unavailable",…}}`。溯源说明：该 503 与 `CONNECTION_DESTROYED` 记录在修复提交 `64232eb` 的提交说明中，错误码由上述代码路径唯一产生；**原始 503 响应体与访问日志未归档**，本轮也没有为了截图而重新制造故障，因此不再补写原始报文。 |
| 修复方案 | `ensureLive()` 在本进程尚未完成任何查询时直接返回（没有可校验的复用 socket，不应花 2 秒探测预算）；`healthTimeoutMs()` 在冷启动时取 `max(配置值, 8_000)`，让首次握手落在预算内。热实例仍保持原 4 秒健康预算与 2 秒探测预算。 |
| 修复后真实结果 | ① `competition/screenshots/api-hotfix/soak.log`：23:52:31–00:06:51 共 **21 轮**，`healthz=200`、`readyz=200`、`/w=200` 全部通过（`/w` DOM 9.0–14.2 秒）。② 本轮 05:01 实测：`GET /api/backend/healthz` 200、`GET /api/backend/readyz` 200（`{"status":"ok","components":{"database":"ok"},"version":"0.1.0"}`）。③ 本轮登录态实测 `/w` 200、DOMContentLoaded 5.36 秒、正文无「无法连接后端 API」，见 `screenshots/final/03-workbench-live.png`。 |

### A-2 第二轮 P1：TXT/MD 上传必然 409 `file_empty`

| 项目 | 事实 |
| --- | --- |
| 原始表现 | `POST /api/v1/workspaces/{id}/uploads` 201 → 浏览器 PUT 到预签名地址返回 **200** → `POST /api/v1/uploads/{fileId}/complete` 返回 **409 `file_empty`「对象存储中的文件为空」**，页面 10–20 秒后显示该错误。对照实验：同样字节数以 `application/pdf` 提交则 PUT 200、complete 200，全链路成功。 |
| 真实根因 | Supabase Storage 对 `text/*` 对象自动 gzip 压缩，其 HEAD 响应带 `content-encoding: gzip` 且**没有 `content-length`**；`headObject()` 只信 HEAD，于是 `size = 0`，`completeUpload()` 判空后抛 409。对象其实已写入，是「探测方式」错了，不是「写入失败」。 |
| 出错文件与位置 | `apps/web/lib/server/modules/storage.ts` 的 `headObject()`（改为长度为 0 时回落 `rangedObjectSize()`）；`apps/web/lib/server/modules/sources.ts` 的 `completeUpload()`（`head.size <= 0` → 409 `file_empty` 的判定点）。 |
| 请求 URL 与真实状态码 | `POST /api/backend/api/v1/workspaces/{workspaceId}/uploads` → **201**；预签名 PUT（Supabase Storage）→ **200**；`POST /api/backend/api/v1/uploads/{fileId}/complete` → **409** `file_empty`。证据：`screenshots/audit-e2e/26-non-pdf-upload.png`、`probe-non-pdf-after-20s.png`、`index.md` 第 6 节 P1-1。 |
| 修复方案 | 新增 `rangedObjectSize()`：以 `Range: bytes=0-0` 发 GET，从 `Content-Range: bytes 0-0/<total>` 解析真实对象大小（206），拿不到时回落 `content-length`；并把所有 Storage 调用收敛到 `storageFetch()`（8 秒超时、2 次尝试），避免连接被 Cloudflare 关闭后长时间挂起。同步把 TXT/MD 纳入浏览器端提取（`extractPlainText()`，解析器 `browser-text`），DOCX/PPTX/XLSX 从 `SUPPORTED_SOURCE_EXTENSIONS` 移除并在上传入口直接 415。 |
| 修复后真实结果（本轮 05:10:54–05:11:28 实测） | `POST /uploads` 201（2.1s）→ Storage PUT 200（1.1s）→ `POST /uploads/{id}/complete` **200**（5.7s）→ `POST /sources` 201（5.4s）→ `POST /sources/{id}/text` 200（6.9s）→ `GET /sources/{id}` 200：`status=parsed_browser`、`artifact.parser=browser-text`、`stats={pages_extracted:1, characters:181, truncated:false}`、`span_count=1`。原始记录 `screenshots/final/upload-check.json`。 |

### A-3 修复后的整体线上表现（本轮实测，非推断）

| 观测 | 结果 |
| --- | --- |
| `GET /` | 307 → `/w` → 307 → `/login` → 200，DOMContentLoaded 1.94 秒，无错误卡片、无失败请求、console 0 错误（`screenshots/final/01-home-live.png`） |
| `GET /login` | 200，DOMContentLoaded 0.31 秒，hero 已显示「7 镜头」（此前为「8 镜头」），`screenshots/final/02-login-live.png` |
| 登录后 `/w` | 200，5.36 秒，渲染真实工作台（新建入口、系统就绪矩阵）、无错误卡片，`screenshots/final/03-workbench-live.png` |
| 登录后 `/memory` | 200，2.03 秒，渲染「比赛版暂未开放」说明页（不再先渲染骨架再报 501），`screenshots/final/04-memory-module-unavailable.png` |
| 安全响应头 | 实测返回 `content-security-policy`、`x-frame-options: DENY`、`strict-transport-security`、`x-content-type-options: nosniff`、`referrer-policy: strict-origin-when-cross-origin`（证据 `screenshots/final/live-check.json`） |

---

## B. 全项目问题清单

严重程度：P0 阻断线上主流程 / P1 功能承诺不成立 / P2 明显体验或数据面风险 / P3 观感与一致性问题。
「验证结果」只写本轮实际观测到的内容；未复测的写「未执行」并注明依据来自哪一轮记录。

| 模块 | 问题 | 严重程度 | 修复情况 | 验证结果 |
| --- | --- | --- | --- | --- |
| 数据库连接 | 冷启动 2 秒 stale 探测在首次建连完成前销毁连接池，首屏 503 `database_unavailable` | P0 | 已修复（`64232eb`：`COLD_START_GRACE_MS=8_000` + `hasCompletedQuery()` 跳过冷启动探测） | 本轮实测：`healthz`/`readyz` 200；登录态 `/w` 200、无错误卡片；`soak.log` 21/21 轮 200 |
| 上传 / 对象存储 | `text/*` 被 Storage 自动 gzip，HEAD 无 `content-length` → size=0 → 409 `file_empty` | P1 | 已修复（`47ec11b`：`Range: bytes=0-0` 读 `Content-Range`） | 本轮线上 TXT 全链路 201/200/200/201/200，`parsed_browser`、181 字符、1 锚点 |
| 上传 / 对象存储 | 存储调用无超时与重试，连接被对端关闭后可能长时间挂起 | P1 | 已修复（`storageFetch`：8 秒超时、2 次尝试） | 部分验证：本轮所有 Storage 相关调用均在 1.1–5.7 秒内返回（`init` 2.0–2.1 s、`PUT` 1.1 s、`complete` 5.5–5.7 s），未复现挂起 |
| 上传 / 格式承诺 | 页面写明「DOCX / PPTX / XLSX 可以完成上传登记」，实际无法解析 | P1 | 已修复为「显式不支持」：`accept` 仅保留 `.pdf/.txt/.md`，`init` 直接 415 并返回支持列表 | 本轮实测 `.docx` → 415 `unsupported_source_format`，`supported=[".pdf",".txt",".md",".markdown"]` |
| 资料解析 | TXT / MD 没有提取通道（此前只支持 PDF） | P1 | 已修复（`browser-extract.extractPlainText()`，解析器 `browser-text`，超 600 KB 只读头部并标记 `truncated`） | 本轮实测：1 页 / 181 字符 / `truncated:false` / `span_count:1` |
| 问答 / 数据 | `POST /qa` 不落库，`stats.qa_threads` 永久为 0 | P2 | 已修复（`qa.ts`：`persistExchange()` 写 `qa_threads`、`qa_messages`、`citations`，响应返回 `thread_id`/`persisted`） | 本轮实测：`mode=demo`、`persisted=true`、引用 1 条、`stats.qa_threads=1`、`GET /qa/threads` 返回 1 条；DB 只读查询 `qa_threads` 共 4 行 |
| 问答 / UI | 问答页没有历史线程与消息回看 | P2 | 已修复（`AskLens.tsx` 增加线程列表与消息加载） | 部分验证：`GET /qa/threads` 200 且返回 1 条；未逐条点击 UI 回看 |
| 导航 | 记忆 / 数据集 / 渠道 / 研究 / 仿真页先渲染骨架再报 501，观感像故障 | P2 | 已修复（新增 `ModuleUnavailable` 说明页；侧栏加「未开放」标记；页面不再请求 501 端点） | 本轮实测：`/memory` 200，显示「比赛版暂未开放」说明页，正文明确「本页不会请求会返回 501 的接口」 |
| 导航 / 深链 | 未迁移端点深链仍真实返回 501 | P2 | **未修复**（端点本身未实现，本轮只做到「页面不再请求」） | 本轮实测：`GET /api/backend/api/v1/memory/overview` 501、`GET /api/backend/api/v1/datasets` 501（`capability_unavailable`） |
| 静态资源 | `favicon.ico`、`icon.svg` 均 404，每次加载一条 console 报错 | P3 | 已修复（新增 `apps/web/app/favicon.ico`、`apps/web/app/icon.svg`） | 本轮实测：`/icon.svg` 200，两个页面 console 错误 0 |
| 文案 | 顶栏常驻「会话内数据均来自 8010 API」，暴露内部实现 | P3 | 已修复为「会话内数据均来自真实接口」 | 本轮截图可见（`03-workbench-live.png`） |
| 文案 | 登录页 hero 写「8 镜头」，与产品口径「七个镜头」冲突 | P3 | 已修复为「7 镜头」 | 本轮截图可见（`02-login-live.png`） |
| 安全 | 响应缺少 CSP、HSTS、X-Frame-Options、X-Content-Type-Options | P2 | 已修复（`next.config.ts` `headers()`，CSP 保留 `unsafe-inline`/`unsafe-eval` 以兼容 Next 内联引导脚本） | 本轮实测五个头均存在（见 A-3 与 `live-check.json`） |
| AI / 产品口径 | 线上 AI 仍为演示模式：无模型 Key，回答由检索片段拼装，页面标注「演示数据，未调用真实模型」 | P1（对外宣称风险） | **未修复**（比赛版无模型 Key，属如实降级） | 本轮实测：`POST /workspaces/{id}/qa` 返回 `mode="demo"`、`latency_ms=2005`，检索方式仍为关键词 |
| 上传体验 | 无进度条、无阶段百分比；本轮 `init` 2.1 秒 + `PUT` 1.1 秒 + `complete` 5.7 秒，再加建资料 5.4 秒与文本写入 6.9 秒 | P2 | **未修复** | 本轮实测耗时如上（`upload-check.json`）；页面仍只有阶段文案与禁用态按钮 |
| 笔记搜索 | 冷启动点击「搜索」后无 loading/禁用，结果 7 秒级才出现（同会话未预热时可达 20 秒级） | P2 | **未修复** | 本轮**未执行**复测；依据上一部署记录（`audit-e2e/index.md` P2-3，实测 7.3 秒） |
| 资料解析 | DOCX / PPTX / XLSX 无解析能力 | P2 | **未修复**（改为如实拒绝，不再宣称支持） | 本轮实测：上传入口直接 415，`supported` 只含 `.pdf/.txt/.md/.markdown` |
| 数据库权限 | `supabase_admin` 持有的默认 ACL 仍在为 `anon`/`authenticated` 授予 `public` schema 下新建函数的 `EXECUTE`、序列的 `rwU` | P2 | **未修复**（`0007_privilege_lockdown` 只处理 schema USAGE 与 `service_role` 的 TRUNCATE/REFERENCES/TRIGGER，不含默认 ACL） | 本轮只读查询 `pg_default_acl` 实测存在上述条目（`screenshots/final/db-check.json`） |
| 数据库权限 | `storage.objects` 对 `anon`、`authenticated` 仍有 `INSERT/SELECT/UPDATE/DELETE`（表级 GRANT 全开，依赖 RLS 兜底） | P2 | **未修复** | 本轮只读查询实测：`storage.objects` `rls=true`，ACL 含 `anon=arwd`、`authenticated=arwd`；`information_schema.role_table_grants` 显示两者均具备四类 DML 权限 |
| 数据库迁移 | Alembic `0007_privilege_lockdown` 与 `0008_source_manual_status` 的 `down_revision` 同为 `0006_supabase_compat`，形成双 head；线上 `alembic_version` 只有 `0007_privilege_lockdown` | P2 | **未修复** | 本轮实测：代码侧两文件 `down_revision` 均为 `0006`；数据库侧 `select version_num from alembic_version` 返回单值 `0007_privilege_lockdown`，即 `0008` 未应用 |
| 证据面板 | `GET /api/v1/source-spans/:id/image` 未实现（501），页面图像区域走兜底文案 | P3 | **未修复** | 本轮**未执行**复测；依据上一部署记录（`test-report.md` §三 第 1 条、`§8.3`） |
| 会话 | 会话过期后直接落回 `/login`，无「登录已过期」提示，表单内容不保留 | P3 | **未修复** | 本轮**未执行**复测；依据上一部署记录（`audit-e2e/index.md` P3-6） |
| 性能 | SSR 首屏偏慢：上一部署 reader 14.0s / notes 11.1s / workbench 8.8s；本轮单接口 2.0–6.9 秒 | P2 | 部分缓解（DB 读 10s / 写 20s 预算、语句超时、鉴权缓存），未根治 | 本轮实测：`/w` 登录态 5.36s、`/memory` 2.03s、`/login` 0.31s；接口级 `complete` 5.7s、`text` 6.9s、`qa` 8.9s 墙钟（`latency_ms` 2005） |
| 原文下载 | 预签名直链 300 秒过期，超时需重新点入口 | 设计限制 | 有意不修 | 保持上一轮结论，本轮未复测 |

---

## C. 测试报告

统计口径：**通过 / 失败 / 跳过**均为本轮（2026-12-12 05:00–05:18）实际执行的次数；没跑的项目写「未执行」，并把历史轮次的结论单独标注来源。

| 项目 | 执行方式 | 通过 | 失败 | 跳过 | 耗时 | 执行时间 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 类型检查 | `npx tsc --noEmit`（`apps/web`，`fix/audit-round1` 工作树） | 1 | 0 | 0 | 26.0 s | 05:00 | 0 个类型错误，退出码 0 |
| 生产构建 | `pnpm build:web`（同上） | 1 | 0 | 0 | 37.1 s（`Compiled successfully in 2.3s`，静态页 5/5） | 05:00:47–05:01:24 | 构建成功，产物 27 条路由，`.next/BUILD_ID` 生成于 05:01:21 |
| API（线上真实请求） | node `fetch` 直连 `https://…/api/backend/**`，共 **30** 条（28 条 API + 2 条 Storage 预签名 PUT） | 30 | 0 | 0 | 上传链路 34 s（05:10:54–05:11:28）；问答链路 43 s（05:14:56–05:15:39）；两组探测为同步循环，未单独计时 | 05:01–05:15:39 | 全部落在预期状态码：200 / 201 / 307 / 401 / 404 / 415 / 501；无非预期 5xx |
| 数据库（只读） | `postgres` 驱动 + `.env` 中 `DATABASE_URL`，3 次连接共 **11** 条 SELECT | 11 | 0 | 0 | 约 2 分钟（含多次跨区域冷连接） | 05:16–05:18 | PostgreSQL 17.12；`alembic_version=0007`；`qa_threads` 4 行；`users` 中本轮 4 个校验账号 |
| RLS | 同上，查询 `pg_class`/`pg_policies`/`pg_default_acl`/`storage.objects` ACL | 1（检查项） | 0 | 0 | 约 20 s | 05:17 | `public` 基表 51 张，50 张启用并 FORCE RLS（唯一未启用为 `alembic_version`），策略 53 条；**但表级授权面仍有过宽项，见 B 节未修复条目** |
| E2E 主链路 | 上一部署（`dep_6b1c14de…`）上的 16 步真实操作 | — | — | — | 上一轮记录 | 本轮**未执行** | 本轮部署未重跑主链路。参考：上一部署 16 步 16/16 通过（`screenshots/audit-e2e/index.md` §3），边界用例 9 项中 8 项通过、1 项失败（非 PDF 上传，已在 `47ec11b` 修复并本轮以接口级验证）。本轮只以 API 级复跑上传与问答两条链路 |
| 真实线上浏览器 | Chromium 131（`playwright-core` 1.49.1，headless），视口 1440×900 | 4 | 0 | 0 | 公开页 05:01:22–05:01:30；登录态 05:03:30–05:04:39 | 05:01–05:04 | 4 个页面访问全部成功：`/`（307→`/w`→307→`/login`，1.94 s）、`/login`（200，0.31 s）、`/w` 登录态（200，5.36 s）、`/memory` 登录态（200，2.03 s）；失败请求 0，console 错误 0，截图 4 张 |

补充说明（避免误读）：

1. 本轮**没有**复现或重放 A-1 的故障现场，因此「修复前 503」的状态码来自修复提交说明与代码错误映射，不是本轮抓包；「修复后 200」是本轮真实抓取。
2. 问答链路第一次探测把路径写成了 `POST /api/backend/api/v1/qa`，返回 501 `capability_unavailable`——该路径未注册（正确路径是 `POST /workspaces/{id}/qa`），属探测脚本路径错误；改路径后重测 200。该 1 条不计入上表 30 条通过数。
3. 上一部署的审计统计（24 条未登录路由、17 条路由首屏耗时、60 组响应式、跨租户 10 接口 + 8 页面全 404、E2E 16 步）来自 `screenshots/audit-e2e/`，是本轮之前的记录，本轮未重跑，故不在本表中计为通过。

---

## D. 修改记录

### D-1 分支与推送状态

| 分支 | 提交 | 基线 | 推送状态 | 说明 |
| --- | --- | --- | --- | --- |
| `hotfix/api-connectivity` | `64232eb`（`fix(web): stop cold-start probe from killing the DB handshake`） | `42ff953` | **已推送**（`origin/hotfix/api-connectivity`） | 对应上一轮部署 `dep_6b1c14de8f287fe4e377704f` |
| `fix/audit-round1` | `47ec11b`（`fix(audit): 修复非 PDF 上传、问答落库、501 入口与安全响应头`） | `64232eb` | **未推送**（该分支没有 upstream，`origin` 上不存在） | 对应当前部署 `dep_6b1c5e8a81c37875af0ed45d`；工作树位于 `.worktrees/api-connectivity` |
| `ui-redesign` | `785ad32` | `64232eb` | 已推送（`origin/ui-redesign`） | **未合并**到本轮部署，线上不含蓝发吉祥物与新导航 |

### D-2 提交 `64232eb`（冷启动 503）

| 类型 | 文件 | 变更 | 关键原因 |
| --- | --- | --- | --- |
| 修改 | `apps/web/lib/server/db.ts` | +28 / −1 | 新增 `COLD_START_GRACE_MS = 8_000` 与 `hasCompletedQuery()`；`healthTimeoutMs()` 冷启动取 `max(配置, 8s)`；`ensureLive()` 在首个查询成功前直接返回，避免用 2 秒探测预算打断首次 Supavisor 握手 |

### D-3 提交 `47ec11b`（审计轮修复，25 个文件，+977 / −664）

| 类型 | 文件 | 变更 | 关键原因 |
| --- | --- | --- | --- |
| 修改 | `apps/web/lib/server/modules/storage.ts` | +66 / −11 | 修复 `text/*` 409 `file_empty`（`Range: bytes=0-0` 读 `Content-Range`）；统一 `storageFetch()` 8 秒超时 + 2 次尝试；从支持扩展名中移除 DOCX/PPTX/XLSX |
| 修改 | `apps/web/lib/server/modules/sources.ts` | +25 / −9 | `isPdf()` → `extractionKind()`（`pdf` / `text`），TXT/MD 按 `browser-text` 落 `parse_artifacts`；不支持格式在提取接口返回 415 |
| 修改 | `apps/web/lib/server/modules/qa.ts` | +359 / −4 | 问答落库：`persistExchange()` 写 `qa_threads` / `qa_messages` / `citations`；新增线程列表与消息回看接口；落库失败时在响应中如实标记而不再静默丢弃历史 |
| 修改 | `apps/web/components/workspace/AskLens.tsx` | +199 / −1 | 前端消费线程与历史消息，展示持久化结果 |
| 修改 | `apps/web/lib/browser-extract.ts` | +63 / −0 | 新增 `extractPlainText()`（600 KB 头部读取、按 3000 字符分页、如实报告 `truncated`）与 `sourceKindFor()` |
| 修改 | `apps/web/app/(app)/import/page.tsx` | +31 / −18 | 支持范围改为 PDF/TXT/MD；移除 DOCX/PPTX/XLSX 入口并补充「为什么不支持」的说明 |
| 新增 | `apps/web/components/shell/ModuleUnavailable.tsx` | +62 / −0 | 未迁移模块的诚实说明页，替代「先渲染骨架再报 501」 |
| 修改 | `apps/web/app/(app)/memory/page.tsx`、`datasets/page.tsx`、`channels/page.tsx`、`w/[workspaceId]/research/page.tsx`、`w/[workspaceId]/sim/page.tsx` | +14/−2、+11/−347、+11/−108、+11/−18、+12/−124 | 上述页面改为直接渲染 `ModuleUnavailable`，不再发起 501 请求，也不留占位假数据 |
| 修改 | `apps/web/lib/nav.ts`、`components/shell/Sidebar.tsx`、`components/workspace/LensBar.tsx` | +9/−5、+8/−1、+5/−0 | 导航项增加 `unavailable` 标记，侧栏显示「未开放」，避免用户把缺口页当故障 |
| 修改 | `apps/web/next.config.ts` | +34 / −0 | 由 Next 统一输出 CSP、X-Frame-Options、HSTS、X-Content-Type-Options、Referrer-Policy（覆盖路由处理器，不止页面） |
| 新增 | `apps/web/app/favicon.ico`、`apps/web/app/icon.svg` | 二进制、+6/−0 | 消除每次加载的 favicon 404 |
| 修改 | `apps/web/app/(app)/layout.tsx`、`(auth)/login/page.tsx`、`(auth)/layout.tsx`、`components/shell/Topbar.tsx`、`w/page.tsx`、`w/[workspaceId]/sources/page.tsx` | 各 +1/−1 至 +10/−1 | 顶栏文案改为「会话内数据均来自真实接口」；登录页 hero 改为「7 镜头」；零散标签一致性 |
| 修改 | `apps/web/components/notebook/NotebookWorkbench.tsx` | +28 / −9 | 配合收件箱/端点缺口的如实提示与既有交互修正 |

> 说明：`47ec11b` 中的 `channels` / `datasets` / `sim` 等页面是**净删除**（−347、−108、−124 行），被删掉的是依赖 501 接口的占位实现；这不是「删功能」，而是把不可用模块替换为如实说明。

---

## E. 最终上线状态

| 项目 | 状态 |
| --- | --- |
| 公开网址 | <https://37oui8aeb5r2kwugzn9.traesite.cn> |
| 部署 ID | `dep_6b1c5e8a81c37875af0ed45d` |
| 对应提交 | `fix/audit-round1` @ `47ec11b`（基线 `64232eb`；`ui-redesign` 未合并） |
| API | `GET /api/backend/healthz` 200、`GET /api/backend/readyz` 200（`database:"ok"`）；未登录访问受保护接口 401；未注册路径 501；不存在页面 404 |
| 数据库 | PostgreSQL 17.12，`public` 基表 51 张、50 张启用并 FORCE RLS、53 条策略；`alembic_version = 0007_privilege_lockdown`（`0008` 未应用） |
| 登录 / 注册 | `POST /api/v1/auth/register` 201，会话 Cookie 生效；`GET /api/v1/users/me` 未登录 401、登录后 200；`/` → `/w` → `/login` 的 307 链正常 |
| 核心功能 | 上传：TXT 全链路 201/200/200/201/200 → `parsed_browser`、`browser-text`、1 页 181 字符 1 锚点；DOCX/PPTX/XLSX 415 明确拒绝。问答：200、`mode=demo`、引用 1 条、`persisted=true`、`stats.qa_threads=1`。未迁移模块：页面 200 显示「比赛版暂未开放」说明。安全头：CSP/HSTS/XFO/nosniff/Referrer-Policy 全部实测存在 |
| 尚存风险 | ① AI 为演示模式（对外不得宣称真实模型回答）；② 上传无进度条，单文件端到端 8–17 秒；③ 笔记搜索冷启动 7 秒级且无 loading；④ DOCX/PPTX/XLSX 不支持；⑤ `supabase_admin` 默认 ACL 过宽（新建函数默认给 `anon`/`authenticated` EXECUTE）；⑥ `storage.objects` 表级授权过宽，仅靠 RLS 兜底；⑦ Alembic 双 head 且 `0008` 未应用；⑧ 未迁移端点（`/memory/*`、`/datasets`、`/channels`、research、sim）深链仍返回 501；⑨ 证据面板页面图像端点未实现；⑩ 会话过期无提示；⑪ 预签名下载 300 秒过期；⑫ 修复分支 `fix/audit-round1` **尚未推送远端**，若需要他人复核或回溯，需先 `git push -u origin fix/audit-round1` |

---

## 附录：证据文件与本轮测试数据

| 文件 | 内容 |
| --- | --- |
| `screenshots/final/01-home-live.png` | 未登录访问 `/`（307→`/w`→307→`/login`）后的真实页面，无「无法连接后端 API」卡片 |
| `screenshots/final/02-login-live.png` | `/login` 直接访问（200），hero 显示「7 镜头」 |
| `screenshots/final/03-workbench-live.png` | 登录后 `/w`（200），工作台真实渲染、无错误卡片 |
| `screenshots/final/04-memory-module-unavailable.png` | 登录后 `/memory`（200），「比赛版暂未开放」说明页 |
| `screenshots/final/live-check.json` | 公开页请求链、状态码、DOM 耗时、安全响应头、console/失败请求、7 条未登录接口探测 |
| `screenshots/final/authed-check.json` | 登录态 `/w`、`/memory` 的请求、耗时、正文摘要与 4 条登录态接口探测 |
| `screenshots/final/upload-check.json` | TXT 上传全链路 9 步记录（含 Storage PUT 与 DOCX 415） |
| `screenshots/final/qa-check.json` | 问答链路 9 步记录、`mode=demo`、`persisted`、`stats.qa_threads`、线程列表 |
| `screenshots/final/db-check.json` | 只读数据库检查：版本、`alembic_version`、RLS 计数、策略数、默认 ACL、`storage.objects` ACL 与授权 |
| `screenshots/api-hotfix/` | 冷启动修复期证据：`01-login.png`、`02-workspace-home.png`、`03-workspace-overview.png`、`04-home-after-fix.png`、`browser-after-fix.json`、`soak.log`（21 轮） |
| `screenshots/audit-e2e/` | 上一部署只读审计：24 张未登录路由截图、E2E 30 张、60 张响应式、`index.md`、`page-timings.json`、`core-a/b/c.json`、`edge*.json`、`tenant.json`、`responsive.json` |
| `test-report.md` | 历史线上验收报告（第一至第三轮），含更早的测试通过/失败/跳过统计与问题演变 |

本轮在线上新增的一次性校验账号（均为 `example.com` 占位邮箱，密码不入档、未清理）：

| 账号 | 用途 | 创建时间（UTC） |
| --- | --- | --- |
| `final.check.1797023050940@example.com` | 登录态 `/w`、`/memory` 与接口探测 | 2026-12-11T21:04:12Z |
| `final.upload.1797023453054@example.com` | TXT 上传全链路验证（工作区 `dc45e687-efde-404c-b733-ce4081f52365`） | 2026-12-11T21:10:54Z |
| `final.qa.1797023580933@example.com` | 问答链路首测（路径写错，返回 501，未产生数据） | 2026-12-11T21:13:02Z |
| `final.qa.1797023695141@example.com` | 问答链路重测（工作区 `0651937a-dc0c-41ac-812a-5c4a499a14f8`，资料 `15706609-18c7-4456-805e-d12c3e19719d`，线程 `7855b96c-a4b9-4b8b-b2f0-d09f50685938`） | 2026-12-11T21:14:56Z |

本报告未包含任何密钥、口令或第三方版权内容；出现的邮箱均为 `example.com` 一次性账号。
