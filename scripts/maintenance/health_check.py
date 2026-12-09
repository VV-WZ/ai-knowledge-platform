"""Independent, read-only health inspection for the knowledge platform.

Run:

    .\\.venv\\Scripts\\python.exe scripts\\maintenance\\health_check.py

The script only observes. It never repairs, updates or writes application data.
High-risk repairs always require human approval outside this script.

Stop from another terminal:

    New-Item var\\run\\health_check.stop -Force

Exit codes: 0 all checks passed, 1 warnings, 2 critical errors, 3 script error,
130 stopped by the operator.
"""

from __future__ import annotations

import argparse
import ctypes
import json
import os
import platform
import shutil
import sys
import time
import traceback
from dataclasses import asdict, dataclass, field
from typing import Any

from _common import (
    BACKEND_DIR,
    REPO_ROOT,
    SCRIPT_VERSION,
    StopRequested,
    TaskLog,
    alembic_heads,
    connect_db,
    get_settings,
    human_bytes,
    iso,
    mask_dsn,
    new_http_client,
    probe_url,
    redis_client,
    retry_call,
    write_report,
)

STATUS_LABELS = {
    "ok": "通过",
    "warning": "警告",
    "critical": "严重",
    "skipped": "跳过",
}
STATUS_RANK = {"ok": 0, "skipped": 1, "warning": 2, "critical": 3}
UNRESOLVED_STATUSES = ("none", "partial", "insufficient", "outdated")


@dataclass
class Check:
    id: str
    category: str
    title: str
    status: str
    summary: str
    details: dict[str, Any] = field(default_factory=dict)
    remediation: str = ""


def _page_markers() -> list[str]:
    return [
        "Application error",
        "Internal Server Error",
        "Unhandled Runtime Error",
        "This page could not be found",
        "500 - Internal Server Error",
    ]


def _mask_email(value: str | None) -> str:
    if not value or "@" not in value:
        return value or ""
    name, domain = value.split("@", 1)
    return f"{name[:1]}***@{domain}"


class _FileTime(ctypes.Structure):
    _fields_ = [
        ("dwLowDateTime", ctypes.c_ulong),
        ("dwHighDateTime", ctypes.c_ulong),
    ]


def _filetime_value(value: _FileTime) -> int:
    return (int(value.dwHighDateTime) << 32) | int(value.dwLowDateTime)


class _MemoryStatusEx(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_ulong),
        ("dwMemoryLoad", ctypes.c_ulong),
        ("ullTotalPhys", ctypes.c_ulonglong),
        ("ullAvailPhys", ctypes.c_ulonglong),
        ("ullTotalPageFile", ctypes.c_ulonglong),
        ("ullAvailPageFile", ctypes.c_ulonglong),
        ("ullTotalVirtual", ctypes.c_ulonglong),
        ("ullAvailVirtual", ctypes.c_ulonglong),
        ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
    ]


def system_metrics() -> dict[str, Any]:
    """CPU/memory/disk snapshot using stdlib only (psutil is optional)."""
    result: dict[str, Any] = {
        "platform": platform.platform(),
        "cpu_count": os.cpu_count(),
        "cpu_percent": None,
        "memory_percent": None,
        "memory_total": None,
        "memory_available": None,
    }
    try:
        import psutil  # type: ignore

        result["cpu_percent"] = round(psutil.cpu_percent(interval=0.2), 1)
        memory = psutil.virtual_memory()
        result["memory_percent"] = round(memory.percent, 1)
        result["memory_total"] = memory.total
        result["memory_available"] = memory.available
    except Exception:
        if sys.platform == "win32":
            try:
                idle_start = _FileTime()
                kernel_start = _FileTime()
                user_start = _FileTime()
                idle_end = _FileTime()
                kernel_end = _FileTime()
                user_end = _FileTime()
                kernel32 = ctypes.windll.kernel32
                kernel32.GetSystemTimes(
                    ctypes.byref(idle_start),
                    ctypes.byref(kernel_start),
                    ctypes.byref(user_start),
                )
                time.sleep(0.25)
                kernel32.GetSystemTimes(
                    ctypes.byref(idle_end),
                    ctypes.byref(kernel_end),
                    ctypes.byref(user_end),
                )
                idle = _filetime_value(idle_end) - _filetime_value(idle_start)
                kernel = _filetime_value(kernel_end) - _filetime_value(kernel_start)
                user = _filetime_value(user_end) - _filetime_value(user_start)
                total = kernel + user
                if total > 0:
                    result["cpu_percent"] = round(max(0.0, (total - idle) / total * 100), 1)
            except Exception:
                result["cpu_percent"] = None
            try:
                status = _MemoryStatusEx()
                status.dwLength = ctypes.sizeof(_MemoryStatusEx)
                if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
                    result["memory_percent"] = float(status.dwMemoryLoad)
                    result["memory_total"] = int(status.ullTotalPhys)
                    result["memory_available"] = int(status.ullAvailPhys)
            except Exception:
                pass
    try:
        usage = shutil.disk_usage(REPO_ROOT)
        result["disk_percent"] = round(usage.used / usage.total * 100, 1) if usage.total else None
        result["disk_total"] = usage.total
        result["disk_free"] = usage.free
    except Exception:
        result["disk_percent"] = None
    return result


