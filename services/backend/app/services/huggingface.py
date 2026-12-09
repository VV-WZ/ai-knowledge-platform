"""Hugging Face 公开数据集元数据拉取、标准化与本地缓存。

只使用公开 HTTP API（https://huggingface.co/api），保存的是元数据快照，
不下载、不转载数据文件。所有字段都来自接口原始响应；接口缺失的字段保持
None/空列表，由前端如实显示，不做占位补齐。
"""

from __future__ import annotations

import hashlib
import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx

HF_API_BASE = "https://huggingface.co/api"
HF_WEB_BASE = "https://huggingface.co/datasets"
USER_AGENT = "knowledge-platform-dataset-index/0.1 (+self-built index)"

MODALITY_ORDER = ("image", "text", "video", "audio", "timeseries", "tabular", "3d")
_MODALITY_ALIASES = {
    "image": "image",
    "text": "text",
    "document": "text",
    "video": "video",
    "audio": "audio",
    "timeseries": "timeseries",
    "time-series": "timeseries",
    "time_series": "timeseries",
    "tabular": "tabular",
    "3d": "3d",
}

_FORMAT_EXTENSIONS = {
    ".parquet": "parquet",
    ".csv": "csv",
    ".tsv": "tsv",
    ".json": "json",
    ".jsonl": "jsonl",
    ".arrow": "arrow",
    ".txt": "text",
    ".wav": "wav",
    ".mp3": "mp3",
    ".flac": "flac",
    ".mp4": "mp4",
    ".webm": "webm",
    ".png": "png",
    ".jpg": "jpg",
    ".jpeg": "jpeg",
    ".webp": "webp",
    ".npy": "npy",
    ".npz": "npz",
    ".h5": "h5",
    ".hdf5": "hdf5",
    ".las": "las",
    ".ply": "ply",
    ".obj": "obj",
    ".glb": "glb",
    ".gltf": "gltf",
}

QUICK_EXPERIMENT_MAX_BYTES = 1024**3
QUICK_EXPERIMENT_MAX_DEPENDENCIES = 5


class HuggingFaceError(RuntimeError):
    """公开接口不可用且本地缓存不可用时抛出。"""


def _as_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        return [value] if value.strip() else []
    if isinstance(value, (list, tuple, set)):
        return [str(item) for item in value if item is not None and str(item).strip()]
    return [str(value)]


def _clean_text(value: Any) -> str | None:
    if value is None:
        return None
    text = re.sub(r"\s+", " ", str(value)).strip()
    return text or None


def _first(value: list[str]) -> str | None:
    return value[0] if value else None


def _tag_values(tags: list[str], prefix: str) -> list[str]:
    marker = f"{prefix}:"
    return [tag[len(marker) :] for tag in tags if tag.startswith(marker)]


def classify_modalities(tags: list[str], task_categories: list[str]) -> list[str]:
    """把 Hugging Face 的 modality/task 标签映射为产品约定的 7 类模态。"""
    found: set[str] = set()
    for raw in _tag_values(tags, "modality"):
        mapped = _MODALITY_ALIASES.get(raw.lower())
        if mapped:
            found.add(mapped)

    if not found:
        for task in task_categories:
            lowered = task.lower()
            if lowered.startswith("image-") or lowered in {
                "object-detection",
                "image-segmentation",
                "depth-estimation",
            }:
                found.add("image")
            elif lowered.startswith(("audio-", "speech-")):
                found.add("audio")
            elif lowered.startswith("video-"):
                found.add("video")
            elif lowered.startswith("tabular-"):
                found.add("tabular")
            elif "time-series" in lowered or "time_series" in lowered:
                found.add("timeseries")

    return [item for item in MODALITY_ORDER if item in found]


def humanize_bytes(size: int | None) -> str | None:
    if size is None or size < 0:
        return None
    units = ("B", "KB", "MB", "GB", "TB", "PB")
    value = float(size)
    index = 0
    while value >= 1024 and index < len(units) - 1:
        value /= 1024
        index += 1
    if index == 0:
        return f"{int(value)} {units[index]}"
    decimals = 2 if value < 10 else 1
    return f"{value:.{decimals}f} {units[index]}"


def _infer_formats(detail: dict[str, Any] | None) -> list[str]:
    if not detail:
        return []
    extensions: set[str] = set()
    for sibling in detail.get("siblings") or []:
        if not isinstance(sibling, dict):
            continue
        filename = str(sibling.get("rfilename") or "")
        ext = Path(filename).suffix.lower()
        if ext in _FORMAT_EXTENSIONS:
            extensions.add(_FORMAT_EXTENSIONS[ext])
    return sorted(extensions)


