# 线上验收测试报告（知研 · 比赛版）

- 公开站点：https://37oui8aeb5r2kwugzn9.traesite.cn
- 当前部署：`dep_6b1dbde874eb6d1dbf523c0f`（分支 `ui-redesign`，部署代码快照 `78e2336`，材料提交在其后）
- 上一轮部署：`dep_6b1d9b57e48a30ad4c8436b6`（往返治理与页面延迟压测所用版本，记录保留）
- 报告时间：2026-12-13（Asia/Shanghai）
- 测试浏览器：Playwright + Chromium headless（`playwright-core` 1.49.1），主视口 1440×950；响应式另测 1280×900、1024×768、390×844
- 测试账号：一次性 `example.com` 邮箱（`postredesign-a-*`、`round2-*`、`livev2-*`、`final.qa.*` 等），非真实个人
- 测试资料：`competition/demo-source.pdf`（4 页、4.3 KB、全合成英文文本，不含真实个人资料或第三方版权内容）

> 口径说明：本报告把「本轮实测」与「历史记录」分开。**本轮**指 2026-12-13 在部署 `dep_6b1dbde874eb6d1dbf523c0f` 上完成的线上探测，以及同日相邻部署 `dep_6b1d9b57e48a30ad4c8436b6` 上的完整回归与压测。两者是同一天的相邻部署，但部署 ID 不同，引用时逐项标注来源，不把旧部署的数据写成当前部署的结果。

## 一、结论摘要

1. 当前部署可公开访问：`GET /api/backend/readyz` 返回 200（`{"status":"ok","components":{"database":"ok"}}`），`GET /login` 返回 200 / 26915 字节；未登录访问 `/api/backend/api/v1/users/me` 返回 401。
2. 主链路「导入 PDF → 浏览器页级提取 → 生成解读 → 阅读器三栏 → 引用定位原文并高亮 → 问答落库 → 存入笔记 → 从资料生成图谱 → 第二账号隔离」可以走通，引用页码与原文页一致。
3. 同日完整端到端回归 **52 / 53 通过**（部署 `dep_6b1d9b57e48a30ad4c8436b6`）：上传、引用映射、进度保存、笔记正文、问答历史、7 项跨账号隔离均通过；唯一失败项是旧测试断言「SSR HTML 里必须出现资料卡片的 `?source=` 链接」，与现 UI 的客户端菜单/`?deck=` 跳转不一致，不是功能回归。
4. 页面端到端仍在 **5–8 秒**区间（跨区数据库往返是主因）；42 并发突发 P95 约 **11–13 秒**，最慢约 14.1 秒，距 30 秒网关余量约 16 秒；压测期间 503/504 为 **0 / 0**。
5. **不能宣称**：真实模型问答（线上仍为 `mode=demo`，无模型 Key）、向量语义检索、证据面板页图裁剪、DOCX/PPTX/XLSX 解析、记忆/数据集/渠道/研究账本/仿真五个入口可用、预签名直链长期有效。
6. 五个入口 `/memory`、`/datasets`、`/channels`、`/w/{id}/research`、`/w/{id}/sim` 均已改为「比赛版暂未开放」说明页；其中 `/memory`、`/datasets`、`/channels` 三个接口本轮线上实测返回 **501** `capability_unavailable`，research / sim 沿用此前 501 记录（页面不请求接口）。

## 二、本轮实测（2026-12-13）

### 2.1 当前部署线上探测（05:59–06:01）

| # | 探测 | 结果 | 判定 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | `GET /api/backend/readyz` | 200，数据库 `ok`，`version: 0.1.0` | 通过 | 本轮 `Invoke-WebRequest` 原始响应 |
| 2 | `GET /login` | 200，26915 字节 | 通过 | 本轮原始响应 |
| 3 | `GET /api/backend/api/v1/users/me`（未登录） | 401 `unauthenticated` | 通过（符合预期） | 本轮原始响应 |
| 4 | `GET /api/backend/api/v1/memory/overview` | 501 `capability_unavailable` | 通过（符合「未开放」预期） | 本轮原始响应 |
| 5 | `GET /api/backend/api/v1/datasets` | 501 `capability_unavailable` | 通过（符合预期） | 本轮原始响应 |
| 6 | `GET /api/backend/api/v1/channels` | 501 `capability_unavailable` | 通过（符合预期） | 本轮原始响应 |

