# API 契约草案

> 版本：v1 草案（2026-12-07）
> 基础路径：`/api/v1`
> 目标：后续会话按本契约并行开发；任何破坏性变更必须升级版本并同步更新 OpenAPI 与前端生成客户端。
> 配套：[系统架构.md](./系统架构.md)、[数据模型.md](./数据模型.md)。

## 1. 总则

### 1.1 协议与格式

| 项 | 约定 |
| --- | --- |
| 协议 | HTTPS；开发环境允许 HTTP |
| 格式 | JSON（`application/json; charset=utf-8`） |
| 时间 | ISO 8601 UTC，如 `2026-12-07T10:00:00Z` |
| ID | UUIDv7 字符串，如 `019b1f0a-...`；不使用自增 ID |
| 字段命名 | `snake_case` |
| 空值 | 缺省字段省略；显式空值用 `null` |
| 文件上传 | 预签名 PUT（生产）或 API 直传（本地） |
| 流式 | SSE（`text/event-stream`） |

### 1.2 认证

- 浏览器：登录后设置 `sid` 会话 Cookie，`HttpOnly`、`Secure`（生产）、`SameSite=Lax`、`Path=/`。
- 程序化访问：`Authorization: Bearer <api_token>`。
- 认证失败：`401 unauthenticated`。
- 权限不足或跨租户：统一 `404 not_found`，不返回 403 细节（管理端例外）。
- SSE：同源 Cookie 自动携带；跨域时使用短期事件 token（`POST /jobs/{id}/events-token`，P1）。
- CSRF：Cookie 认证的状态变更请求校验 `Origin`/`Sec-Fetch-Site`；跨站部署时使用双提交 CSRF Token。
- CORS：只允许配置的前端源；带凭据请求不得使用 `*`。

### 1.3 通用请求头

| 头 | 用途 |
| --- | --- |
| `X-Request-Id` | 客户端可传入；服务端必回传 |
| `Idempotency-Key` | 创建上传、任务、导出等 POST 的幂等键 |
| `If-Match` | 可编辑资源的 `version`，冲突返回 409 |
| `Accept-Language` | 错误消息/内容语言偏好 |
| `X-Timezone` | 用户时区，仅用于展示型接口 |

### 1.4 分页、过滤、排序

- 游标分页：

```http
GET /workspaces/{workspace_id}/sources?limit=50&cursor=eyJjcmVhdGVkX2F0Ijoi...
```

```json
{
  "items": [],
  "next_cursor": "eyJjcmVhdGVkX2F0Ijoi...",
  "has_more": false
}
```

- `limit` 默认 50，最大 100；超过返回 422。
- 游标为不透明字符串（base64 的 `(created_at, id)`），客户端不得解析。
- 排序只接受白名单字段；默认 `created_at desc, id desc`。
- 过滤参数显式声明；未知参数忽略或 422（按端点约定）。

### 1.5 幂等与并发

- 创建类 POST 支持 `Idempotency-Key`；相同 key + 相同用户返回同一结果，不重复创建。
- 可编辑聚合（页面、导图、笔记本）更新必须带 `If-Match: <version>`；冲突：

```json
{
  "error": {
    "code": "version_conflict",
    "message": "内容已被其他操作修改，请刷新后重试",
    "details": { "current_version": 8 },
    "request_id": "req_..."
  }
}
```

### 1.6 错误格式

```json
{
  "error": {
    "code": "workspace_not_found",
    "message": "工作区不存在或无权访问",
    "details": {},
    "request_id": "req_01..."
  }
}
```

| HTTP | 典型 code | 说明 |
| --- | --- | --- |
| 400 | `invalid_request` | 参数缺失/格式错误 |
| 401 | `unauthenticated` | 未登录/会话过期 |
| 403 | `forbidden` | 仅管理端或明确禁止的操作 |
| 404 | `*_not_found` | 不存在或无权访问（跨租户统一） |
| 409 | `version_conflict` / `already_exists` | 乐观锁/唯一冲突 |
| 413 | `payload_too_large` | 文件/请求体超限 |
| 415 | `unsupported_media_type` | 不支持的格式 |
| 422 | `validation_error` | 字段校验失败；`details.fields` |
| 429 | `rate_limited` | 限流；返回 `Retry-After` |
| 500 | `internal_error` | 未预期错误；不返回堆栈 |
| 503 | `service_unavailable` | 依赖未就绪（模型/存储/数据库） |

### 1.7 限流

| 范围 | 建议 |
| --- | --- |
| 登录/注册 | 10 次/分钟/IP |
| 普通读接口 | 300 次/分钟/用户 |
| 上传初始化 | 30 次/分钟/用户 |
| 生成/搜索/仿真 | 按任务配额，超限 429 + 队列上限 |
| SSE 连接 | 每用户最多 5 条并发 |

