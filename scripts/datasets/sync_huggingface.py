"""从 Hugging Face 公开 API 同步数据集元数据到本地数据库与缓存。

用法（在仓库根目录）：
  .venv\\Scripts\\python.exe scripts\\datasets\\sync_huggingface.py --per-modality 8 --overall 20

只保存元数据与来源链接，不下载或转载数据文件。
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "services" / "backend"))

import psycopg
from sqlalchemy.engine import make_url

from app.core.config import settings
from app.services.datasets import upsert_dataset_records
from app.services.huggingface import (
    HuggingFaceError,
    fetch_dataset_bundle,
)


def _connect() -> psycopg.Connection[Any]:
    url = make_url(settings.database_url)
    return psycopg.connect(
        host=url.host,
        port=url.port,
        dbname=url.database,
        user=url.username,
        password=url.password,
        connect_timeout=5,
    )


def _missing_stats(records: list[dict[str, Any]]) -> dict[str, int]:
    fields = ("license", "task", "format", "size", "paper_url", "homepage_url")
    return {field: sum(1 for record in records if record.get(field) is None) for field in fields}


def main() -> int:
    parser = argparse.ArgumentParser(description="同步 Hugging Face 数据集元数据")
    parser.add_argument("--per-modality", type=int, default=8, help="每个模态拉取数量")
    parser.add_argument("--overall", type=int, default=20, help="整体热门榜拉取数量")
    parser.add_argument("--small", type=int, default=8, help="每个小规模档位补充数量")
    parser.add_argument("--concurrency", type=int, default=6, help="详情请求并发数")
    parser.add_argument("--timeout", type=float, default=30.0)
    parser.add_argument("--cache-dir", type=Path, default=ROOT / "var" / "cache" / "huggingface")
    parser.add_argument("--offline", action="store_true", help="只读本地缓存，不访问网络")
    args = parser.parse_args()

    started = datetime.now(UTC)
    try:
        bundle = fetch_dataset_bundle(
            per_modality=args.per_modality,
            overall=args.overall,
            small=args.small,
            cache_dir=args.cache_dir,
            timeout=args.timeout,
            concurrency=args.concurrency,
            allow_cache=True,
            offline=args.offline,
        )
    except HuggingFaceError as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False, indent=2))
        return 1

    records = bundle["records"]
    modalities = Counter()
    for record in records:
        for modality in record.get("modalities") or []:
            modalities[modality] += 1

    conn = _connect()
    try:
        before = conn.execute("SELECT count(*) FROM datasets").fetchone()[0]
        write_stats = upsert_dataset_records(conn, records)
        after = conn.execute("SELECT count(*) FROM datasets").fetchone()[0]
    finally:
        conn.close()

    summary = {
        "ok": True,
        "started_at": started.isoformat(),
        "finished_at": datetime.now(UTC).isoformat(),
        "cache_dir": str(args.cache_dir),
        "fetch": bundle["stats"],
        "used_cache": {
            "list_calls": bundle["stats"]["list_from_cache"],
            "detail_calls": bundle["stats"]["detail_from_cache"],
        },
        "written": write_stats,
        "rows_before": before,
        "rows_after": after,
        "modality_counts": dict(modalities),
        "quick_experiment": sum(1 for record in records if record["quick_experiment"]),
        "missing_fields": _missing_stats(records),
        "sample": [
            {
                "hub_id": record["hub_id"],
                "name": record["name"],
                "modalities": record["modalities"],
                "task": record["task"],
                "license": record["license"],
                "size": record["size"],
                "format": record["format"],
                "quick_experiment": record["quick_experiment"],
                "access_restriction": record["meta"].get("access_restriction"),
                "updated_at": record["updated_at"].isoformat()
                if record.get("updated_at")
                else None,
                "homepage_url": record["homepage_url"],
            }
            for record in records[:5]
        ],
    }

    if bundle["stats"]["list_from_cache"] or bundle["stats"]["detail_from_cache"]:
        summary["warning"] = (
            "部分或全部请求使用了本地缓存，说明本次网络拉取失败或不完整；"
            "缓存时间与错误信息见 list_calls / failures。"
        )

    args.cache_dir.mkdir(parents=True, exist_ok=True)
    (args.cache_dir / "last-sync.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