class HealthRunner:
    def __init__(self, args: argparse.Namespace, log: TaskLog) -> None:
        self.args = args
        self.log = log
        self.settings = get_settings()
        self.api_base = args.api.rstrip("/")
        self.web_base = args.web.rstrip("/")
        self.client = new_http_client(timeout=args.timeout)
        self.checks: list[Check] = []
        self.api_ready: dict[str, Any] = {}
        self.db_counts: dict[str, Any] = {}
        self.heartbeat: bool | None = None
        self.heartbeat_keys: list[str] = []

    # ------------------------------------------------------------------ helpers
    def add(self, check: Check) -> None:
        self.checks.append(check)
        self.log.info(
            "check",
            id=check.id,
            status=check.status,
            summary=check.summary,
        )

    def add_many(self, checks: list[Check]) -> None:
        for check in checks:
            self.add(check)

    def _api_get(self, path: str, timeout: float | None = None):
        return self.client.get(
            f"{self.api_base}{path}",
            timeout=timeout or self.args.timeout,
        )

    def _worker_heartbeat(self) -> tuple[bool | None, str | None]:
        try:
            client = redis_client()
            client.ping()
            keys = [
                key.decode("utf-8", errors="ignore")
                for key in client.keys("*health-check*")
            ]
            self.heartbeat_keys = keys
            self.heartbeat = bool(keys)
            return self.heartbeat, None
        except Exception as exc:  # noqa: BLE001
            self.heartbeat = None
            return None, f"{type(exc).__name__}: {str(exc)[:200]}"

    # ------------------------------------------------------------------ checks
    def check_api(self) -> list[Check]:
        checks: list[Check] = []
        started = time.perf_counter()
        try:
            response = retry_call(
                lambda: self._api_get("/healthz", timeout=min(self.args.timeout, 6)),
                attempts=max(1, self.args.attempts),
                log=self.log,
                label="api.healthz",
            )
            elapsed_ms = int((time.perf_counter() - started) * 1000)
            if response.status_code != 200:
                checks.append(
                    Check(
                        "api.health",
                        "后端 API",
                        "/healthz 存活检查",
                        "critical",
                        f"HTTP {response.status_code}",
                        {"body": response.text[:400], "elapsed_ms": elapsed_ms},
                        "运行 scripts/dev/run_api.ps1，检查 8010 端口与 uvicorn 日志。",
                    )
                )
            else:
                body = response.json()
                status = "ok"
                summary = f"HTTP 200，版本 {body.get('version', '?')}，耗时 {elapsed_ms}ms"
                if elapsed_ms > 3000:
                    status = "warning"
                    summary += "（响应偏慢）"
                checks.append(
                    Check("api.health", "后端 API", "/healthz 存活检查", status, summary, body)
                )
        except Exception as exc:  # noqa: BLE001
            checks.append(
                Check(
                    "api.health",
                    "后端 API",
                    "/healthz 存活检查",
                    "critical",
                    f"无法连接后端 API：{type(exc).__name__}: {str(exc)[:200]}",
                    {"api": self.api_base},
                    "确认 uvicorn 已启动并监听 8010；检查防火墙与 API_BASE_URL。",
                )
            )
            self.add_many(checks)
            return checks

        try:
            response = self._api_get("/readyz", timeout=min(self.args.timeout, 12))
            body = response.json() if response.headers.get("content-type", "").startswith("application/json") else {}
            if not isinstance(body, dict):
                body = {}
            self.api_ready = body
            components = body.get("components") or {}
            status = "ok"
            summary = f"HTTP {response.status_code}，整体 {body.get('status', '?')}"
            detail = {"http": response.status_code, "components": components}
            if response.status_code >= 500:
                status = "critical"
            else:
                if components.get("database") == "error":
                    status = "critical"
                if components.get("storage") not in (None, "ok"):
                    status = "critical"
                if components.get("redis") not in (None, "ok"):
                    status = max(status, "warning", key=STATUS_RANK.get)  # type: ignore[arg-type]
                if components.get("vector") not in (None, "ok"):
                    status = max(status, "warning", key=STATUS_RANK.get)  # type: ignore[arg-type]
                if body.get("status") != "ok":
                    status = max(status, "warning", key=STATUS_RANK.get)  # type: ignore[arg-type]
            checks.append(
                Check(
                    "api.ready",
                    "后端 API",
                    "/readyz 组件就绪",
                    status,
                    summary,
                    detail,
                    "按 components 中异常项排查：数据库、pgvector、Redis、存储。",
                )
            )
        except Exception as exc:  # noqa: BLE001
            checks.append(
                Check(
                    "api.ready",
                    "后端 API",
                    "/readyz 组件就绪",
                    "warning",
                    f"就绪检查失败：{type(exc).__name__}: {str(exc)[:200]}",
                    {},
                    "检查 API 日志；随后直接验证数据库、Redis 与存储。",
                )
            )

        try:
            response = self._api_get("/api/v1/capabilities/status")
            if response.status_code == 200:
                payload = response.json()
                checks.append(
                    Check(
                        "api.capabilities",
                        "后端 API",
                        "能力状态接口",
                        "ok",
                        "能力状态接口可访问",
                        payload,
                    )
                )
            else:
                checks.append(
                    Check(
                        "api.capabilities",
                        "后端 API",
                        "能力状态接口",
                        "warning",
                        f"HTTP {response.status_code}",
                        {"body": response.text[:300]},
                        "检查 /api/v1/capabilities/status 路由与异常日志。",
                    )
                )
        except Exception as exc:  # noqa: BLE001
            checks.append(
                Check(
                    "api.capabilities",
                    "后端 API",
                    "能力状态接口",
                    "warning",
                    f"无法访问能力状态：{type(exc).__name__}: {str(exc)[:160]}",
                )
            )
        return checks

    def check_website(self) -> list[Check]:
        if self.args.web.lower() in {"", "off", "none"}:
            return [
                Check(
                    "website.pages",
                    "网站",
                    "页面关键错误",
                    "skipped",
                    "已通过 --web off 跳过网站检查",
                )
            ]
        routes = [item.strip() for item in self.args.web_pages.split(",") if item.strip()]
        checks: list[Check] = []
        for route in routes:
            url = f"{self.web_base}{route}"
            started = time.perf_counter()
            try:
                response = self.client.get(url, timeout=self.args.timeout)
                elapsed_ms = int((time.perf_counter() - started) * 1000)
                text = response.text or ""
                markers = [marker for marker in _page_markers() if marker in text]
                status = "ok"
                summary = f"HTTP {response.status_code}，耗时 {elapsed_ms}ms"
                remediation = "检查 Next.js 服务日志与后端 API 连通性。"
                if markers:
                    status = "critical"
                    summary = f"页面出现关键错误标记：{', '.join(markers)}"
                elif response.status_code >= 500:
                    status = "critical"
                    summary = f"HTTP {response.status_code}"
                elif response.status_code == 404:
                    status = "warning"
                    summary = "HTTP 404（路由可能已调整）"
                elif len(text.strip()) < 60:
                    status = "warning"
                    summary = f"HTTP {response.status_code}，但 HTML 内容过短"
                if route != "/" and status == "critical":
                    status = "warning"
                checks.append(
                    Check(
                        f"website.{route}",
                        "网站",
                        f"页面 {route}",
                        status,
                        summary,
                        {
                            "url": url,
                            "http": response.status_code,
                            "elapsed_ms": elapsed_ms,
                            "markers": markers,
                        },
                        remediation,
                    )
                )
            except Exception as exc:  # noqa: BLE001
                checks.append(
                    Check(
                        f"website.{route}",
                        "网站",
                        f"页面 {route}",
                        "critical" if route == "/" else "warning",
                        f"无法访问：{type(exc).__name__}: {str(exc)[:200]}",
                        {"url": url},
                        "运行 pnpm --filter web dev，确认 3000 端口监听且 API 可访问。",
                    )
                )
        return checks

    def check_database(self) -> list[Check]:
        checks: list[Check] = []
        try:
            conn = retry_call(
                lambda: connect_db(connect_timeout=4),
                attempts=max(1, self.args.attempts),
                log=self.log,
                label="db.connect",
            )
        except Exception as exc:  # noqa: BLE001
            checks.append(
                Check(
                    "db.connect",
                    "数据库",
                    "PostgreSQL 连接",
                    "critical",
                    f"连接失败：{type(exc).__name__}: {str(exc)[:200]}",
                    {"dsn": mask_dsn(self.settings.database_url)},
                    "确认 PostgreSQL 16 已启动（conda kb-pg），检查 DATABASE_URL。",
                )
            )
            return checks

        try:
            with conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT version()")
                    version = cur.fetchone()[0]
                    checks.append(
                        Check(
                            "db.connect",
                            "数据库",
                            "PostgreSQL 连接",
                            "ok",
                            "SELECT 1 与 version() 成功",
                            {"version": version.split(",")[0]},
                        )
                    )

                    current: str | None = None
                    try:
                        cur.execute("SELECT version_num FROM alembic_version")
                        row = cur.fetchone()
                        current = row[0] if row else None
                    except Exception as exc:  # noqa: BLE001
                        checks.append(
                            Check(
                                "db.migrations",
                                "数据库",
                                "迁移版本",
                                "warning",
                                f"无法读取 alembic_version：{type(exc).__name__}",
                                {},
                                "确认已执行 alembic upgrade head。",
                            )
                        )
                    revisions, heads = alembic_heads(BACKEND_DIR / "migrations" / "versions")
                    migration_status = "ok"
                    migration_summary = f"当前 {current or '未知'}；head {', '.join(heads) or '未知'}"
                    if not current:
                        migration_status = "warning"
                    elif heads and current not in heads:
                        migration_status = "warning"
                        migration_summary += "（数据库不是最新 head）"
                    elif len(heads) > 1:
                        migration_status = "warning"
                        migration_summary += f"（检测到 {len(heads)} 个 head，需先合并）"
                    checks.append(
                        Check(
                            "db.migrations",
                            "数据库",
                            "迁移版本",
                            migration_status,
                            migration_summary,
                            {"current": current, "heads": heads, "revisions": revisions},
                            "部署或本地升级前先备份，再执行 alembic upgrade head。",
                        )
                    )

                    source_rows = cur.execute(
                        "SELECT status, count(*) FROM sources "
                        "WHERE deleted_at IS NULL GROUP BY status"
                    ).fetchall()
                    sources = {str(row[0]): int(row[1]) for row in source_rows}
                    stuck_sources = cur.execute(
                        "SELECT count(*) FROM sources WHERE status = 'parsing' "
                        "AND updated_at < now() - interval '30 minutes'"
                    ).fetchone()[0]
                    self.db_counts["sources"] = {
                        "by_status": sources,
                        "stuck_parsing": int(stuck_sources),
                    }
                    failed_sources = sources.get("failed", 0)
                    status = "warning" if failed_sources or stuck_sources else "ok"
                    checks.append(
                        Check(
                            "db.sources",
                            "资料解析",
                            "资料解析状态",
                            status,
                            f"失败 {failed_sources}、解析中卡住 {int(stuck_sources)}、就绪 {sources.get('ready', 0)}",
                            self.db_counts["sources"],
                            "在 /import 查看失败原因；重试解析前确认文件与服务可用。",
                        )
                    )

                    job_rows = cur.execute(
                        "SELECT status, count(*) FROM jobs GROUP BY status"
                    ).fetchall()
                    jobs = {str(row[0]): int(row[1]) for row in job_rows}
                    stale_queued = cur.execute(
                        "SELECT count(*) FROM jobs WHERE status = 'queued' "
                        "AND created_at < now() - interval '10 minutes'"
                    ).fetchone()[0]
                    overdue_scheduled = cur.execute(
                        "SELECT count(*) FROM jobs WHERE status = 'queued' "
                        "AND scheduled_at IS NOT NULL AND scheduled_at < now()"
                    ).fetchone()[0]
                    self.db_counts["jobs"] = {
                        "by_status": jobs,
                        "stale_queued": int(stale_queued),
                        "overdue_scheduled": int(overdue_scheduled),
                    }
                    status = "warning" if jobs.get("failed") or stale_queued else "ok"
                    checks.append(
                        Check(
                            "db.jobs",
                            "定时任务",
                            "任务队列",
                            status,
                            f"失败 {jobs.get('failed', 0)}、排队 {jobs.get('queued', 0)}、"
                            f"排队超过 10 分钟 {int(stale_queued)}",
                            self.db_counts["jobs"],
                            "若排队长期不消化，检查 arq worker 与 Redis；失败任务查看 job.error。",
                        )
                    )

                    sim_rows = cur.execute(
                        "SELECT status, count(*) FROM simulation_runs GROUP BY status"
                    ).fetchall()
                    sims = {str(row[0]): int(row[1]) for row in sim_rows}
                    stale_runs = cur.execute(
                        "SELECT count(*) FROM simulation_runs WHERE status IN ('queued', 'running') "
                        "AND created_at < now() - interval '2 hours'"
                    ).fetchone()[0]
                    engines = cur.execute(
                        "SELECT count(*) FROM simulation_engine_capabilities WHERE available"
                    ).fetchone()[0]
                    self.db_counts["simulations"] = {
                        "by_status": sims,
                        "stale_runs": int(stale_runs),
                        "available_engines": int(engines),
                    }
                    status = "warning" if sims.get("failed") or stale_runs else "ok"
                    checks.append(
                        Check(
                            "db.simulations",
                            "仿真任务",
                            "仿真运行状态",
                            status,
                            f"失败 {sims.get('failed', 0)}、运行/排队 {sims.get('queued', 0) + sims.get('running', 0)}、"
                            f"可用引擎 {int(engines)}",
                            self.db_counts["simulations"],
                            "失败运行查看 exit_code/error；沙箱未就绪时属预期降级。",
                        )
                    )

                    research_rows = cur.execute(
                        "SELECT status, count(*) FROM research_issues "
                        "WHERE deleted_at IS NULL GROUP BY status"
                    ).fetchall()
                    research = {str(row[0]): int(row[1]) for row in research_rows}
                    due = cur.execute(
                        "SELECT count(*) FROM research_issues WHERE deleted_at IS NULL "
                        "AND next_check_at IS NOT NULL AND next_check_at < now()"
                    ).fetchone()[0]
                    unresolved = sum(research.get(name, 0) for name in UNRESOLVED_STATUSES)
                    self.db_counts["research"] = {
                        "by_status": research,
                        "unresolved": int(unresolved),
                        "due": int(due),
                    }
                    checks.append(
                        Check(
                            "db.research",
                            "问题研究",
                            "未解决问题与复查计划",
                            "warning" if due else "ok",
                            f"未解决 {int(unresolved)}、到期未复查 {int(due)}",
                            self.db_counts["research"],
                            "运行 scripts/maintenance/update_unresolved.py 生成候选，必须人工审核。",
                        )
                    )
        except Exception as exc:  # noqa: BLE001
            checks.append(
                Check(
                    "db.query",
                    "数据库",
                    "数据库查询",
                    "critical",
                    f"查询失败：{type(exc).__name__}: {str(exc)[:200]}",
                    {},
                    "检查数据库权限、连接数与迁移状态。",
                )
            )
        finally:
            conn.close()
        return checks

    def check_storage(self) -> list[Check]:
        backend = self.settings.storage_backend
        checks: list[Check] = []
        api_storage = (self.api_ready.get("components") or {}).get("storage")
        if backend == "local":
            root = self.settings.storage_root
            try:
                root.mkdir(parents=True, exist_ok=True)
                probe = root / f".healthcheck-{os.getpid()}"
                probe.write_text("ok", encoding="utf-8")
                probe.unlink(missing_ok=True)
                checks.append(
                    Check(
                        "storage.local",
                        "文件存储",
                        "本地存储读写",
                        "ok" if api_storage in (None, "ok") else "critical",
                        f"根目录可写：{root}；API 报告 {api_storage or '未获取'}",
                        {"backend": backend, "root": str(root), "api_status": api_storage},
                        "检查 STORAGE_LOCAL_ROOT 目录权限与磁盘空间。",
                    )
                )
            except Exception as exc:  # noqa: BLE001
                checks.append(
                    Check(
                        "storage.local",
                        "文件存储",
                        "本地存储读写",
                        "critical",
                        f"根目录不可写：{type(exc).__name__}: {str(exc)[:200]}",
                        {"backend": backend, "root": str(root)},
                        "修复目录权限或改回可写路径；不要在静态服务器直接暴露该目录。",
                    )
                )
        else:
            checks.append(
                Check(
                    "storage.remote",
                    "文件存储",
                    "对象存储（S3 兼容）",
                    "ok" if api_storage == "ok" else "critical",
                    f"API 报告存储状态：{api_storage or '未获取'}",
                    {"backend": backend, "api_status": api_storage},
                    "检查桶、凭证、Endpoint 与网络；生产环境必须使用私有桶。",
                )
            )
        return checks

    def check_login(self) -> list[Check]:
        email = self.args.login_email or os.environ.get("HEALTHCHECK_EMAIL", "")
        password = self.args.login_password or os.environ.get("HEALTHCHECK_PASSWORD", "")
        if not email or not password:
            return [
                Check(
                    "auth.login",
                    "用户登录",
                    "登录与 /auth/me",
                    "warning",
                    "未提供巡检账号（--login-email/--login-password 或 HEALTHCHECK_EMAIL/PASSWORD），登录链路未验证",
                    {"email": _mask_email(email)},
                    "创建专用巡检账号后传入凭据，避免使用管理员账号。",
                )
            ]
        client = new_http_client(timeout=self.args.timeout)
        try:
            response = client.post(
                f"{self.api_base}/api/v1/auth/login",
                json={"email": email, "password": password},
                timeout=self.args.timeout,
            )
            if response.status_code == 200:
                payload = response.json()
                me = client.get(f"{self.api_base}/api/v1/auth/me", timeout=self.args.timeout)
                cookie_ok = self.settings.session_cookie_name in client.cookies
                status = "ok" if me.status_code == 200 else "warning"
                summary = (
                    f"登录成功，/auth/me HTTP {me.status_code}，"
                    f"会话 Cookie {'已设置' if cookie_ok else '未设置'}"
                )
                return [
                    Check(
                        "auth.login",
                        "用户登录",
                        "登录与 /auth/me",
                        status,
                        summary,
                        {
                            "email": _mask_email(email),
                            "user_id": (payload.get("user") or {}).get("id"),
                            "cookie_set": cookie_ok,
                        },
                        "若 Cookie 未设置，检查 SESSION_COOKIE_SECURE 与反向代理 HTTPS 配置。",
                    )
                ]
            if response.status_code in {401, 403}:
                return [
                    Check(
                        "auth.login",
                        "用户登录",
                        "登录与 /auth/me",
                        "critical",
                        f"HTTP {response.status_code}，巡检账号无法登录",
                        {"email": _mask_email(email), "http": response.status_code},
                        "确认巡检账号存在且未停用；核对凭据与认证服务日志。",
                    )
                ]
            return [
                Check(
                    "auth.login",
                    "用户登录",
                    "登录与 /auth/me",
                    "warning",
                    f"登录返回 HTTP {response.status_code}",
                    {"email": _mask_email(email), "body": response.text[:200]},
                    "检查 /api/v1/auth/login 路由与请求体格式。",
                )
            ]
        except Exception as exc:  # noqa: BLE001
            return [
                Check(
                    "auth.login",
                    "用户登录",
                    "登录与 /auth/me",
                    "critical",
                    f"登录请求失败：{type(exc).__name__}: {str(exc)[:200]}",
                    {"email": _mask_email(email)},
                    "确认 API 可达；检查认证接口与数据库连接。",
                )
            ]
        finally:
            client.close()

    def _ai_probe(self, name: str, base_url: str, api_key: str) -> Check:
        url = f"{base_url.rstrip('/')}/models"
        try:
            response = self.client.get(
                url,
                headers={"Authorization": f"Bearer {api_key}"},
                timeout=self.args.timeout,
            )
            if response.status_code == 200:
                return Check(
                    f"ai.{name}",
                    "AI 服务",
                    f"{name} 连通性",
                    "ok",
                    f"GET /models HTTP 200（{url}）",
                    {"url": url},
                )
            if response.status_code in {401, 403}:
                return Check(
                    f"ai.{name}",
                    "AI 服务",
                    f"{name} 连通性",
                    "critical",
                    f"鉴权失败 HTTP {response.status_code}",
                    {"url": url},
                    "检查 API Key 是否有效、是否已过期。",
                )
            if response.status_code == 404:
                return Check(
                    f"ai.{name}",
                    "AI 服务",
                    f"{name} 连通性",
                    "warning",
                    "服务可达但 /models 返回 404，无法确认模型列表",
                    {"url": url},
                    "确认服务是否为 OpenAI 兼容接口，或改用实际 chat/embeddings 探针。",
                )
            return Check(
                f"ai.{name}",
                "AI 服务",
                f"{name} 连通性",
                "critical",
                f"HTTP {response.status_code}",
                {"url": url, "body": response.text[:200]},
                "检查服务端状态、网关与限流。",
            )
        except Exception as exc:  # noqa: BLE001
            return Check(
                f"ai.{name}",
                "AI 服务",
                f"{name} 连通性",
                "critical",
                f"无法连接：{type(exc).__name__}: {str(exc)[:200]}",
                {"url": url},
                "检查网络、DNS、代理与模型服务地址。",
            )

    def check_ai(self) -> list[Check]:
        checks: list[Check] = []
        if self.settings.llm_configured:
            checks.append(self._ai_probe("llm", self.settings.llm_base_url, self.settings.llm_api_key))
        else:
            checks.append(
                Check(
                    "ai.llm",
                    "AI 服务",
                    "LLM 连通性",
                    "warning",
                    "未配置 LLM_BASE_URL / LLM_API_KEY / LLM_MODEL，问答与解读功能不可用",
                    {},
                    "按 .env.example 配置 OpenAI 兼容服务；不要把 Key 写入前端。",
                )
            )
        if self.settings.embedding_configured:
            checks.append(
                self._ai_probe(
                    "embedding", self.settings.embedding_base_url, self.settings.embedding_api_key
                )
            )
        else:
            checks.append(
                Check(
                    "ai.embedding",
                    "AI 服务",
                    "嵌入服务连通性",
                    "warning",
                    "未配置嵌入服务，向量检索不可用",
                    {},
                    "配置 EMBEDDING_BASE_URL / EMBEDDING_API_KEY / EMBEDDING_MODEL。",
                )
            )
        if self.settings.search_configured:
            checks.append(
                Check(
                    "ai.search",
                    "AI 服务",
                    "联网检索配置",
                    "ok",
                    f"已配置搜索提供方：{self.settings.search_provider}（未发起检索，避免消耗配额）",
                    {"provider": self.settings.search_provider},
                )
            )
        else:
            checks.append(
                Check(
                    "ai.search",
                    "AI 服务",
                    "联网检索配置",
                    "warning",
                    "未配置 SEARCH_PROVIDER / SEARCH_API_KEY",
                    {},
                    "配置后启用联网检索；无密钥时相关按钮应保持禁用。",
                )
            )
        return checks

    def check_parsing(self) -> list[Check]:
        checks: list[Check] = []
        heartbeat, heartbeat_error = self._worker_heartbeat()
        if heartbeat is None:
            checks.append(
                Check(
                    "parsing.worker",
                    "资料解析",
                    "解析 Worker 心跳",
                    "warning",
                    f"无法读取 Redis：{heartbeat_error}",
                    {"redis_url": self.settings.redis_url},
                    "启动 Memurai/Redis，再启动 arq worker。",
                )
            )
        elif not heartbeat:
            checks.append(
                Check(
                    "parsing.worker",
                    "资料解析",
                    "解析 Worker 心跳",
                    "warning",
                    "未检测到 arq worker 心跳；解析会回退为 API 内联执行",
                    {"keys": self.heartbeat_keys},
                    "需要可靠队列时运行 scripts/dev/run_worker.ps1。",
                )
            )
        else:
            checks.append(
                Check(
                    "parsing.worker",
                    "资料解析",
                    "解析 Worker 心跳",
                    "ok",
                    "检测到 arq worker 心跳",
                    {"keys": self.heartbeat_keys},
                )
            )

        pdftoppm = self.settings.pdftoppm_path or shutil.which("pdftoppm")
        checks.append(
            Check(
                "parsing.pdftoppm",
                "资料解析",
                "PDF 页面渲染依赖",
                "ok" if pdftoppm else "warning",
                f"pdftoppm：{pdftoppm or '未找到'}",
                {"path": pdftoppm},
                "证据图片渲染需要 poppler pdftoppm；缺失时相关证据图会失败。",
            )
        )
        return checks

    def check_simulation(self) -> list[Check]:
        components = self.api_ready.get("components") or {}
        sandbox = components.get("sandbox")
        if not self.settings.sandbox_enabled:
            summary = "沙箱未启用（SANDBOX_ENABLED=false），仿真执行按设计不可用"
            status = "warning"
            remediation = "安装并验证 Docker/WSL 后再启用沙箱；不要对公网开放未就绪的执行环境。"
        elif sandbox == "ok":
            summary = "沙箱可用"
            status = "ok"
            remediation = ""
        else:
            summary = f"沙箱状态：{sandbox or '未知'}"
            status = "warning"
            remediation = "检查 Docker 与沙箱运行器；未就绪时保持公网执行关闭。"
        sims = self.db_counts.get("simulations") or {}
        if sims.get("failed"):
            status = "warning"
            summary += f"；历史失败 {sims.get('failed')} 次"
        return [
            Check(
                "simulation.sandbox",
                "仿真任务",
                "仿真沙箱与引擎",
                status,
                summary,
                {"sandbox": sandbox, **sims},
                remediation,
            )
        ]

    def check_scheduled(self) -> list[Check]:
        if self.heartbeat is None:
            heartbeat, error = self._worker_heartbeat()
            heartbeat_text = f"Redis 不可用：{error}" if heartbeat is None else (
                "worker 心跳存在" if heartbeat else "未检测到 worker 心跳"
            )
        else:
            heartbeat_text = "worker 心跳存在" if self.heartbeat else "未检测到 worker 心跳"
        jobs = self.db_counts.get("jobs") or {}
        research = self.db_counts.get("research") or {}
        cron_names: list[str] = []
        try:
            from app.workers.settings import WorkerSettings

            for job in WorkerSettings.cron_jobs:
                name = getattr(job, "name", None) or getattr(
                    getattr(job, "coroutine", None), "__name__", None
                )
                cron_names.append(name or "unknown")
        except Exception:
            cron_names = []
        status = "ok" if self.heartbeat else "warning"
        summary = (
            f"{heartbeat_text}；cron {', '.join(cron_names) or '未读取到'}；"
            f"过期排队 {jobs.get('overdue_scheduled', 0)}；研究复查到期 {research.get('due', 0)}"
        )
        return [
            Check(
                "scheduled.worker",
                "定时任务",
                "Worker 与定时任务",
                status,
                summary,
                {
                    "heartbeat": self.heartbeat,
                    "cron_jobs": cron_names,
                    "overdue_scheduled": jobs.get("overdue_scheduled", 0),
                    "research_due": research.get("due", 0),
                },
                "启动 arq worker（scripts/dev/run_worker.ps1）；到期研究可运行 update_unresolved.py。",
            )
        ]

    def _sample_links(self) -> list[dict[str, str]]:
        limit = max(0, self.args.link_sample)
        if not limit:
            return []
        records: list[dict[str, str]] = []
        try:
            conn = connect_db(connect_timeout=4)
            with conn:
                with conn.cursor() as cur:
                    queries = [
                        (
                            "source",
                            "SELECT title, origin_url FROM sources "
                            "WHERE deleted_at IS NULL AND origin_url IS NOT NULL "
                            "AND origin_url <> '' ORDER BY updated_at DESC LIMIT %s",
                        ),
                        (
                            "evidence",
                            "SELECT title, url FROM research_evidence "
                            "WHERE url IS NOT NULL AND url <> '' "
                            "ORDER BY created_at DESC LIMIT %s",
                        ),
                        (
                            "dataset_home",
                            "SELECT name, homepage_url FROM datasets "
                            "WHERE homepage_url IS NOT NULL AND homepage_url <> '' LIMIT %s",
                        ),
                        (
                            "dataset_download",
                            "SELECT name, download_url FROM datasets "
                            "WHERE download_url IS NOT NULL AND download_url <> '' LIMIT %s",
                        ),
                    ]
                    seen: set[str] = set()
                    for kind, sql in queries:
                        if len(records) >= limit:
                            break
                        for title, url in cur.execute(sql, (limit,)).fetchall():
                            if not url or url in seen:
                                continue
                            seen.add(url)
                            records.append({"kind": kind, "title": str(title or ""), "url": str(url)})
                            if len(records) >= limit:
                                break
            conn.close()
        except Exception as exc:  # noqa: BLE001
            self.log.warning("links.sample.failed", error=f"{type(exc).__name__}: {exc}")
        return records[:limit]

    def check_links(self) -> list[Check]:
        if self.args.link_sample <= 0:
            return [
                Check(
                    "links.sample",
                    "链接",
                    "链接抽样",
                    "skipped",
                    "已通过 --link-sample 0 跳过；完整检查请运行 check_links.py",
                )
            ]
        records = self._sample_links()
        if not records:
            return [
                Check(
                    "links.sample",
                    "链接",
                    "链接抽样",
                    "ok",
                    "没有可抽样的链接",
                )
            ]
        results: list[dict[str, Any]] = []
        for record in records:
            self.log.check_stop()
            probe = probe_url(
                self.client,
                record["url"],
                timeout=self.args.timeout,
                attempts=self.args.attempts,
                log=self.log,
                label=record["url"],
            )
            results.append({**record, **probe})
        broken = [item for item in results if not item["ok"] and not item["blocked"]]
        blocked = [item for item in results if item["blocked"]]
        status = "warning" if broken or blocked else "ok"
        summary = f"抽样 {len(results)} 条：失效 {len(broken)}、受限 {len(blocked)}"
        return [
            Check(
                "links.sample",
                "链接",
                "链接抽样",
                status,
                summary,
                {
                    "sampled": len(results),
                    "broken": [
                        {"url": item["url"], "status": item["status"], "error": item["error"]}
                        for item in broken[:10]
                    ],
                    "blocked": [
                        {"url": item["url"], "status": item["status"]} for item in blocked[:10]
                    ],
                },
                "运行 scripts/maintenance/check_links.py 获取完整失效清单与人工修复建议。",
            )
        ]

    def check_resources(self) -> list[Check]:
        metrics = system_metrics()
        cpu = metrics.get("cpu_percent")
        memory = metrics.get("memory_percent")
        disk = metrics.get("disk_percent")
        status = "ok"
        problems: list[str] = []
        if cpu is not None and cpu >= 90:
            status = "warning"
            problems.append(f"CPU {cpu}%")
        if memory is not None and memory >= 90:
            status = "critical"
            problems.append(f"内存 {memory}%")
        elif memory is not None and memory >= 80:
            status = max(status, "warning", key=STATUS_RANK.get)  # type: ignore[arg-type]
            problems.append(f"内存 {memory}%")
        if disk is not None and disk >= 95:
            status = "critical"
            problems.append(f"磁盘 {disk}%")
        elif disk is not None and disk >= 85:
            status = max(status, "warning", key=STATUS_RANK.get)  # type: ignore[arg-type]
            problems.append(f"磁盘 {disk}%")
        summary = (
            f"CPU {cpu if cpu is not None else '未知'}% / "
            f"内存 {memory if memory is not None else '未知'}% / "
            f"磁盘 {disk if disk is not None else '未知'}%"
        )
        if problems:
            summary += "；" + "、".join(problems)
        details = dict(metrics)
        if metrics.get("memory_total") is not None:
            details["memory_total_human"] = human_bytes(metrics["memory_total"])
        if metrics.get("disk_free") is not None:
            details["disk_free_human"] = human_bytes(metrics["disk_free"])
        return [
            Check(
                "system.resources",
                "系统资源",
                "CPU / 内存 / 磁盘",
                status,
                summary,
                details,
                "清理日志/临时文件；扩容前先确认趋势；不要删除用户资料。",
            )
        ]

    def check_security(self) -> list[Check]:
        problems: list[str] = []
        status = "ok"
        env = self.settings.app_env
        weak_secret = (
            not self.settings.secret_key
            or self.settings.secret_key in {"change-me", "dev-only-change-me", "dev-only-local-secret-change-me"}
            or len(self.settings.secret_key) < 16
        )
        if weak_secret:
            problems.append("SECRET_KEY 仍为默认值或过短")
            status = "critical" if env == "production" else "warning"
        if env == "production" and not self.settings.session_cookie_secure:
            problems.append("生产环境 SESSION_COOKIE_SECURE=false")
            status = "critical"
        if "*" in self.settings.cors_origins_list:
            problems.append("CORS 允许任意来源")
            status = "warning" if status == "ok" else status
        summary = "；".join(problems) if problems else f"APP_ENV={env}，基础配置未见明显风险"
        return [
            Check(
                "security.config",
                "安全配置",
                "关键配置检查",
                status,
                summary,
                {
                    "app_env": env,
                    "cookie_secure": self.settings.session_cookie_secure,
                    "cors_origins": self.settings.cors_origins_list,
                },
                "生产部署前轮换 SECRET_KEY、开启 Secure Cookie、收紧 CORS。",
            )
        ]

    # ------------------------------------------------------------------ orchestration
    def run(self) -> dict[str, Any]:
        steps = [
            ("api", self.check_api),
            ("website", self.check_website),
            ("database", self.check_database),
            ("storage", self.check_storage),
            ("login", self.check_login),
            ("ai", self.check_ai),
            ("parsing", self.check_parsing),
            ("simulation", self.check_simulation),
            ("scheduled", self.check_scheduled),
            ("links", self.check_links),
            ("resources", self.check_resources),
            ("security", self.check_security),
        ]
        for name, step in steps:
            self.log.check_stop()
            try:
                self.add_many(step())
            except StopRequested:
                raise
            except Exception as exc:  # noqa: BLE001
                self.log.error("check.crashed", step=name, error=f"{type(exc).__name__}: {exc}")
                self.add(
                    Check(
                        f"{name}.crashed",
                        name,
                        f"{name} 检查执行失败",
                        "critical",
                        f"{type(exc).__name__}: {str(exc)[:240]}",
                        {"traceback": traceback.format_exc()[-1200:]},
                        "查看任务日志并修复脚本或环境后重试。",
                    )
                )

        counts = {name: 0 for name in STATUS_LABELS}
        for check in self.checks:
            counts[check.status] = counts.get(check.status, 0) + 1
        if counts.get("critical"):
            overall = "critical"
        elif counts.get("warning") or counts.get("skipped"):
            overall = "warning"
        else:
            overall = "ok"
        payload = {
            "script": "health_check.py",
            "version": SCRIPT_VERSION,
            "run_id": self.log.run_id,
            "generated_at": iso(),
            "overall": overall,
            "overall_label": STATUS_LABELS.get(overall, overall),
            "counts": counts,
            "targets": {
                "api": self.api_base,
                "web": self.web_base if self.args.web.lower() not in {"", "off", "none"} else "off",
                "database": mask_dsn(self.settings.database_url),
                "storage_backend": self.settings.storage_backend,
                "storage_root": str(self.settings.storage_root),
                "app_env": self.settings.app_env,
                "python": sys.version.split()[0],
                "platform": platform.platform(),
            },
            "checks": [asdict(check) for check in self.checks],
            "task_log": str(self.log.path),
            "stop_file": str(self.log.stop_file),
            "read_only": True,
            "notes": [
                "本脚本只读，不自动修复、不修改用户资料、不改变研究问题状态。",
                "可安全自动修复的问题也应由人工确认后执行；高危操作必须审批。",
                "链接仅抽样检查；完整检查请运行 check_links.py。",
            ],
        }
        return payload

    def close(self) -> None:
        self.client.close()