响应头：`X-RateLimit-Limit`、`X-RateLimit-Remaining`、`X-RateLimit-Reset`。

### 1.8 就绪与能力

- `GET /healthz`：进程存活。
- `GET /readyz`：数据库、Redis、对象存储、模型/嵌入密钥配置就绪。
- 依赖未配置时，相关端点返回 `503 capability_unavailable`，`details.capability` 指明 `llm`/`embedding`/`search`/`storage`/`sandbox`。

## 2. 认证与账号

| 方法 | 路径 | 说明 | 成功 |
| --- | --- | --- | --- |
| POST | `/auth/register` | 注册并登录 | 201 user + Set-Cookie |
| POST | `/auth/login` | 登录 | 200 user + Set-Cookie |
| POST | `/auth/logout` | 当前会话登出 | 204 |
| POST | `/auth/logout-all` | 撤销全部会话 | 204 |
| GET | `/auth/me` | 当前用户 | 200 user |
| POST | `/auth/password` | 修改密码 | 204 |
| GET | `/auth/tokens` | API Token 列表 | 200 |
| POST | `/auth/tokens` | 创建 Token（仅显示一次） | 201 |
| DELETE | `/auth/tokens/{token_id}` | 撤销 Token | 204 |

注册请求：

```json
{
  "email": "alice@example.com",
  "password": "至少 10 位，含大小写与数字",
  "display_name": "Alice"
}
```

注册响应：

```json
{
  "user": {
    "id": "019b1f0a-...",
    "email": "alice@example.com",
    "display_name": "Alice",
    "locale": "zh-CN",
    "timezone": "Asia/Shanghai",
    "is_admin": false,
    "created_at": "2026-12-07T10:00:00Z"
  },
  "session": { "expires_at": "2027-01-06T10:00:00Z" }
}
```

创建 Token 响应：

```json
{
  "token": {
    "id": "019b1f0b-...",
    "name": "my-script",
    "scopes": ["qa:read", "qa:write"],
    "expires_at": "2027-03-07T00:00:00Z",
    "plaintext": "kb_xxx"
  }
}
```

## 3. 用户与设置

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/users/me` | 当前用户 |
| PATCH | `/users/me` | 修改显示名/语言/时区 |
| GET | `/users/me/settings` | 偏好设置（模型、主题、记忆开关） |
| PATCH | `/users/me/settings` | 更新设置 |
| POST | `/users/me/export` | 导出个人数据（异步任务） |
| DELETE | `/users/me` | 停用/删除账号（需确认） |

设置示例：

```json
{
  "theme": "paper",
  "reduced_motion": false,
  "memory_enabled": true,
  "default_workspace_id": "019b1f0c-...",
  "default_model": "openai-compatible:default",
  "embedding_model": "bge-m3"
}
```

## 4. 工作区

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/workspaces` | 我的工作区列表（`status`、`cursor`、`limit`） |
| POST | `/workspaces` | 创建工作区 |
| GET | `/workspaces/{workspace_id}` | 详情 |
| PATCH | `/workspaces/{workspace_id}` | 重命名/设置 |
| DELETE | `/workspaces/{workspace_id}` | 软删除（owner） |
| POST | `/workspaces/{workspace_id}/archive` | 归档 |
| POST | `/workspaces/{workspace_id}/restore` | 恢复 |
| POST | `/workspaces/{workspace_id}/export` | 导出工作区（异步任务） |
| GET | `/workspaces/{workspace_id}/stats` | 各镜头计数/进度 |
| GET | `/workspaces/{workspace_id}/activity` | 最近活动 |
| GET | `/workspaces/{workspace_id}/members` | 成员列表 |
| POST | `/workspaces/{workspace_id}/members` | 邀请成员（P1） |
| PATCH | `/workspaces/{workspace_id}/members/{user_id}` | 改角色（P1） |
| DELETE | `/workspaces/{workspace_id}/members/{user_id}` | 移除成员（P1） |

创建请求：

```json
{
  "name": "Attention Is All You Need",
  "template": "paper",
  "settings": { "language": "zh-CN" }
}
```

统计响应：

```json
{
  "workspace_id": "019b1f0c-...",
  "counts": {
    "sources": 1,
    "decks": 1,
    "pages": 12,
    "mindmap_nodes": 48,
    "qa_threads": 3,
    "research_issues": 4,
    "notebooks": 1
  },
  "pipeline": {
    "parse": "ready",
    "index": "indexing",
    "deck": "ready"
  },
  "last_activity_at": "2026-12-07T10:30:00Z"
}
```

