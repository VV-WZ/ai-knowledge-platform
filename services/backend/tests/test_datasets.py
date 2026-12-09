from __future__ import annotations

import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.types.json import Jsonb

from app.core.config import settings
from app.main import app
from app.services.huggingface import (
    classify_modalities,
    fetch_dataset_list,
    normalize_hf_dataset,
    quick_experiment_assessment,
)
from tests.conftest import connect_kwargs, requires_db

PASSWORD = "Passw0rdAa1"


def _base_item(dataset_id: str = "demo/image-set") -> dict[str, Any]:
    return {
        "id": dataset_id,
        "author": "demo",
        "lastModified": "2026-11-20T10:00:00.000Z",
        "downloads": 1234,
        "likes": 56,
        "private": False,
        "gated": False,
        "disabled": False,
        "tags": [
            "task_categories:image-classification",
            "license:mit",
            "format:parquet",
            "modality:image",
            "library:datasets",
            "library:pandas",
            "library:polars",
            "size_categories:10K<n<100K",
            "arxiv:2401.00001",
        ],
        "description": "  A small   image dataset.  ",
        "cardData": {
            "pretty_name": "Demo Image Set",
            "license": ["mit"],
            "task_categories": ["image-classification"],
            "size_categories": ["10K<n<100K"],
        },
    }


def test_normalize_image_dataset_uses_real_metadata() -> None:
    detail = {
        "usedStorage": 20 * 1024 * 1024,
        "siblings": [{"rfilename": "data/train.parquet"}, {"rfilename": "README.md"}],
        "cardData": {},
    }
    record = normalize_hf_dataset(_base_item(), detail)

    assert record["hub_id"] == "demo/image-set"
    assert record["name"] == "Demo Image Set"
    assert record["provider"] == "Hugging Face"
    assert record["modalities"] == ["image"]
    assert record["task"] == "image-classification"
    assert record["format"] == "parquet"
    assert record["license"] == "mit"
    assert record["size"] == "20.0 MB"
    assert record["quick_experiment"] is True
    assert record["paper_url"] == "https://arxiv.org/abs/2401.00001"
    assert record["homepage_url"] == "https://huggingface.co/datasets/demo/image-set"
    assert record["download_url"].endswith("/tree/main")
    assert record["meta"]["access_restriction"] == "公开"
    assert record["meta"]["description"] == "A small image dataset."
    assert record["meta"]["used_storage_bytes"] == 20 * 1024 * 1024
    assert record["is_custom"] is True


def test_quick_experiment_requires_confirmed_size_and_dependencies() -> None:
    assert quick_experiment_assessment(
        size_bytes=500 * 1024 * 1024,
        libraries=["datasets", "pandas", "polars"],
        gated=False,
        private=False,
        disabled=False,
    )[0] is True

    too_large, reason = quick_experiment_assessment(
        size_bytes=2 * 1024**3,
        libraries=["a", "b", "c", "d", "e", "f"],
        gated=False,
        private=False,
        disabled=False,
    )
    assert too_large is False
    assert "超过 1GB" in reason
    assert "超过 5 个" in reason

    missing_size, reason = quick_experiment_assessment(
        size_bytes=None,
        libraries=["datasets"],
        gated=False,
        private=False,
        disabled=False,
    )
    assert missing_size is False
    assert "未提供仓库体积" in reason

    gated, reason = quick_experiment_assessment(
        size_bytes=10 * 1024 * 1024,
        libraries=["datasets"],
        gated=True,
        private=False,
        disabled=False,
    )
    assert gated is False
    assert "申请访问" in reason


def test_missing_fields_are_not_filled_with_placeholders() -> None:
    record = normalize_hf_dataset(
        {
            "id": "demo/sparse",
            "lastModified": "2026-01-02T03:04:05.000Z",
            "tags": [],
            "cardData": {},
        }
    )
    assert record["license"] is None
    assert record["task"] is None
    assert record["format"] is None
    assert record["size"] is None
    assert record["paper_url"] is None
    assert record["modalities"] == []
    assert record["quick_experiment"] is False
    assert "未提供仓库体积" in record["meta"]["quick_experiment_reason"]
    assert record["meta"]["access_restriction"] == "公开"


def test_modality_alias_mapping() -> None:
    assert classify_modalities(
        ["modality:document", "modality:time-series", "modality:3d"], []
    ) == ["text", "timeseries", "3d"]
    assert classify_modalities([], ["image-classification"]) == ["image"]
    assert classify_modalities([], ["text-generation"]) == []


class _FakeResponse:
    def __init__(self, payload: Any) -> None:
        self._payload = payload

    def raise_for_status(self) -> None:
        return None

    def json(self) -> Any:
        return self._payload


def test_fetch_dataset_list_uses_local_cache_on_network_failure(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    payload = [_base_item()]

    def fake_get(*_args: Any, **_kwargs: Any) -> _FakeResponse:
        return _FakeResponse(payload)

    monkeypatch.setattr(httpx, "get", fake_get)
    rows, meta = fetch_dataset_list(limit=1, cache_dir=tmp_path)
    assert len(rows) == 1
    assert meta["from_cache"] is False

    def failing_get(*_args: Any, **_kwargs: Any) -> _FakeResponse:
        raise httpx.ConnectError("offline")

    monkeypatch.setattr(httpx, "get", failing_get)
    rows, meta = fetch_dataset_list(limit=1, cache_dir=tmp_path)
    assert rows[0]["id"] == "demo/image-set"
    assert meta["from_cache"] is True
    assert "offline" in meta["error"]


def _register(client: TestClient, prefix: str) -> dict[str, Any]:
    email = f"{prefix}_{uuid.uuid4().hex[:10]}@example.com"
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "display_name": prefix},
    )
    assert response.status_code == 201, response.text
    return response.json()["user"]


