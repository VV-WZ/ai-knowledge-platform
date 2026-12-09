from __future__ import annotations

import hashlib
import io
import uuid
from typing import Any

from fastapi.testclient import TestClient

from app.main import app
from app.services import research as research_service
from tests.conftest import requires_db

PASSWORD = "Passw0rdAa1"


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


def _upload(client: TestClient, workspace_id: str, data: bytes, filename: str, mime: str) -> dict:
    init = client.post(
        f"/api/v1/workspaces/{workspace_id}/uploads",
        json={
            "filename": filename,
            "mime": mime,
            "size_bytes": len(data),
            "purpose": "source",
        },
    )
    assert init.status_code == 201, init.text
    payload = init.json()
    put = client.put(
        payload["upload"]["url"], content=data, headers={"Content-Type": mime}
    )
    assert put.status_code == 200, put.text
    complete = client.post(
        f"/api/v1/uploads/{payload['file']['id']}/complete",
        json={"sha256": hashlib.sha256(data).hexdigest()},
    )
    assert complete.status_code == 200, complete.text
    return complete.json()


def _limitation_docx() -> bytes:
    from docx import Document

    document = Document()
    document.add_heading("Dynamic SLAM with Limited Sensors", level=0)
    document.add_heading("1 Introduction", level=1)
    document.add_paragraph(
        "Visual SLAM in dynamic environments remains difficult when sensors are sparse."
    )
    document.add_heading("5 Limitations and Future Work", level=1)
    document.add_paragraph(
        "A major limitation of our method is that it cannot handle highly dynamic scenes "
        "when the camera moves quickly."
    )
    document.add_paragraph(
        "Future work will extend the pipeline to outdoor datasets and low-cost sensors."
    )
    document.add_heading("References", level=1)
    document.add_paragraph("Zhang, L., 2024. Dynamic SLAM benchmark.")
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def _source_with_limitations(client: TestClient, workspace_id: str) -> dict:
    mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    file = _upload(client, workspace_id, _limitation_docx(), "dynamic_slam.docx", mime)
    created = client.post(
        f"/api/v1/workspaces/{workspace_id}/sources",
        json={"file_id": file["id"], "type": "file", "title": "Dynamic SLAM with Limited Sensors"},
    )
    assert created.status_code == 201, created.text
    return created.json()["source"]


@requires_db
def test_manual_issue_crud_revisions_and_cross_user_isolation() -> None:
    with TestClient(app) as client:
        _register(client, "research_a")
        workspace_id = _workspace(client, "Research workspace")

        created = client.post(
            f"/api/v1/workspaces/{workspace_id}/research/issues",
            json={
                "question": "How do dynamic SLAM systems handle sparse sensors?",
                "status": "insufficient",
                "search_keywords": ["dynamic slam", "sparse sensors"],
            },
        )
        assert created.status_code == 201, created.text
        issue = created.json()
        assert issue["extraction_method"] == "manual"
        assert issue["version"] == 1
        assert issue["status"] == "insufficient"
        issue_id = issue["id"]

        listed = client.get(
            f"/api/v1/workspaces/{workspace_id}/research/issues",
            params={"status": "insufficient"},
        )
        assert listed.status_code == 200, listed.text
        body = listed.json()
        assert body["total"] >= 1
        assert body["status_counts"]["insufficient"] >= 1
        assert body["items"][0]["id"] == issue_id

        patched = client.patch(
            f"/api/v1/research/issues/{issue_id}",
            json={
                "status": "partial",
                "conclusion": "已有部分方案，但动态场景仍有限。",
                "version": 1,
            },
        )
        assert patched.status_code == 200, patched.text
        assert patched.json()["version"] == 2
        assert patched.json()["status"] == "partial"

        stale = client.patch(
            f"/api/v1/research/issues/{issue_id}",
            json={"status": "solved", "version": 1},
        )
        assert stale.status_code == 409, stale.text

        revisions = client.get(f"/api/v1/research/issues/{issue_id}/revisions")
        assert revisions.status_code == 200, revisions.text
        numbers = [item["revision_no"] for item in revisions.json()["items"]]
        assert numbers[:2] == [2, 1]

        reverted = client.post(
            f"/api/v1/research/issues/{issue_id}/revert",
            json={"revision_no": 1, "version": 2},
        )
        assert reverted.status_code == 200, reverted.text
        assert reverted.json()["status"] == "insufficient"
        assert reverted.json()["version"] == 3

        # Switching to another user must hide both the workspace and the issue.
        _register(client, "research_b")
        forbidden_workspace = client.get(
            f"/api/v1/workspaces/{workspace_id}/research/issues"
        )
        assert forbidden_workspace.status_code == 404, forbidden_workspace.text
        forbidden_issue = client.get(f"/api/v1/research/issues/{issue_id}")
        assert forbidden_issue.status_code == 404, forbidden_issue.text
        forbidden_revisions = client.get(f"/api/v1/research/issues/{issue_id}/revisions")
        assert forbidden_revisions.status_code == 404, forbidden_revisions.text