## 5. 上传与文件

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/workspaces/{workspace_id}/uploads` | 初始化上传，返回预签名/直传信息 |
| PUT | `/uploads/{file_id}/content` | 本地/小文件直传（仅开发或小文件） |
| POST | `/uploads/{file_id}/complete` | 完成上传，校验大小/哈希 |
| GET | `/files/{file_id}` | 文件元数据 |
| GET | `/files/{file_id}/content` | 下载/流式读取（302 或 206） |
| DELETE | `/files/{file_id}` | 删除文件（软删除） |

初始化请求：

```json
{
  "filename": "attention.pdf",
  "mime": "application/pdf",
  "size_bytes": 1234567,
  "sha256": "可选；完成后必须匹配",
  "purpose": "source"
}
```

初始化响应（生产 S3）：

```json
{
  "file": { "id": "019b1f0d-...", "status": "pending", "size_bytes": 1234567 },
  "upload": {
    "mode": "single",
    "method": "PUT",
    "url": "https://storage.example.com/...signature...",
    "headers": { "Content-Type": "application/pdf" },
    "expires_at": "2026-12-07T10:15:00Z"
  }
}
```

本地开发响应：

```json
{
  "file": { "id": "019b1f0d-...", "status": "pending" },
  "upload": {
    "mode": "api",
    "method": "PUT",
    "url": "/api/v1/uploads/019b1f0d-.../content",
    "headers": { "Content-Type": "application/pdf" },
    "expires_at": "2026-12-07T10:15:00Z"
  }
}
```

完成请求：

```json
{ "sha256": "e3b0c44298fc1c149afbf4c8996fb924..." }
```

下载：

```http
GET /api/v1/files/{file_id}/content
Range: bytes=0-1048575
```

- 生产：302 到短期预签名 URL；或 `200/206` 流式转发。
- 响应头：`Content-Type`、`Content-Length`、`Content-Disposition`、`Accept-Ranges`。
- 不允许返回 `storage_key`。

## 6. 资料与解析

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/workspaces/{workspace_id}/sources` | 资料列表（`type`、`status`） |
| POST | `/workspaces/{workspace_id}/sources` | 在指定工作区创建资料并触发解析 |
| POST | `/sources` | 自动创建/分配工作区并导入（`workspace_id` 可选） |
| GET | `/sources/{source_id}` | 资料详情 |
| PATCH | `/sources/{source_id}` | 改标题/许可/元数据 |
| DELETE | `/sources/{source_id}` | 软删除 |
| POST | `/sources/{source_id}/reparse` | 重新解析（新版本或同版本） |
| GET | `/sources/{source_id}/versions` | 版本列表 |
| GET | `/source-versions/{version_id}` | 版本详情 |
| GET | `/source-versions/{version_id}/artifact` | 解析产物统计/警告 |
| GET | `/source-spans/{span_id}` | 证据锚点（原文位置/摘录） |
| POST | `/sources/{source_id}/index` | 重建向量索引 |
| GET | `/sources/{source_id}/download` | 下载原始文件 |

`POST /sources` 用于“先给资料，系统自动建工作区”的流程：请求体与文件型创建相同，额外可选 `workspace_id`；未提供时创建默认工作区（模板 `free`）。

创建请求（文件型）：

```json
{
  "file_id": "019b1f0d-...",
  "type": "file",
  "title": "Attention Is All You Need",
  "license": "arXiv",
  "meta": { "arxiv_id": "1706.03762" }
}
```

创建请求（网页/文本型）：

```json
{
  "type": "web",
  "title": "产品技术文档",
  "origin_url": "https://example.com/docs",
  "text": null
}
```

响应：

```json
{
  "source": {
    "id": "019b1f0e-...",
    "workspace_id": "019b1f0c-...",
    "type": "file",
    "title": "Attention Is All You Need",
    "status": "parsing",
    "index_status": "none",
    "created_at": "2026-12-07T10:20:00Z"
  },
  "job": {
    "id": "019b1f0f-...",
    "type": "parse_source",
    "status": "queued"
  }
}
```

解析产物响应：

```json
{
  "parser": "pdf",
  "parser_version": "1.0.0",
  "status": "partial",
  "page_count": 15,
  "stats": {
    "figures": 8,
    "tables": 5,
    "equations": 42,
    "references": 38
  },
  "warnings": [
    { "code": "formula_ocr_low_confidence", "message": "第 3 页 2 个公式置信度较低", "locator": { "page": 3 } }
  ]
}
```

不支持格式：

```json
{
  "error": {
    "code": "unsupported_source_format",
    "message": "当前环境不支持 DWG 直接解析，请先转换为 PDF/DXF 或安装 CAD 转换器",
    "details": { "format": "dwg", "capability": "cad" },
    "request_id": "req_..."
  }
}
```

