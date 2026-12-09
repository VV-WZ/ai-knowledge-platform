from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app


def test_healthz() -> None:
    with TestClient(app) as client:
        response = client.get("/healthz")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.headers["X-Request-Id"].startswith("req_")


def test_openapi_exposes_contract_surface() -> None:
    schema = app.openapi()
    paths = schema["paths"]
    assert "/api/v1/users/me/recent-activity" in paths
    assert "/api/v1/pages/{page_id}/favorite" in paths
    assert "/api/v1/deck-templates" in paths
    assert "/api/v1/simulation-engine-capabilities" in paths
    assert "/api/v1/channels" in paths


def test_contract_schemas_include_new_fields() -> None:
    schema = app.openapi()
    components = schema["components"]["schemas"]
    assert "favorite" in components["PageOut"]["properties"]
    assert "is_custom" in components["DatasetOut"]["properties"]
    scopes = components["ChannelScopes"]["properties"]
    assert {"qa_read", "qa_write", "notebook_read", "notebook_write", "research_trigger"} <= set(
        scopes
    )