@requires_db
def test_rule_extraction_marks_method_and_deduplicates() -> None:
    with TestClient(app) as client:
        _register(client, "research_rule")
        workspace_id = _workspace(client, "Rule extraction workspace")
        source = _source_with_limitations(client, workspace_id)

        extracted = client.post(
            f"/api/v1/workspaces/{workspace_id}/research/issues/extract",
            json={"source_id": source["id"], "max_issues": 5},
        )
        assert extracted.status_code == 200, extracted.text
        body = extracted.json()
        assert body["method"] == "rule"
        assert "规则" in body["note"]
        assert body["created"], body
        for item in body["created"]:
            assert item["extraction_method"] == "rule"
            assert "未调用模型" in (item["extraction_note"] or "")
            assert item["status"] == "insufficient"
        assert any(
            "dynamic" in item["question"].lower() or "outdoor" in item["question"].lower()
            for item in body["created"]
        )

        again = client.post(
            f"/api/v1/workspaces/{workspace_id}/research/issues/extract",
            json={"source_id": source["id"], "max_issues": 5},
        )
        assert again.status_code == 200, again.text
        assert again.json()["created"] == []
        assert any("已存在" in item["reason"] for item in again.json()["skipped"])


def _stub_result(
    channel: str,
    *,
    status: str,
    items: list[dict[str, Any]] | None = None,
    error: str | None = None,
) -> dict[str, Any]:
    items = items or []
    requests = [
        {
            "channel": channel,
            "keyword": "dynamic slam sparse sensors",
            "url": f"https://example.test/{channel}?q=dynamic+slam",
            "status_code": 200 if status != "error" else 500,
            "ok": status != "error",
            "result_count": len(items),
            "elapsed_ms": 5,
            "error": error,
        }
    ]
    return {
        "channel": channel,
        "status": status,
        "items": items,
        "requests": requests,
        "errors": [error] if error else [],
        "duration_ms": 5,
    }


def _paper_item(title: str, doi: str) -> dict[str, Any]:
    return {
        "provider": "openalex",
        "external_id": f"https://openalex.org/W{uuid.uuid4().hex[:8]}",
        "title": title,
        "url": f"https://doi.org/{doi}",
        "doi": doi,
        "authors": ["A. Researcher"],
        "published_at": None,
        "venue": "Journal of SLAM",
        "abstract": "Dynamic SLAM with sparse sensors is addressed using a new factor graph.",
        "citations_count": 12,
        "open_access": True,
        "raw": {"provider": "openalex"},
    }


