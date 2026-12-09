from __future__ import annotations

import uuid

import psycopg
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from tests.conftest import connect_kwargs, requires_db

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


def _create_notebook(client: TestClient, workspace_id: str) -> dict:
    response = client.post(
        f"/api/v1/workspaces/{workspace_id}/notebooks",
        json={"title": "MSRS 自动排版", "description": "真实资料收集验证"},
    )
    assert response.status_code == 201, response.text
    return response.json()


def _detail(client: TestClient, notebook_id: str) -> dict:
    response = client.get(f"/api/v1/notebooks/{notebook_id}")
    assert response.status_code == 200, response.text
    return response.json()


@requires_db
def test_notebook_collect_edit_reorder_search_export() -> None:
    with TestClient(app) as client:
        _register(client, "notekeeper")
        workspace_id = _workspace(client, "Notebook workspace")
        notebook = _create_notebook(client, workspace_id)
        notebook_id = notebook["id"]

        detail = _detail(client, notebook_id)
        assert detail["entry_count"] == 0
        assert len(detail["pages"]) == 1
        page_id = detail["pages"][0]["id"]

        collected = client.post(
            f"/api/v1/notebooks/{notebook_id}/collect",
            json={
                "target": {"page_id": page_id, "position": "end"},
                "items": [
                    {
                        "type": "note",
                        "content": {
                            "title": "我的理解",
                            "markdown": "MSRS-SLAM 先做 3D-3D 初始对齐，再用 GICP 稠密细化。",
                        },
                        "tags": ["SLAM", "理解"],
                    }
                ],
            },
        )
        assert collected.status_code == 200, collected.text
        body = collected.json()
        assert len(body["created_blocks"]) == 1
        block = body["created_blocks"][0]
        assert block["block_type"] == "note"
        assert block["recipe"] == "summary_card"
        assert block["tags"] == ["SLAM", "理解"]

        divider = client.post(
            f"/api/v1/notebook-pages/{page_id}/blocks",
            json={
                "block_type": "divider",
                "title": "复习分隔线",
                "content": {},
                "tags": [],
            },
        )
        assert divider.status_code == 201, divider.text

        tagged = client.patch(
            f"/api/v1/note-blocks/{block['id']}",
            json={
                "title": "3D-3D 初始对齐",
                "tags": ["SLAM", "初始对齐"],
                "content": {
                    **block["content"],
                    "annotation": "和 GICP 的区别是：前者只做初始位姿。",
                },
            },
        )
        assert tagged.status_code == 200, tagged.text
        assert tagged.json()["title"] == "3D-3D 初始对齐"

        detail = _detail(client, notebook_id)
        assert detail["entry_count"] == 2
        assert "SLAM" in detail["tags"]
        dividers = [item for item in detail["toc"] if item["key"] == "divider"]
        assert dividers and len(dividers[0]["block_ids"]) == 1

        block_ids = [item["id"] for item in sorted(detail["blocks"], key=lambda x: x["order_index"])]
        reordered = client.post(
            f"/api/v1/notebook-pages/{page_id}/blocks/reorder",
            json={"block_ids": list(reversed(block_ids))},
        )
        assert reordered.status_code == 200, reordered.text
        assert [item["id"] for item in reordered.json()] == list(reversed(block_ids))

        search = client.get(
            f"/api/v1/notebooks/{notebook_id}/search", params={"q": "GICP"}
        )
        assert search.status_code == 200, search.text
        assert search.json()["total"] >= 1

        exported = client.post(
            f"/api/v1/notebooks/{notebook_id}/export", json={"format": "markdown"}
        )
        assert exported.status_code == 200, exported.text
        markdown = exported.json()["content"]
        assert "# MSRS 自动排版" in markdown
        assert "3D-3D 初始对齐" in markdown
        assert "## 目录" in markdown


@requires_db
def test_notebook_is_private_between_users_in_same_workspace() -> None:
    with TestClient(app) as client:
        user_a = _register(client, "notebook-owner")
        workspace_id = _workspace(client, "Shared notebook workspace")
        notebook = _create_notebook(client, workspace_id)
        notebook_id = notebook["id"]

        user_b = _register(client, "notebook-other")

        owner_kwargs = connect_kwargs(settings.database_url)
        with psycopg.connect(**owner_kwargs) as owner:
            owner.execute(
                "INSERT INTO workspace_members (workspace_id, user_id, role) "
                "VALUES (%s, %s, 'editor') ON CONFLICT DO NOTHING",
                (workspace_id, user_b["id"]),
            )
            owner.commit()

        # User B is a member of the same workspace but must not see A's notebook.
        hidden = client.get(f"/api/v1/notebooks/{notebook_id}")
        assert hidden.status_code == 404, hidden.text

        listing = client.get(f"/api/v1/workspaces/{workspace_id}/notebooks")
        assert listing.status_code == 200, listing.text
        assert notebook_id not in {item["id"] for item in listing.json()}
        assert user_a["id"] != user_b["id"]
