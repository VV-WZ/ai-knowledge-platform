from __future__ import annotations

import uuid
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app
from tests.conftest import requires_db

PASSWORD = "Passw0rdAa1"
MSRS_TEXT = (
    Path(__file__).resolve().parents[3]
    / "docs"
    / "reference-analysis"
    / "_data"
    / "MSRS_paper.txt"
)


def _register(client: TestClient, prefix: str) -> dict:
    email = f"{prefix}_{uuid.uuid4().hex[:10]}@example.com"
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "display_name": prefix},
    )
    assert response.status_code == 201, response.text
    return response.json()["user"]


def _workspace(client: TestClient, name: str) -> str:
    response = client.post("/api/v1/workspaces", json={"name": name, "template": "paper"})
    assert response.status_code == 201, response.text
    return response.json()["id"]


@requires_db
def test_memory_facts_crud_profile_lock_and_undo() -> None:
    with TestClient(app) as client:
        _register(client, "memory_owner")
        workspace_id = _workspace(client, "Memory workspace")

        created = client.post(
            "/api/v1/memory/facts",
            json={
                "scope": "account",
                "category": "preference",
                "content": "我偏好先看结构图，再看公式推导",
                "locked": True,
            },
        )
        assert created.status_code == 201, created.text
        fact = created.json()
        assert fact["scope"] == "account"
        assert fact["locked"] is True
        assert fact["origin"] == "user"
        assert fact["sources"][0]["label"] == "用户手动保存"

        duplicate = client.post(
            "/api/v1/memory/facts",
            json={
                "scope": "account",
                "category": "preference",
                "content": "我偏好先看结构图，再看公式推导",
            },
        )
        assert duplicate.status_code == 409

        listing = client.get("/api/v1/memory/facts", params={"scope": "account"})
        assert listing.status_code == 200, listing.text
        assert listing.json()["total"] == 1

        patched = client.patch(
            f"/api/v1/memory/facts/{fact['id']}",
            json={"content": "我偏好先看结构图，再看公式和实验", "category": "goal"},
        )
        assert patched.status_code == 200, patched.text
        assert patched.json()["category"] == "goal"

        unlocked = client.post(f"/api/v1/memory/facts/{fact['id']}/unlock")
        assert unlocked.status_code == 200
        assert unlocked.json()["locked"] is False
        assert unlocked.json()["origin"] == "auto"
        locked = client.post(f"/api/v1/memory/facts/{fact['id']}/lock")
        assert locked.json()["locked"] is True

        deleted = client.delete(f"/api/v1/memory/facts/{fact['id']}")
        assert deleted.status_code == 204
        hidden = client.get("/api/v1/memory/facts")
        assert hidden.json()["total"] == 0
        deleted_list = client.get(
            "/api/v1/memory/facts", params={"status": "deleted"}
        )
        assert deleted_list.json()["total"] == 1
        restored = client.post(f"/api/v1/memory/facts/{fact['id']}/restore")
        assert restored.status_code == 200, restored.text
        assert restored.json()["status"] == "active"

        profile = client.get("/api/v1/memory/profile")
        assert profile.status_code == 200
        updated_profile = client.patch(
            "/api/v1/memory/profile",
            json={"preferences": ["先看结构图"], "goals": ["完成 MSRS-SLAM 复现"]},
        )
        assert updated_profile.status_code == 200
        assert updated_profile.json()["goals"] == ["完成 MSRS-SLAM 复现"]

        workspace_fact = client.post(
            "/api/v1/memory/facts",
            json={
                "scope": "workspace",
                "workspace_id": workspace_id,
                "category": "saved_highlight",
                "content": "MSRS-SLAM 的多传感器融合是重点",
            },
        )
        assert workspace_fact.status_code == 201, workspace_fact.text
        assert workspace_fact.json()["workspace_name"] == "Memory workspace"

        overview = client.get("/api/v1/memory/overview")
        assert overview.status_code == 200
        assert overview.json()["facts"] == 2
        assert overview.json()["locked_facts"] == 2
        assert overview.json()["llm_configured"] is False

        summarize = client.post("/api/v1/memory/summarize", json={})
        assert summarize.status_code == 503
        assert summarize.json()["error"]["code"] == "capability_unavailable"
        assert "模型服务未配置" in summarize.json()["error"]["message"]

        exported = client.get("/api/v1/memory/export")
        assert exported.status_code == 200
        assert exported.json()["fact_count"] == 2

        # bob must not see or mutate alice's memory
        client.cookies.clear()
        _register(client, "memory_intruder")
        denied = client.get(f"/api/v1/memory/facts/{fact['id']}")
        assert denied.status_code == 404
        denied_patch = client.patch(
            f"/api/v1/memory/facts/{fact['id']}", json={"content": "hijack"}
        )
        assert denied_patch.status_code == 404
        denied_delete = client.delete(f"/api/v1/memory/facts/{fact['id']}")
        assert denied_delete.status_code == 404
        bob_list = client.get("/api/v1/memory/facts")
        assert bob_list.status_code == 200
        assert bob_list.json()["total"] == 0


