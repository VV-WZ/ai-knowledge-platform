"""Check runtime, Python/Node dependency and local skill versions.

Read-only: the script reports installed/latest versions and available updates.
It never installs, upgrades or modifies lockfiles. Upgrades require human
approval and a backup.

Run:

    .\\.venv\\Scripts\\python.exe scripts\\maintenance\\check_versions.py

Offline (local versions only):

    .\\.venv\\Scripts\\python.exe scripts\\maintenance\\check_versions.py --offline

Stop from another terminal:

    New-Item var\\run\\check_versions.stop -Force

Exit codes: 0 no updates, 1 updates/attention needed, 2 fatal, 130 stopped.
"""

from __future__ import annotations

import argparse
import json
import platform
import re
import subprocess
import sys
import tomllib
import traceback
from concurrent.futures import ThreadPoolExecutor, as_completed
from importlib import metadata
from typing import Any

from _common import (
    REPO_ROOT,
    SCRIPT_VERSION,
    StopRequested,
    TaskLog,
    connect_db,
    get_settings,
    iso,
    mask_dsn,
    new_http_client,
    redis_client,
    retry_call,
    sync_dsn,
    write_report,
)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="检查 Python/Node 依赖与本地技能版本；只报告，不升级。",
        epilog=(
            "停止：New-Item var\\run\\check_versions.stop -Force\n"
            "退出码：0 无更新；1 有可用更新/需关注；2 致命错误；130 人工停止。"
        ),
    )
    parser.add_argument("--offline", action="store_true", help="不访问 PyPI/npm，只报告本地版本")
    parser.add_argument("--timeout", type=float, default=8.0, help="单次网络超时（秒）")
    parser.add_argument("--concurrency", type=int, default=6, help="并发查询数")
    parser.add_argument("--include-dev", action="store_true", help="同时检查 dev 依赖")
    parser.add_argument("--stop-file", default="", help="停止文件路径；默认 var/run/check_versions.stop")
    return parser.parse_args(argv)


def _run(command: list[str], timeout: float = 5.0) -> str | None:
    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        text = (result.stdout or result.stderr or "").strip()
        return text.splitlines()[0] if text else None
    except Exception:
        return None


def _command_version(name: str) -> str | None:
    import shutil

    executable = shutil.which(name) or shutil.which(f"{name}.cmd")
    if not executable:
        return None
    if executable.lower().endswith((".cmd", ".bat")):
        return _run(["cmd", "/c", executable, "--version"])
    return _run([executable, "--version"])


def _runtime() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = [
        {"name": "python", "version": platform.python_version(), "source": sys.executable},
        {"name": "node", "version": _command_version("node"), "source": "PATH"},
        {"name": "pnpm", "version": _command_version("pnpm"), "source": "PATH"},
        {"name": "docker", "version": _command_version("docker"), "source": "PATH"},
    ]
    try:
        conn = connect_db(connect_timeout=3)
        with conn:
            with conn.cursor() as cur:
                version = cur.execute("SELECT version()").fetchone()[0]
        conn.close()
        version_text = version.split(" ")[1].rstrip(",") if " " in version else version
        items.append(
            {
                "name": "postgresql",
                "version": version_text,
                "source": mask_dsn(sync_dsn()),
            }
        )
    except Exception as exc:  # noqa: BLE001
        items.append({"name": "postgresql", "version": None, "source": f"不可用: {type(exc).__name__}"})
    try:
        client = redis_client()
        info = client.info("server")
        version = info.get("redis_version") or info.get(b"redis_version") or "unknown"
        if isinstance(version, bytes):
            version = version.decode("utf-8", errors="ignore")
        items.append(
            {
                "name": "redis",
                "version": version,
                "source": get_settings().redis_url,
            }
        )
    except Exception as exc:  # noqa: BLE001
        items.append({"name": "redis", "version": None, "source": f"不可用: {type(exc).__name__}"})
    return items


def _python_requirements(include_dev: bool) -> list[dict[str, str]]:
    from packaging.requirements import Requirement

    path = REPO_ROOT / "services" / "backend" / "pyproject.toml"
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    project = data.get("project") or {}
    raw = list(project.get("dependencies") or [])
    if include_dev:
        raw.extend((project.get("optional-dependencies") or {}).get("dev") or [])
    requirements: list[dict[str, str]] = []
    for item in raw:
        try:
            requirement = Requirement(item)
        except Exception:
            continue
        requirements.append(
            {
                "name": requirement.name,
                "specifier": str(requirement.specifier),
                "raw": item,
            }
        )
    return requirements