## 7. 解读页

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/workspaces/{workspace_id}/decks` | 解读列表 |
| POST | `/workspaces/{workspace_id}/decks` | 生成/创建解读（异步） |
| GET | `/decks/{deck_id}` | 解读详情 |
| PATCH | `/decks/{deck_id}` | 改标题/模板 |
| DELETE | `/decks/{deck_id}` | 软删除 |
| GET | `/decks/{deck_id}/pages` | 页面列表（含目录） |
| POST | `/decks/{deck_id}/pages` | 手动新增页 |
| PATCH | `/decks/{deck_id}/reorder` | 重排页面 |
| POST | `/decks/{deck_id}/export` | 导出 PDF/PPTX（异步） |
| GET | `/pages/{page_id}` | 页面 + 块 |
| PATCH | `/pages/{page_id}` | 改页面元数据/演讲备注 |
| DELETE | `/pages/{page_id}` | 删除页 |
| PUT | `/pages/{page_id}/blocks` | 批量替换块（带版本） |
| PATCH | `/blocks/{block_id}` | 改单块 |
| DELETE | `/blocks/{block_id}` | 删除块 |
| POST | `/pages/{page_id}/regenerate` | 重新生成（提案） |
| GET | `/pages/{page_id}/revisions` | 版本列表 |
| POST | `/pages/{page_id}/revert` | 回退到版本 |

生成请求：

```json
{
  "source_ids": ["019b1f0e-..."],
  "title": "Attention Is All You Need 解读",
  "template": "paper"
}
```

生成响应：

```json
{
  "deck": { "id": "019b1f10-...", "status": "generating" },
  "job": { "id": "019b1f11-...", "type": "generate_deck", "status": "queued" }
}
```

页面响应：

```json
{
  "page": {
    "id": "019b1f12-...",
    "deck_id": "019b1f10-...",
    "workspace_id": "019b1f0c-...",
    "order_index": 3,
    "page_type": "concept",
    "title": "自注意力机制",
    "summary": "用查询-键-值计算序列内依赖",
    "speaker_notes": "先讲为什么需要，再讲计算过程。",
    "status": "ready",
    "evidence_count": 4,
    "version": 3
  },
  "blocks": [
    {
      "id": "019b1f13-...",
      "type": "text",
      "order_index": 0,
      "content": { "markdown": "自注意力..." },
      "layout": { "span": 6 },
      "source_span_id": "019b1f14-..."
    },
    {
      "id": "019b1f15-...",
      "type": "equation",
      "order_index": 1,
      "content": { "latex": "\\mathrm{softmax}(QK^T/\\sqrt{d_k})V" },
      "layout": { "span": 6 },
      "source_span_id": null
    }
  ]
}
```

批量替换块请求：

```json
{
  "version": 3,
  "blocks": [
    {
      "type": "text",
      "order_index": 0,
      "content": { "markdown": "..." },
      "source_span_id": "019b1f14-..."
    }
  ]
}
```

## 8. 问答

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/workspaces/{workspace_id}/qa/threads` | 线程列表 |
| POST | `/workspaces/{workspace_id}/qa/threads` | 创建线程 |
| GET | `/qa/threads/{thread_id}` | 线程详情 |
| PATCH | `/qa/threads/{thread_id}` | 改标题/归档 |
| DELETE | `/qa/threads/{thread_id}` | 删除线程 |
| GET | `/qa/threads/{thread_id}/messages` | 消息列表（游标） |
| POST | `/qa/threads/{thread_id}/messages` | 发消息；`stream=true` 返回 SSE |
| POST | `/qa/messages/{message_id}/cancel` | 停止生成 |
| POST | `/qa/messages/{message_id}/feedback` | 点赞/点踩/备注 |
| GET | `/qa/messages/{message_id}/citations` | 引用列表 |
| POST | `/qa/messages/{message_id}/save-to-notebook` | 保存到笔记本 |
| POST | `/qa/messages/{message_id}/create-issue` | 创建研究问题 |
| POST | `/qa/messages/{message_id}/add-to-mindmap` | 生成导图提案 |

创建线程：

```json
{
  "scope_type": "page",
  "scope_id": "019b1f12-...",
  "title": "关于多头注意力"
}
```

发消息（非流式）：

```json
{
  "content": "什么是多头注意力？",
  "stream": false,
  "web_search": false
}
```

流式请求：

```http
POST /api/v1/qa/threads/{thread_id}/messages
Accept: text/event-stream
Content-Type: application/json

{"content":"什么是多头注意力？","stream":true,"web_search":false}
```

SSE 响应：

```text
event: message.started
data: {"message_id":"019b1f16-..."}

event: message.delta
data: {"message_id":"019b1f16-...","delta":"多头注意力是把"}

event: message.citation
data: {"message_id":"019b1f16-...","citation":{"source_span_id":"019b1f14-...","title":"第 3 页","quote":"..."}}

event: message.completed
data: {"message_id":"019b1f16-...","usage":{"prompt_tokens":1200,"completion_tokens":320}}

event: heartbeat
data: {"ts":"2026-12-07T10:30:00Z"}
```