@requires_db
def test_memory_consolidation_preview_apply_and_revert() -> None:
    with TestClient(app) as client:
        _register(client, "memory_merge")
        workspace_id = _workspace(client, "Consolidation workspace")
        first = client.post(
            "/api/v1/memory/facts",
            json={
                "scope": "workspace",
                "workspace_id": workspace_id,
                "category": "workspace_knowledge",
                "content": "MSRS-SLAM 使用多传感器融合提升鲁棒性",
                "locked": False,
            },
        )
        second = client.post(
            "/api/v1/memory/facts",
            json={
                "scope": "workspace",
                "workspace_id": workspace_id,
                "category": "workspace_knowledge",
                "content": "MSRS-SLAM 使用多传感器融合提升系统鲁棒性",
                "locked": False,
            },
        )
        assert first.status_code == 201, first.text
        assert second.status_code == 201, second.text

        preview = client.post(
            "/api/v1/memory/consolidate/preview",
            json={
                "workspace_id": workspace_id,
                "similarity_threshold": 0.8,
            },
        )
        assert preview.status_code == 200, preview.text
        payload = preview.json()
        assert payload["requires_confirmation"] is True
        merge_ops = [op for op in payload["operations"] if op["op"] == "merge"]
        assert merge_ops, payload
        preview_id = payload["preview_id"]

        applied = client.post(
            "/api/v1/memory/consolidate/apply", json={"preview_id": preview_id}
        )
        assert applied.status_code == 200, applied.text
        assert applied.json()["applied"] >= 1
        active = client.get("/api/v1/memory/facts")
        assert active.json()["total"] == 1

        reverted = client.post(
            "/api/v1/memory/consolidate/revert", json={"preview_id": preview_id}
        )
        assert reverted.status_code == 200, reverted.text
        assert reverted.json()["reverted"] >= 1
        restored = client.get("/api/v1/memory/facts")
        assert restored.json()["total"] == 2


@requires_db
def test_workspace_ingest_and_knowledge_base_with_real_msrs_content() -> None:
    assert MSRS_TEXT.exists(), f"缺少真实测试资料: {MSRS_TEXT}"
    text = MSRS_TEXT.read_text(encoding="utf-8", errors="ignore")[:6000]

    with TestClient(app) as client:
        _register(client, "knowledge_msrs")
        workspace_id = _workspace(client, "MSRS-SLAM 知识库")

        source = client.post(
            f"/api/v1/workspaces/{workspace_id}/sources",
            json={"type": "text", "title": "MSRS-SLAM", "text": text},
        )
        assert source.status_code == 201, source.text
        source_id = source.json()["source"]["id"]

        deck = client.post(
            f"/api/v1/workspaces/{workspace_id}/decks",
            json={"title": "MSRS-SLAM 论文解读", "source_id": source_id, "auto_generate": True},
        )
        assert deck.status_code == 201, deck.text

        ingest = client.post(
            "/api/v1/memory/ingest", json={"workspace_id": workspace_id}
        )
        assert ingest.status_code == 200, ingest.text
        assert ingest.json()["created"] >= 1
        assert any(
            item["category"] == "workspace_knowledge"
            for item in ingest.json()["facts"]
        )

        again = client.post(
            "/api/v1/memory/ingest", json={"workspace_id": workspace_id}
        )
        assert again.status_code == 200
        assert again.json()["created"] == 0
        assert again.json()["skipped"] >= 1

        knowledge = client.get(
            f"/api/v1/workspaces/{workspace_id}/knowledge", params={"q": "MSRS"}
        )
        assert knowledge.status_code == 200, knowledge.text
        data = knowledge.json()
        assert data["total"] >= 1
        assert any(item["kind"] == "source" for item in data["items"])
        assert data["status"]["sources"] >= 1
        assert data["status"]["embedding_configured"] is False

        duplicate_groups = client.get(
            f"/api/v1/workspaces/{workspace_id}/knowledge/duplicates"
        )
        assert duplicate_groups.status_code == 200
        assert isinstance(duplicate_groups.json(), list)

        graph = client.get(
            f"/api/v1/workspaces/{workspace_id}/knowledge/graph"
        )
        assert graph.status_code == 200, graph.text
        assert graph.json()["items"]

        summary = client.post(
            f"/api/v1/workspaces/{workspace_id}/knowledge/summary"
        )
        assert summary.status_code == 503
        assert "模型服务未配置" in summary.json()["error"]["message"]

        # another user can neither read nor ingest into this workspace
        client.cookies.clear()
        _register(client, "knowledge_intruder")
        denied = client.get(f"/api/v1/workspaces/{workspace_id}/knowledge")
        assert denied.status_code == 404
        denied_ingest = client.post(
            "/api/v1/memory/ingest", json={"workspace_id": workspace_id}
        )
        assert denied_ingest.status_code == 404
        denied_facts = client.get("/api/v1/memory/facts")
        assert denied_facts.status_code == 200
        assert denied_facts.json()["total"] == 0
