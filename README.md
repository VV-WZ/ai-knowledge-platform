# 知识平台（工程骨架）

FastAPI + PostgreSQL 16/pgvector 后端，Next.js 16 前端，pnpm workspace 管理，OpenAPI 生成前端 TypeScript 契约。

## 环境基线（2026-12-08 实测）

| 项 | 实测值 |
| --- | --- |
| 操作系统 / Shell | Windows 11，PowerShell 5.1 |
| Node.js / pnpm | v22.17.1 / 12.18.0 |
| Python / venv | 3.12.4，`d:\快速入门\.venv` |
| PostgreSQL | 16.15，conda 环境 `kb-pg`，`127.0.0.1:5432`，库名 `kb` |
| pgvector | 0.8.6 |
| Alembic | `alembic_version` 表已有 1 条记录（已 upgrade） |
| 端口约定 | API `8010`，Web `3000` |

```text
apps/web                @kb/web（Next.js 16）
services/backend        FastAPI 后端与 arq Worker
packages/contracts      OpenAPI -> TypeScript 契约
scripts/contracts       OpenAPI 导出脚本
scripts/dev             启动、迁移脚本
docs/                   需求、架构、API 契约、进度
```

## 启动

以下命令在仓库根目录 `d:\快速入门` 下执行。

### 0. 清理旧进程（可选）

本轮开始时 3000 与 8010 分别被旧的 `next start`、`uvicorn` 占用，已按 PID 清理并确认端口释放：

```powershell
Get-NetTCPConnection -State Listen -LocalPort 3000,8010 -ErrorAction SilentlyContinue |
  Select-Object LocalAddress,LocalPort,OwningProcess

Stop-Process -Id <占用PID> -Force
```

清理结果：`ports 3000 and 8010 are free`。

### 1. PostgreSQL

数据库已在运行，本轮未重新安装。验证命令：

```powershell
conda run -n kb-pg psql -U postgres -d kb -c "select version();" `
  -c "select extversion from pg_extension where extname='vector';" `
  -c "select count(*) from alembic_version;"
```

实测输出：`PostgreSQL 16.15`、`0.8.6`、`1`。

### 2. API（8010）

```powershell
cd d:\快速入门\services\backend
& ..\..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8010
```

也可以使用封装脚本（内部使用同一个 venv 和 8010 端口）：

```powershell
.\scripts\dev\run_api.ps1
```

### 3. Worker（解析 / 生成任务）

```powershell
cd d:\快速入门\services\backend
& ..\..\.venv\Scripts\python.exe -m arq app.workers.settings.WorkerSettings
```

也可以使用封装脚本：

```powershell
.\scripts\dev\run_worker.ps1
```

说明：Redis 可用但没有 Worker 时，API 检测不到 Worker 心跳会自动改为进程内解析，不会让任务永久停在 `queued`；生产环境仍应常驻 Worker。

### 4. Web（3000）

```powershell
pnpm install
pnpm --filter @kb/web build
pnpm --filter @kb/web start
```

说明：

- 当前 `node_modules` 已安装，本轮未重新执行 `pnpm install`；全新环境需要先安装依赖。
- Windows 下 pnpm 的符号链接会让 `output: "standalone"` 复制阶段报 EPERM/ENOENT；`next.config.ts` 在 Windows 默认关闭 standalone（Linux/Docker 保持开启），可用 `NEXT_STANDALONE=1` 强制开启。
- `next start` 启动后输出 `Ready`，实测首页、工作台与工作区镜头均返回 HTTP 200。

## 验证命令与实测结果

```powershell
curl.exe -s -o NUL -w "%{http_code}`n" http://127.0.0.1:8010/healthz
curl.exe -s http://127.0.0.1:8010/readyz
curl.exe -s -o NUL -w "%{http_code}`n" http://127.0.0.1:3000/
```

实测结果：

```text
# /healthz
200
{"status":"ok","version":"0.1.0"}

# /readyz
{"status":"degraded","components":{"database":"ok","vector":"ok:0.8.6","redis":"error","storage":"ok","llm":"not_configured","embedding":"not_configured","search":"not_configured","sandbox":"unavailable"},"version":"0.1.0"}

# 首页
200
```

首页内容证据：状态码 `200`，响应体 `35855` 字节，`<title>知识平台 · 工程骨架</title>`，页面包含“就绪矩阵”“当前真实阻塞”“不可用”“未配置”等标记，且不包含“API 未连接”。本轮已将首页 HTML 留存到 `var/logs/web-homepage.html`。

`/api/v1/capabilities` 同样返回 200，与 `/readyz` 的组件状态一致（database/vector/storage 正常，redis 错误，llm/embedding/search 未配置，sandbox 不可用）。

## OpenAPI 与前端契约

```powershell
& .\.venv\Scripts\python.exe scripts\contracts\export_openapi.py
pnpm --filter @kb/contracts generate
```

实测结果：

```text
wrote D:\快速入门\packages\contracts\openapi.json (25 paths)

$ openapi-typescript openapi.json -o src/schema.d.ts
✨ openapi-typescript 7.13.0
🚀 openapi.json → src/schema.d.ts [301.2ms]
```

产物校验：

- `packages/contracts/openapi.json`：25 个 path，58860 字节。
- `packages/contracts/src/schema.d.ts`：48284 字节，包含 `export interface paths` 与 `export interface components`。
- 使用 `tsc --noEmit --skipLibCheck --strict packages\contracts\src\schema.d.ts` 校验，退出码 `0`。

## 当前阻塞（均为实测，不要当作已具备能力）

| 阻塞项 | 实测依据 | 影响 |
| --- | --- | --- |
| Docker 未安装 | `docker --version` 返回 `CommandNotFoundException`（无法将“docker”项识别为命令） | Docker Compose 部署、容器化沙箱不可用 |
| Redis 未就绪 | `/readyz` 返回 `"redis":"error"`；`127.0.0.1:6379` 端口连接结果 `False` | Worker、队列、缓存、限流相关能力不可用，整体就绪状态为 `degraded` |
| LLM 未配置 | `/readyz` 返回 `"llm":"not_configured"`；`.env` 中 `LLM_BASE_URL/LLM_API_KEY/LLM_MODEL` 为空 | 问答、生成类接口无法真实调用模型 |
| Embedding 未配置 | `/readyz` 返回 `"embedding":"not_configured"`；`EMBEDDING_BASE_URL/EMBEDDING_API_KEY` 为空 | 向量索引与语义检索无法建立 |
| 搜索未配置 | `/readyz` 返回 `"search":"not_configured"`；`SEARCH_PROVIDER/SEARCH_API_KEY` 为空 | 联网检索只能返回未配置，不能声称已检索 |
| 仿真沙箱不可用 | `/readyz` 返回 `"sandbox":"unavailable"`；`SANDBOX_ENABLED=false` 且 Docker 缺失 | 仿真功能返回不可用，不能执行用户代码 |

## 备注

- `.env` 已被 `.gitignore` 忽略；仓库内只有 `.env.example`，实际密钥不要提交。
- 当前 `SECRET_KEY` 等值为本地开发占位，生产部署前必须替换。
- 后端测试与 Worker 依赖 Redis/迁移数据库，本轮只验证了 API、Web、数据库连接与契约生成，未把未执行项写成已通过。
