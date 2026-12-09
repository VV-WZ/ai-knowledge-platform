"""Check resource/dataset links and produce human-review repair suggestions.

This script is read-only: it never edits URLs or application data. Every
suggested replacement is a proposal that must be reviewed by a person.

Run:

    .\\.venv\\Scripts\\python.exe scripts\\maintenance\\check_links.py --limit 100

Only list links without network probes:

    .\\.venv\\Scripts\\python.exe scripts\\maintenance\\check_links.py --no-network

Stop from another terminal:

    New-Item var\\run\\check_links.stop -Force

Exit codes: 0 no broken links, 1 broken/blocked links found, 2 fatal, 130 stopped.
"""

from __future__ import annotations

import argparse
import sys
import traceback
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any

from _common import (
    SCRIPT_VERSION,
    StopRequested,
    TaskLog,
    connect_db,
    iso,
    mask_dsn,
    new_http_client,
    probe_url,
    sync_dsn,
    write_report,
)

KINDS = ("source", "evidence", "dataset_home", "dataset_download")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="检查资料、研究证据与数据集链接，输出失效清单与人工修复建议。只读，不自动改链接。",
        epilog=(
            "停止：New-Item var\\run\\check_links.stop -Force\n"
            "退出码：0 无失效；1 有失效/受限；2 致命错误；130 人工停止。"
        ),
    )
    parser.add_argument("--limit", type=int, default=200, help="最多检查多少条；0 表示全部")
    parser.add_argument(
        "--only",
        default=",".join(KINDS),
        help="逗号分隔：source,evidence,dataset_home,dataset_download",
    )
    parser.add_argument("--concurrency", type=int, default=8, help="并发探测数")
    parser.add_argument("--timeout", type=float, default=8.0, help="单次网络超时（秒）")
    parser.add_argument("--max-retries", type=int, default=2, help="传输错误重试次数")
    parser.add_argument("--no-network", action="store_true", help="只统计，不发网络请求")
    parser.add_argument("--stop-file", default="", help="停止文件路径；默认 var/run/check_links.stop")
    return parser.parse_args(argv)


def _load_links(only: set[str]) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    conn = connect_db(connect_timeout=4)
    try:
        with conn:
            with conn.cursor() as cur:
                if "source" in only:
                    for source_id, title, url in cur.execute(
                        "SELECT id, title, origin_url FROM sources "
                        "WHERE deleted_at IS NULL AND origin_url IS NOT NULL "
                        "AND origin_url <> '' ORDER BY updated_at DESC"
                    ).fetchall():
                        records.append(
                            {
                                "kind": "source",
                                "id": str(source_id),
                                "title": title,
                                "url": url,
                                "doi": None,
                                "homepage_url": None,
                            }
                        )
                if "evidence" in only:
                    for evidence_id, title, url, doi in cur.execute(
                        "SELECT id, title, url, doi FROM research_evidence "
                        "WHERE (url IS NOT NULL AND url <> '') "
                        "OR (doi IS NOT NULL AND doi <> '') "
                        "ORDER BY created_at DESC"
                    ).fetchall():
                        records.append(
                            {
                                "kind": "evidence",
                                "id": str(evidence_id),
                                "title": title,
                                "url": url or (f"https://doi.org/{doi}" if doi else None),
                                "doi": doi,
                                "homepage_url": None,
                            }
                        )
                if "dataset_home" in only:
                    for dataset_id, name, url, download in cur.execute(
                        "SELECT id, name, homepage_url, download_url FROM datasets "
                        "WHERE homepage_url IS NOT NULL AND homepage_url <> ''"
                    ).fetchall():
                        records.append(
                            {
                                "kind": "dataset_home",
                                "id": str(dataset_id),
                                "title": name,
                                "url": url,
                                "doi": None,
                                "homepage_url": url,
                                "download_url": download,
                            }
                        )
                if "dataset_download" in only:
                    for dataset_id, name, url, homepage in cur.execute(
                        "SELECT id, name, download_url, homepage_url FROM datasets "
                        "WHERE download_url IS NOT NULL AND download_url <> ''"
                    ).fetchall():
                        records.append(
                            {
                                "kind": "dataset_download",
                                "id": str(dataset_id),
                                "title": name,
                                "url": url,
                                "doi": None,
                                "homepage_url": homepage,
                            }
                        )
    finally:
        conn.close()

    # One URL may appear in several tables; keep the first context.
    seen: set[str] = set()
    unique: list[dict[str, Any]] = []
    for record in records:
        url = record.get("url")
        if not url or url in seen:
            continue
        seen.add(url)
        unique.append(record)
    return unique