def _pypi_latest(client, name: str, timeout: float) -> str | None:
    response = client.get(f"https://pypi.org/pypi/{name}/json", timeout=timeout)
    if response.status_code != 200:
        return None
    payload = response.json()
    return (payload.get("info") or {}).get("version")


def _version_status(installed: str | None, latest: str | None) -> str:
    if not installed:
        return "missing"
    if not latest:
        return "unknown"
    try:
        from packaging.version import Version

        current = Version(installed)
        newest = Version(latest)
        if newest > current:
            return "update_available"
        if newest == current:
            return "current"
        return "ahead"
    except Exception:
        return "unknown"


def _check_python(
    args: argparse.Namespace, log: TaskLog, client
) -> list[dict[str, Any]]:
    requirements = _python_requirements(args.include_dev)
    records: list[dict[str, Any]] = []

    def inspect(requirement: dict[str, str]) -> dict[str, Any]:
        name = requirement["name"]
        try:
            installed = metadata.version(name)
        except metadata.PackageNotFoundError:
            installed = None
        satisfied = None
        if installed and requirement["specifier"]:
            try:
                from packaging.requirements import Requirement

                satisfied = Requirement(requirement["raw"]).specifier.contains(
                    installed, prereleases=True
                )
            except Exception:
                satisfied = None
        latest = None
        error = None
        if not args.offline:
            try:
                latest = retry_call(
                    lambda: _pypi_latest(client, name, args.timeout),
                    attempts=2,
                    log=log,
                    label=f"pypi:{name}",
                )
            except Exception as exc:  # noqa: BLE001
                error = f"{type(exc).__name__}: {str(exc)[:160]}"
        status = _version_status(installed, latest)
        if installed and satisfied is False:
            status = "constraint_mismatch"
        elif latest and requirement["specifier"]:
            try:
                from packaging.requirements import Requirement

                if not Requirement(requirement["raw"]).specifier.contains(
                    latest, prereleases=True
                ):
                    status = "latest_outside_declared"
            except Exception:
                pass
        if args.offline and status not in {"constraint_mismatch"}:
            status = "local_only"
        return {
            "ecosystem": "python",
            "name": name,
            "declared": requirement["raw"],
            "installed": installed,
            "latest": latest,
            "status": status,
            "satisfies_declared": satisfied,
            "error": error,
        }

    if args.offline:
        for requirement in requirements:
            log.check_stop()
            records.append(inspect(requirement))
        return records

    with ThreadPoolExecutor(max_workers=max(1, args.concurrency)) as executor:
        futures = {executor.submit(inspect, requirement): requirement for requirement in requirements}
        for future in as_completed(futures):
            log.check_stop()
            records.append(future.result())
    order = {requirement["name"]: index for index, requirement in enumerate(requirements)}
    records.sort(key=lambda item: order.get(item["name"], 999))
    return records


def _node_manifests() -> list[tuple[str, dict[str, str]]]:
    manifests: list[tuple[str, dict[str, str]]] = []
    for relative in ("package.json", "apps/web/package.json"):
        path = REPO_ROOT / relative
        if not path.exists():
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        dependencies = dict(data.get("dependencies") or {})
        dependencies.update(data.get("devDependencies") or {})
        for name, declared in dependencies.items():
            manifests.append((name, {"declared": declared, "manifest": relative}))
    # De-duplicate the same package declared in multiple workspaces.
    merged: dict[str, dict[str, str]] = {}
    for name, item in manifests:
        merged.setdefault(name, item)
    return list(merged.items())


def _installed_node_version(name: str) -> str | None:
    candidates = [
        REPO_ROOT / "apps" / "web" / "node_modules" / name / "package.json",
        REPO_ROOT / "node_modules" / name / "package.json",
    ]
    for path in candidates:
        if path.exists():
            try:
                return json.loads(path.read_text(encoding="utf-8")).get("version")
            except Exception:
                continue
    return None


def _npm_latest(client, name: str, timeout: float) -> str | None:
    response = client.get(f"https://registry.npmjs.org/{name}/latest", timeout=timeout)
    if response.status_code != 200:
        return None
    return (response.json() or {}).get("version")


