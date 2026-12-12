# 页面加载延迟治理报告（往返次数 × 单次耗时）

- 站点：https://37oui8aeb5r2kwugzn9.traesite.cn
- 最终部署：`dep_6b1d9b57e48a30ad4c8436b6`（FunctionWeb，公网可访问）
- 测量日期：2026-12-13
- 压测账号：`postredesign-a-*`，工作区 `e4008e4f-c0cc-4517-8436-b5f70d997cfd`（1 个真实 PDF 资料、1 个 4 页解读、1 个笔记本、1 个问答线程）
- 压测口径：修复前后同一脚本、同一账号、同一工作区、同一线上域名
  - 每个端点 8 次串行请求，间隔 250 ms
  - 每个页面 3 次 HTTP GET，间隔 500 ms
  - 突发：6 个端点 × 7 并发 × 3 轮（42 请求/轮）
  - 原始数据：[perf-before.json](../../var/db-p0/perf-before.json)、[perf-after3.json](../../var/db-p0/perf-after3.json)

## 1. 结论

单请求的 SQL 语句数从 **11–19 条** 降到 **4–10 条**，并且不再逐条等待：同连接管线化后，缓存命中时实际网络往返为 **3–6 次**，缓存未命中再加 **4 次**。

线上实测：

| 指标 | 修复前 | 修复后 | 变化 |
|-|-:|-:|-:|
| 端点 P50 最慢（reader pages） | 8 865 ms | 4 021 ms | **-55%** |
| 端点 P95 最慢（reader pages） | 9 903 ms | 6 518 ms | **-34%** |
| 页面 P50 最慢（notes） | 14 101 ms | 7 716 ms | **-45%** |
| 页面 P95 最慢（notes） | 19 092 ms | 8 227 ms | **-57%** |
| 阅读页（reader）P50 | 12 101 ms | 7 908 ms | **-35%** |
| 突发 P95（三轮回放） | 27 609 / 24 070 / 19 670 ms | 11 251 / 13 142 / 13 205 ms | **-52% / -45% / -33%** |
| 突发最大耗时 | 28 428 ms | 14 055 ms | **-51%** |
| 503/504 计数 | 0 / 0 | 0 / 0 | 持平（但 30 s 网关余量翻倍） |

修复前 42 并发的最慢请求已到 **28.4 s**，离 30 s 网关只差 1.6 s；修复后最慢 **14.1 s**，余量约 16 s。

## 2. 修复前：往返分布（代码逐条等待，语句数 = 网络往返数）

会话解析本身 6–7 次往返：

```
BEGIN → set_config(session_token_hash) → SELECT sessions
     → set_config(app.user_id) → SELECT users → [UPDATE last_seen] → COMMIT
```

业务事务再叠加：

```
BEGIN → set_config(statement_timeout) → set_config(app.user_id)
     → [成员校验] → 业务 SQL（1..N 条）→ COMMIT
```

| 端点 | 修复前语句/往返 | P50 | P95 | 往来最多的三类 |
|-|-:|-:|-:|-|
| `GET /decks/:id/pages` | **18–19** | 8 865 ms | 9 903 ms | ① 往返最多 |
| `GET /workspaces/:id/stats` | **15** | 6 132 ms | 8 298 ms | ② 耗时第二 |
| `GET /workspaces/:id/notebooks` | **13 + 2N** | 5 177 ms | 7 561 ms | ③ 每本笔记再 2 条（N+1） |
| `GET /workspaces/:id/sources` | 13 | 3 526 ms | 6 172 ms | |
| `GET /workspaces/:id/decks` | 13 | 3 123 ms | 7 878 ms | |
| `GET /workspaces/:id/qa/threads` | 13 | 3 545 ms | 7 582 ms | |
| `GET /workspaces/:id/mindmaps` | 13 | 3 168 ms | 6 607 ms | |
| `GET /workspaces` / `/:id` | 12 | 2 739 / 2 653 ms | 5 787 / 6 620 ms | |
| `GET /users/me`（缓存命中） | 0 | 65 ms | 163 ms | 仅 HTTP 开销 |

页面级扇出把上述往返叠加：`/w` 13.7 s、`/notes` 14.1 s、`/reader` 12.1 s、`/sources` 9.9 s。按 42 并发回放，P95 已达 19.7–27.6 s。

## 3. 修复后：往返分布（同连接管线化）

关键点：**语句数不等于网络往返数**。独立的读语句在同一事务连接上一次性发出，服务器按顺序执行，只付 1 次网络往返。