回答约束（服务端提示与 UI 共同保证）：

- 先直接回答，最多 3 段；
- 需要时给 1 个例子/公式/图；
- 优先工作区证据，其次联网；
- 不确定就明说；
- 不主动扩展成教程。

## 9. 思维导图

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/workspaces/{workspace_id}/mindmaps` | 导图列表 |
| POST | `/workspaces/{workspace_id}/mindmaps` | 创建导图 |
| GET | `/mindmaps/{map_id}` | 导图元数据 |
| GET | `/mindmaps/{map_id}/graph` | 节点 + 边 + 版本（整图） |
| PATCH | `/mindmaps/{map_id}` | 改标题/布局 |
| DELETE | `/mindmaps/{map_id}` | 删除 |
| POST | `/mindmaps/{map_id}/generate` | 从资料/解读生成（异步） |
| POST | `/mindmaps/{map_id}/nodes` | 新增节点 |
| PATCH | `/nodes/{node_id}` | 改节点 |
| DELETE | `/nodes/{node_id}` | 删除节点（含子节点策略） |
| POST | `/nodes/{node_id}/move` | 改父级/排序/坐标 |
| POST | `/mindmaps/{map_id}/edges` | 新增关系线 |
| PATCH | `/edges/{edge_id}` | 改关系/标签/样式 |
| DELETE | `/edges/{edge_id}` | 删除关系线 |
| POST | `/mindmaps/{map_id}/batch` | 批量操作（带版本，AI/多人编辑） |
| GET | `/mindmaps/{map_id}/revisions` | 历史版本 |
| POST | `/mindmaps/{map_id}/revert` | 回退版本 |
| POST | `/mindmaps/{map_id}/export` | 导出 PNG/SVG/PDF/Markdown |
| GET | `/workspaces/{workspace_id}/proposals` | AI 提案列表 |
| POST | `/proposals/{proposal_id}/accept` | 接受提案 |
| POST | `/proposals/{proposal_id}/reject` | 拒绝提案 |

新增节点：

```json
{
  "parent_id": "019b1f17-...",
  "node_type": "concept",
  "title": "缩放点积注意力",
  "content": "用 1/sqrt(d_k) 控制点积方差",
  "page_id": "019b1f12-...",
  "source_span_id": "019b1f14-...",
  "x": 320,
  "y": 180,
  "style": { "color": "signal" }
}
```

批量操作：

```json
{
  "version": 12,
  "operations": [
    { "op": "add_node", "temp_id": "tmp-1", "parent_id": "019b1f17-...", "title": "Q/K/V" },
    { "op": "update_node", "id": "019b1f18-...", "title": "查询向量" },
    { "op": "add_edge", "from": "019b1f18-...", "to": "tmp-1", "relation_type": "prerequisite" },
    { "op": "delete_node", "id": "019b1f19-..." }
  ]
}
```

约束：

- `batch` 在单事务内执行；任一操作失败全部回滚。
- 节点父子关系不得成环；删除节点默认级联子节点，`reparent=true` 可提升子节点。
- AI 自动加节点必须走 `change_proposals`，不直接写。

## 10. 问题研究

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/workspaces/{workspace_id}/research/issues` | 问题列表（`status`） |
| POST | `/workspaces/{workspace_id}/research/issues` | 创建问题 |
| GET | `/research/issues/{issue_id}` | 问题详情 |
| PATCH | `/research/issues/{issue_id}` | 改问题/结论（审核后） |
| DELETE | `/research/issues/{issue_id}` | 删除 |
| GET | `/research/issues/{issue_id}/evidence` | 证据列表 |
| POST | `/research/issues/{issue_id}/evidence` | 手动添加证据 |
| DELETE | `/research/evidence/{evidence_id}` | 删除证据 |
| POST | `/research/issues/{issue_id}/search` | 触发检索（异步） |
| GET | `/research/issues/{issue_id}/search-runs` | 检索历史 |
| GET | `/research/search-runs/{run_id}` | 单次检索详情 |
| GET | `/research/issues/{issue_id}/updates` | 更新候选 |
| POST | `/research/updates/{update_id}/approve` | 审核通过并更新状态 |
| POST | `/research/updates/{update_id}/reject` | 拒绝 |
| POST | `/research/issues/{issue_id}/export` | 导出研究报告 |

创建问题：

```json
{
  "question": "现有方法能否解决长序列注意力复杂度问题？",
  "source_id": "019b1f0e-...",
  "page_id": "019b1f12-...",
  "search_keywords": ["long sequence attention", "linear attention"]
}
```

