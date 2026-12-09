"""Shared helpers for the maintenance scripts.

Every script in this directory is independent and can be run manually:

    .\\.venv\\Scripts\\python.exe scripts\\maintenance\\health_check.py

The helpers here only provide cross-cutting plumbing: task logs, stop files,
retry wrappers, report writing and small HTTP/DB/Redis probes. No maintenance
action is applied automatically.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import sys
import time
import uuid
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "services" / "backend"
VAR_DIR = REPO_ROOT / "var"
REPORTS_DIR = VAR_DIR / "reports"
LOGS_DIR = VAR_DIR / "logs" / "maintenance"
RUN_DIR = VAR_DIR / "run"

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

SCRIPT_VERSION = "1.0.0"
DEFAULT_UA = "KnowledgePlatformMaintenance/1.0 (+local operator script)"


class StopRequested(RuntimeError):
    """Raised when the operator touches the stop file or presses Ctrl+C."""


def report_output() -> str:
    """``file`` keeps the local report layout; ``stdout`` is for Render Cron."""
    return os.environ.get("REPORT_OUTPUT", "file").strip().lower()


def _stdout_mode() -> bool:
    return report_output() == "stdout"


def ensure_dirs() -> None:
    if _stdout_mode():
        return
    for path in (REPORTS_DIR, LOGS_DIR, RUN_DIR):
        path.mkdir(parents=True, exist_ok=True)


def now_local() -> datetime:
    return datetime.now().astimezone()


def iso(value: datetime | None = None) -> str:
    return (value or now_local()).isoformat(timespec="seconds")


def run_stamp() -> str:
    return datetime.now().strftime("%Y%m%d-%H%M%S")


def get_settings():
    from app.core.config import settings

    return settings


def mask_dsn(dsn: str) -> str:
    """Hide passwords in a database URL before writing it to a report/log."""
    return re.sub(r"(://[^:/@]+:)[^@]*@", r"\1***@", dsn)


def sync_dsn() -> str:
    """Return a libpq-compatible DSN for psycopg (strip SQLAlchemy driver)."""
    raw = get_settings().database_url
    return re.sub(r"^postgresql\+[a-z0-9_]+://", "postgresql://", raw)


def async_dsn() -> str:
    """Return an asyncpg DSN derived from the operator DATABASE_URL."""
    raw = get_settings().database_url
    return re.sub(r"^postgresql\+[a-z0-9_]+://", "postgresql+asyncpg://", raw)


def connect_db(connect_timeout: int = 3):
    import psycopg

    return psycopg.connect(sync_dsn(), connect_timeout=connect_timeout)


def redis_client(timeout: float = 2.0):
    from redis import Redis

    return Redis.from_url(
        get_settings().redis_url,
        socket_connect_timeout=timeout,
        socket_timeout=timeout,
    )


class TaskLog:
    """JSONL task log with a stop-file contract.

    Stop the current task from another terminal with:

        New-Item var\\run\\health_check.stop -Force

    The script checks the stop file between steps and exits with code 130.
    """

    def __init__(self, name: str, *, stop_file: str | Path | None = None) -> None:
        ensure_dirs()
        self.name = name
        self.run_id = run_stamp()
        self.path = LOGS_DIR / f"{name}-{self.run_id}-{uuid.uuid4().hex[:6]}.jsonl"
        self.stop_file = Path(stop_file) if stop_file else RUN_DIR / f"{name}.stop"
        self.events: list[dict[str, Any]] = []
        self._write("info", "task.start", script=name, version=SCRIPT_VERSION, stop_file=str(self.stop_file))

    def _write(self, level: str, event: str, **fields: Any) -> None:
        record = {"ts": iso(), "level": level, "event": event, **fields}
        self.events.append(record)
        line = json.dumps(record, ensure_ascii=False, default=str)
        if _stdout_mode():
            print(f"[task] {line}", flush=True)
            return
        with self.path.open("a", encoding="utf-8") as handle:
            handle.write(line + "\n")

    def info(self, event: str, **fields: Any) -> None:
        self._write("info", event, **fields)

    def warning(self, event: str, **fields: Any) -> None:
        self._write("warning", event, **fields)

    def error(self, event: str, **fields: Any) -> None:
        self._write("error", event, **fields)

    def check_stop(self) -> None:
        if self.stop_file.exists():
            raise StopRequested(f"检测到停止文件: {self.stop_file}")

    def finish(self, status: str, **fields: Any) -> None:
        self._write("info", "task.finish", status=status, **fields)


def retry_call(
    func: Callable[[], Any],
    *,
    attempts: int = 2,
    base_delay: float = 0.6,
    log: TaskLog | None = None,
    label: str = "",
) -> Any:
    """Run ``func`` with a small exponential backoff for transient failures."""
    attempts = max(1, attempts)
    last_error: Exception | None = None
    for attempt in range(1, attempts + 1):
        try:
            if attempt > 1:
                time.sleep(base_delay * (2 ** (attempt - 2)))
            return func()
        except Exception as exc:  # noqa: BLE001 - caller decides how to report
            last_error = exc
            if log is not None:
                log.warning(
                    "retry.failed",
                    label=label,
                    attempt=attempt,
                    attempts=attempts,
                    error=f"{type(exc).__name__}: {exc}",
                )
            if attempt >= attempts:
                break
    assert last_error is not None
    raise last_error


def new_http_client(*, timeout: float = 8.0, trust_env: bool = False):
    import httpx

    # Localhost probes must not go through the machine's system proxy. External
    # academic APIs work without the proxy as well, so keep behavior explicit.
    return httpx.Client(
        timeout=httpx.Timeout(timeout, connect=min(timeout, 5.0)),
        headers={"User-Agent": DEFAULT_UA, "Accept": "*/*"},
        follow_redirects=True,
        trust_env=trust_env,
    )


def _probe_with_client(client, url: str, timeout: float) -> dict[str, Any]:
    started = time.perf_counter()
    status: int | None = None
    final_url = url
    error: str | None = None
    method = "HEAD"
    try:
        response = client.head(url, timeout=timeout, follow_redirects=True)
        status = response.status_code
        final_url = str(response.url)
        # Some servers reject HEAD but serve GET; only retry those and 5xx.
        if status in {400, 403, 405, 429, 501} or status >= 500:
            method = "GET"
            with client.stream(
                "GET",
                url,
                timeout=timeout,
                follow_redirects=True,
                headers={"Range": "bytes=0-1024"},
            ) as streamed:
                for _ in streamed.iter_bytes(chunk_size=256):
                    break
                status = streamed.status_code
                final_url = str(streamed.url)
    except Exception as exc:  # noqa: BLE001 - network failures are expected
        error = f"{type(exc).__name__}: {str(exc)[:240]}"
        method = "GET"
        try:
            with client.stream(
                "GET",
                url,
                timeout=timeout,
                follow_redirects=True,
                headers={"Range": "bytes=0-1024"},
            ) as streamed:
                for _ in streamed.iter_bytes(chunk_size=256):
                    break
                status = streamed.status_code
                final_url = str(streamed.url)
                error = None
        except Exception as exc2:  # noqa: BLE001
            error = f"{type(exc2).__name__}: {str(exc2)[:240]}"

    elapsed_ms = int((time.perf_counter() - started) * 1000)
    blocked = status in {401, 403, 429}
    ok = status is not None and 200 <= status < 400
    return {
        "url": url,
        "final_url": final_url,
        "status": status,
        "ok": ok,
        "blocked": blocked,
        "error": error,
        "method": method,
        "elapsed_ms": elapsed_ms,
    }


def probe_url(
    client,
    url: str,
    *,
    timeout: float = 8.0,
    attempts: int = 2,
    log: TaskLog | None = None,
    label: str = "",
) -> dict[str, Any]:
    """Probe a URL with HEAD, falling back to a ranged GET when needed."""

    def _run() -> dict[str, Any]:
        result = _probe_with_client(client, url, timeout)
        # Only transport errors deserve a retry; HTTP 404 is a stable answer.
        if result["status"] is None and result["error"]:
            raise RuntimeError(result["error"])
        return result

    try:
        return retry_call(_run, attempts=attempts, log=log, label=label or url)
    except Exception as exc:  # noqa: BLE001
        return {
            "url": url,
            "final_url": url,
            "status": None,
            "ok": False,
            "blocked": False,
            "error": f"{type(exc).__name__}: {str(exc)[:240]}",
            "method": "GET",
            "elapsed_ms": 0,
        }


async def probe_url_async(
    client,
    url: str,
    *,
    timeout: float = 8.0,
    attempts: int = 2,
) -> dict[str, Any]:
    """Async variant used by the unresolved-issue updater for source checks."""
    import asyncio
    import time as _time

    started = _time.perf_counter()
    last_error: str | None = None
    for attempt in range(1, max(1, attempts) + 1):
        status: int | None = None
        final_url = url
        method = "HEAD"
        try:
            response = await client.head(url, timeout=timeout, follow_redirects=True)
            status = response.status_code
            final_url = str(response.url)
            if status in {400, 403, 405, 429, 501} or status >= 500:
                method = "GET"
                async with client.stream(
                    "GET",
                    url,
                    timeout=timeout,
                    follow_redirects=True,
                    headers={"Range": "bytes=0-1024"},
                ) as streamed:
                    async for _ in streamed.aiter_bytes(chunk_size=256):
                        break
                    status = streamed.status_code
                    final_url = str(streamed.url)
            return {
                "url": url,
                "final_url": final_url,
                "status": status,
                "ok": status is not None and 200 <= status < 400,
                "blocked": status in {401, 403, 429},
                "error": None,
                "method": method,
                "elapsed_ms": int((_time.perf_counter() - started) * 1000),
            }
        except Exception as exc:  # noqa: BLE001
            last_error = f"{type(exc).__name__}: {str(exc)[:240]}"
            try:
                async with client.stream(
                    "GET",
                    url,
                    timeout=timeout,
                    follow_redirects=True,
                    headers={"Range": "bytes=0-1024"},
                ) as streamed:
                    async for _ in streamed.aiter_bytes(chunk_size=256):
                        break
                    status = streamed.status_code
                    return {
                        "url": url,
                        "final_url": str(streamed.url),
                        "status": status,
                        "ok": 200 <= status < 400,
                        "blocked": status in {401, 403, 429},
                        "error": None,
                        "method": "GET",
                        "elapsed_ms": int((_time.perf_counter() - started) * 1000),
                    }
            except Exception as exc2:  # noqa: BLE001
                last_error = f"{type(exc2).__name__}: {str(exc2)[:240]}"
            if attempt < attempts:
                await asyncio.sleep(0.5 * attempt)
    return {
        "url": url,
        "final_url": url,
        "status": None,
        "ok": False,
        "blocked": False,
        "error": last_error,
        "method": "GET",
        "elapsed_ms": int((_time.perf_counter() - started) * 1000),
    }


def write_report(
    kind: str,
    payload: dict[str, Any],
    markdown: str,
    *,
    run_id: str | None = None,
) -> dict[str, str]:
    """Write a timestamped JSON+Markdown report plus ``latest`` copies.

    With ``REPORT_OUTPUT=stdout`` (Render Cron has no persistent disk) the
    report is printed to the service log and no local files are written.
    """
    if _stdout_mode():
        print("=== REPORT JSON ===", flush=True)
        print(json.dumps(payload, ensure_ascii=False, default=str), flush=True)
        print("=== REPORT MARKDOWN ===", flush=True)
        print(markdown, flush=True)
        return {
            "json": "stdout",
            "markdown": "stdout",
            "latest_json": "stdout",
            "latest_markdown": "stdout",
        }

    ensure_dirs()
    out_dir = REPORTS_DIR / kind
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = run_id or run_stamp()
    json_path = out_dir / f"{kind}-{stamp}.json"
    md_path = out_dir / f"{kind}-{stamp}.md"
    json_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2, default=str),
        encoding="utf-8",
    )
    md_path.write_text(markdown, encoding="utf-8")
    latest_json = out_dir / f"{kind}-latest.json"
    latest_md = out_dir / f"{kind}-latest.md"
    shutil.copyfile(json_path, latest_json)
    shutil.copyfile(md_path, latest_md)
    return {
        "json": str(json_path),
        "markdown": str(md_path),
        "latest_json": str(latest_json),
        "latest_markdown": str(latest_md),
    }


def alembic_heads(versions_dir: Path) -> tuple[list[str], list[str]]:
    """Return (revisions, heads) parsed from migration files."""
    revisions: set[str] = set()
    parents: set[str] = set()
    for path in sorted(versions_dir.glob("*.py")):
        text = path.read_text(encoding="utf-8", errors="ignore")
        match = re.search(r"^revision(?::[^=]+)?\s*=\s*[\"']([^\"']+)[\"']", text, re.M)
        if not match:
            continue
        revisions.add(match.group(1))
        down = re.search(r"^down_revision(?::[^=]+)?\s*=\s*(.+)$", text, re.M)
        if down:
            parents.update(re.findall(r"[\"']([^\"']+)[\"']", down.group(1)))
    heads = sorted(revisions - parents)
    return sorted(revisions), heads


def human_bytes(value: float) -> str:
    units = ["B", "KB", "MB", "GB", "TB"]
    size = float(value)
    for unit in units:
        if size < 1024 or unit == units[-1]:
            return f"{size:.1f} {unit}"
        size /= 1024
    return f"{size:.1f} TB"


def json_safe(value: Any) -> Any:
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, dict):
        return {str(key): json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [json_safe(item) for item in value]
    return str(value)


def print_report_paths(paths: dict[str, str]) -> None:
    print(f"JSON 报告: {paths['json']}")
    print(f"Markdown 报告: {paths['markdown']}")