def _check_node(args: argparse.Namespace, log: TaskLog, client) -> list[dict[str, Any]]:
    manifests = _node_manifests()
    records: list[dict[str, Any]] = []

    def inspect(name: str, item: dict[str, str]) -> dict[str, Any]:
        installed = _installed_node_version(name)
        latest = None
        error = None
        if not args.offline:
            try:
                latest = retry_call(
                    lambda: _npm_latest(client, name, args.timeout),
                    attempts=2,
                    log=log,
                    label=f"npm:{name}",
                )
            except Exception as exc:  # noqa: BLE001
                error = f"{type(exc).__name__}: {str(exc)[:160]}"
        status = _version_status(installed, latest)
        if installed is None and latest is not None:
            status = "unknown_installed"
        if args.offline:
            status = "local_only"
        if status == "update_available":
            try:
                from packaging.version import Version

                if Version(latest).major > Version(installed).major:  # type: ignore[arg-type]
                    status = "major_update_available"
            except Exception:
                pass
        return {
            "ecosystem": "node",
            "name": name,
            "declared": item["declared"],
            "installed": installed,
            "latest": latest,
            "status": status,
            "manifest": item["manifest"],
            "error": error,
        }

    if args.offline:
        for name, item in manifests:
            log.check_stop()
            records.append(inspect(name, item))
        return records

    with ThreadPoolExecutor(max_workers=max(1, args.concurrency)) as executor:
        futures = {executor.submit(inspect, name, item): name for name, item in manifests}
        for future in as_completed(futures):
            log.check_stop()
            records.append(future.result())
    order = {name: index for index, (name, _item) in enumerate(manifests)}
    records.sort(key=lambda item: order.get(item["name"], 999))
    return records


def _skill_metadata(text: str) -> dict[str, str]:
    match = re.search(r"^metadata:\s*\n((?:[ \t]+.*(?:\n|$))+)", text, re.M)
    if not match:
        return {}
    result: dict[str, str] = {}
    for line in match.group(1).splitlines():
        item = re.match(r"\s+([A-Za-z0-9_]+):\s*[\"']?([^\"'\n]+)", line)
        if item:
            result[item.group(1)] = item.group(2).strip()
    return result


def _check_skills() -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    skills_dir = REPO_ROOT / "skills"
    if not skills_dir.exists():
        return records
    for directory in sorted(path for path in skills_dir.iterdir() if path.is_dir()):
        skill_file = directory / "SKILL.md"
        if not skill_file.exists():
            continue
        text = skill_file.read_text(encoding="utf-8", errors="ignore")
        meta = _skill_metadata(text)
        installed = meta.get("upstream_installed")
        checked = meta.get("upstream_checked")
        status = "current"
        note = ""
        if installed and checked and installed != checked:
            status = "upstream_update_available"
            note = f"上游已核对版本 {checked}，当前安装 {installed}；升级需人工审批。"
        elif not installed and meta.get("upstream"):
            status = "unknown"
            note = "未记录上游安装版本，无法自动比较。"
        records.append(
            {
                "ecosystem": "skill",
                "name": directory.name,
                "overlay_version": meta.get("version"),
                "upstream": meta.get("upstream"),
                "upstream_installed": installed,
                "upstream_checked": checked,
                "status": status,
                "note": note,
                "path": str(skill_file),
            }
        )
    return records


