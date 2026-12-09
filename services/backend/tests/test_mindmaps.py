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


def _workspace(client: TestClient, name: str) -> str:
    response = client.post("/api/v1/workspaces", json={"name": name, "template": "paper"})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def _graph(client: TestClient, map_id: str) -> dict:
    response = client.get(f"/api/v1/mindmaps/{map_id}/graph")
    assert response.status_code == 200, response.text
    return response.json()


def _node(client: TestClient, graph: dict, title: str) -> dict:
    for node in graph["nodes"]:
        if node["title"] == title:
            return node
    raise AssertionError(f"node {title!r} not found in {[n['title'] for n in graph['nodes']]}")


@requires_db
def test_mindmap_editing_workflow() -> None:
    with TestClient(app) as client:
        _register(client, "mapper")
        workspace_id = _workspace(client, "Mindmap workspace")

        empty = client.get(f"/api/v1/workspaces/{workspace_id}/mindmaps")
        assert empty.status_code == 200, empty.text
        assert empty.json() == []

        created = client.post(
            f"/api/v1/workspaces/{workspace_id}/mindmaps",
            json={"title": "Attention 结构", "layout": "structured"},
        )
        assert created.status_code == 201, created.text
        mindmap = created.json()
        map_id = mindmap["id"]
        assert mindmap["node_count"] == 1
        assert mindmap["version"] == 1

        graph = _graph(client, map_id)
        assert graph["version"] == 1
        assert graph["latest_revision_no"] == 1
        root = graph["nodes"][0]
        assert root["node_type"] == "center"
        assert root["title"] == "Attention 结构"

        child_response = client.post(
            f"/api/v1/mindmaps/{map_id}/nodes",
            json={
                "parent_id": root["id"],
                "node_type": "concept",
                "title": "缩放点积注意力",
                "content": "用 1/sqrt(d_k) 控制点积方差",
                "style": {
                    "color": "signal",
                    "tags": ["注意力"],
                    "link": "https://arxiv.org/abs/1706.03762",
                },
            },
        )
        assert child_response.status_code == 200, child_response.text
        graph = child_response.json()
        assert graph["version"] == 2
        child = _node(client, graph, "缩放点积注意力")
        assert child["color"] == "signal"
        assert child["tags"] == ["注意力"]
        assert child["link"].startswith("https://arxiv.org")

        listed = client.get(f"/api/v1/workspaces/{workspace_id}/mindmaps")
        assert listed.status_code == 200, listed.text
        assert listed.json()[0]["node_count"] == 2
        assert listed.json()[0]["edge_count"] == 0

        detail_update = client.patch(
            f"/api/v1/nodes/{child['id']}",
            json={
                "title": "缩放点积注意力（Scaled Dot-Product）",
                "content": "QK^T/sqrt(d_k)，再 softmax",
                "collapsed": True,
                "color": "iris",
                "tags": ["注意力", "核心"],
                "link": "https://example.com/attention",
            },
            headers={"If-Match": str(graph["version"])},
        )
        assert detail_update.status_code == 200, detail_update.text
        graph = detail_update.json()
        child = _node(client, graph, "缩放点积注意力（Scaled Dot-Product）")
        assert child["collapsed"] is True
        assert child["color"] == "iris"
        assert child["tags"] == ["注意力", "核心"]
        assert child["content"].startswith("QK^T")

        grand_response = client.post(
            f"/api/v1/mindmaps/{map_id}/nodes",
            json={"parent_id": child["id"], "title": "Softmax", "node_type": "process"},
        )
        assert grand_response.status_code == 200, grand_response.text
        graph = grand_response.json()
        grandchild = _node(client, graph, "Softmax")

        edge_response = client.post(
            f"/api/v1/mindmaps/{map_id}/edges",
            json={
                "from_node_id": root["id"],
                "to_node_id": grandchild["id"],
                "relation_type": "prerequisite",
                "label": "前置知识",
                "style": {"color": "amber"},
            },
        )
        assert edge_response.status_code == 200, edge_response.text
        graph = edge_response.json()
        assert len(graph["edges"]) == 1
        assert graph["edges"][0]["label"] == "前置知识"

        duplicate = client.post(
            f"/api/v1/mindmaps/{map_id}/edges",
            json={
                "from_node_id": root["id"],
                "to_node_id": grandchild["id"],
                "relation_type": "prerequisite",
            },
        )
        assert duplicate.status_code == 409
        assert duplicate.json()["error"]["code"] == "edge_exists"

        moved = client.post(
            f"/api/v1/nodes/{grandchild['id']}/move",
            json={"parent_id": root["id"], "order_index": 0},
            headers={"If-Match": str(graph["version"])},
        )
        assert moved.status_code == 200, moved.text
        graph = moved.json()
        grandchild = _node(client, graph, "Softmax")
        assert grandchild["parent_id"] == root["id"]

        cycle = client.post(
            f"/api/v1/nodes/{root['id']}/move",
            json={"parent_id": grandchild["id"]},
            headers={"If-Match": str(graph["version"])},
        )
        assert cycle.status_code == 422
        assert cycle.json()["error"]["code"] == "cycle_detected"

        conflict = client.patch(
            f"/api/v1/nodes/{child['id']}",
            json={"title": "过期写入"},
            headers={"If-Match": "1"},
        )
        assert conflict.status_code == 409
        assert conflict.json()["error"]["code"] == "version_conflict"
        assert conflict.json()["error"]["details"]["current_version"] == graph["version"]

        revisions = client.get(f"/api/v1/mindmaps/{map_id}/revisions")
        assert revisions.status_code == 200, revisions.text
        revision_items = revisions.json()["items"]
        assert revision_items[0]["revision_no"] == graph["latest_revision_no"]
        assert revision_items[0]["node_count"] == len(graph["nodes"])
        root_only_revision = min(item["revision_no"] for item in revision_items)

        full_restore = client.post(
            f"/api/v1/mindmaps/{map_id}/revert",
            json={"revision_no": revision_items[0]["revision_no"]},
            headers={"If-Match": str(graph["version"])},
        )
        assert full_restore.status_code == 200, full_restore.text
        restored_graph = full_restore.json()
        assert len(restored_graph["nodes"]) == len(graph["nodes"])
        restored_child = _node(client, restored_graph, child["title"])
        assert restored_child["parent_id"] == root["id"]
        assert restored_graph["version"] > graph["version"]

        reverted = client.post(
            f"/api/v1/mindmaps/{map_id}/revert",
            json={"revision_no": root_only_revision},
            headers={"If-Match": str(restored_graph["version"])},
        )
        assert reverted.status_code == 200, reverted.text
        reverted_graph = reverted.json()
        assert len(reverted_graph["nodes"]) == 1
        assert reverted_graph["nodes"][0]["id"] == root["id"]
        assert reverted_graph["version"] > restored_graph["version"]

        generated = client.post(f"/api/v1/mindmaps/{map_id}/generate")
        assert generated.status_code == 503
        assert generated.json()["error"]["code"] == "capability_unavailable"

        exported = client.post(f"/api/v1/mindmaps/{map_id}/export")
        assert exported.status_code == 501
        assert exported.json()["error"]["code"] == "not_implemented"

        proposals = client.get(f"/api/v1/workspaces/{workspace_id}/proposals")
        assert proposals.status_code == 501
        assert proposals.json()["error"]["code"] == "not_implemented"