### 2.2 完整端到端回归（部署 `dep_6b1d9b57e48a30ad4c8436b6`，2026-12-13）

同一脚本、同一账号、同一工作区、同一线上域名执行；明细见 `competition/latency-roundtrip-report.md` §6。

| 分组 | 检查内容 | 通过 | 失败 | 跳过 |
| --- | --- | --- | --- | --- |
| 上传与解析 | 4 页 PDF → `parsed_browser`，写入 4 条 `source_spans`，解析产物记录 4 页 | 1 | 0 | 0 |
| 引用映射 | 页 block 与引用使用同一个 `source_span_id`，locator 保留原文页码 | 1 | 0 | 0 |
| 阅读进度 | 保存 `page_index=1`（第 2 页）、`percent=50`，回读一致 | 1 | 0 | 0 |
| 阅读器渲染 | 页头显示原文页码与真实标题 | 1 | 0 | 0 |
| 笔记正文 | 从问答收藏后正文 515 字符非空，`content.answer` / `content.markdown` 均有值 | 1 | 0 | 0 |
| 问答历史 | 线程消息接口可读，assistant 正文非空 | 1 | 0 | 0 |
| 跨账号隔离 | workspace / deck / pages / page / source / delete 共 7 项全部 404，B 尝试后 A 数据仍可读 | 7 | 0 | 0 |
| 其余端到端断言 | 页面跳转、按钮状态、空态、计数等 | 39 | 1 | 0 |
| **合计** | — | **52** | **1** | **0** |

唯一失败项：旧断言「SSR HTML 里必须出现资料卡片的 `?source=` 链接」。该链接现在位于资料卡片的客户端菜单中，且存在解读进度时 UI 会正确跳 `?deck=`。这是测试断言与现 UI 的偏差，不是本轮延迟改造引入的功能回归；reader 导航与引用映射已由上面的用例覆盖。

### 2.3 同日线上页面抽验

| # | 项目 | 实测 | 判定 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | 引用定位原文并高亮 | 引用链接带 `sourcePage=2`；落地后 1 处高亮，摘录文本为「原文 p.2 … 2 Method: Scaled Dot-Product Attention」 | 通过 | `competition/screenshots/design-round3/online-verify.json` |
| 2 | 问答存入笔记正文 | 笔记块 4 张，标题为真实问题，回答正文 1281 字符，非空 | 通过 | 同上 `noteBlock` |
| 3 | PDF 上传与页级提取 | `upload-check-141755` → `parsed_browser`，4 页 / 1828 字符 / `truncated:false` | 通过 | 同上 `upload` |
| 4 | 阅读器工具与折叠 | 工具栏 8 个控件均存在（收起目录、切换解读、新建、收藏本页、页面批注、版本记录、全屏、收起阅读器问答），尺寸 32×32 | 通过 | 同上 `readerToolbar` |
| 5 | 笔记块编辑器 | 新增分隔线成功；卡片配方含摘要/公式/问答/结论/图表/实验/参考文献/节点/图像卡与分隔线；外部内容可拖入 | 通过 | `competition/screenshots/design-round3/extra-verify-2.json` |

### 2.4 工程校验

| 项目 | 命令 / 方式 | 结果 | 判定 |
| --- | --- | --- | --- |
| TypeScript 类型检查 | `apps/web/node_modules/.bin/tsc --noEmit -p apps/web/tsconfig.json` | 退出码 0，无类型错误 | 通过 |
| 生产构建 | `pnpm build:web`（提交 `78e2336`） | 成功：Next.js 16.5.1（Turbopack）编译 8.8s、TypeScript 8.3s、静态页 5/5 | 通过 |

### 2.5 本轮统计

| 类别 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| 当前部署线上探测（2.1） | 6 | 0 | 0 |
| 完整端到端回归（2.2） | 52 | 1 | 0 |
| 同日线上页面抽验（2.3） | 5 | 0 | 0 |
| 类型检查 / 构建（2.4） | 2 | 0 | 0 |
| **合计** | **65** | **1** | **0** |

> 「跳过」为 0 不代表覆盖完整；未执行的项目单独列在第五节，不计入上表。

## 三、当前部署的已知缺口（如实标注）