def _insert_dataset(
    conn: psycopg.Connection[Any],
    *,
    dataset_id: uuid.UUID,
    hub_id: str,
    name: str,
    modalities: list[str],
    quick: bool,
    license_value: str,
    task: str,
) -> None:
    meta = {
        "hub_id": hub_id,
        "description": f"{name} description",
        "access_restriction": "公开",
        "citation": f"{name} citation",
        "download_method": "Hugging Face Hub",
        "used_storage_bytes": 1024 if quick else 2 * 1024**3,
        "source_fetched_at": datetime.now(UTC).isoformat(),
        "quick_experiment_reason": "test fixture",
        "task_categories": [task],
        "tags": ["license:" + license_value],
        "downloads": 10,
        "likes": 2,
    }
    conn.execute(
        """
        INSERT INTO datasets (
          id, name, provider, homepage_url, download_url, license, modalities,
          task, size, format, quick_experiment, is_custom, paper_url, updated_at, meta
        ) VALUES (
          %s, %s, 'Hugging Face', %s, %s, %s, %s, %s, %s, %s, %s, true, NULL, now(), %s
        )
        """,
        (
            dataset_id,
            name,
            f"https://huggingface.co/datasets/{hub_id}",
            f"https://huggingface.co/datasets/{hub_id}/tree/main",
            license_value,
            modalities,
            task,
            "1 KB" if quick else "2 GB",
            "parquet",
            quick,
            Jsonb(meta),
        ),
    )


@requires_db
def test_dataset_api_filters_detail_and_bookmarks() -> None:
    prefix = f"test-catalog-{uuid.uuid4().hex[:8]}"
    image_quick = uuid.uuid4()
    image_slow = uuid.uuid4()
    text_slow = uuid.uuid4()
    owner_kwargs = connect_kwargs(settings.database_url)

    with psycopg.connect(**owner_kwargs) as owner:
        _insert_dataset(
            owner,
            dataset_id=image_quick,
            hub_id=f"{prefix}/image-quick",
            name=f"{prefix}-image-quick",
            modalities=["image"],
            quick=True,
            license_value="mit",
            task="image-classification",
        )
        _insert_dataset(
            owner,
            dataset_id=image_slow,
            hub_id=f"{prefix}/image-slow",
            name=f"{prefix}-image-slow",
            modalities=["image"],
            quick=False,
            license_value="cc-by-4.0",
            task="image-classification",
        )
        _insert_dataset(
            owner,
            dataset_id=text_slow,
            hub_id=f"{prefix}/text-slow",
            name=f"{prefix}-text-slow",
            modalities=["text"],
            quick=False,
            license_value="apache-2.0",
            task="text-generation",
        )
        owner.commit()

    try:
        with TestClient(app) as client:
            _register(client, "dataset-reader")

            listing = client.get("/api/v1/datasets", params={"q": prefix})
            assert listing.status_code == 200, listing.text
            assert len(listing.json()) == 3

            filtered = client.get(
                "/api/v1/datasets",
                params={"q": prefix, "modality": "image", "quick_experiment": "true"},
            )
            assert filtered.status_code == 200
            assert [item["id"] for item in filtered.json()] == [str(image_quick)]

            bad_modality = client.get("/api/v1/datasets", params={"modality": "cad"})
            assert bad_modality.status_code == 422

            detail = client.get(f"/api/v1/datasets/{image_quick}")
            assert detail.status_code == 200, detail.text
            payload = detail.json()
            assert payload["bookmarked"] is False
            assert payload["license"] == "mit"
            assert payload["access_restriction"] == "公开"
            assert payload["hub_id"] == f"{prefix}/image-quick"

            saved = client.post(f"/api/v1/datasets/{image_quick}/bookmark")
            assert saved.status_code == 200
            assert saved.json()["bookmarked"] is True

            bookmarked = client.get(
                "/api/v1/datasets", params={"q": prefix, "bookmarked": "true"}
            )
            assert [item["id"] for item in bookmarked.json()] == [str(image_quick)]

            removed = client.delete(f"/api/v1/datasets/{image_quick}/bookmark")
            assert removed.status_code == 200
            assert removed.json()["bookmarked"] is False

            denied = client.post("/api/v1/admin/datasets", json={"name": "manual"})
            assert denied.status_code == 403

            missing = client.get(f"/api/v1/datasets/{uuid.uuid4()}")
            assert missing.status_code == 404
            assert missing.json()["error"]["code"] == "dataset_not_found"
    finally:
        with psycopg.connect(**owner_kwargs) as owner:
            owner.execute(
                "DELETE FROM datasets WHERE meta->>'hub_id' LIKE %s", (f"{prefix}%",)
            )
            owner.execute(
                "DELETE FROM users WHERE email LIKE %s", ("dataset-reader_%",)
            )
            owner.commit()
