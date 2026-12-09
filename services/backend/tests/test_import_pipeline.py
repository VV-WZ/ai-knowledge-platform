from __future__ import annotations

import hashlib
import uuid

from fastapi.testclient import TestClient

from app.main import app
from tests.conftest import requires_db
from tests.fixtures_documents import sample_pdf

PASSWORD = "Passw0rdAa1"


def _register(client: TestClient, prefix: str) -> dict:
    email = f"{prefix}_{uuid.uuid4().hex[:10]}@example.com"
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "display_name": prefix},
    )
    assert response.status_code == 201, response.text
    return response.json()["user"]


def _upload(client: TestClient, workspace_id: str, data: bytes, filename: str) -> dict:
    init = client.post(
        f"/api/v1/workspaces/{workspace_id}/uploads",
        json={
            "filename": filename,
            "mime": "application/pdf",
            "size_bytes": len(data),
            "purpose": "source",
        },
    )
    assert init.status_code == 201, init.text
    payload = init.json()
    put = client.put(
        payload["upload"]["url"], content=data, headers={"Content-Type": "application/pdf"}
    )
    assert put.status_code == 200, put.text
    complete = client.post(
        f"/api/v1/uploads/{payload['file']['id']}/complete",
        json={"sha256": hashlib.sha256(data).hexdigest()},
    )
    assert complete.status_code == 200, complete.text
    assert complete.json()["status"] == "ready"
    assert "storage_key" not in complete.json()
    return complete.json()


@requires_db
def test_upload_parse_query_and_cross_user_isolation() -> None:
    pdf = sample_pdf()
    with TestClient(app) as client:
        _register(client, "importer")
        cookie_a = client.cookies.get("sid")
        workspace = client.post(
            "/api/v1/workspaces", json={"name": "Paper workspace", "template": "paper"}
        )
        assert workspace.status_code == 201, workspace.text
        workspace_id = workspace.json()["id"]

        file = _upload(client, workspace_id, pdf, "attention.pdf")

        created = client.post(
            f"/api/v1/workspaces/{workspace_id}/sources",
            json={"file_id": file["id"], "type": "file", "title": "Attention Is All You Need"},
        )
        assert created.status_code == 201, created.text
        source = created.json()["source"]
        job_id = created.json()["job"]["id"]

        job = client.get(f"/api/v1/jobs/{job_id}")
        assert job.status_code == 200
        assert job.json()["status"] == "succeeded", job.text
        assert job.json()["progress"] == 100

        detail = client.get(f"/api/v1/sources/{source['id']}")
        assert detail.status_code == 200, detail.text
        body = detail.json()
        assert body["status"] == "ready"
        assert body["artifact"]["page_count"] == 1
        assert body["artifact"]["stats"]["references"] == 2
        assert body["span_count"] >= 5
        assert body["outline"][0]["title"] == "Attention Is All You Need"
        version_id = body["current_version"]["id"]

        artifact = client.get(f"/api/v1/source-versions/{version_id}/artifact")
        assert artifact.status_code == 200
        assert artifact.json()["status"] == "ready"

        spans = client.get(
            f"/api/v1/source-versions/{version_id}/spans", params={"limit": 100}
        )
        assert spans.status_code == 200, spans.text
        quotes = [item["quote"] or "" for item in spans.json()["items"]]
        assert any("Transformers replace recurrence" in quote for quote in quotes)
        assert any(item["locator"].get("page") == 1 for item in spans.json()["items"])

        download = client.get(f"/api/v1/sources/{source['id']}/download")
        assert download.status_code == 200
        assert download.content == pdf

        first_bytes = client.get(
            f"/api/v1/files/{file['id']}/content", headers={"Range": "bytes=0-9"}
        )
        assert first_bytes.status_code == 206
        assert len(first_bytes.content) == 10
        assert first_bytes.headers["content-range"].startswith("bytes 0-9/")

        # A corrupt PDF must fail loudly, not pretend success.
        broken = _upload(client, workspace_id, b"this is not a pdf", "broken.pdf")
        broken_source = client.post(
            f"/api/v1/workspaces/{workspace_id}/sources",
            json={"file_id": broken["id"], "type": "file", "title": "Broken"},
        )
        assert broken_source.status_code == 201
        broken_id = broken_source.json()["source"]["id"]
        broken_job = client.get(f"/api/v1/jobs/{broken_source.json()['job']['id']}").json()
        assert broken_job["status"] == "failed"
        assert broken_job["error"]["code"]
        broken_detail = client.get(f"/api/v1/sources/{broken_id}").json()
        assert broken_detail["status"] == "failed"
        assert broken_detail["error"]["code"]
        assert broken_detail["artifact"]["status"] == "failed"

        # Link/text import may create its own workspace when workspace_id is absent.
        auto = client.post(
            "/api/v1/sources",
            json={"type": "text", "title": "快速笔记", "text": "第一段内容。\n\n第二段内容。"},
        )
        assert auto.status_code == 201, auto.text
        auto_source = auto.json()["source"]
        auto_detail = client.get(f"/api/v1/sources/{auto_source['id']}").json()
        assert auto_detail["status"] == "ready"
        assert auto_detail["workspace_id"] != workspace_id
        listed = client.get("/api/v1/workspaces").json()
        assert auto_detail["workspace_id"] in {item["id"] for item in listed}

        # Cross-tenant access is uniformly 404.
        client.cookies.clear()
        _register(client, "intruder")
        bob_cookie = client.cookies.get("sid")
        bob_workspace = client.post(
            "/api/v1/workspaces", json={"name": "Bob workspace", "template": "free"}
        ).json()["id"]

        for url in (
            f"/api/v1/files/{file['id']}",
            f"/api/v1/sources/{source['id']}",
            f"/api/v1/source-versions/{version_id}",
            f"/api/v1/source-versions/{version_id}/artifact",
            f"/api/v1/source-versions/{version_id}/spans",
        ):
            denied = client.get(url, cookies={"sid": bob_cookie})
            assert denied.status_code == 404, (url, denied.text)

        steal = client.post(
            f"/api/v1/workspaces/{bob_workspace}/sources",
            json={"file_id": file["id"], "type": "file", "title": "stolen"},
            cookies={"sid": bob_cookie},
        )
        assert steal.status_code == 404
        assert steal.json()["error"]["code"] == "file_not_found"

        assert client.get(
            f"/api/v1/workspaces/{workspace_id}/sources", cookies={"sid": bob_cookie}
        ).status_code == 404

        # Alice still sees her data.
        assert client.get(
            f"/api/v1/sources/{source['id']}", cookies={"sid": cookie_a}
        ).status_code == 200


@requires_db
def test_unsupported_format_is_rejected_before_upload() -> None:
    with TestClient(app) as client:
        _register(client, "legacy")
        workspace_id = client.post(
            "/api/v1/workspaces", json={"name": "Legacy", "template": "free"}
        ).json()["id"]
        response = client.post(
            f"/api/v1/workspaces/{workspace_id}/uploads",
            json={"filename": "old.doc", "size_bytes": 10, "purpose": "source"},
        )
        assert response.status_code == 415
        assert response.json()["error"]["code"] == "unsupported_source_format"