| 端点 | 语句（命中/未命中） | 网络往返（命中/未命中） | P50 前 → 后 | P95 前 → 后 |
|-|-:|-:|-:|-:|
| `GET /decks/:id/pages` | 10 / 16–17 | 6 / 10 | 8 865 → **4 021 ms (-55%)** | 9 903 → **6 518 ms (-34%)** |
| `GET /workspaces/:id/stats` | 7 / 13–14 | 3 / 7 | 6 132 → **2 785 ms (-55%)** | 8 298 → **5 219 ms (-37%)** |
| `GET /workspaces/:id/notebooks` | 7 / 13–14 | 4 / 8 | 5 177 → **2 726 ms (-47%)** | 7 561 → **5 260 ms (-30%)** |
| `GET /workspaces/:id/sources` | 5 / 11 | 3 / 7 | 3 526 → **1 855 ms (-47%)** | 6 172 → **3 997 ms (-35%)** |
| `GET /workspaces/:id/decks` | 5 / 11 | 3 / 7 | 3 123 → **1 838 ms (-41%)** | 7 878 → **3 945 ms (-50%)** |
| `GET /workspaces/:id/qa/threads` | 5 / 11 | 3 / 7 | 3 545 → **1 833 ms (-48%)** | 7 582 → **3 832 ms (-49%)** |
| `GET /workspaces/:id/mindmaps` | 5 / 11 | 3 / 7 | 3 168 → **1 847 ms (-42%)** | 6 607 → **4 297 ms (-35%)** |
| `GET /workspaces` / `/:id` | 4 / 10 | 3 / 7 | 2 739 / 2 653 → **1 410 / 1 434 ms (-49% / -46%)** | 5 787 / 6 620 → **3 587 / 3 624 ms** |
| `GET /users/me`（命中） | 0 | 0 | 65 → 109 ms | 163 → 197 ms |
| `GET /workspaces/:id/reading-progress`（新增批量） | 5 | 3 | 替代每解读 1 次请求 | 实测 1.55–1.57 s |

按 P50 / 往返数折算，本轮线上单次网络往返约 **470–930 ms**（含服务器执行与排队）；修复前每条语句都单独付这一次成本，修复后只付 3–6 次。

### 页面端到端

| 页面 | P50 前 → 后 | P95 前 → 后 |
|-|-:|-:|
| `/w` | 13 740 → **7 938 ms (-42%)** | 17 341 → **8 401 ms (-52%)** |
| `/workspaces` | 6 658 → **4 049 ms (-39%)** | 11 396 → **6 546 ms (-43%)** |
| `overview` | 4 095 → **3 008 ms (-27%)** | 7 394 → **4 928 ms (-33%)** |
| `sources` | 9 920 → **5 304 ms (-47%)** | 18 527 → **5 333 ms (-71%)** |
| `ask` | 5 448 → **2 732 ms (-50%)** | 6 940 → **4 880 ms (-30%)** |
| `map` | 10 052 → **5 365 ms (-47%)** | 12 298 → **6 980 ms (-43%)** |
| `notes` | 14 101 → **7 716 ms (-45%)** | 19 092 → **8 227 ms (-57%)** |
| `kb` | 3 122 → **1 225 ms (-61%)** | 6 163 → **1 355 ms (-78%)** |
| `reader` | 12 101 → **7 908 ms (-35%)** | 12 358 → **8 052 ms (-35%)** |

### 突发回放（42 并发）

| 轮次 | P50 前 → 后 | P95 前 → 后 | 最大 前 → 后 | 503/504 |
|-|-:|-:|-:|-:|
| 1 | 11 596 → 4 911 ms | 27 609 → 11 251 ms | 28 428 → 11 700 ms | 0/0 → 0/0 |
| 2 | 8 520 → 6 530 ms | 24 070 → 13 142 ms | 24 979 → 13 269 ms | 0/0 → 0/0 |
| 3 | 7 767 → 6 892 ms | 19 670 → 13 205 ms | 23 561 → 14 055 ms | 0/0 → 0/0 |

## 4. 改了什么

### 4.1 会话解析：单飞 + 4 次往返（原 6–7 次）

- `resolveSessionUser` 增加 **single-flight**：同一 cookie 的并发请求共享一次解析，页面 6–9 个并发 dispatch 不再各自解析。
- 会话缓存从模块级 Map 提升到 **`globalThis`**，Next.js 的 SSR chunk 与 route-handler chunk 共享同一份；登录/注册成功后直接预热缓存。
- 解析事务内把 `set_config` 与 SELECT 成对发出（管线化）：
  - `[statement_timeout + session_token_hash] | SELECT sessions` = 1 次往返
  - `[app.user_id] | SELECT users | last_seen` = 1 次往返
  - BEGIN / COMMIT 各 1 次
  - 合计 **4 次网络往返**（未命中），命中为 0。
