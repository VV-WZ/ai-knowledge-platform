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
    return complete.json()


def _paper_workspace(client: TestClient) -> tuple[dict, str, str, str]:
    _register(client, "deck_owner")
    workspace = client.post(
        "/api/v1/workspaces", json={"name": "Deck workspace", "template": "paper"}
    )
    assert workspace.status_code == 201, workspace.text
    workspace_id = workspace.json()["id"]
    file = _upload(client, workspace_id, sample_pdf(), "attention.pdf")
    created = client.post(
        f"/api/v1/workspaces/{workspace_id}/sources",
        json={"file_id": file["id"], "type": "file", "title": "Attention Is All You Need"},
    )
    assert created.status_code == 201, created.text
    source = created.json()["source"]
    detail = client.get(f"/api/v1/sources/{source['id']}")
    assert detail.status_code == 200, detail.text
    version_id = detail.json()["current_version"]["id"]
    return source, workspace_id, version_id, detail.json()["current_version"]["id"]


@requires_db
def test_generate_read_and_edit_deck() -> None:
    with TestClient(app) as client:
        source, workspace_id, version_id, _ = _paper_workspace(client)

        generated = client.post(
            f"/api/v1/workspaces/{workspace_id}/decks",
            json={"source_id": source["id"], "source_version_id": version_id},
        )
        assert generated.status_code == 201, generated.text
        deck = generated.json()
        assert deck["status"] == "ready"
        assert deck["source_version_id"] == version_id
        assert deck["page_count"] >= 3
        assert deck["evidence_count"] > 0

        pages = client.get(f"/api/v1/decks/{deck['id']}/pages")
        assert pages.status_code == 200, pages.text
        body = pages.json()
        assert len(body["pages"]) == deck["page_count"]
        assert body["pages"][0]["page_type"] == "cover"
        assert body["deck"]["page_count"] == len(body["pages"])

        all_blocks = [block for page in body["pages"] for block in page["blocks"]]
        kinds = {block["type"] for block in all_blocks}
        assert {"heading", "text", "quote"} <= kinds
        assert any(block["source_span"] for block in all_blocks)
        assert any(
            block["source_span"] and block["source_span"]["locator"].get("page")
            for block in all_blocks
        )
        cited = next(block for block in all_blocks if block["source_span"])
        span = client.get(f"/api/v1/source-spans/{cited['source_span']['id']}")
        assert span.status_code == 200
        assert span.json()["id"] == cited["source_span"]["id"]

        first_page = body["pages"][0]
        fav = client.post(f"/api/v1/pages/{first_page['id']}/favorite")
        assert fav.status_code == 200
        assert fav.json()["favorite"] is True
        refreshed = client.get(f"/api/v1/pages/{first_page['id']}").json()
        assert refreshed["favorite"] is True
        deck_after_fav = client.get(f"/api/v1/decks/{deck['id']}").json()
        assert deck_after_fav["favorite_count"] == 1

        comment = client.post(
            f"/api/v1/pages/{first_page['id']}/comments",
            json={"content": "先从标题与摘要读起", "block_id": first_page["blocks"][0]["id"]},
        )
        assert comment.status_code == 201, comment.text
        comments = client.get(f"/api/v1/pages/{first_page['id']}/comments")
        assert comments.status_code == 200
        assert comments.json()[0]["content"] == "先从标题与摘要读起"
        patched_comment = client.patch(
            f"/api/v1/comments/{comment.json()['id']}", json={"status": "resolved"}
        )
        assert patched_comment.status_code == 200
        assert patched_comment.json()["status"] == "resolved"

        last_page = body["pages"][-1]
        progress = client.post(
            f"/api/v1/decks/{deck['id']}/progress", json={"page_id": last_page["id"]}
        )
        assert progress.status_code == 200, progress.text
        assert progress.json()["page_index"] == len(body["pages"]) - 1
        assert progress.json()["percent"] == 100
        assert client.get(f"/api/v1/decks/{deck['id']}/progress").json()["page_id"] == last_page["id"]

        # Edit title with optimistic concurrency, then verify revision history and revert.
        edit = client.patch(
            f"/api/v1/pages/{first_page['id']}",
            json={"title": "封面（已编辑）", "version": first_page["version"]},
        )
        assert edit.status_code == 200, edit.text
        edited = edit.json()
        assert edited["title"] == "封面（已编辑）"
        assert edited["version"] == first_page["version"] + 1
        revisions = client.get(f"/api/v1/pages/{first_page['id']}/revisions")
        assert revisions.status_code == 200
        assert len(revisions.json()["items"]) >= 2

        stale = client.patch(
            f"/api/v1/pages/{first_page['id']}",
            json={"title": "过期写入", "version": first_page["version"]},
        )
        assert stale.status_code == 409

        reverted = client.post(
            f"/api/v1/pages/{first_page['id']}/revert",
            json={"revision_no": revisions.json()["items"][-1]["revision_no"]},
        )
        assert reverted.status_code == 200, reverted.text
        assert reverted.json()["title"] == first_page["title"]

        # Replace blocks and keep evidence links; then patch a block.
        replace = client.put(
            f"/api/v1/pages/{first_page['id']}/blocks",
            json={
                "version": reverted.json()["version"],
                "blocks": [
                    {
                        "type": "text",
                        "content": {"markdown": "人工编辑的首块正文", "page": 1},
                        "layout": {"span": 12},
                        "source_span_id": cited["source_span"]["id"],
                    }
                ],
            },
        )
        assert replace.status_code == 200, replace.text
        assert replace.json()["evidence_count"] == 1
        block_id = replace.json()["blocks"][0]["id"]
        patched_block = client.patch(
            f"/api/v1/blocks/{block_id}",
            json={"content": {"markdown": "更新后的块", "page": 1}},
        )
        assert patched_block.status_code == 200
        assert patched_block.json()["blocks"][0]["content"]["markdown"] == "更新后的块"

        # Page-level regeneration keeps a new revision snapshot.
        regen = client.post(f"/api/v1/pages/{first_page['id']}/regenerate")
        assert regen.status_code == 200, regen.text
        assert regen.json()["page"]["version"] > replace.json()["version"]
        revisions_after = client.get(f"/api/v1/pages/{first_page['id']}/revisions")
        assert len(revisions_after.json()["items"]) >= 3

        # Whole-deck regeneration from the same real source version.
        regenerated = client.post(
            f"/api/v1/decks/{deck['id']}/generate",
            json={"source_version_id": version_id},
        )
        assert regenerated.status_code == 200, regenerated.text
        assert regenerated.json()["page_count"] >= 3