def _attention(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    attention_status = {
        "update_available",
        "major_update_available",
        "latest_outside_declared",
        "constraint_mismatch",
        "missing",
        "unknown_installed",
        "upstream_update_available",
    }
    return [item for item in records if item.get("status") in attention_status]


def render_markdown(payload: dict[str, Any]) -> str:
    summary = payload.get("summary") or {}
    python = payload.get("python") or []
    node = payload.get("node") or []
    skills = payload.get("skills") or []
    attention = payload.get("attention") or []
    lines = [
        "# 依赖与技能版本检查",
        "",
        f"- 运行编号：`{payload.get('run_id')}`",
        f"- 生成时间：{payload.get('generated_at')}",
        f"- 模式：{'离线' if (payload.get('options') or {}).get('offline') else '在线（PyPI/npm）'}",
        f"- Python 依赖 {summary.get('python', 0)} 项、Node 依赖 {summary.get('node', 0)} 项、"
        f"技能 {summary.get('skills', 0)} 个；需关注 {summary.get('attention', 0)} 项",
        "- **只报告，不自动升级；升级前备份并人工审批。**",
        "",
        "## 运行时",
        "",
        "| 组件 | 版本 | 来源 |",
        "| --- | --- | --- |",
    ]
    for item in payload.get("runtime") or []:
        lines.append(f"| {item.get('name')} | {item.get('version') or '未检测到'} | {item.get('source')} |")
    lines.extend(["", "## 需关注项", ""])
    if not attention:
        lines.extend(["无。", ""])
    else:
        lines.extend(
            [
                "| 生态 | 名称 | 声明 | 已安装 | 最新 | 状态 |",
                "| --- | --- | --- | --- | --- | --- |",
            ]
        )
        for item in attention:
            lines.append(
                f"| {item.get('ecosystem')} | {item.get('name')} | {item.get('declared') or '-'} | "
                f"{item.get('installed') or '-'} | {item.get('latest') or '-'} | {item.get('status')} |"
            )
        lines.append("")
    lines.extend(["## Python 依赖", "", "| 名称 | 声明 | 已安装 | 最新 | 状态 |", "| --- | --- | --- | --- | --- |"])
    for item in python:
        lines.append(
            f"| {item.get('name')} | {item.get('declared') or '-'} | {item.get('installed') or '-'} | "
            f"{item.get('latest') or '-'} | {item.get('status')} |"
        )
    lines.extend(["", "## Node 依赖", "", "| 名称 | 声明 | 已安装 | 最新 | 状态 |", "| --- | --- | --- | --- | --- |"])
    for item in node:
        lines.append(
            f"| {item.get('name')} | {item.get('declared') or '-'} | {item.get('installed') or '-'} | "
            f"{item.get('latest') or '-'} | {item.get('status')} |"
        )
    lines.extend(["", "## 技能", "", "| 技能 | 覆盖层版本 | 上游 | 已安装 | 已核对 | 状态 |", "| --- | --- | --- | --- | --- | --- |"])
    for item in skills:
        lines.append(
            f"| {item.get('name')} | {item.get('overlay_version') or '-'} | {item.get('upstream') or '-'} | "
            f"{item.get('upstream_installed') or '-'} | {item.get('upstream_checked') or '-'} | {item.get('status')} |"
        )
    for item in skills:
        if item.get("note"):
            lines.append(f"- {item.get('name')}：{item.get('note')}")
    lines.extend(
        [
            "",
            "## 人工审批要求",
            "",
            "- 依赖升级、锁文件更新与技能覆盖安装均需人工确认并备份。",
            "- 不修改 `skills/ppt-master` 等已有技能目录；上游更新另行评审。",
            "",
            "## 运行信息",
            "",
            f"- 任务日志：`{payload.get('task_log')}`",
            f"- 停止文件：`{payload.get('stop_file')}`",
            "",
        ]
    )
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    log = TaskLog("check_versions", stop_file=args.stop_file or None)
    client = new_http_client(timeout=args.timeout)
    try:
        runtime = _runtime()
        python = _check_python(args, log, client)
        node = _check_node(args, log, client)
        skills = _check_skills()
        attention = _attention(python) + _attention(node) + _attention(skills)
        payload = {
            "script": "check_versions.py",
            "version": SCRIPT_VERSION,
            "run_id": log.run_id,
            "generated_at": iso(),
            "options": {
                "offline": args.offline,
                "include_dev": args.include_dev,
                "timeout": args.timeout,
                "concurrency": args.concurrency,
            },
            "summary": {
                "python": len(python),
                "node": len(node),
                "skills": len(skills),
                "attention": len(attention),
            },
            "runtime": runtime,
            "python": python,
            "node": node,
            "skills": skills,
            "attention": attention,
            "task_log": str(log.path),
            "stop_file": str(log.stop_file),
            "auto_apply": False,
            "notes": [
                "只报告版本；脚本不会安装、升级或修改依赖/技能。",
                "latest 来自 PyPI/npm 公共 registry；私有包或无网络时状态为 unknown。",
            ],
        }
        paths = write_report("versions", payload, render_markdown(payload), run_id=log.run_id)
        log.finish("completed", summary=payload["summary"], report=paths["json"])
        print(
            f"Python 依赖 {len(python)} 项，Node 依赖 {len(node)} 项，技能 {len(skills)} 个；"
            f"需关注 {len(attention)} 项"
        )
        print("未自动升级；请人工审批。")
        print(f"JSON 报告: {paths['json']}")
        print(f"Markdown 报告: {paths['markdown']}")
        print(f"任务日志: {log.path}")
        return 1 if attention else 0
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
        print(f"版本检查脚本失败：{type(exc).__name__}: {exc}")
        print(f"任务日志: {log.path}")
        return 2
    finally:
        client.close()


if __name__ == "__main__":
    sys.exit(main())