- 缓存 TTL 仍为 **10 s**，并按真实 session 过期时间封顶；登出会清理本实例缓存。未改成无状态签名 cookie，避免削弱撤销语义。

### 4.2 请求内上下文：不再阻塞首条业务 SQL

`setCurrentUser` 把 `statement_timeout` 与 `app.user_id` 合并为一条语句，并改为**入队后立即返回**；业务 SQL 紧跟其后在同一连接上管线化，省掉一次往返。若上下文语句失败，`withTransaction` 在提交前统一抛出，事务回滚；失败时 RLS 只会更严格（fail-closed）。

### 4.3 独立读语句合并到同一批

以下端点把原本串行的独立查询放进同一个事务的同一批次：

- `stats`：成员校验 + 工作区 + 计数 + pipeline 状态，4 条并发（3 次往返）。
- `sources` / `decks` / `qa/threads` / `mindmaps`：成员校验与列表查询同批。
- `notebooks`：成员校验与列表同批；条目数/标签改为**按全部 notebook id 聚合两条 SQL**，移除每本笔记 2 条查询的 N+1。
- `deck pages`：页码/进度同批；blocks/revisions/comments 同批；spans 依赖 blocks 单独一批。10 条语句压缩为 6 次往返。
- 新增 `GET /api/v1/workspaces/:id/reading-progress`：一次返回当前用户在该工作区所有解读的进度，`sources` 页面不再按解读数量发起最多 40 次请求；单解读进度接口语义不变。

### 4.4 未改（硬约束）

- 未改迁移、RLS、Supabase 权限、`source_span_id` / `source_pages` / 引用映射、阅读进度接口语义、上传解析流程。
- 所有缓存键都带 token 哈希（用户维度）；所有业务查询仍在 `app.user_id` 下执行 RLS，并保留显式 workspace 成员/归属条件。
- 未打印密钥或完整连接串；诊断用的 `x-db-statements` / `x-db-ms` / `x-db-session` 仅在 `APP_DB_DIAG=1` 时返回。

## 5. 6543 事务池评估

用线上容器内 `/api/backend/diag` 实测：

| 探针 | 结果 |
|-|-|
| 已建立连接的 5432 单次往返 | ~212–236 ms（与改造前口径一致） |
| 新会话 6543 握手 | ~2.2 s |
| 新会话 5432 握手 | ~2.1 s |
| 6543 / 5432 往返差异 | 无实质差异（同区域 Supavisor） |

结论：**本轮不切 6543**。事务池不会降低单次往返或握手成本，收益为零；切换会改变连接生命周期与 GUC 作用域假设，需要单独验证。当前实现只使用 `set_config(..., true)`（事务/语句本地）和 `prepare:false`，与事务池兼容，但没有性能理由在本轮承担切换风险。

## 6. 验收与回归

- `tsc --noEmit`：通过。
- `next build`：通过（本地 + 远端构建）。
- 线上端到端回归：**52 / 53 通过**。
  - 上传：4 页 PDF → `parsed_browser`，写入 4 条 `source_spans`，解析产物记录 4 页。
  - 引用跳转：页 block 与引用使用**同一个 `source_span_id`**，locator 保留原文页码；进度保存 `page_index=1`（第 2 页）、`percent=50`，回读一致；reader 渲染出原文页码与真实标题。
  - 笔记正文：从问答 `qa_message` 收集后，正文 **515 字符非空**，`content.answer`/`content.markdown` 均有值。
  - 问答历史：线程消息接口可读，assistant 正文非空。
  - 第二账号隔离：workspace/deck/pages/page/source/delete 共 **7 项全部 404**，响应不含对方数据；A 的数据在 B 尝试后仍可读。
  - 唯一失败项是旧测试断言"SSR HTML 里必须出现资料卡片的 `?source=` 链接"。该链接位于资料卡片的客户端菜单中，且存在解读进度时 UI 会正确跳 `?deck=`；这是测试断言与现 UI 的偏差，不是本轮延迟改造引入的功能回归。实际 reader 导航与引用映射已由上面的用例覆盖。

## 7. 剩余瓶颈与下一步（未在本轮实施）

1. **会话未命中仍加 4 次往返**：线上多实例 + 10 s 缓存导致约 1/4 请求未命中。进一步收益需要页面级聚合（一次会话解析 + 一次连接内批量查询），而不是继续加缓存 TTL（会延长撤销可见时间）。
2. **页面扇出仍分阶段**：`/w` 先取工作区，再取 stats，再取 sources；`reader` 先取列表再取 pages。建议后续增加 workspace shell / reader bootstrap 聚合端点，把每页压到 1 次会话 + 1 次批量查询。
3. **6543**：仅在完成事务池专项验证后再评估，本轮无收益。