@requires_db
def test_cross_user_isolation_for_decks_pages_comments_progress() -> None:
    with TestClient(app) as client:
        source, workspace_id, version_id, _ = _paper_workspace(client)
        owner_cookie = client.cookies.get("sid")
        deck = client.post(
            f"/api/v1/workspaces/{workspace_id}/decks",
            json={"source_id": source["id"], "source_version_id": version_id},
        ).json()
        pages = client.get(f"/api/v1/decks/{deck['id']}/pages").json()["pages"]
        page_id = pages[0]["id"]
        block_id = pages[0]["blocks"][0]["id"]
        span_id = next(
            block["source_span_id"] for block in pages[0]["blocks"] if block["source_span_id"]
        )

        client.cookies.clear()
        _register(client, "deck_intruder")
        intruder_cookie = client.cookies.get("sid")

        assert client.get(f"/api/v1/decks/{deck['id']}").status_code == 404
        assert client.get(f"/api/v1/decks/{deck['id']}/pages").status_code == 404
        assert client.get(f"/api/v1/pages/{page_id}").status_code == 404
        assert client.get(f"/api/v1/pages/{page_id}/comments").status_code == 404
        assert client.get(f"/api/v1/source-spans/{span_id}").status_code == 404
        assert client.get(f"/api/v1/source-spans/{span_id}/image").status_code == 404
        assert (
            client.post(
                f"/api/v1/pages/{page_id}/comments", json={"content": "越权批注"}
            ).status_code
            == 404
        )
        assert client.post(f"/api/v1/pages/{page_id}/favorite").status_code == 404
        assert (
            client.post(
                f"/api/v1/decks/{deck['id']}/progress", json={"page_id": page_id}
            ).status_code
            == 404
        )
        assert (
            client.post(f"/api/v1/decks/{deck['id']}/generate", json={}).status_code == 404
        )
        assert (
            client.patch(
                f"/api/v1/pages/{page_id}", json={"title": "hacked"}
            ).status_code
            == 404
        )
        assert (
            client.put(
                f"/api/v1/pages/{page_id}/blocks", json={"blocks": []}
            ).status_code
            == 404
        )
        assert (
            client.patch(
                f"/api/v1/blocks/{block_id}", json={"content": {"markdown": "x"}}
            ).status_code
            == 404
        )

        # Owner still works after the intruder was rejected.
        owner_pages = client.get(
            f"/api/v1/decks/{deck['id']}/pages", cookies={"sid": owner_cookie}
        )
        assert owner_pages.status_code == 200
        assert owner_pages.json()["deck"]["id"] == deck["id"]
