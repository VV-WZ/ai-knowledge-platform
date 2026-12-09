from __future__ import annotations

import uuid

from fastapi.testclient import TestClient

from app.main import app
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


@requires_db
def test_auth_workspace_and_cross_tenant_isolation() -> None:
    with TestClient(app) as client:
        user_a = _register(client, "alice")
        cookie_a = client.cookies.get("sid")

        created = client.post(
            "/api/v1/workspaces",
            json={"name": "Integration workspace", "template": "paper"},
        )
        assert created.status_code == 201, created.text
        workspace_id = created.json()["id"]

        listing = client.get("/api/v1/workspaces")
        assert listing.status_code == 200
        assert [item["id"] for item in listing.json()] == [workspace_id]

        activity = client.get("/api/v1/users/me/recent-activity")
        assert activity.status_code == 200
        assert activity.json() == {"items": []}

        client.cookies.clear()
        _register(client, "bob")
        cookie_b = client.cookies.get("sid")

        denied = client.get(f"/api/v1/workspaces/{workspace_id}", cookies={"sid": cookie_b})
        assert denied.status_code == 404
        assert denied.json()["error"]["code"] == "workspace_not_found"

        allowed = client.get(f"/api/v1/workspaces/{workspace_id}", cookies={"sid": cookie_a})
        assert allowed.status_code == 200
        assert allowed.json()["owner_id"] == user_a["id"]


@requires_db
def test_contract_endpoints_and_sandbox_degradation() -> None:
    with TestClient(app) as client:
        _register(client, "carol")
        workspace = client.post(
            "/api/v1/workspaces", json={"name": "Contract workspace", "template": "free"}
        )
        workspace_id = workspace.json()["id"]

        channels = client.get("/api/v1/channels")
        assert channels.status_code == 200
        assert {item["channel"] for item in channels.json()} >= {"feishu", "telegram"}
        assert channels.json()[0]["scopes_schema"]["qa_read"] is True

        templates = client.get("/api/v1/deck-templates")
        assert templates.status_code == 200
        assert len(templates.json()) >= 8

        engines = client.get("/api/v1/simulation-engine-capabilities")
        assert engines.status_code == 200
        assert {item["engine"] for item in engines.json()} >= {"python", "container"}

        simulation = client.post(
            f"/api/v1/workspaces/{workspace_id}/simulations",
            json={"title": "blocked run", "engine": "python"},
        )
        assert simulation.status_code == 503
        assert simulation.json()["error"]["code"] == "capability_unavailable"