检索响应：

```json
{
  "search_run": { "id": "019b1f1a-...", "status": "queued" },
  "job": { "id": "019b1f1b-...", "type": "research_search", "status": "queued" }
}
```

证据：

```json
{
  "source_type": "paper",
  "title": "Linear Attention Revisited",
  "url": "https://arxiv.org/abs/...",
  "doi": "10.xxxx/xxxx",
  "authors": ["..."],
  "published_at": "2025-06-01",
  "method": "核函数近似",
  "stance": "partially_supports",
  "confidence": 0.72,
  "notes": "在特定任务上有效，未覆盖所有长序列场景"
}
```

状态值固定为：`solved`、`partial`、`related`、`none`、`insufficient`、`outdated`。不允许“搜索不到 = 全新方向”。

## 11. 仿真

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/workspaces/{workspace_id}/simulations` | 运行列表 |
| POST | `/workspaces/{workspace_id}/simulations/feasibility` | 可行性检查（异步） |
| POST | `/workspaces/{workspace_id}/simulations` | 创建运行（异步） |
| GET | `/simulations/{run_id}` | 运行详情 |
| POST | `/simulations/{run_id}/cancel` | 取消 |
| DELETE | `/simulations/{run_id}` | 删除记录 |
| GET | `/simulations/{run_id}/events` | SSE 指标/日志/状态 |
| GET | `/simulations/{run_id}/metrics` | 指标查询（按 name/step） |
| GET | `/simulations/{run_id}/artifacts` | 产物列表 |
| GET | `/simulations/{run_id}/logs` | 日志（游标） |
| POST | `/simulations/{run_id}/report` | 生成报告（异步） |

创建运行：

```json
{
  "source_id": "019b1f0e-...",
  "title": "小样本快速验证",
  "engine": "container",
  "config": {
    "entrypoint": "python demo.py --limit 32",
    "dataset": "official-subset",
    "env": { "SEED": "42" }
  },
  "limits": { "cpu": 2, "memory_mb": 2048, "timeout_sec": 600, "disk_mb": 1024, "network": false }
}
```

响应：

```json
{
  "run": { "id": "019b1f1c-...", "status": "queued" },
  "job": { "id": "019b1f1d-...", "type": "run_simulation", "status": "queued" }
}
```

SSE：

```text
event: run.status
data: {"run_id":"019b1f1c-...","status":"running"}

event: run.metric
data: {"run_id":"019b1f1c-...","step":10,"name":"loss","value":1.23}

event: run.log
data: {"run_id":"019b1f1c-...","seq":42,"level":"info","message":"epoch 1 done"}
```

当前环境无 Docker：`engine=container` 返回 `503 capability_unavailable`（`details.capability="sandbox"`）；不得用本地子进程冒充安全沙箱。

## 12. 笔记本

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/workspaces/{workspace_id}/notebooks` | 笔记本列表 |
| POST | `/workspaces/{workspace_id}/notebooks` | 创建 |
| GET | `/notebooks/{notebook_id}` | 详情 |
| PATCH | `/notebooks/{notebook_id}` | 改标题/描述 |
| DELETE | `/notebooks/{notebook_id}` | 删除 |
| GET | `/notebooks/{notebook_id}/pages` | 页面树 |
| POST | `/notebooks/{notebook_id}/pages` | 新建页面 |
| PATCH | `/notebook-pages/{page_id}` | 改页面 |
| DELETE | `/notebook-pages/{page_id}` | 删除页面 |
| POST | `/notebook-pages/{page_id}/blocks` | 新增块 |
| PATCH | `/note-blocks/{block_id}` | 改块/排序 |
| DELETE | `/note-blocks/{block_id}` | 删除块 |
| POST | `/notebooks/{notebook_id}/collect` | 从任意内容收集并自动排版 |
| POST | `/notebooks/{notebook_id}/export` | 导出 Markdown/PDF |
| GET | `/notebooks/{notebook_id}/backlinks` | 反向链接 |
| GET | `/notebooks/{notebook_id}/search?q=` | 笔记本全文搜索 |

收集请求：

```json
{
  "target": { "page_id": "019b1f1e-...", "position": "end" },
  "items": [
    { "type": "qa_message", "id": "019b1f16-..." },
    { "type": "page_block", "id": "019b1f15-..." },
    { "type": "note", "content": { "markdown": "我的理解..." } }
  ],
  "auto_layout": true
}
```

响应：

```json
{
  "created_blocks": [
    { "id": "019b1f1f-...", "block_type": "qa", "recipe": "qa_card", "order_index": 12 },
    { "id": "019b1f20-...", "block_type": "chart", "recipe": "chart_card", "order_index": 13 }
  ],
  "warnings": []
}
```