def _access_fields(item: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    disabled = bool(item.get("disabled"))
    private = bool(item.get("private"))
    raw_gated = item.get("gated")
    gated = raw_gated not in (None, False, "false", "False", "")

    if disabled:
        label = "已禁用（来源标记为不可访问）"
    elif private:
        label = "私有（不可公开访问）"
    elif gated:
        label = f"需申请访问（Hugging Face gated={raw_gated}）"
    else:
        label = "公开"

    return label, {
        "gated": raw_gated,
        "private": private,
        "disabled": disabled,
    }


def quick_experiment_assessment(
    *,
    size_bytes: int | None,
    libraries: list[str],
    gated: bool,
    private: bool,
    disabled: bool,
) -> tuple[bool, str]:
    """按 PRD：≤1GB、≤5 个依赖、可直接下载，三者都能确认才算快速实验。"""
    reasons: list[str] = []
    if disabled:
        reasons.append("来源标记为已禁用")
    if private:
        reasons.append("来源为私有数据集")
    if gated:
        reasons.append("需要申请访问，不能直接下载")
    if size_bytes is None:
        reasons.append("来源未提供仓库体积，无法确认 ≤1GB")
    elif size_bytes > QUICK_EXPERIMENT_MAX_BYTES:
        reasons.append(f"仓库体积 {humanize_bytes(size_bytes)} 超过 1GB")
    if not libraries:
        reasons.append("来源未提供依赖（library）信息，无法确认 ≤5 个依赖")
    elif len(libraries) > QUICK_EXPERIMENT_MAX_DEPENDENCIES:
        reasons.append(f"依赖 {len(libraries)} 个，超过 5 个")

    if reasons:
        return False, "；".join(reasons)
    return True, "仓库体积 ≤1GB、依赖 ≤5 个、可直接下载"


def normalize_hf_dataset(
    item: dict[str, Any],
    detail: dict[str, Any] | None = None,
    *,
    fetched_at: datetime | None = None,
    detail_error: str | None = None,
) -> dict[str, Any]:
    """把 HF dataset 列表/详情响应转成 datasets 表可落库的结构。"""
    fetched_at = fetched_at or datetime.now(UTC)
    hub_id = str(item.get("id") or "").strip()
    if not hub_id:
        raise ValueError("Hugging Face 响应缺少 dataset id")

    card = item.get("cardData") or {}
    if not isinstance(card, dict):
        card = {}
    detail_card = (detail or {}).get("cardData") or {}
    if not isinstance(detail_card, dict):
        detail_card = {}
    merged_card = {**card, **detail_card}

    tags = _as_list(item.get("tags"))
    task_categories = _as_list(merged_card.get("task_categories")) or _tag_values(
        tags, "task_categories"
    )
    task_ids = _as_list(merged_card.get("task_ids")) or _tag_values(tags, "task_ids")
    libraries = sorted(set(_tag_values(tags, "library")))
    size_categories = _as_list(merged_card.get("size_categories")) or _tag_values(
        tags, "size_categories"
    )
    formats = sorted(set(_tag_values(tags, "format")))
    if not formats:
        formats = _infer_formats(detail)

    license_values = _as_list(merged_card.get("license")) or _tag_values(tags, "license")
    license_value = ", ".join(dict.fromkeys(license_values)) or None

    name = _clean_text(merged_card.get("pretty_name")) or hub_id
    description = _clean_text(item.get("description"))

    used_storage = (detail or {}).get("usedStorage")
    try:
        size_bytes = int(used_storage) if used_storage is not None else None
    except (TypeError, ValueError):
        size_bytes = None

    if size_bytes is not None:
        size = humanize_bytes(size_bytes)
        size_source = "usedStorage"
    elif size_categories:
        size = f"记录数 {', '.join(size_categories)}"
        size_source = "size_categories"
    else:
        size = None
        size_source = None

    access_label, access_meta = _access_fields(item)
    gated = bool(access_meta["gated"])
    private = bool(access_meta["private"])
    disabled = bool(access_meta["disabled"])
    quick, quick_reason = quick_experiment_assessment(
        size_bytes=size_bytes,
        libraries=libraries,
        gated=gated,
        private=private,
        disabled=disabled,
    )

    arxiv_ids = _tag_values(tags, "arxiv")
    paper_url = f"https://arxiv.org/abs/{arxiv_ids[0]}" if arxiv_ids else None
    paperswithcode_id = merged_card.get("paperswithcode_id") or item.get("paperswithcode_id")
    if paper_url is None and paperswithcode_id:
        paper_url = f"https://paperswithcode.com/dataset/{paperswithcode_id}"

    homepage_url = f"{HF_WEB_BASE}/{hub_id}"
    download_url = f"{homepage_url}/tree/main"
    if gated:
        download_method = "需在 Hugging Face 申请访问后下载（gated）"
    elif private:
        download_method = "私有数据集，无法公开下载"
    elif disabled:
        download_method = "来源已禁用，无法下载"
    else:
        download_method = "Hugging Face Hub：git clone / datasets.load_dataset / 文件页下载"

    citation = f"{name} ({hub_id}). Hugging Face Datasets. {homepage_url}"
    if paper_url:
        citation += f" 相关论文/基准：{paper_url}"
    if license_value:
        citation += f" 许可：{license_value}"

    last_modified_raw = item.get("lastModified")
    updated_at: datetime | None = None
    if last_modified_raw:
        try:
            updated_at = datetime.fromisoformat(str(last_modified_raw))
        except ValueError:
            updated_at = None

    meta = {
        "hub_id": hub_id,
        "source": "huggingface",
        "source_fetched_at": fetched_at.isoformat(),
        "description": description,
        "tags": tags,
        "task_categories": task_categories,
        "task_ids": task_ids,
        "languages": _as_list(merged_card.get("language")) or _tag_values(tags, "language"),
        "libraries": libraries,
        "size_categories": size_categories,
        "size_source": size_source,
        "used_storage_bytes": size_bytes,
        "formats": formats,
        "arxiv_ids": arxiv_ids,
        "paperswithcode_id": paperswithcode_id,
        "downloads": item.get("downloads"),
        "likes": item.get("likes"),
        "hub_sha": item.get("sha"),
        "access_restriction": access_label,
        "citation": citation,
        "download_method": download_method,
        "quick_experiment_reason": quick_reason,
        "detail_fetched": detail is not None,
        "detail_error": detail_error,
        **access_meta,
    }

    return {
        "hub_id": hub_id,
        "name": name,
        "provider": "Hugging Face",
        "homepage_url": homepage_url,
        "download_url": download_url,
        "license": license_value,
        "modalities": classify_modalities(tags, task_categories),
        "task": _first(task_categories) or _first(task_ids),
        "size": size,
        "format": ", ".join(formats) or None,
        "quick_experiment": quick,
        "is_custom": True,
        "paper_url": paper_url,
        "updated_at": updated_at,
        "meta": meta,
    }


def _cache_path(cache_dir: Path, key: str) -> Path:
    digest = hashlib.sha256(key.encode("utf-8")).hexdigest()[:20]
    return cache_dir / f"{digest}.json"


def _read_cache(path: Path) -> dict[str, Any] | None:
    if not path.exists():
        return None
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return payload if isinstance(payload, dict) else None


def _write_cache(path: Path, url: str, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "fetched_at": datetime.now(UTC).isoformat(),
        "url": url,
        "data": data,
    }
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def _request_json(
    url: str,
    *,
    cache_dir: Path,
    timeout: float,
    allow_cache: bool,
    offline: bool = False,
) -> tuple[Any, dict[str, Any]]:
    path = _cache_path(cache_dir, url)
    last_error: Exception | None = None
    if offline:
        cached = _read_cache(path)
        if cached is not None:
            return cached.get("data"), {
                "from_cache": True,
                "cache_path": str(path),
                "cached_at": cached.get("fetched_at"),
                "offline": True,
            }
        raise HuggingFaceError(f"离线模式下没有缓存：{url}")

    for attempt in range(2):
        try:
            response = httpx.get(
                url,
                timeout=timeout,
                headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
                follow_redirects=True,
            )
            response.raise_for_status()
            data = response.json()
            _write_cache(path, url, data)
            return data, {"from_cache": False, "cache_path": str(path), "attempts": attempt + 1}
        except Exception as exc:
            last_error = exc

    if allow_cache:
        cached = _read_cache(path)
        if cached is not None:
            return cached.get("data"), {
                "from_cache": True,
                "cache_path": str(path),
                "cached_at": cached.get("fetched_at"),
                "error": str(last_error),
            }
    raise HuggingFaceError(f"请求 Hugging Face 失败且无可用缓存：{url} ({last_error})")


def fetch_dataset_list(
    *,
    limit: int = 10,
    modality: str | None = None,
    search: str | None = None,
    filter_tag: str | None = None,
    sort: str = "downloads",
    direction: int = -1,
    cache_dir: Path,
    timeout: float = 30.0,
    allow_cache: bool = True,
    offline: bool = False,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    params: list[str] = [
        f"limit={max(1, limit)}",
        "full=true",
        f"sort={sort}",
        f"direction={direction}",
    ]
    if modality:
        params.append(f"filter=modality:{modality}")
    if filter_tag:
        params.append(f"filter={filter_tag}")
    if search:
        params.append(f"search={search}")
    url = f"{HF_API_BASE}/datasets?{'&'.join(params)}"
    data, meta = _request_json(
        url, cache_dir=cache_dir, timeout=timeout, allow_cache=allow_cache, offline=offline
    )
    if not isinstance(data, list):
        raise HuggingFaceError(f"Hugging Face 列表响应不是数组：{url}")
    return [item for item in data if isinstance(item, dict)], {**meta, "url": url}


def fetch_dataset_detail(
    hub_id: str,
    *,
    cache_dir: Path,
    timeout: float = 30.0,
    allow_cache: bool = True,
    offline: bool = False,
) -> tuple[dict[str, Any], dict[str, Any]]:
    url = f"{HF_API_BASE}/datasets/{hub_id}?full=true"
    data, meta = _request_json(
        url, cache_dir=cache_dir, timeout=timeout, allow_cache=allow_cache, offline=offline
    )
    if not isinstance(data, dict):
        raise HuggingFaceError(f"Hugging Face 详情响应不是对象：{url}")
    return data, {**meta, "url": url}


def fetch_dataset_bundle(
    *,
    per_modality: int = 8,
    overall: int = 20,
    small: int = 8,
    cache_dir: Path,
    timeout: float = 30.0,
    concurrency: int = 6,
    allow_cache: bool = True,
    offline: bool = False,
) -> dict[str, Any]:
    """按 7 类模态分别拉取，补充热门与小规模列表；再逐条拉详情得到体积。"""
    cache_dir.mkdir(parents=True, exist_ok=True)
    fetched_at = datetime.now(UTC)
    items: dict[str, dict[str, Any]] = {}
    list_calls: list[dict[str, Any]] = []

    def collect(
        limit: int,
        modality: str | None,
        filter_tag: str | None = None,
        label: str | None = None,
    ) -> None:
        rows, meta = fetch_dataset_list(
            limit=limit,
            modality=modality,
            filter_tag=filter_tag,
            cache_dir=cache_dir,
            timeout=timeout,
            allow_cache=allow_cache,
            offline=offline,
        )
        list_calls.append(
            {
                "modality": label or modality or "all",
                "count": len(rows),
                "from_cache": meta.get("from_cache"),
                "url": meta.get("url"),
            }
        )
        for row in rows:
            hub_id = str(row.get("id") or "")
            if hub_id and hub_id not in items:
                items[hub_id] = row

    collect(overall, None)
    for modality in MODALITY_ORDER:
        collect(per_modality, modality)
    if small > 0:
        # 快速实验需要小规模样本；按来源标注的记录数档位补充候选。
        collect(small, None, "size_categories:n<1K", "small:n<1K")
        collect(small, None, "size_categories:1K<n<10K", "small:1K<n<10K")
        collect(small, None, "size_categories:10K<n<100K", "small:10K<n<100K")

    detail_results: dict[
        str, tuple[dict[str, Any] | None, str | None, dict[str, Any]]
    ] = {}

    def load_detail(
        item: dict[str, Any],
    ) -> tuple[str, dict[str, Any] | None, str | None, dict[str, Any]]:
        hub_id = str(item.get("id"))
        try:
            detail, meta = fetch_dataset_detail(
                hub_id,
                cache_dir=cache_dir,
                timeout=timeout,
                allow_cache=allow_cache,
                offline=offline,
            )
            return hub_id, detail, None, meta
        except Exception as exc:
            return hub_id, None, str(exc), {}

    with ThreadPoolExecutor(max_workers=max(1, concurrency)) as pool:
        for hub_id, detail, error, meta in pool.map(load_detail, list(items.values())):
            detail_results[hub_id] = (detail, error, meta)

    records: list[dict[str, Any]] = []
    failures: list[str] = []
    for hub_id, item in items.items():
        detail, error, _meta = detail_results.get(hub_id, (None, "详情请求未执行", {}))
        if error:
            failures.append(f"{hub_id}: {error}")
        try:
            records.append(
                normalize_hf_dataset(
                    item,
                    detail,
                    fetched_at=fetched_at,
                    detail_error=error,
                )
            )
        except ValueError as exc:
            failures.append(f"{hub_id}: {exc}")

    return {
        "fetched_at": fetched_at,
        "records": records,
        "stats": {
            "unique_datasets": len(items),
            "normalized": len(records),
            "detail_fetched": sum(1 for detail, _error, _meta in detail_results.values() if detail),
            "detail_failed": sum(1 for _detail, error, _meta in detail_results.values() if error),
            "list_from_cache": sum(1 for call in list_calls if call.get("from_cache")),
            "detail_from_cache": sum(
                1 for _detail, _error, meta in detail_results.values() if meta.get("from_cache")
            ),
            "failures": failures,
            "list_calls": list_calls,
        },
    }
