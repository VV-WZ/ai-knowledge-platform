"""Re-search unresolved research issues and write reviewable proposals only.

The script never changes ``research_issues.status``. It runs the existing
research search service, saves candidate evidence and a revision, then writes a
report containing:

* the old conclusion and the newly suggested conclusion;
* source reachability checks (not a truth judgement);
* the search run id and channel status;
* a comparison that requires human review.

Run:

    .\\.venv\\Scripts\\python.exe scripts\\maintenance\\update_unresolved.py --limit 1

Target one issue:

    .\\.venv\\Scripts\\python.exe scripts\\maintenance\\update_unresolved.py ^
        --issue-id <uuid> --per-channel-limit 3

Stop from another terminal:

    New-Item var\\run\\update_unresolved.stop -Force

Exit codes: 0 completed, 1 partial failures, 2 fatal, 130 stopped.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import traceback
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from _common import (
    REPORTS_DIR,
    SCRIPT_VERSION,
    StopRequested,
    TaskLog,
    async_dsn,
    iso,
    mask_dsn,
    probe_url_async,
    write_report,
)

UNRESOLVED = ("none", "partial", "insufficient", "outdated")
STANCE_LABELS = {
    "supports": "支持",
    "partially_supports": "部分支持",
    "irrelevant": "不相关",
    "contradicts": "矛盾",
}


def _now() -> datetime:
    return datetime.now(UTC)


def _iso(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.isoformat()
    return str(value)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "对未解决/部分解决/证据不足/可能过时的研究问题重新检索，"
            "保存候选成果与来源核验，只生成待人工审核的建议，不改变问题状态。"
        ),
        epilog=(
            "停止：New-Item var\\run\\update_unresolved.stop -Force\n"
            "退出码：0 完成；1 部分失败；2 致命错误；130 人工停止。\n"
            "状态变更必须由人工在问题详情页采纳建议或调用 PATCH 完成。"
        ),
    )
    parser.add_argument("--issue-id", default="", help="只处理指定问题 UUID")
    parser.add_argument("--status", default=",".join(UNRESOLVED), help="逗号分隔的待处理状态")
    parser.add_argument("--limit", type=int, default=3, help="本次最多处理的问题数")
    parser.add_argument("--per-channel-limit", type=int, default=5, help="每个检索通道的条数")
    parser.add_argument(
        "--channels",
        default="openalex,crossref,arxiv,semantic_scholar",
        help="逗号分隔的检索通道",
    )
    parser.add_argument("--max-retries", type=int, default=2, help="单问题检索重试次数")
    parser.add_argument("--timeout", type=float, default=10.0, help="网络超时（秒）")
    parser.add_argument("--verify-limit", type=int, default=8, help="最多核验多少条候选来源")
    parser.add_argument("--advance-days", type=int, default=7, help="把 next_check_at 推进到 N 天后；0 表示不修改")
    parser.add_argument("--dry-run", action="store_true", help="检索后回滚，不写入证据/修订")
    parser.add_argument("--no-notify", action="store_true", help="不写通知 outbox 文件")
    parser.add_argument("--stop-file", default="", help="停止文件路径；默认 var/run/update_unresolved.stop")
    return parser.parse_args(argv)


def _issue_snapshot(issue) -> dict[str, Any]:
    return {
        "question": issue.question,
        "status": issue.status,
        "conclusion": issue.conclusion,
        "status_rationale": issue.status_rationale,
        "suggested_status": issue.suggested_status,
        "suggested_conclusion": issue.suggested_conclusion,
        "search_keywords": list(issue.search_keywords or []),
        "version": issue.version,
        "last_checked_at": _iso(issue.last_checked_at),
        "next_check_at": _iso(issue.next_check_at),
    }


def _evidence_item(evidence) -> dict[str, Any]:
    return {
        "id": str(evidence.id),
        "title": evidence.title,
        "url": evidence.url,
        "doi": evidence.doi,
        "stance": evidence.stance,
        "stance_label": STANCE_LABELS.get(evidence.stance, evidence.stance),
        "confidence": float(evidence.confidence) if evidence.confidence is not None else None,
        "citations": evidence.citations_count,
        "published_at": _iso(evidence.published_at),
        "venue": evidence.venue,
        "provider": evidence.provider,
        "abstract": (evidence.abstract or "")[:600],
        "keywords_matched": list(evidence.keywords_matched or []),
    }


def _normalize(text: str | None) -> str:
    return " ".join((text or "").split()).strip()


async def _verify_sources(
    candidates: list[dict[str, Any]],
    *,
    timeout: float,
    limit: int,
    log: TaskLog,
) -> list[dict[str, Any]]:
    if limit <= 0:
        return []
    import httpx

    client = httpx.AsyncClient(
        timeout=httpx.Timeout(timeout, connect=min(timeout, 5.0)),
        headers={"User-Agent": "KnowledgePlatformMaintenance/1.0", "Accept": "*/*"},
        follow_redirects=True,
        trust_env=False,
    )
    results: list[dict[str, Any]] = []
    try:
        for item in candidates[:limit]:
            log.check_stop()
            url = item.get("url")
            if not url and item.get("doi"):
                url = f"https://doi.org/{item['doi']}"
            if not url:
                results.append(
                    {
                        "evidence_id": item["id"],
                        "title": item["title"],
                        "url": None,
                        "ok": False,
                        "status": None,
                        "blocked": False,
                        "error": "无 URL/DOI，无法核验",
                        "checked_at": iso(),
                    }
                )
                continue
            probe = await probe_url_async(client, url, timeout=timeout, attempts=2)
            results.append(
                {
                    "evidence_id": item["id"],
                    "title": item["title"],
                    "url": url,
                    "final_url": probe.get("final_url"),
                    "ok": probe.get("ok"),
                    "status": probe.get("status"),
                    "blocked": probe.get("blocked"),
                    "error": probe.get("error"),
                    "method": probe.get("method"),
                    "checked_at": iso(),
                }
            )
            log.info(
                "source.verified",
                evidence_id=item["id"],
                url=url,
                http=probe.get("status"),
                ok=probe.get("ok"),
            )
    finally:
        await client.aclose()
    return results


def _proposal(
    *,
    issue,
    old: dict[str, Any],
    result,
    revision_no: int | None,
    source_checks: list[dict[str, Any]],
    workspace_id: str,
    dry_run: bool,
) -> dict[str, Any]:
    evidence = [_evidence_item(item) for item in result.evidence]
    supports = sum(1 for item in evidence if item["stance"] == "supports")
    partial = sum(1 for item in evidence if item["stance"] == "partially_supports")
    contradicts = sum(1 for item in evidence if item["stance"] == "contradicts")
    suggested_status = result.suggestion.status if result.suggestion else issue.suggested_status
    suggested_conclusion = (
        result.suggestion.conclusion if result.suggestion else issue.suggested_conclusion
    )
    return {
        "issue_id": str(issue.id),
        "workspace_id": workspace_id,
        "question": issue.question,
        "dry_run": dry_run,
        "status_before": old["status"],
        "status_after": issue.status,
        "status_unchanged": issue.status == old["status"],
        "version_before": old["version"],
        "version_after": issue.version,
        "revision_no_after": revision_no,
        "next_check_at_after": _iso(issue.next_check_at),
        "old": old,
        "suggestion": {
            "status": suggested_status,
            "status_label": getattr(result.suggestion, "status_label", None),
            "conclusion": suggested_conclusion,
            "rationale": result.suggestion.rationale if result.suggestion else issue.status_rationale,
            "heuristic": result.suggestion.heuristic if result.suggestion else None,
            "changed_automatically": False,
            "requires_human_review": True,
        },
        "comparison": {
            "suggestion_changes_status": bool(suggested_status and suggested_status != issue.status),
            "conclusion_changed": _normalize(suggested_conclusion) != _normalize(old["conclusion"]),
            "new_evidence_count": len(evidence),
            "supports": supports,
            "partially_supports": partial,
            "contradicts": contradicts,
            "reason": (
                "建议状态与当前人工状态不同，需人工阅读证据后决定。"
                if suggested_status and suggested_status != issue.status
                else "建议状态未改变；新增证据仍需人工判断是否补充结论。"
            ),
        },
        "search_run": {
            "id": str(result.run.id),
            "status": result.run.status,
            "query": result.run.query,
            "keywords": list(result.run.keywords or []),
            "channels": result.run.channels,
            "channel_stats": result.run.channel_stats,
            "requests": result.run.requests,
            "result_count": result.run.result_count,
            "started_at": _iso(result.run.started_at),
            "finished_at": _iso(result.run.finished_at),
            "error": result.run.error,
        },
        "candidates": evidence,
        "source_checks": source_checks,
        "source_check_note": "只验证 URL 可达性，不代表论文内容真实或结论成立；必须人工阅读全文。",
        "review": {
            "required": True,
            "how_to_apply": (
                f"打开 /w/{workspace_id}/research/{issue.id} 人工核对；"
                "确认后使用“采纳建议”或 PATCH adopt_suggestion=true。"
            ),
            "auto_status_changed": False,
        },
    }


async def run(args: argparse.Namespace, log: TaskLog) -> dict[str, Any]:
    from sqlalchemy import func, select
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    from app.models import ResearchIssue, ResearchIssueRevision, User, Workspace
    from app.services import research as research_service

    engine = create_async_engine(async_dsn(), pool_pre_ping=True)
    Session = async_sessionmaker(engine, expire_on_commit=False)
    statuses = [item.strip() for item in args.status.split(",") if item.strip()]
    channels = [item.strip() for item in args.channels.split(",") if item.strip()]
    proposals: list[dict[str, Any]] = []
    failures: list[dict[str, Any]] = []
    notifications: list[dict[str, Any]] = []
    selected: list[str] = []

    try:
        async with Session() as db:
            stmt = select(ResearchIssue).where(ResearchIssue.deleted_at.is_(None))
            if args.issue_id:
                try:
                    issue_uuid = uuid.UUID(args.issue_id)
                except ValueError as exc:
                    raise SystemExit(f"--issue-id 不是合法 UUID: {args.issue_id}") from exc
                stmt = stmt.where(ResearchIssue.id == issue_uuid)
            elif statuses:
                stmt = stmt.where(ResearchIssue.status.in_(statuses))
            if not args.issue_id:
                stmt = stmt.order_by(
                    ResearchIssue.last_checked_at.asc().nullsfirst(),
                    ResearchIssue.created_at.asc(),
                ).limit(max(1, args.limit))
            issues = list((await db.scalars(stmt)).all())
            selected = [str(issue.id) for issue in issues]
            log.info("issues.selected", count=len(issues), ids=selected)
            if not issues:
                return {
                    "issues": [],
                    "failures": [],
                    "notifications": [],
                    "selected": [],
                }

            for index, issue in enumerate(issues, start=1):
                log.check_stop()
                issue_id = issue.id
                workspace_id = str(issue.workspace_id)
                old = _issue_snapshot(issue)
                log.info("issue.start", index=index, total=len(issues), issue_id=str(issue_id))

                user = None
                if issue.created_by:
                    user = await db.get(User, issue.created_by)
                if user is None:
                    workspace = await db.get(Workspace, issue.workspace_id)
                    if workspace is not None:
                        user = await db.get(User, workspace.owner_id)
                if user is None:
                    failures.append(
                        {"issue_id": str(issue_id), "error": "找不到问题创建者或工作区所有者"}
                    )
                    log.error("issue.no_user", issue_id=str(issue_id))
                    continue

                result = None
                last_error: str | None = None
                for attempt in range(1, max(1, args.max_retries) + 1):
                    log.check_stop()
                    issue = await db.get(ResearchIssue, issue_id)
                    user = await db.get(User, user.id)
                    if issue is None or user is None:
                        last_error = "问题或用户已被删除"
                        break
                    try:
                        result = await research_service.search_issue(
                            db,
                            user,
                            issue,
                            keywords=list(issue.search_keywords or []),
                            channels=channels,
                            per_channel_limit=args.per_channel_limit,
                        )
                        if args.dry_run:
                            await db.rollback()
                        else:
                            await db.commit()
                        if result.run.status == "failed" and attempt < args.max_retries:
                            log.warning(
                                "issue.search_failed_retry",
                                issue_id=str(issue_id),
                                attempt=attempt,
                                error=result.run.error,
                            )
                            await db.rollback()
                            await asyncio.sleep(1.0 * attempt)
                            continue
                        break
                    except Exception as exc:  # noqa: BLE001
                        last_error = f"{type(exc).__name__}: {str(exc)[:300]}"
                        await db.rollback()
                        log.warning(
                            "issue.search_exception",
                            issue_id=str(issue_id),
                            attempt=attempt,
                            error=last_error,
                        )
                        if attempt < args.max_retries:
                            await asyncio.sleep(1.0 * attempt)
                            continue
                        break

                if result is None:
                    failures.append({"issue_id": str(issue_id), "error": last_error or "检索失败"})
                    continue

                issue = await db.get(ResearchIssue, issue_id)
                if issue is None:
                    failures.append({"issue_id": str(issue_id), "error": "检索后问题不存在"})
                    continue
                if not args.dry_run and issue.status != old["status"]:
                    log.error(
                        "issue.status_changed_unexpectedly",
                        issue_id=str(issue_id),
                        before=old["status"],
                        after=issue.status,
                    )
                    failures.append(
                        {
                            "issue_id": str(issue_id),
                            "error": "检测到状态被自动改变，已停止该问题后续处理",
                        }
                    )
                    continue

                revision_no: int | None = None
                if not args.dry_run:
                    revision_no = await db.scalar(
                        select(func.max(ResearchIssueRevision.revision_no)).where(
                            ResearchIssueRevision.issue_id == issue_id
                        )
                    )
                    revision_no = int(revision_no) if revision_no is not None else None
                    if args.advance_days > 0:
                        issue.next_check_at = _now() + timedelta(days=args.advance_days)
                        await db.commit()
                        await db.refresh(issue)

                candidates = [_evidence_item(item) for item in result.evidence]
                source_checks = await _verify_sources(
                    candidates,
                    timeout=args.timeout,
                    limit=args.verify_limit,
                    log=log,
                )
                proposal = _proposal(
                    issue=issue,
                    old=old,
                    result=result,
                    revision_no=revision_no,
                    source_checks=source_checks,
                    workspace_id=workspace_id,
                    dry_run=args.dry_run,
                )
                proposals.append(proposal)
                log.info(
                    "issue.proposal",
                    issue_id=str(issue_id),
                    new_evidence=len(candidates),
                    suggested_status=proposal["suggestion"]["status"],
                    status_unchanged=proposal["status_unchanged"],
                    revision_no=revision_no,
                )

                if not args.no_notify and candidates:
                    notifications.append(
                        {
                            "type": "research_update",
                            "user_id": str(user.id),
                            "workspace_id": workspace_id,
                            "issue_id": str(issue_id),
                            "title": "研究问题出现新候选成果，待人工审核",
                            "body": (
                                f"新增候选 {len(candidates)} 条；"
                                f"建议状态 {proposal['suggestion']['status'] or '未变化'}；"
                                "未自动改变问题状态。"
                            ),
                            "link": f"/w/{workspace_id}/research/{issue_id}",
                            "created_at": iso(),
                        }
                    )
    finally:
        await engine.dispose()

    outbox_path = REPORTS_DIR / "updates" / f"notifications-{log.run_id}.jsonl"
    if notifications and not args.no_notify:
        outbox_path.parent.mkdir(parents=True, exist_ok=True)
        with outbox_path.open("a", encoding="utf-8") as handle:
            for item in notifications:
                handle.write(json.dumps(item, ensure_ascii=False) + "\n")
        log.info("notifications.written", path=str(outbox_path), count=len(notifications))

    return {
        "issues": proposals,
        "failures": failures,
        "notifications": notifications,
        "selected": selected,
        "notifications_file": str(outbox_path) if notifications and not args.no_notify else None,
    }


def render_markdown(payload: dict[str, Any]) -> str:
    issues = payload.get("issues") or []
    failures = payload.get("failures") or []
    summary = payload.get("summary") or {}
    lines = [
        "# 未解决问题自动更新建议",
        "",
        f"- 运行编号：`{payload.get('run_id')}`",
        f"- 生成时间：{payload.get('generated_at')}",
        f"- 处理问题：{summary.get('processed', 0)}；失败：{summary.get('failed', 0)}；"
        f"新增候选：{summary.get('candidates', 0)}",
        "- **不会自动改变问题状态**；下面全部是待人工审核的建议。",
        "",
        "> 检索由已存在的 research 服务执行（OpenAlex / Crossref / arXiv / Semantic Scholar）。"
        "来源核验只检查 URL 是否可达，不代表论文内容真实或结论一定成立。",
        "",
    ]
    if failures:
        lines.extend(["## 失败项", ""])
        for item in failures:
            lines.append(f"- `{item.get('issue_id')}`：{item.get('error')}")
        lines.append("")
    if not issues:
        lines.extend(["## 结果", "", "本次没有可处理的问题。", ""])
    for item in issues:
        suggestion = item.get("suggestion") or {}
        comparison = item.get("comparison") or {}
        search = item.get("search_run") or {}
        lines.extend(
            [
                f"## {item.get('question')}",
                "",
                f"- 问题：`{item.get('issue_id')}`",
                f"- 当前人工状态：**{item.get('status_before')}**（检索后仍为 {item.get('status_after')}）",
                f"- 建议状态：**{suggestion.get('status') or '无'}**；"
                f"建议是否改变状态：{'是' if comparison.get('suggestion_changes_status') else '否'}",
                f"- 旧结论：{item.get('old', {}).get('conclusion') or '（空）'}",
                f"- 建议结论：{suggestion.get('conclusion') or '（空）'}",
                f"- 结论变化：{'是' if comparison.get('conclusion_changed') else '否'}；"
                f"新增候选 {comparison.get('new_evidence_count', 0)} 条"
                f"（支持 {comparison.get('supports', 0)} / 部分支持 {comparison.get('partially_supports', 0)} / "
                f"矛盾 {comparison.get('contradicts', 0)}）",
                f"- 检索运行：`{search.get('id')}`，状态 {search.get('status')}，"
                f"关键字 {', '.join(search.get('keywords') or []) or '（由问题生成）'}",
                f"- 修订号：{item.get('revision_no_after') or '未写入'}；"
                f"版本 {item.get('version_before')} -> {item.get('version_after')}",
                "",
                "### 候选成果",
                "",
            ]
        )
        candidates = item.get("candidates") or []
        if not candidates:
            lines.extend(["本次检索没有新增候选。", ""])
        else:
            lines.extend(
                [
                    "| 标题 | 立场 | 置信度 | 来源 | 链接 |",
                    "| --- | --- | --- | --- | --- |",
                ]
            )
            for candidate in candidates:
                title = (candidate.get("title") or "").replace("|", "/")[:120]
                lines.append(
                    f"| {title} | {candidate.get('stance_label')} | "
                    f"{candidate.get('confidence')} | {candidate.get('provider') or '-'} | "
                    f"{candidate.get('url') or '-'} |"
                )
            lines.append("")
        checks = item.get("source_checks") or []
        if checks:
            lines.extend(["### 来源可达性核验", "", "| 链接 | HTTP | 可达 | 受限 | 错误 |", "| --- | --- | --- | --- | --- |"])
            for check in checks:
                lines.append(
                    f"| {check.get('url') or '-'} | {check.get('status') or '-'} | "
                    f"{'是' if check.get('ok') else '否'} | "
                    f"{'是' if check.get('blocked') else '否'} | {check.get('error') or '-'} |"
                )
            lines.append("")
        lines.extend(
            [
                "### 人工审核",
                "",
                f"- {item.get('review', {}).get('how_to_apply')}",
                f"- {item.get('source_check_note')}",
                "",
            ]
        )
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    log = TaskLog("update_unresolved", stop_file=args.stop_file or None)
    try:
        result = asyncio.run(run(args, log))
        issues = result.get("issues") or []
        failures = result.get("failures") or []
        candidates = sum(len(item.get("candidates") or []) for item in issues)
        summary = {
            "processed": len(issues),
            "failed": len(failures),
            "candidates": candidates,
            "selected": len(result.get("selected") or []),
        }
        payload = {
            "script": "update_unresolved.py",
            "version": SCRIPT_VERSION,
            "run_id": log.run_id,
            "generated_at": iso(),
            "database": mask_dsn(async_dsn()),
            "options": {
                "issue_id": args.issue_id,
                "status": args.status,
                "limit": args.limit,
                "per_channel_limit": args.per_channel_limit,
                "channels": args.channels,
                "dry_run": args.dry_run,
                "advance_days": args.advance_days,
            },
            "summary": summary,
            "issues": issues,
            "failures": failures,
            "notifications": result.get("notifications") or [],
            "notifications_file": result.get("notifications_file"),
            "task_log": str(log.path),
            "stop_file": str(log.stop_file),
            "status_change_policy": "只生成建议；问题状态必须由人工审核后改变。",
        }
        paths = write_report("updates", payload, render_markdown(payload), run_id=log.run_id)
        log.finish("completed", summary=summary, report=paths["json"])
        print(
            f"处理问题 {summary['processed']} 个，失败 {summary['failed']} 个，"
            f"新增候选 {summary['candidates']} 条"
        )
        print("状态未自动改变；请按报告逐条人工审核。")
        print(f"JSON 报告: {paths['json']}")
        print(f"Markdown 报告: {paths['markdown']}")
        print(f"任务日志: {log.path}")
        if result.get("notifications_file"):
            print(f"通知 outbox: {result['notifications_file']}")
        return 1 if failures else 0
    except StopRequested as exc:
        log.finish("stopped", reason=str(exc))
        print(f"已停止：{exc}")
        return 130
    except KeyboardInterrupt:
        log.finish("stopped", reason="keyboard interrupt")
        print("已停止：收到 Ctrl+C")
        return 130
    except SystemExit:
        raise
    except Exception as exc:  # noqa: BLE001
        log.error("task.crashed", error=f"{type(exc).__name__}: {exc}", traceback=traceback.format_exc())
        print(f"自动更新脚本失败：{type(exc).__name__}: {exc}")
        print(f"任务日志: {log.path}")
        return 2


if __name__ == "__main__":
    sys.exit(main())