## 13. 长期记忆

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/memory/events` | L1 学习痕迹（游标） |
| GET | `/memory/facts` | L2 事实（`scope`、`workspace_id`） |
| POST | `/memory/facts` | 用户手动新增事实 |
| PATCH | `/memory/facts/{fact_id}` | 编辑/锁定 |
| DELETE | `/memory/facts/{fact_id}` | 删除（软删除） |
| POST | `/memory/facts/{fact_id}/lock` | 锁定，AI 不得改/删 |
| POST | `/memory/facts/{fact_id}/unlock` | 解锁 |
| GET | `/memory/profile` | L3 画像 |
| POST | `/memory/consolidate/preview` | 整理预览（生成 diff） |
| POST | `/memory/consolidate/apply` | 应用整理（需预览 ID） |
| GET | `/memory/export` | 导出记忆 |
| DELETE | `/memory/workspaces/{workspace_id}` | 清空工作区级记忆 |

整理预览会写入 `change_proposals`（`target_type='memory'`），返回的 `preview_id` 即提案 ID；`consolidate/apply` 请求体为 `{"preview_id":"..."}`，只应用该提案中的操作。

新增事实：

```json
{
  "scope": "workspace",
  "workspace_id": "019b1f0c-...",
  "content": "用户偏好先看结构图，再看公式推导",
  "locked": true
}
```

整理预览响应：

```json
{
  "preview_id": "019b1f21-...",
  "operations": [
    { "op": "merge", "source_ids": ["...", "..."], "result": "..." },
    { "op": "expire", "id": "...", "reason": "已被新事实替代" }
  ],
  "requires_confirmation": true
}
```

约束：`locked=true` 的事实，整理任务只能建议，不能自动改/删；所有整理写审计。

## 14. 检索与知识库

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/workspaces/{workspace_id}/search` | 混合检索（向量 + 关键词） |
| GET | `/workspaces/{workspace_id}/knowledge/status` | 索引状态/块数/模型 |
| POST | `/sources/{source_id}/index` | 重建索引（见资料模块） |
| GET | `/workspaces/{workspace_id}/knowledge/eval` | 检索评估（P1） |

检索请求：

```json
{
  "query": "多头注意力的计算复杂度",
  "top_k": 10,
  "source_types": ["source_span", "page"],
  "source_ids": ["019b1f0e-..."],
  "include_content": true
}
```

响应：

```json
{
  "results": [
    {
      "chunk_id": "019b1f22-...",
      "score": 0.031,
      "source_type": "page",
      "source_id": "019b1f12-...",
      "source_span_id": "019b1f14-...",
      "title": "自注意力机制",
      "content": "……",
      "citation": { "page": 3, "quote": "……" }
    }
  ],
  "index": { "status": "ready", "model": "bge-m3", "chunks": 1842 }
}
```

## 15. 数据集

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/datasets` | 目录列表（模态/任务/许可/快速实验） |
| GET | `/datasets/{dataset_id}` | 详情 |
| POST | `/datasets/{dataset_id}/bookmark` | 收藏 |
| DELETE | `/datasets/{dataset_id}/bookmark` | 取消收藏 |
| POST | `/admin/datasets` | 管理员新增（标注“自制索引”） |
| PATCH | `/admin/datasets/{dataset_id}` | 管理员更新 |

## 16. 渠道

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/channels` | 支持的渠道与状态 |
| GET | `/channels/{channel}/bindings` | 我的绑定 |
| POST | `/channels/{channel}/bindings` | 创建绑定 |
| PATCH | `/channel-bindings/{binding_id}` | 改默认工作区/权限 |
| DELETE | `/channel-bindings/{binding_id}` | 解绑 |
| POST | `/channel-bindings/{binding_id}/test` | 发送测试消息 |
| GET | `/channel-bindings/{binding_id}/logs` | 入站/出站日志 |

约束：

- 仅支持官方开放平台；个人微信不承诺。
- 渠道消息沿用同一套用户身份、工作区权限和记忆隔离。
- 凭据只存密钥引用，不返回明文。

