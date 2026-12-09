"""数据集目录的落库、查询输出与同步统计。"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from app.models import Dataset
from app.schemas import DatasetOut


def dataset_to_out(dataset: Dataset, *, bookmarked: bool = False) -> DatasetOut:
    meta = dataset.meta or {}
    fetched_at = meta.get("source_fetched_at")
    return DatasetOut(
        id=dataset.id,
        name=dataset.name,
        provider=dataset.provider,
        homepage_url=dataset.homepage_url,
        download_url=dataset.download_url,
        license=dataset.license,
        modalities=list(dataset.modalities or []),
        task=dataset.task,
        size=dataset.size,
        format=dataset.format,
        quick_experiment=dataset.quick_experiment,
        is_custom=dataset.is_custom,
        paper_url=dataset.paper_url,
        updated_at=dataset.updated_at,
        hub_id=meta.get("hub_id"),
        description=meta.get("description"),
        task_categories=list(meta.get("task_categories") or []),
        tags=list(meta.get("tags") or []),
        size_bytes=meta.get("used_storage_bytes"),
        access_restriction=meta.get("access_restriction"),
        citation=meta.get("citation"),
        download_method=meta.get("download_method"),
        downloads=meta.get("downloads"),
        likes=meta.get("likes"),
        fetched_at=fetched_at,
        quick_experiment_reason=meta.get("quick_experiment_reason"),
        bookmarked=bookmarked,
    )


def upsert_dataset_records(
    conn: psycopg.Connection[Any],
    records: list[dict[str, Any]],
) -> dict[str, int]:
    """按 meta.hub_id 幂等写入，返回 inserted/updated 计数。"""
    inserted = 0
    updated = 0
    for record in records:
        hub_id = record.get("hub_id")
        if not hub_id:
            continue
        meta = dict(record.get("meta") or {})
        fetched_at = meta.get("source_fetched_at")
        updated_at = record.get("updated_at")
        if updated_at is None:
            meta["updated_at_missing"] = True
            updated_at = fetched_at or datetime.now(UTC).isoformat()
        values = {
            "name": record.get("name"),
            "provider": record.get("provider"),
            "homepage_url": record.get("homepage_url"),
            "download_url": record.get("download_url"),
            "license": record.get("license"),
            "modalities": list(record.get("modalities") or []),
            "task": record.get("task"),
            "size": record.get("size"),
            "format": record.get("format"),
            "quick_experiment": bool(record.get("quick_experiment")),
            "is_custom": bool(record.get("is_custom", True)),
            "paper_url": record.get("paper_url"),
            "updated_at": updated_at,
            "meta": Jsonb(meta),
        }
        existing = conn.execute(
            "SELECT id FROM datasets WHERE meta->>'hub_id' = %s LIMIT 1", (hub_id,)
        ).fetchone()
        if existing:
            conn.execute(
                """
                UPDATE datasets SET
                  name = %(name)s,
                  provider = %(provider)s,
                  homepage_url = %(homepage_url)s,
                  download_url = %(download_url)s,
                  license = %(license)s,
                  modalities = %(modalities)s,
                  task = %(task)s,
                  size = %(size)s,
                  format = %(format)s,
                  quick_experiment = %(quick_experiment)s,
                  is_custom = %(is_custom)s,
                  paper_url = %(paper_url)s,
                  updated_at = %(updated_at)s,
                  meta = %(meta)s
                WHERE id = %(id)s
                """,
                {**values, "id": existing[0]},
            )
            updated += 1
        else:
            conn.execute(
                """
                INSERT INTO datasets (
                  name, provider, homepage_url, download_url, license, modalities,
                  task, size, format, quick_experiment, is_custom, paper_url,
                  updated_at, meta
                ) VALUES (
                  %(name)s, %(provider)s, %(homepage_url)s, %(download_url)s,
                  %(license)s, %(modalities)s, %(task)s, %(size)s, %(format)s,
                  %(quick_experiment)s, %(is_custom)s, %(paper_url)s,
                  %(updated_at)s, %(meta)s
                )
                """,
                values,
            )
            inserted += 1
    conn.commit()
    return {"inserted": inserted, "updated": updated}