def render_markdown(payload: dict[str, Any]) -> str:
    checks = payload.get("checks") or []
    counts = payload.get("counts") or {}
    lines = [
        "# 健康巡检报告",
        "",
        f"- 运行编号：`{payload.get('run_id')}`",
        f"- 生成时间：{payload.get('generated_at')}",
        f"- 总体状态：**{payload.get('overall_label')}**",
        f"- 统计：严重 {counts.get('critical', 0)} / 警告 {counts.get('warning', 0)} / "
        f"通过 {counts.get('ok', 0)} / 跳过 {counts.get('skipped', 0)}",
        f"- API：`{(payload.get('targets') or {}).get('api')}`",
        f"- 网站：`{(payload.get('targets') or {}).get('web')}`",
        f"- 数据库：`{(payload.get('targets') or {}).get('database')}`",
        "",
        "> 本报告只读生成：脚本未执行任何修复，也未改变研究问题状态。高危操作需人工审批。",
        "",
    ]
    groups = [
        ("critical", "严重错误", "需要立即处理"),
        ("warning", "普通警告", "建议处理或确认影响"),
        ("skipped", "跳过项", "未执行或未配置"),
    ]
    for status, title, hint in groups:
        items = [check for check in checks if check.get("status") == status]
        lines.extend([f"## {title}（{len(items)}）", "", f"{hint}。", ""])
        if not items:
            lines.extend(["无。", ""])
            continue
        for check in items:
            lines.append(f"- **{check.get('title')}**：{check.get('summary')}")
            if check.get("remediation"):
                lines.append(f"  - 处理建议：{check.get('remediation')}")
            details = check.get("details") or {}
            if details:
                snippet = json.dumps(details, ensure_ascii=False, default=str)
                if len(snippet) > 800:
                    snippet = snippet[:800] + "..."
                lines.append(f"  - 详情：`{snippet}`")
        lines.append("")

    passed = [check for check in checks if check.get("status") == "ok"]
    lines.extend([f"## 通过项（{len(passed)}）", "", "| 类别 | 检查项 | 结论 |", "| --- | --- | --- |"])
    for check in passed:
        lines.append(f"| {check.get('category')} | {check.get('title')} | {check.get('summary')} |")
    lines.extend(
        [
            "",
            "## 运行信息",
            "",
            f"- 任务日志：`{payload.get('task_log')}`",
            f"- 停止文件：`{payload.get('stop_file')}`",
            f"- 脚本版本：{payload.get('version')}",
            "",
            "## 说明",
            "",
        ]
    )
    for note in payload.get("notes") or []:
        lines.append(f"- {note}")
    lines.append("")
    return "\n".join(lines)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="知识平台只读健康巡检（网站、API、数据库、存储、登录、AI、解析、仿真、定时任务、链接、资源）。",
        epilog=(
            "停止：在另一个终端执行 New-Item var\\run\\health_check.stop -Force。\n"
            "退出码：0 通过；1 警告；2 严重；3 脚本错误；130 人工停止。\n"
            "巡检账号可通过 --login-email/--login-password 或 "
            "HEALTHCHECK_EMAIL/HEALTHCHECK_PASSWORD 提供。"
        ),
    )
    parser.add_argument(
        "--api",
        default=os.environ.get("HEALTHCHECK_API_URL", "http://127.0.0.1:8010"),
        help="后端 API 根地址（默认读取 HEALTHCHECK_API_URL）",
    )
    parser.add_argument(
        "--web",
        default=os.environ.get("HEALTHCHECK_WEB_URL", "http://localhost:3000"),
        help="网站根地址；off 表示跳过（默认读取 HEALTHCHECK_WEB_URL）",
    )
    parser.add_argument(
        "--web-pages",
        default="/,/login,/datasets",
        help="逗号分隔的页面路径",
    )
    parser.add_argument("--login-email", default="", help="巡检账号邮箱")
    parser.add_argument("--login-password", default="", help="巡检账号密码（不会写入日志）")
    parser.add_argument("--link-sample", type=int, default=10, help="链接抽样数量；0 表示跳过")
    parser.add_argument("--timeout", type=float, default=8.0, help="单次网络超时（秒）")
    parser.add_argument("--attempts", type=int, default=2, help="网络探测重试次数")
    parser.add_argument("--stop-file", default="", help="停止文件路径；默认 var/run/health_check.stop")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    log = TaskLog("health_check", stop_file=args.stop_file or None)
    runner: HealthRunner | None = None
    try:
        runner = HealthRunner(args, log)
        payload = runner.run()
        markdown = render_markdown(payload)
        paths = write_report("health", payload, markdown, run_id=log.run_id)
        log.finish("completed", overall=payload["overall"], report=paths["json"])
        counts = payload["counts"]
        print(f"巡检总体状态：{payload['overall_label']}")
        print(
            f"严重 {counts.get('critical', 0)} / 警告 {counts.get('warning', 0)} / "
            f"通过 {counts.get('ok', 0)} / 跳过 {counts.get('skipped', 0)}"
        )
        print(f"JSON 报告: {paths['json']}")
        print(f"Markdown 报告: {paths['markdown']}")
        print(f"任务日志: {log.path}")
        if payload["overall"] == "critical":
            return 2
        if payload["overall"] == "warning":
            return 1
        return 0
    except StopRequested as exc:
        log.finish("stopped", reason=str(exc))
        print(f"已停止：{exc}")
        return 130
    except KeyboardInterrupt:
        log.finish("stopped", reason="keyboard interrupt")
        print("已停止：收到 Ctrl+C")
        return 130
    except Exception as exc:  # noqa: BLE001
        log.error("task.crashed", error=f"{type(exc).__name__}: {exc}", traceback=traceback.format_exc())
        print(f"巡检脚本失败：{type(exc).__name__}: {exc}")
        print(f"任务日志: {log.path}")
        return 3
    finally:
        if runner is not None:
            runner.close()


if __name__ == "__main__":
    sys.exit(main())