## 17. 任务、通知与事件

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/workspaces/{workspace_id}/jobs` | 工作区任务列表 |
| GET | `/jobs/{job_id}` | 任务详情 |
| POST | `/jobs/{job_id}/cancel` | 请求取消 |
| GET | `/jobs/{job_id}/events` | SSE 任务事件（支持 Last-Event-ID） |
| GET | `/notifications` | 通知列表 |
| POST | `/notifications/{notification_id}/read` | 标记已读 |
| POST | `/notifications/read-all` | 全部已读 |

任务详情：

```json
{
  "id": "019b1f0f-...",
  "type": "parse_source",
  "status": "running",
  "stage": "extract_figures",
  "progress": 45,
  "attempts": 1,
  "max_attempts": 3,
  "created_at": "2026-12-07T10:20:00Z",
  "started_at": "2026-12-07T10:20:02Z",
  "finished_at": null,
  "error": null
}
```

SSE 事件目录：

| event | data |
| --- | --- |
| `job.queued` | `{job_id, type}` |
| `job.started` | `{job_id, stage}` |
| `job.progress` | `{job_id, stage, progress, message}` |
| `job.succeeded` | `{job_id, result}` |
| `job.failed` | `{job_id, error:{code,message,retryable}}` |
| `job.canceled` | `{job_id}` |
| `message.started` | `{message_id}` |
| `message.delta` | `{message_id, delta}` |
| `message.citation` | `{message_id, citation}` |
| `message.completed` | `{message_id, usage}` |
| `message.error` | `{message_id, error}` |
| `run.status` | `{run_id, status}` |
| `run.metric` | `{run_id, step, name, value, unit}` |
| `run.log` | `{run_id, seq, level, message}` |
| `heartbeat` | `{ts}` |

## 18. 管理端

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/admin/users` | 用户列表（分页/搜索） |
| PATCH | `/admin/users/{user_id}` | 状态/配额 |
| GET | `/admin/audit-logs` | 审计日志（按工作区/动作/时间） |
| GET | `/admin/system/health` | 组件健康 |
| GET | `/admin/system/jobs` | 队列积压/失败任务 |
| POST | `/admin/system/reindex` | 触发重建索引（需确认） |

约束：管理员默认不能读取用户正文；高风险操作需二次确认并写审计。

## 19. 健康检查

| 方法 | 路径 | 说明 | 鉴权 |
| --- | --- | --- | --- |
| GET | `/healthz` | 进程存活 | 无 |
| GET | `/readyz` | DB/Redis/存储/模型配置 | 无（仅返回状态，不含敏感信息） |
| GET | `/metrics` | Prometheus 指标 | 仅内网/管理端 |

`/readyz` 示例：

```json
{
  "status": "degraded",
  "components": {
    "database": "ok",
    "redis": "ok",
    "storage": "ok",
    "llm": "not_configured",
    "embedding": "not_configured",
    "sandbox": "unavailable"
  },
  "version": "0.1.0"
}
```

## 20. OpenAPI 与前端客户端

- FastAPI 自动生成 `/api/v1/openapi.json`。
- CI 步骤：
  1. 启动/导入 FastAPI app，导出 `packages/contracts/openapi.json`；
  2. 运行 `openapi-typescript` 生成 `packages/contracts/src/schema.d.ts`；
  3. 前端只使用生成的类型与客户端，不手写重复 DTO。
- 契约检查：
  - 删除/重命名字段、改变类型、改变必填性视为破坏性变更，需 `/v2` 或兼容期；
  - 新增可选字段/新增端点视为兼容变更；
  - 废弃字段保留至少 90 天，并在 OpenAPI 标记 `deprecated`。
- 每个会话修改 API 后必须提交 OpenAPI 快照与生成结果。

## 21. 与需求/数据模型的对应

| 需求模块 | API 组 |
| --- | --- |
| 注册登录、用户隔离 | `/auth/*`、`/users/me`、工作区成员 |
| 资料导入、解析 | `/uploads/*`、`/sources/*` |
| PPT 式解读 | `/decks/*`、`/pages/*`、`/blocks/*` |
| AI 问答 | `/qa/*` |
| 思维导图 | `/mindmaps/*`、`/proposals/*` |
| 问题研究 | `/research/*` |
| 仿真与可视化 | `/simulations/*` |
| 数据集中心 | `/datasets/*` |
| 智能笔记本 | `/notebooks/*` |
| 长期记忆 | `/memory/*` |
| 检索/RAG | `/search`、`/knowledge/status` |
| 聊天渠道 | `/channels/*` |
| 任务/通知 | `/jobs/*`、`/notifications/*` |
| 管理 | `/admin/*` |

## 22. 待决与未实现

| 项 | 状态 | 说明 |
| --- | --- | --- |
| OAuth 登录 | 未设计 | 先用邮箱密码；后续加提供商 |
| 邮件验证/找回密码 | 未设计 | 需要邮件服务；当前无凭据 |
| WebSocket 协作 | 未设计 | 先乐观锁 + SSE；P2 再评估 |
| 分享链接/只读访客 | 未设计 | 涉及 token 权限与撤销；P1 |
| 渠道回调签名 | 未实现 | 各渠道规则不同；接入时补充 |
| 大文件分片 | 已留接口 | 生产 S3 multipart；本地直传 |
| 导出格式细节 | 未定 | PDF/PPTX/Markdown 由任务生成 |
| API 版本弃用策略 | 已定原则 | 90 天兼容期，具体日期待发布 |