def _suggestion(item: dict[str, Any]) -> str:
    kind = item["kind"]
    status = item.get("status")
    blocked = item.get("blocked")
    url = item.get("url") or ""
    archive = f"https://web.archive.org/web/2024/{url}" if url else ""
    if blocked:
        return (
            "对方返回 401/403/429，可能是登录或反爬限制，不能据此判定失效；"
            "请人工在浏览器确认，必要时改用公开镜像或带授权的访问方式。"
        )
    if status is None:
        https_url = "https://" + url[len("http://") :] if url.startswith("http://") else ""
        https_hint = f"先尝试 HTTPS 版本：{https_url}；" if https_url else ""
        return (
            f"{https_hint}连接失败（DNS/超时/证书）：先确认本机网络，再用浏览器打开；"
            f"若确认失效，人工核对 Wayback 快照：{archive}"
        )
    if status in {404, 410}:
        if kind == "dataset_download" and item.get("homepage_url"):
            return f"下载地址失效，建议人工核对数据集主页：{item['homepage_url']}"
        if item.get("doi"):
            return (
                "DOI 解析失败：用 Crossref 按标题重新核对 DOI，"
                "或改用论文主页/机构库链接；不要直接删除证据记录。"
            )
        if kind == "source":
            return (
                "资料原文链接失效：检查站点域名迁移/镜像，"
                f"人工确认后再更新 origin_url；可参考快照：{archive}"
            )
        return "链接失效：人工确认替代页面（官方主页、镜像或存档）后再更新。"
    if status and status >= 500:
        return "对方服务暂时异常（5xx），稍后重试；连续多日失败再考虑替换链接。"
    if status and status >= 400:
        return "对方返回错误状态；人工打开确认是否改版或需要登录。"
    return ""


def _probe_all(
    records: list[dict[str, Any]],
    args: argparse.Namespace,
    log: TaskLog,
) -> list[dict[str, Any]]:
    if args.no_network:
        for record in records:
            record.update(
                {
                    "probe_status": "skipped",
                    "status": None,
                    "ok": None,
                    "blocked": False,
                    "error": "no-network",
                    "final_url": record.get("url"),
                    "suggestion": "",
                }
            )
        return records

    client = new_http_client(timeout=args.timeout)
    results: list[dict[str, Any]] = []
    try:
        batch_size = max(1, args.concurrency)
        for start in range(0, len(records), batch_size):
            log.check_stop()
            batch = records[start : start + batch_size]
            with ThreadPoolExecutor(max_workers=batch_size) as executor:
                futures = {
                    executor.submit(
                        probe_url,
                        client,
                        item["url"],
                        timeout=args.timeout,
                        attempts=args.max_retries,
                        log=log,
                        label=item["url"],
                    ): item
                    for item in batch
                }
                for future in as_completed(futures):
                    item = futures[future]
                    try:
                        probe = future.result()
                    except Exception as exc:  # noqa: BLE001
                        probe = {
                            "url": item["url"],
                            "final_url": item["url"],
                            "status": None,
                            "ok": False,
                            "blocked": False,
                            "error": f"{type(exc).__name__}: {str(exc)[:200]}",
                            "method": "GET",
                            "elapsed_ms": 0,
                        }
                    if probe.get("ok"):
                        status = "ok"
                    elif probe.get("blocked"):
                        status = "blocked"
                    else:
                        status = "broken"
                    merged = {**item, **probe, "probe_status": status}
                    merged["suggestion"] = _suggestion(merged)
                    results.append(merged)
                    log.info(
                        "link.probed",
                        url=item["url"],
                        status=status,
                        http=probe.get("status"),
                    )
    finally:
        client.close()
    return results