@requires_db
def test_search_persists_requests_and_suggests_without_changing_status(monkeypatch) -> None:
    with TestClient(app) as client:
        _register(client, "research_search")
        workspace_id = _workspace(client, "Search workspace")
        issue = client.post(
            f"/api/v1/workspaces/{workspace_id}/research/issues",
            json={"question": "Dynamic SLAM with sparse sensors"},
        ).json()

        async def fake_run(queries: list[str], channels: list[str], limit: int):
            assert queries
            assert "openalex" in channels
            return [
                _stub_result(
                    "openalex",
                    status="ok",
                    items=[_paper_item("Dynamic SLAM with sparse sensors", "10.1000/demo.1")],
                ),
                _stub_result("crossref", status="empty"),
                _stub_result("arxiv", status="error", error="HTTP 503"),
                _stub_result("semantic_scholar", status="error", error="HTTP 429"),
            ]

        monkeypatch.setattr(research_service, "_run_channels", fake_run)

        searched = client.post(
            f"/api/v1/research/issues/{issue['id']}/search",
            json={"keywords": ["dynamic slam", "sparse sensors"]},
        )
        assert searched.status_code == 200, searched.text
        body = searched.json()
        assert body["run"]["status"] == "succeeded"
        assert body["run"]["keywords"] == ["dynamic slam", "sparse sensors"]
        assert body["run"]["channel_stats"]["openalex"]["status"] == "ok"
        assert body["run"]["channel_stats"]["arxiv"]["status"] == "error"
        assert body["run"]["requests"][0]["url"].startswith("https://example.test/openalex")
        assert len(body["evidence"]) == 1
        assert body["evidence"][0]["stance"] == "supports"
        assert body["evidence"][0]["provider"] == "openalex"
        assert body["suggestion"]["changed_automatically"] is False

        # Human status stays untouched; the suggestion is separate.
        assert body["issue"]["status"] == "insufficient"
        assert body["issue"]["suggested_status"] in {"solved", "partial"}
        assert body["issue"]["last_checked_at"] is not None

        # Duplicate search does not duplicate evidence rows.
        second = client.post(
            f"/api/v1/research/issues/{issue['id']}/search",
            json={"keywords": ["dynamic slam", "sparse sensors"]},
        )
        assert second.status_code == 200, second.text
        evidence = client.get(f"/api/v1/research/issues/{issue['id']}/evidence")
        assert evidence.status_code == 200
        assert len(evidence.json()) == 1

        runs = client.get(f"/api/v1/research/issues/{issue['id']}/searches")
        assert runs.status_code == 200
        assert len(runs.json()) == 2


@requires_db
def test_search_empty_results_are_recorded_without_claiming_new_direction(monkeypatch) -> None:
    with TestClient(app) as client:
        _register(client, "research_empty")
        workspace_id = _workspace(client, "Empty result workspace")
        issue = client.post(
            f"/api/v1/workspaces/{workspace_id}/research/issues",
            json={"question": "A very specific narrow question about widget calibration"},
        ).json()

        async def fake_run(queries: list[str], channels: list[str], limit: int):
            return [_stub_result(channel, status="empty") for channel in channels]

        monkeypatch.setattr(research_service, "_run_channels", fake_run)

        searched = client.post(
            f"/api/v1/research/issues/{issue['id']}/search", json={"keywords": ["widget calibration"]}
        )
        assert searched.status_code == 200, searched.text
        body = searched.json()
        assert body["run"]["result_count"] == 0
        assert body["suggestion"]["status"] == "none"
        assert "不代表" in body["suggestion"]["rationale"]
        assert body["issue"]["status"] == "insufficient"

    with TestClient(app) as client:
        _register(client, "research_failed")
        workspace_id = _workspace(client, "Failed channel workspace")
        issue = client.post(
            f"/api/v1/workspaces/{workspace_id}/research/issues",
            json={"question": "Another question with failing channels"},
        ).json()

        async def fake_failed(queries: list[str], channels: list[str], limit: int):
            return [
                _stub_result(channel, status="error", error="network unreachable")
                for channel in channels
            ]

        monkeypatch.setattr(research_service, "_run_channels", fake_failed)
        searched = client.post(
            f"/api/v1/research/issues/{issue['id']}/search", json={"keywords": ["failing channels"]}
        )
        assert searched.status_code == 200, searched.text
        body = searched.json()
        assert body["run"]["status"] == "failed"
        assert body["suggestion"]["status"] == "insufficient"
        assert "失败" in body["suggestion"]["rationale"]


@requires_db
def test_follow_up_ask_requires_model_configuration(monkeypatch) -> None:
    from app.core.config import settings

    monkeypatch.setattr(type(settings), "llm_configured", property(lambda self: False))

    with TestClient(app) as client:
        _register(client, "research_ask")
        workspace_id = _workspace(client, "Ask workspace")
        issue = client.post(
            f"/api/v1/workspaces/{workspace_id}/research/issues",
            json={"question": "Does any method solve dynamic SLAM?"},
        ).json()

        response = client.post(
            f"/api/v1/research/issues/{issue['id']}/ask",
            json={"question": "这些文献是否真的解决了动态场景？"},
        )
        assert response.status_code == 503, response.text
        error = response.json()["error"]
        assert error["code"] == "capability_unavailable"
        assert "未配置模型" in error["message"]