| 项目 | 当前状态 | 说明 |
| --- | --- | --- |
| 真实 AI 模型回答 | **未接入** | 线上无模型 Key，问答固定为 `mode=demo`；回答首行写明「【演示模式】这是演示数据，未调用真实模型」，正文由真实检索片段拼装，不冒充模型输出 |
| 页面端到端耗时 | **5–8 秒** | 跨区数据库往返是主因；`/w` 约 7.9 秒、notes 约 7.7 秒、reader 约 7.9 秒（P50，部署 `dep_6b1d9b57e…`） |
| 并发表现 | **P95 约 11–13 秒** | 42 并发回放三轮 P95 为 11.3 / 13.1 / 13.2 秒，最大 14.1 秒；503/504 为 0/0 |
| 页图裁剪 | **未实现** | `GET /api/v1/source-spans/:id/image` 无 Next 版实现（补前缀后 501）。证据面板显示兜底文案；笔记图表卡的「查看裁剪图」仍指向该接口，点击不会得到图片 |
| 检索方式 | **关键词 + trigram** | `retrieval.method = keyword_trgm`，不是向量语义检索。中文提问若不含英文原文词，命中不到英文资料（示例问题之所以命中，是因为同时带了 `scaled dot-product attention`） |
| 格式支持 | **仅 PDF / TXT / MD** | 可上传并解析 `.pdf`、`.txt`、`.md`、`.markdown`；DOCX/PPTX/XLSX 已从支持列表移除，上传即 415，不再宣称「可上传登记」 |
| 单文件上限 | **25MB** | 客户端与服务端同时校验；比上一版 22MB 上调 3MB |
| 页数 / 文本上限 | **PDF 前 10 页；TXT/MD 前 600 KB** | 超出会写入 `truncated` 与 `pages_truncated` 警告，不写入空数据 |
| 五个入口未开放 | **501 / 说明页** | `/memory`（长期记忆）、`/datasets`（数据集资源中心）、`/channels`（渠道）、`/w/{id}/research`（研究问题账本）、`/w/{id}/sim`（仿真）均显示「比赛版暂未开放」，不请求 501 接口 |
| 原始 PDF 下载 | **可用但短时效** | `GET /api/v1/sources/:id/download` 校验会话与工作区后 302 到 300 秒有效的 Storage 预签名直链；超时需重新点击入口 |
| 后台任务 | **未部署** | ARQ Worker 与定时任务不在比赛版，导入与提取是同步前端流程 |
| 向量模型 | **未配置** | 知识库 `embedding_configured` 固定为 `false`；知识库「模型总结」返回 503，不用规则拼接冒充 |
| 移动端 / Firefox / Safari | **未覆盖** | 仅测 Chromium 桌面与 1024 / 390 响应式布局，未做真实移动端与跨浏览器验收 |

## 四、历史记录（不并入本轮统计）

| 时间 | 部署 | 轮次与结果 | 证据 |
| --- | --- | --- | --- |
| 2026-12-11 00:49–01:41 | `dep_6b1ac55d` | 第一轮 14 步线上走查：注册→建工作区→上传→解析→解读→阅读→问答→引用回跳→证据→导图→笔记→搜索→退出→第二账号 404，14/14 完成；发现页图不可用、总览计数不可用、删除后仍可检索 | `competition/screenshots/`（14 张）、`var/e2e/walkthrough-2026-12-11.log`（本地，不入库） |
| 2026-12-11 04:29–04:58 | `dep_6b1b078c911779b9bfe50ca1` | 第二轮复验：删除后不再引用、总览真实计数、三档视口无溢出、5 分钟无 30 秒假死；同时确认「打开原始 PDF」为 501 | `competition/screenshots/live-v2/`（18 张）、`var/e2e/live-v2-2026-12-11.json`（本地） |
| 2026-12-11 06:31–06:33 | `dep_6b1b1f55fcb2d78a8062979c` | 第三轮复验：两个入口均打开真实 PDF（200 / `application/pdf` / 4352 字节 / `#page=2` / 阅读器 2/4）；收藏后 dock 即时刷新 | `competition/screenshots/live-v3/`（12 张） |
| 2026-12-12 05:01–05:18 | `dep_6b1c5e8a81c37875af0ed45d` | 故障修复审计：冷启动 503 修复、TXT/MD 上传 409 修复、问答落库、未开放模块说明页、安全响应头；API 30/30、DB 只读 11/11、浏览器 4/4 | `competition/audit-report.md`、`competition/screenshots/audit-e2e/`、`competition/screenshots/final/`、`competition/screenshots/api-hotfix/` |
| 2026-12-12 | `dep_6b1cb1418fef9537bf7f57ff` | 新版界面线上回归 25 项：核心链路可用、无数据泄漏；1 个 P1（存入笔记正文为空）、1 个 P2（图谱缺生成入口/节点无原文）、5 个 P3 | `competition/post-redesign-regression.md`、`competition/screenshots/post-redesign/`（44 张） |
| 2026-12-12 | `ui-redesign` 后续构建 | 回归项修复：问答存笔记正文、图谱生成入口、节点定位原文、删除刷新、问答深链；页面抽验 | `competition/screenshots/regression-round2/`（10 张） |
| 2026-12-13 | `dep_6b1d9b57e48a30ad4c8436b6` | 往返治理：端点 P50 降 41–55%，页面 P50 降 27–61%，并发 P95 降 33–52%；E2E 52/53 | `competition/latency-roundtrip-report.md`、`var/db-p0/perf-before.json`、`var/db-p0/perf-after3.json`（本地，不入库） |