@requires_db
def test_mindmap_delete_batch_and_isolation() -> None:
    with TestClient(app) as client:
        _register(client, "mapowner")
        workspace_id = _workspace(client, "Delete workspace")
        created = client.post(
            f"/api/v1/workspaces/{workspace_id}/mindmaps",
            json={"title": "删除测试"},
        )
        assert created.status_code == 201, created.text
        map_id = created.json()["id"]
        graph = _graph(client, map_id)
        root = graph["nodes"][0]

        branch = client.post(
            f"/api/v1/mindmaps/{map_id}/nodes",
            json={"parent_id": root["id"], "title": "分支 A"},
        )
        assert branch.status_code == 200, branch.text
        graph = branch.json()
        branch_node = _node(client, graph, "分支 A")

        leaf = client.post(
            f"/api/v1/mindmaps/{map_id}/nodes",
            json={"parent_id": branch_node["id"], "title": "叶子 B"},
        )
        assert leaf.status_code == 200, leaf.text
        graph = leaf.json()
        leaf_node = _node(client, graph, "叶子 B")

        reparented = client.delete(
            f"/api/v1/nodes/{branch_node['id']}",
            params={"reparent": "true"},
            headers={"If-Match": str(graph["version"])},
        )
        assert reparented.status_code == 200, reparented.text
        graph = reparented.json()
        leaf_node = _node(client, graph, "叶子 B")
        assert leaf_node["parent_id"] == root["id"]
        assert all(node["id"] != branch_node["id"] for node in graph["nodes"])

        batch = client.post(
            f"/api/v1/mindmaps/{map_id}/batch",
            json={
                "version": graph["version"],
                "operations": [
                    {
                        "op": "add_node",
                        "temp_id": "tmp-1",
                        "parent_id": root["id"],
                        "title": "批量节点",
                    },
                    {
                        "op": "add_edge",
                        "from": root["id"],
                        "to": "tmp-1",
                        "relation_type": "related_to",
                    },
                ],
            },
        )
        assert batch.status_code == 200, batch.text
        graph = batch.json()
        batch_node = _node(client, graph, "批量节点")
        assert graph["temp_ids"]["tmp-1"] == batch_node["id"]
        assert any(edge["to_node_id"] == batch_node["id"] for edge in graph["edges"])

        cascade = client.delete(
            f"/api/v1/nodes/{leaf_node['id']}",
            headers={"If-Match": str(graph["version"])},
        )
        assert cascade.status_code == 200, cascade.text

        cookie_owner = client.cookies.get("sid")
        client.cookies.clear()
        _register(client, "mapintruder")
        denied = client.get(f"/api/v1/mindmaps/{map_id}/graph")
        assert denied.status_code == 404
        assert denied.json()["error"]["code"] == "mindmap_not_found"

        allowed = client.get(f"/api/v1/mindmaps/{map_id}/graph", cookies={"sid": cookie_owner})
        assert allowed.status_code == 200, allowed.text

        removed = client.delete(f"/api/v1/mindmaps/{map_id}", cookies={"sid": cookie_owner})
        assert removed.status_code == 204
        missing = client.get(f"/api/v1/mindmaps/{map_id}/graph", cookies={"sid": cookie_owner})
        assert missing.status_code == 404