def render_markdown(payload: dict[str, Any]) -> str:
    summary = payload.get("summary") or {}
    items = payload.get("items") or []
    broken = [item for item in items if item.get("probe_status") == "broken"]
    blocked = [item for item in items if item.get("probe_status") == "blocked"]
    ok = [item for item in items if item.get("probe_status") == "ok"]
    skipped = [item for item in items if item.get("probe_status") == "skipped"]
    lines = [
        "# 链接失效检查与修复建议",
        "",
        f"- 运行编号：`{payload.get('run_id')}`",
        f"- 生成时间：{payload.get('generated_at')}",
        f"- 检查链接：{summary.get('total', 0)} 条；正常 {summary.get('ok', 0)}、"
        f"失效 {summary.get('broken', 0)}、受限 {summary.get('blocked', 0)}、"
        f"未探测 {summary.get('skipped', 0)}",
        "- **只生成建议，不自动修改任何链接。**",
        "",
    ]
    sections = [
        ("失效链接", broken),
        ("访问受限", blocked),
        ("未探测", skipped),
    ]
    for title, section in sections:
        lines.extend([f"## {title}（{len(section)}）", ""])
        if not section:
            lines.extend(["无。", ""])
            continue
        lines.extend(
            [
                "| 类型 | 标题 | 链接 | HTTP | 建议 |",
                "| --- | --- | --- | --- | --- |",
            ]
        )
        for item in section:
            title_text = (item.get("title") or "").replace("|", "/")[:80]
            suggestion = (item.get("suggestion") or "").replace("|", "/")
            lines.append(
                f"| {item.get('kind')} | {title_text} | {item.get('url')} | "
                f"{item.get('status') or '-'} | {suggestion} |"
            )
        lines.append("")
    lines.extend(
        [
            "## 正常链接",
            "",
            f"正常 {len(ok)} 条，未逐条列出；完整清单见 JSON 报告。",
            "",
            "## 人工审批要求",
            "",
            "- 修改 `sources.origin_url`、数据集下载地址或研究证据链接属于内容变更，必须人工确认。",
            "- 批量替换前先备份数据库；不要删除原始证据记录，保留旧链接与替换理由。",
            "",
            "## 运行信息",
            "",
            f"- 数据库：`{payload.get('database')}`",
            f"- 任务日志：`{payload.get('task_log')}`",
            f"- 停止文件：`{payload.get('stop_file')}`",
            "",
        ]
    )
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    log = TaskLog("check_links", stop_file=args.stop_file or None)
    try:
        only = {item.strip() for item in args.only.split(",") if item.strip()}
        unknown = only - set(KINDS)
        if unknown:
            print(f"未知类型：{', '.join(sorted(unknown))}")
            return 2
        records = _load_links(only)
        if args.limit and args.limit > 0:
            records = records[: args.limit]
        log.info("links.loaded", count=len(records), only=sorted(only))
        results = _probe_all(records, args, log)
        summary = {
            "total": len(results),
            "ok": sum(1 for item in results if item.get("probe_status") == "ok"),
            "broken": sum(1 for item in results if item.get("probe_status") == "broken"),
            "blocked": sum(1 for item in results if item.get("probe_status") == "blocked"),
            "skipped": sum(1 for item in results if item.get("probe_status") == "skipped"),
        }
        payload = {
            "script": "check_links.py",
            "version": SCRIPT_VERSION,
            "run_id": log.run_id,
            "generated_at": iso(),
            "database": mask_dsn(sync_dsn()),
            "options": {
                "limit": args.limit,
                "only": sorted(only),
                "concurrency": args.concurrency,
                "timeout": args.timeout,
                "max_retries": args.max_retries,
                "no_network": args.no_network,
            },
            "summary": summary,
            "items": results,
            "task_log": str(log.path),
            "stop_file": str(log.stop_file),
            "auto_apply": False,
            "notes": [
                "本脚本只读；所有修复建议均需人工审批。",
                "401/403/429 只表示访问受限，不等于链接失效。",
            ],
        }
        paths = write_report("links", payload, render_markdown(payload), run_id=log.run_id)
        log.finish("completed", summary=summary, report=paths["json"])
        print(
            f"检查 {summary['total']} 条：正常 {summary['ok']}、失效 {summary['broken']}、"
            f"受限 {summary['blocked']}、未探测 {summary['skipped']}"
        )
        print("未自动修改任何链接；修复建议见报告。")
        print(f"JSON 报告: {paths['json']}")
        print(f"Markdown 报告: {paths['markdown']}")
        print(f"任务日志: {log.path}")
        return 1 if summary["broken"] or summary["blocked"] else 0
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
        print(f"链接检查脚本失败：{type(exc).__name__}: {exc}")
        print(f"任务日志: {log.path}")
        return 2


if __name__ == "__main__":
    sys.exit(main())