## 五、未执行（不计入「跳过」）

1. 当前部署 `dep_6b1dbde874eb6d1dbf523c0f` 上的完整 53 项 E2E 重跑（本轮只做线上探测与同日抽验）。
2. Firefox / Safari / 真实移动端。
3. DOCX / PPTX / XLSX 解析（已明确不支持，只验证到 415）。
4. 扫描件 / 无文本层 PDF 的失败路径。
5. 超过 10 页 PDF 的截断提示。
6. 导图节点关联 `source_span` 的所有边界（生成入口已可用，未逐节点核对）。
7. 页图裁剪接口（未实现，只验证到兜底文案）。
8. 后台 Worker 与定时任务（未部署）。
9. 长时并发压测（只做 42 并发三轮回放）。
10. 预签名直链 300 秒过期后的重新进入流程。

## 六、证据文件索引

| 证据 | 路径 |
| --- | --- |
| 往返治理与压测原始报告 | [latency-roundtrip-report.md](latency-roundtrip-report.md) |
| 新版界面回归报告 | [post-redesign-regression.md](post-redesign-regression.md) |
| 故障修复与全项目审计 | [audit-report.md](audit-report.md) |
| 同日线上抽验（引用高亮/笔记正文/上传/工具栏） | [online-verify.json](screenshots/design-round3/online-verify.json) |
| 同日笔记块验证 | [extra-verify-2.json](screenshots/design-round3/extra-verify-2.json) |
| 三档响应式与逐页改版截图 | [design-round3](screenshots/design-round3)、[design-round2](screenshots/design-round2) |
| 回归项修复截图 | [regression-round2](screenshots/regression-round2) |
| 新版界面回归截图 | [post-redesign](screenshots/post-redesign) |
| 第一 / 二 / 三轮线上截图 | [screenshots](screenshots)、[live-v2](screenshots/live-v2)、[live-v3](screenshots/live-v3) |
| 修复后接口与页面抽查 | [final](screenshots/final)、[api-hotfix](screenshots/api-hotfix) |

## 七、结论与提交建议

1. 可以对外宣称：PDF/TXT/MD 导入、25MB 上限、页级提取、解读页与原文页一一对应、引用带真实页码、引用可回跳并在原文摘录中高亮、证据摘录可核对、点击可打开原始 PDF 第 N 页（300 秒预签名）、问答历史落库、从资料生成带原文定位的知识图谱、Notion 式块笔记、删除资料后不再引用、跨账号 404 隔离、五个未开放入口如实说明。
2. 不应宣称：真实模型回答、向量语义检索、页图裁剪、DOCX/PPTX/XLSX 解析、五个入口可用、预签名直链长期有效、页面 1–2 秒打开、并发 P95 低于 10 秒。
3. 演示视频录制时优先使用英文 PDF 与含英文关键词的问题；中文-only 问题在英文资料上会检索不到，这是当前关键词检索的真实限制。
4. 本报告未使用任何密钥；测试账号为一次性 `example.com` 邮箱，演示 PDF 为全合成文本，可随材料公开。
