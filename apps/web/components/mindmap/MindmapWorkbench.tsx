"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { clientApi } from "@/lib/client-api";
import type {
  Deck,
  Mindmap,
  MindmapEdge,
  MindmapGraph,
  MindmapNode,
  MindmapRevision,
  SourceSummary,
} from "@/lib/contracts";
import { MindmapCanvas, type CanvasHandle } from "@/components/mindmap/MindmapCanvas";
import { NodeInspector } from "@/components/mindmap/NodeInspector";
import { RELATION_LABELS } from "@/components/mindmap/layout";
import { NotebookDock } from "@/components/notebook/NotebookDock";
import { useNotebookCollect } from "@/components/notebook/useNotebookCollect";
import type { Notebook } from "@/lib/contracts";
import { NOTE_DRAG_MIME } from "@/lib/notebook";

type Props = {
  workspaceId: string;
  initialMaps: Mindmap[];
  initialMapId: string | null;
  initialGraph: MindmapGraph | null;
  initialError?: string;
  initialNotebooks: Notebook[];
  initialNodeId?: string | null;
};

type SaveState = "saved" | "saving" | "error";

const RELATIONS = Object.keys(RELATION_LABELS);

export function MindmapWorkbench({
  workspaceId,
  initialMaps,
  initialMapId,
  initialGraph,
  initialError,
  initialNotebooks,
  initialNodeId,
}: Props) {
  const notebookCollect = useNotebookCollect(workspaceId, initialNotebooks);
  const [maps, setMaps] = useState<Mindmap[]>(initialMaps);
  const [mapId, setMapId] = useState<string | null>(initialMapId);
  const [graph, setGraph] = useState<MindmapGraph | null>(initialGraph);
  const graphRef = useRef<MindmapGraph | null>(initialGraph);
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (!initialGraph) return null;
    if (initialNodeId && initialGraph.nodes.some((node) => node.id === initialNodeId)) {
      return initialNodeId;
    }
    const root = initialGraph.nodes.find((node) => node.parent_id === null);
    return root?.id ?? initialGraph.nodes[0]?.id ?? null;
  });
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [mode, setMode] = useState<"structured" | "free">(
    initialGraph?.map.layout === "free" ? "free" : "structured",
  );
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError ?? "");
  const [zoom, setZoom] = useState(1);
  const [edgeMode, setEdgeMode] = useState(false);
  const [edgeFromId, setEdgeFromId] = useState<string | null>(null);
  const [pendingEdge, setPendingEdge] = useState<{ from: string; to: string } | null>(
    null,
  );
  const [showHistory, setShowHistory] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [revisions, setRevisions] = useState<MindmapRevision[]>([]);
  const [revisionLoading, setRevisionLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(initialMaps.length === 0);
  const [newTitle, setNewTitle] = useState("");
  const [notice, setNotice] = useState("");
  const [generateOpen, setGenerateOpen] = useState(false);
  const [generateKind, setGenerateKind] = useState<"source" | "deck">("source");
  const [generateId, setGenerateId] = useState("");
  const [generateOptions, setGenerateOptions] = useState<{
    sources: SourceSummary[];
    decks: Deck[];
  } | null>(null);
  const [generateLoading, setGenerateLoading] = useState(false);
  const [generating, setGenerating] = useState(false);

  const canvasRef = useRef<CanvasHandle | null>(null);
  const flushInspectorRef = useRef<(() => Promise<unknown>) | null>(null);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const seqRef = useRef(0);
  const undoRef = useRef<number[]>([]);
  const redoRef = useRef<number[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);

  const applyGraph = useCallback((next: MindmapGraph) => {
    graphRef.current = next;
    setGraph(next);
    setMode(next.map.layout === "free" ? "free" : "structured");
    setMaps((previous) =>
      previous.map((item) => (item.id === next.map.id ? next.map : item)),
    );
    setSelectedId((current) => {
      if (current && next.nodes.some((node) => node.id === current)) return current;
      const root = next.nodes.find((node) => node.parent_id === null);
      return root?.id ?? next.nodes[0]?.id ?? null;
    });
    setSelectedEdgeId((current) =>
      current && next.edges.some((edge) => edge.id === current) ? current : null,
    );
  }, []);

  const syncHistoryButtons = useCallback(() => {
    setUndoCount(undoRef.current.length);
    setRedoCount(redoRef.current.length);
  }, []);

  const flushPending = useCallback(async () => {
    if (flushInspectorRef.current) await flushInspectorRef.current();
  }, []);

  const registerInspectorFlush = useCallback(
    (flush: (() => Promise<unknown>) | null) => {
      flushInspectorRef.current = flush;
    },
    [],
  );

  const reloadGraph = useCallback(
    async (targetId: string) => {
      const response = await clientApi<MindmapGraph>(
        `/api/v1/mindmaps/${targetId}/graph`,
      );
      if (response.ok) {
        applyGraph(response.data);
        setMode(response.data.map.layout === "free" ? "free" : "structured");
        setError("");
      } else {
        setError(response.error);
        setSaveState("error");
      }
      return response;
    },
    [applyGraph],
  );

  useEffect(() => {
    if (initialGraph) {
      graphRef.current = initialGraph;
      return;
    }
    if (initialMapId) {
      void reloadGraph(initialMapId);
    }
  }, [initialGraph, initialMapId, reloadGraph]);

  const enqueue = useCallback(
    (path: string, method: string, body?: unknown) => {
      const seq = ++seqRef.current;
      setBusy(true);
      setSaveState("saving");
      const run = queueRef.current.then(async (): Promise<MindmapGraph | null> => {
        const current = graphRef.current;
        if (!current) return null;
        const response = await clientApi<MindmapGraph>(path, {
          method,
          headers: { "If-Match": String(current.version) },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (!response.ok) {
          setSaveState("error");
          setError(
            response.code === "version_conflict"
              ? `${response.error}（已尝试刷新最新版本）`
              : response.error,
          );
          if (response.code === "version_conflict") {
            await reloadGraph(current.map.id);
          }
          return null;
        }
        undoRef.current.push(current.latest_revision_no);
        redoRef.current = [];
        syncHistoryButtons();
        applyGraph(response.data);
        setSaveState("saved");
        setError("");
        return response.data;
      });
      queueRef.current = run.then(
        () => {
          if (seq === seqRef.current) setBusy(false);
        },
        () => {
          if (seq === seqRef.current) setBusy(false);
        },
      );
      return run;
    },
    [applyGraph, reloadGraph, syncHistoryButtons],
  );

  const selectedNode = useMemo(
    () => graph?.nodes.find((node) => node.id === selectedId) ?? null,
    [graph, selectedId],
  );
  const selectedEdge = useMemo(
    () => graph?.edges.find((edge) => edge.id === selectedEdgeId) ?? null,
    [graph, selectedEdgeId],
  );

  const searchHits = useMemo(() => {
    const text = query.trim().toLowerCase();
    if (!text || !graph) return new Set<string>();
    return new Set(
      graph.nodes
        .filter((node) => {
          const haystack = [
            node.title,
            node.content ?? "",
            (node.tags ?? []).join(" "),
            node.node_type,
          ]
            .join(" ")
            .toLowerCase();
          return haystack.includes(text);
        })
        .map((node) => node.id),
    );
  }, [graph, query]);

  const searchResults = useMemo(() => {
    if (!graph || !query.trim()) return [];
    return graph.nodes.filter((node) => searchHits.has(node.id)).slice(0, 8);
  }, [graph, query, searchHits]);

  const switchMap = useCallback(
    async (nextId: string) => {
      await flushPending();
      setMapId(nextId);
      setSelectedId(null);
      setSelectedEdgeId(null);
      setEditingId(null);
      setEdgeMode(false);
      setEdgeFromId(null);
      setShowHistory(false);
      setQuery("");
      undoRef.current = [];
      redoRef.current = [];
      syncHistoryButtons();
      setBusy(true);
      setSaveState("saving");
      const response = await clientApi<MindmapGraph>(`/api/v1/mindmaps/${nextId}/graph`);
      setBusy(false);
      if (response.ok) {
        applyGraph(response.data);
        setMode(response.data.map.layout === "free" ? "free" : "structured");
        setSaveState("saved");
        setError("");
      } else {
        setSaveState("error");
        setError(response.error);
      }
    },
    [applyGraph, flushPending, syncHistoryButtons],
  );

  const createMap = useCallback(async () => {
    const title = newTitle.trim();
    if (!title) return;
    setBusy(true);
    const response = await clientApi<Mindmap>(
      `/api/v1/workspaces/${workspaceId}/mindmaps`,
      { method: "POST", body: JSON.stringify({ title, layout: mode }) },
    );
    setBusy(false);
    if (!response.ok) {
      setError(response.error);
      setSaveState("error");
      return;
    }
    setMaps((previous) => [response.data, ...previous]);
    setCreateOpen(false);
    setNewTitle("");
    setNotice(`已创建导图「${response.data.title}」`);
    await switchMap(response.data.id);
  }, [mode, newTitle, switchMap, workspaceId]);

  const openGenerate = useCallback(async () => {
    setGenerateOpen(true);
    setError("");
    if (generateOptions) return;
    setGenerateLoading(true);
    const [sourcesResponse, decksResponse] = await Promise.all([
      clientApi<{ items: SourceSummary[] }>(
        `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/sources?limit=100`,
      ),
      clientApi<Deck[]>(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/decks`),
    ]);
    setGenerateLoading(false);
    if (!sourcesResponse.ok) {
      setError(sourcesResponse.error);
      return;
    }
    setGenerateOptions({
      sources: sourcesResponse.data.items,
      decks: decksResponse.ok ? decksResponse.data : [],
    });
  }, [generateOptions, workspaceId]);

  const runGenerate = useCallback(async () => {
    const current = graphRef.current;
    if (!current || !generateId) return;
    await flushPending();
    setGenerating(true);
    setError("");
    const body =
      generateKind === "deck" ? { deck_id: generateId } : { source_id: generateId };
    const response = await clientApi<{
      graph: MindmapGraph | null;
      generation?: { generated_nodes: number; strategy: string; warnings?: string[] };
    }>(`/api/v1/mindmaps/${current.map.id}/generate`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    setGenerating(false);
    if (!response.ok) {
      setError(response.error);
      setSaveState("error");
      return;
    }
    if (response.data.graph) {
      applyGraph(response.data.graph);
    } else {
      // Generation only returns counts; the graph is one more (cheap) read.
      await reloadGraph(current.map.id);
    }
    setGenerateOpen(false);
    setGenerateId("");
    const created = response.data.generation?.generated_nodes ?? 0;
    const warning = response.data.generation?.warnings?.[0];
    setNotice(
      created > 0
        ? `已从${generateKind === "deck" ? "解读页" : "资料原文"}生成 ${created} 个节点，节点均带真实原文定位`
        : warning ?? "没有可生成的节点",
    );
  }, [applyGraph, flushPending, generateId, generateKind, reloadGraph]);

  const parentOf = useCallback(
    (nodeId: string): MindmapNode | null =>
      graphRef.current?.nodes.find((node) => node.id === nodeId) ?? null,
    [],
  );

  const addNode = useCallback(
    async (parentId: string | null, nodeType = "concept") => {
      const current = graphRef.current;
      if (!current) return;
      const before = new Set(current.nodes.map((node) => node.id));
      const next = await enqueue(`/api/v1/mindmaps/${current.map.id}/nodes`, "POST", {
        parent_id: parentId,
        node_type: nodeType,
        title: nodeType === "center" ? "中心主题" : "新节点",
      });
      if (next) {
        const created = next.nodes.find(
          (node) => !before.has(node.id) && node.parent_id === parentId,
        );
        if (created) {
          setSelectedId(created.id);
          setEditingId(created.id);
          window.setTimeout(() => canvasRef.current?.focusNode(created.id), 40);
        }
      }
    },
    [enqueue],
  );

  const addChild = useCallback(() => {
    if (selectedId) void addNode(selectedId, "concept");
  }, [addNode, selectedId]);

  const addSibling = useCallback(() => {
    const node = selectedId ? parentOf(selectedId) : null;
    if (!node) return;
    void addNode(node.parent_id, node.node_type === "center" ? "concept" : node.node_type);
  }, [addNode, parentOf, selectedId]);

  const promote = useCallback(async () => {
    const node = selectedId ? parentOf(selectedId) : null;
    if (!node || !node.parent_id) return;
    const parent = parentOf(node.parent_id);
    if (!parent) return;
    await enqueue(`/api/v1/nodes/${node.id}/move`, "POST", {
      parent_id: parent.parent_id,
    });
  }, [enqueue, parentOf, selectedId]);

  const renameNode = useCallback(
    (nodeId: string, title: string) => {
      const node = parentOf(nodeId);
      setEditingId(null);
      if (!node || node.title === title || !title.trim()) return;
      void enqueue(`/api/v1/nodes/${nodeId}`, "PATCH", { title: title.trim() });
    },
    [enqueue, parentOf],
  );

  const patchNode = useCallback(
    (nodeId: string, patch: Record<string, unknown>) => {
      const entries = Object.entries(patch);
      if (entries.length === 0) return Promise.resolve(null);
      return enqueue(`/api/v1/nodes/${nodeId}`, "PATCH", patch);
    },
    [enqueue],
  );

  const toggleCollapse = useCallback(
    (node: MindmapNode) => {
      void enqueue(`/api/v1/nodes/${node.id}`, "PATCH", {
        collapsed: !node.collapsed,
      });
    },
    [enqueue],
  );

  const deleteSelected = useCallback(async () => {
    await flushPending();
    const node = selectedId ? parentOf(selectedId) : null;
    if (!node) return;
    const childTotal = graphRef.current?.nodes.filter(
      (item) => item.parent_id === node.id,
    ).length;
    const message = childTotal
      ? `删除「${node.title}」及其 ${childTotal} 个子节点？`
      : `删除「${node.title}」？`;
    if (!window.confirm(message)) return;
    const parentId = node.parent_id;
    await enqueue(`/api/v1/nodes/${node.id}`, "DELETE");
    setSelectedId(parentId);
  }, [enqueue, flushPending, parentOf, selectedId]);

  const moveNode = useCallback(
    async (nodeId: string, parentId: string) => {
      await enqueue(`/api/v1/nodes/${nodeId}/move`, "POST", { parent_id: parentId });
    },
    [enqueue],
  );

  const moveFree = useCallback(
    async (nodeId: string, x: number, y: number) => {
      await enqueue(`/api/v1/nodes/${nodeId}`, "PATCH", { x, y });
    },
    [enqueue],
  );

  const setLayout = useCallback(
    async (nextMode: "structured" | "free") => {
      if (!graphRef.current || nextMode === mode) return;
      setMode(nextMode);
      await enqueue(`/api/v1/mindmaps/${graphRef.current.map.id}`, "PATCH", {
        layout: nextMode,
      });
    },
    [enqueue, mode],
  );

  const pickNode = useCallback(
    (nodeId: string) => {
      if (edgeMode) {
        if (!edgeFromId) {
          setEdgeFromId(nodeId);
          return;
        }
        if (edgeFromId === nodeId) {
          setEdgeFromId(null);
          return;
        }
        setPendingEdge({ from: edgeFromId, to: nodeId });
        return;
      }
      setSelectedId(nodeId);
      setSelectedEdgeId(null);
      setEditingId(null);
      setMobileInspectorOpen(true);
    },
    [edgeFromId, edgeMode],
  );

  const addRelation = useCallback(
    async (relationType: string) => {
      const current = graphRef.current;
      if (!current || !pendingEdge) return;
      await enqueue(`/api/v1/mindmaps/${current.map.id}/edges`, "POST", {
        from_node_id: pendingEdge.from,
        to_node_id: pendingEdge.to,
        relation_type: relationType,
      });
      setPendingEdge(null);
      setEdgeMode(false);
      setEdgeFromId(null);
    },
    [enqueue, pendingEdge],
  );

  const loadRevisions = useCallback(async () => {
    const current = graphRef.current;
    if (!current) return;
    setRevisionLoading(true);
    const response = await clientApi<{ items: MindmapRevision[] }>(
      `/api/v1/mindmaps/${current.map.id}/revisions?limit=60`,
    );
    setRevisionLoading(false);
    if (response.ok) setRevisions(response.data.items);
    else {
      setError(response.error);
      setSaveState("error");
    }
  }, []);

  const openHistory = useCallback(async () => {
    await flushPending();
    setShowHistory(true);
    setSelectedEdgeId(null);
    await loadRevisions();
  }, [flushPending, loadRevisions]);

  const revertTo = useCallback(
    async (revisionNo: number) => {
      await flushPending();
      const current = graphRef.current;
      if (!current) return;
      if (!window.confirm(`回退到版本 r${revisionNo}？当前内容会先被记录为新版本。`)) {
        return;
      }
      setBusy(true);
      setSaveState("saving");
      const response = await clientApi<MindmapGraph>(
        `/api/v1/mindmaps/${current.map.id}/revert`,
        {
          method: "POST",
          headers: { "If-Match": String(current.version) },
          body: JSON.stringify({ revision_no: revisionNo }),
        },
      );
      setBusy(false);
      if (response.ok) {
        applyGraph(response.data);
        undoRef.current = [];
        redoRef.current = [];
        syncHistoryButtons();
        setSaveState("saved");
        setError("");
        setNotice(`已回退到 r${revisionNo}，并记录了新的版本`);
        void loadRevisions();
      } else {
        setSaveState("error");
        setError(response.error);
      }
    },
    [applyGraph, flushPending, loadRevisions, syncHistoryButtons],
  );

  const undo = useCallback(async () => {
    await flushPending();
    const target = undoRef.current.pop();
    if (target === undefined) return;
    syncHistoryButtons();
    const current = graphRef.current;
    if (!current) return;
    setBusy(true);
    setSaveState("saving");
    const response = await clientApi<MindmapGraph>(
      `/api/v1/mindmaps/${current.map.id}/revert`,
      {
        method: "POST",
        headers: { "If-Match": String(current.version) },
        body: JSON.stringify({ revision_no: target }),
      },
    );
    setBusy(false);
    if (response.ok) {
      redoRef.current.push(current.latest_revision_no);
      syncHistoryButtons();
      applyGraph(response.data);
      setSaveState("saved");
      setError("");
    } else {
      undoRef.current.push(target);
      syncHistoryButtons();
      setSaveState("error");
      setError(response.error);
    }
  }, [applyGraph, flushPending, syncHistoryButtons]);

  const redo = useCallback(async () => {
    await flushPending();
    const target = redoRef.current.pop();
    if (target === undefined) return;
    syncHistoryButtons();
    const current = graphRef.current;
    if (!current) return;
    setBusy(true);
    setSaveState("saving");
    const response = await clientApi<MindmapGraph>(
      `/api/v1/mindmaps/${current.map.id}/revert`,
      {
        method: "POST",
        headers: { "If-Match": String(current.version) },
        body: JSON.stringify({ revision_no: target }),
      },
    );
    setBusy(false);
    if (response.ok) {
      undoRef.current.push(current.latest_revision_no);
      syncHistoryButtons();
      applyGraph(response.data);
      setSaveState("saved");
      setError("");
    } else {
      redoRef.current.push(target);
      syncHistoryButtons();
      setSaveState("error");
      setError(response.error);
    }
  }, [applyGraph, flushPending, syncHistoryButtons]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        if (typing) return;
        event.preventDefault();
        if (event.shiftKey) void redo();
        else void undo();
        return;
      }
      if (typing) return;
      if (event.key === "Escape") {
        setPendingEdge(null);
        setEdgeMode(false);
        setEdgeFromId(null);
        setEditingId(null);
        setSearchOpen(false);
        return;
      }
      if (!selectedId) return;
      if (event.key === "Enter") {
        event.preventDefault();
        addSibling();
      } else if (event.key === "Tab") {
        event.preventDefault();
        if (event.shiftKey) void promote();
        else addChild();
      } else if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        void deleteSelected();
      } else if (event.key === " " || event.key === "F2") {
        event.preventDefault();
        setEditingId(selectedId);
      } else if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        canvasRef.current?.focusNode(selectedId);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    addChild,
    addSibling,
    deleteSelected,
    promote,
    redo,
    selectedId,
    undo,
  ]);

  const saveLabel =
    saveState === "saving"
      ? "保存中…"
      : saveState === "error"
        ? "保存失败"
        : "已保存";

  const inspectorOpen =
    Boolean(showHistory) || (mobileInspectorOpen && Boolean(selectedNode || selectedEdge));

  return (
    <div className="flex h-[calc(100dvh-9rem)] min-h-[620px] flex-col overflow-hidden bg-paper">
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <Icon name="network" size={15} className="text-iris" />
            <h1 className="truncate text-[15px] font-semibold text-ink">知识图谱</h1>
            {graph ? (
              <span className="mono shrink-0 rounded-full border border-line px-1.5 py-0.5 text-[9px] text-muted">
                {graph.nodes.length} 节点 · {graph.edges.length} 关系
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-[10px] text-faint">
            {graph?.map.title ?? "还没有导图"}
            {" · "}
            节点类型用左侧色条区分，点节点查看详情并定位来源
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {maps.length > 0 ? (
            <select
              value={mapId ?? ""}
              disabled={busy}
              onChange={(event) => void switchMap(event.target.value)}
              className="focus-ring h-8 max-w-[200px] rounded-sm border border-line bg-surface px-2 text-[11px] text-ink"
              aria-label="选择导图"
            >
              {maps.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title} · {item.node_count} 节点
                </option>
              ))}
            </select>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setCreateOpen((value) => !value)}
          >
            <Icon name="plus" size={13} />
            新建
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void openGenerate()}
            disabled={!mapId || busy}
            title="从真实资料或解读页生成带原文定位的节点"
          >
            <Icon name="sparkles" size={13} />
            从资料生成
          </Button>
          <div className="inline-flex rounded-sm border border-line bg-surface p-0.5">
            <button
              type="button"
              onClick={() => void setLayout("structured")}
              className={cn(
                "rounded-xs px-2 py-1 text-[10px]",
                mode === "structured" ? "bg-ink text-paper" : "text-muted",
              )}
            >
              结构
            </button>
            <button
              type="button"
              onClick={() => void setLayout("free")}
              className={cn(
                "rounded-xs px-2 py-1 text-[10px]",
                mode === "free" ? "bg-ink text-paper" : "text-muted",
              )}
            >
              自由
            </button>
          </div>
        </div>
      </header>

      {createOpen ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void createMap();
          }}
          className="mx-3 mt-2 flex shrink-0 flex-wrap items-end gap-2 rounded-md border border-line bg-surface px-4 py-3"
        >
          <label className="min-w-[220px] flex-1 space-y-1 text-caption text-muted">
            新导图标题
            <input
              value={newTitle}
              onChange={(event) => setNewTitle(event.target.value)}
              placeholder="例如：Attention Is All You Need"
              className="focus-ring h-9 w-full rounded-sm border border-line bg-surface px-3 text-small text-ink"
            />
          </label>
          <Button type="submit" size="sm" variant="primary" disabled={!newTitle.trim() || busy}>
            创建并打开
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setCreateOpen(false);
              setNewTitle("");
            }}
          >
            取消
          </Button>
        </form>
      ) : null}

      {generateOpen ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void runGenerate();
          }}
          className="mx-3 mt-2 flex shrink-0 flex-wrap items-end gap-2 rounded-md border border-signal/30 bg-signal/5 px-4 py-3"
        >
          <label className="space-y-1 text-caption text-muted">
            来源类型
            <select
              value={generateKind}
              onChange={(event) => {
                setGenerateKind(event.target.value === "deck" ? "deck" : "source");
                setGenerateId("");
              }}
              className="focus-ring block h-9 rounded-sm border border-line bg-surface px-2 text-small text-ink"
            >
              <option value="source">资料原文</option>
              <option value="deck">解读页</option>
            </select>
          </label>
          <label className="min-w-[220px] flex-1 space-y-1 text-caption text-muted">
            {generateKind === "deck" ? "选择解读" : "选择资料"}
            <select
              value={generateId}
              onChange={(event) => setGenerateId(event.target.value)}
              className="focus-ring block h-9 w-full rounded-sm border border-line bg-surface px-2 text-small text-ink"
            >
              <option value="">
                {generateLoading
                  ? "正在读取…"
                  : generateKind === "deck"
                    ? "请选择一份已生成的解读"
                    : "请选择一份已解析的资料"}
              </option>
              {(generateKind === "deck"
                ? (generateOptions?.decks ?? []).map((deck) => ({
                    id: deck.id,
                    label: `${deck.title} · ${deck.page_count} 页`,
                  }))
                : (generateOptions?.sources ?? []).map((source) => ({
                    id: source.id,
                    label: source.title,
                  }))
              ).map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <Button
            type="submit"
            size="sm"
            variant="primary"
            disabled={!generateId || generating || generateLoading}
          >
            {generating ? "生成中…" : "生成节点"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setGenerateOpen(false);
              setGenerateId("");
            }}
          >
            取消
          </Button>
          <p className="w-full text-caption text-muted">
            节点标题与层级来自真实原文片段，生成后每个节点都带对应的资料页码与
            source_span_id，可在右侧检查器直接「定位原文」。
          </p>
        </form>
      ) : null}

      {error ? (
        <div className="mx-3 mt-2 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-md border border-cinnabar/30 bg-cinnabar/5 px-4 py-2.5">
          <p className="text-small text-cinnabar">{error}</p>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              if (graphRef.current) void reloadGraph(graphRef.current.map.id);
            }}
          >
            <Icon name="refresh" size={14} />
            重新加载
          </Button>
        </div>
      ) : null}
      {notice ? (
        <div className="mx-3 mt-2 flex shrink-0 items-center justify-between rounded-md border border-signal/30 bg-signal/5 px-4 py-2">
          <p className="text-small text-signal">{notice}</p>
          <button
            type="button"
            onClick={() => setNotice("")}
            className="text-faint hover:text-ink"
            aria-label="关闭提示"
          >
            <Icon name="x" size={14} />
          </button>
        </div>
      ) : null}

      {!graph ? (
        <div className="rounded-md border border-line bg-surface px-6 py-10 text-center">
          <Icon name="network" size={26} className="mx-auto text-faint" />
          <h2 className="mt-3 text-h3 font-semibold text-ink">
            {maps.length === 0 ? "还没有导图" : "导图加载中"}
          </h2>
          <p className="mx-auto mt-1 max-w-md text-small text-muted">
            {maps.length === 0
              ? "创建第一张导图后，用「从资料生成」选择资料或解读页，即可得到带原文定位的节点，再补充分支、关系线与证据。"
              : "正在从 GET /mindmaps/{id}/graph 读取真实图数据。"}
          </p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col px-3 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="relative min-w-[180px] flex-1 sm:max-w-[280px]">
                <Icon
                  name="search"
                  size={14}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint"
                />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setSearchOpen(true);
                  }}
                  onFocus={() => setSearchOpen(true)}
                  onBlur={() => window.setTimeout(() => setSearchOpen(false), 150)}
                  placeholder="搜索节点标题 / 备注 / 标签（Ctrl F）"
                  className="focus-ring h-8 w-full rounded-sm border border-line bg-surface pl-8 pr-2 text-small text-ink"
                />
                {searchOpen && query.trim() ? (
                  <div className="absolute left-0 top-9 z-30 w-full overflow-hidden rounded-sm border border-line bg-surface shadow-pop">
                    {searchResults.length === 0 ? (
                      <p className="px-3 py-2 text-caption text-muted">没有匹配节点。</p>
                    ) : (
                      searchResults.map((node) => (
                        <button
                          key={node.id}
                          type="button"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => {
                            setSelectedId(node.id);
                            setSelectedEdgeId(null);
                            setSearchOpen(false);
                            window.setTimeout(() => canvasRef.current?.focusNode(node.id), 30);
                          }}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-caption text-ink hover:bg-surface-hover"
                        >
                          <span className="min-w-0 flex-1 truncate">{node.title}</span>
                          <span className="mono text-[10px] text-faint">
                            {node.node_type}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                ) : null}
              </div>

              <div className="inline-flex rounded-sm border border-line bg-surface">
                <button
                  type="button"
                  onClick={() => void undo()}
                  disabled={undoCount === 0 || busy}
                  className="focus-ring px-2 py-1.5 text-caption text-muted disabled:opacity-40"
                  title="撤销（Ctrl/⌘ Z）"
                >
                  ↶ 撤销
                </button>
                <button
                  type="button"
                  onClick={() => void redo()}
                  disabled={redoCount === 0 || busy}
                  className="focus-ring border-l border-line px-2 py-1.5 text-caption text-muted disabled:opacity-40"
                  title="重做（Ctrl/⌘ Shift Z）"
                >
                  ↷ 重做
                </button>
              </div>

              <Button size="sm" variant="secondary" onClick={addChild} disabled={!selectedId || busy}>
                <Icon name="plus" size={14} />
                子节点
              </Button>
              <Button size="sm" variant="secondary" onClick={addSibling} disabled={!selectedId || busy}>
                <Icon name="plus" size={14} />
                同级
              </Button>
              <Button
                size="sm"
                variant={edgeMode ? "accent" : "secondary"}
                onClick={() => {
                  setEdgeMode((value) => !value);
                  setEdgeFromId(null);
                  setPendingEdge(null);
                }}
                title="语义关系线：先点起点，再点终点"
              >
                <Icon name="network" size={14} />
                关系线
              </Button>
              <Button size="sm" variant="ghost" onClick={openHistory} disabled={busy}>
                <Icon name="clock" size={14} />
                历史
              </Button>

              <span className="ml-auto inline-flex items-center gap-2 text-caption">
                <span
                  className={cn(
                    "inline-flex items-center gap-1",
                    saveState === "error" ? "text-cinnabar" : "text-muted",
                  )}
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      saveState === "saving"
                        ? "animate-pulse bg-amber"
                        : saveState === "error"
                          ? "bg-cinnabar"
                          : "bg-signal",
                    )}
                  />
                  {saveLabel}
                </span>
                <span className="mono text-[10px] text-faint">
                  v{graph.version} · r{graph.latest_revision_no}
                </span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center rounded-sm border border-line bg-surface">
                <button
                  type="button"
                  onClick={() => canvasRef.current?.zoomOut()}
                  className="focus-ring h-8 w-8 text-muted hover:text-ink"
                  aria-label="缩小"
                >
                  −
                </button>
                <span className="mono min-w-[48px] border-x border-line px-1 text-center text-caption text-muted">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => canvasRef.current?.zoomIn()}
                  className="focus-ring h-8 w-8 text-muted hover:text-ink"
                  aria-label="放大"
                >
                  +
                </button>
              </div>
              <Button size="sm" variant="ghost" onClick={() => canvasRef.current?.fit()}>
                <Icon name="grid" size={14} />
                自动布局并居中
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => selectedId && canvasRef.current?.focusNode(selectedId)}
                disabled={!selectedId}
              >
                <Icon name="compass" size={14} />
                聚焦选中（F）
              </Button>
              <span className="ml-auto text-caption text-faint">
                {graph.nodes.length} 节点 · {graph.edges.length} 关系线
              </span>
            </div>

            <div className="relative mt-2 flex min-h-[380px] flex-1 flex-col">
              <MindmapCanvas
              ref={canvasRef}
              mapId={graph.map.id}
              nodes={graph.nodes}
              edges={graph.edges}
              mode={mode}
              selectedId={selectedId}
              selectedEdgeId={selectedEdgeId}
              searchHits={searchHits}
              editingId={editingId}
              edgeMode={edgeMode}
              edgeFromId={edgeFromId}
              onSelectNode={pickNode}
              onSelectEdge={(edgeId) => {
                setSelectedEdgeId(edgeId);
                setShowHistory(false);
                setMobileInspectorOpen(true);
              }}
              onStartEdit={setEditingId}
              onRename={renameNode}
              onToggleCollapse={toggleCollapse}
              onReparent={(id, parentId) => void moveNode(id, parentId)}
              onFreeMove={(id, x, y) => void moveFree(id, x, y)}
              onBackgroundClick={() => {
                setSelectedId(null);
                setSelectedEdgeId(null);
                setEditingId(null);
                setEdgeMode(false);
                setEdgeFromId(null);
                setPendingEdge(null);
              }}
              onZoomChange={setZoom}
            />
            </div>

            <p className="mt-1.5 shrink-0 truncate text-[9px] text-faint">
              拖拽画布平移 · 滚轮缩放 · Enter 同级 · Tab 子级 · Space/F2 编辑 · Delete 删除 · F 聚焦 · Ctrl/⌘ F 搜索
            </p>
          </div>

          {inspectorOpen ? (
            <button
              type="button"
              aria-label="关闭检查器"
              className="fixed inset-0 top-14 z-30 bg-ink/30 backdrop-blur-[1px] xl:hidden"
              onClick={() => {
                setSelectedId(null);
                setSelectedEdgeId(null);
                setShowHistory(false);
              }}
            />
          ) : null}
          <aside
            className={cn(
              "w-[340px] shrink-0 flex-col overflow-hidden border-l border-line bg-surface",
              inspectorOpen
                ? "fixed inset-y-0 right-0 top-14 z-40 flex w-[90vw] max-w-sm shadow-2xl xl:static xl:z-auto xl:w-[340px] xl:max-w-none"
                : "hidden",
            )}
          >
            <div className="flex h-10 shrink-0 items-center justify-between border-b border-line px-3 xl:hidden">
              <span className="text-[11px] font-semibold text-ink">节点详情</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedId(null);
                  setSelectedEdgeId(null);
                  setShowHistory(false);
                }}
                className="flex h-7 w-7 items-center justify-center rounded-sm text-muted hover:bg-surface-hover"
                aria-label="关闭"
              >
                <Icon name="x" size={14} />
              </button>
            </div>
            <div className="scroll-thin min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
            <NotebookDock
              workspaceId={workspaceId}
              collect={notebookCollect}
              hint="拖拽节点护照卡片或点击收藏，会把节点、关系与来源一起收进笔记本。"
            />
            {selectedEdge ? (
              <EdgePanel
                key={selectedEdge.id}
                edge={selectedEdge}
                nodes={graph.nodes}
                busy={busy}
                onPatch={(patch) =>
                  void enqueue(`/api/v1/edges/${selectedEdge.id}`, "PATCH", patch)
                }
                onDelete={async () => {
                  if (!window.confirm("删除这条关系线？")) return;
                  await enqueue(`/api/v1/edges/${selectedEdge.id}`, "DELETE");
                  setSelectedEdgeId(null);
                }}
                onClose={() => setSelectedEdgeId(null)}
              />
            ) : null}

            <div className="overflow-hidden rounded-md border border-line bg-surface">
              <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
                <h2 className="text-small font-semibold text-ink">
                  {showHistory ? "版本历史" : "节点护照"}
                </h2>
                {showHistory ? (
                  <button
                    type="button"
                    onClick={() => setShowHistory(false)}
                    className="text-faint hover:text-ink"
                    aria-label="返回节点护照"
                  >
                    <Icon name="x" size={15} />
                  </button>
                ) : (
                  <Badge tone={selectedNode ? "signal" : "muted"} dot>
                    {selectedNode ? "已选中" : "未选中"}
                  </Badge>
                )}
              </div>
              <div className="scroll-thin max-h-none overflow-y-auto px-4 py-4">
                {showHistory ? (
                  <HistoryPanel
                    revisions={revisions}
                    loading={revisionLoading}
                    busy={busy}
                    currentRevision={graph.latest_revision_no}
                    onRefresh={() => void loadRevisions()}
                    onRevert={(revisionNo) => void revertTo(revisionNo)}
                  />
                ) : selectedNode ? (
                  <>
                    <div className="mb-3 rounded-md border border-dashed border-line bg-paper/60 px-3 py-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[9px] uppercase tracking-[0.16em] text-faint">
                            收藏节点
                          </p>
                          <p className="mt-0.5 truncate text-[12px] font-semibold text-ink">
                            {selectedNode.title}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            draggable
                            onDragStart={(event) => {
                              event.dataTransfer.setData(
                                NOTE_DRAG_MIME,
                                JSON.stringify({
                                  type: "mindmap_node",
                                  id: selectedNode.id,
                                }),
                              );
                              event.dataTransfer.effectAllowed = "copy";
                            }}
                            className="inline-flex h-7 cursor-grab items-center gap-1 rounded-full border border-line bg-surface px-2 text-[10px] text-muted hover:border-signal/50 hover:text-signal active:cursor-grabbing"
                            title="拖到智能笔记本投放区收藏"
                          >
                            ⠿ 拖拽
                          </button>
                          <button
                            type="button"
                            disabled={notebookCollect.busy}
                            onClick={() =>
                              void notebookCollect.collect({
                                type: "mindmap_node",
                                id: selectedNode.id,
                              })
                            }
                            className="inline-flex h-7 items-center gap-1 rounded-full bg-ink px-2 text-[10px] font-medium text-paper hover:bg-ink/90 disabled:opacity-50"
                          >
                            <Icon name="star" size={11} />
                            收藏
                          </button>
                        </div>
                      </div>
                    </div>
                    <NodeInspector
                      key={selectedNode.id}
                      workspaceId={workspaceId}
                      node={selectedNode}
                      nodes={graph.nodes}
                      edges={graph.edges}
                      onPatch={(patch) => patchNode(selectedNode.id, patch)}
                      registerFlush={registerInspectorFlush}
                      onStartEdit={() => setEditingId(selectedNode.id)}
                      onAddChild={addChild}
                      onAddSibling={addSibling}
                      onDelete={() => void deleteSelected()}
                      onSelectEdge={(edgeId) => setSelectedEdgeId(edgeId)}
                      onOpenHistory={openHistory}
                    />
                  </>
                ) : (
                  <div className="py-8 text-center">
                    <Icon name="network" size={22} className="mx-auto text-faint" />
                    <p className="mt-2 text-small text-muted">
                      点击画布节点查看护照、证据与关联解读页。
                    </p>
                    <p className="mt-1 text-caption text-faint">
                      也可以在空白处拖动画布，滚轮缩放。
                    </p>
                  </div>
                )}
              </div>
            </div>
            </div>
          </aside>
        </div>
      )}

      {pendingEdge ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 px-4">
          <div className="w-full max-w-md rounded-md border border-line bg-surface shadow-modal">
            <div className="border-b border-line px-5 py-3">
              <h2 className="text-[15px] font-semibold text-ink">选择关系类型</h2>
              <p className="mt-0.5 text-caption text-muted">
                关系线会写入 mindmap_edges，并立即生成新版本。
              </p>
            </div>
            <div className="grid grid-cols-2 gap-1.5 px-5 py-4">
              {RELATIONS.map((relation) => (
                <button
                  key={relation}
                  type="button"
                  onClick={() => void addRelation(relation)}
                  className="focus-ring rounded-sm border border-line px-3 py-2 text-left text-small text-ink hover:border-line-strong hover:bg-surface-hover"
                >
                  <span className="block font-medium">
                    {RELATION_LABELS[relation]}
                  </span>
                  <span className="mono text-[10px] text-faint">{relation}</span>
                </button>
              ))}
            </div>
            <div className="flex justify-end border-t border-line px-5 py-3">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setPendingEdge(null);
                  setEdgeMode(false);
                  setEdgeFromId(null);
                }}
              >
                取消
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function EdgePanel({
  edge,
  nodes,
  busy,
  onPatch,
  onDelete,
  onClose,
}: {
  edge: MindmapEdge;
  nodes: MindmapNode[];
  busy: boolean;
  onPatch: (patch: Record<string, unknown>) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [label, setLabel] = useState(edge.label ?? "");
  const [relation, setRelation] = useState(edge.relation_type);
  const from = nodes.find((node) => node.id === edge.from_node_id);
  const to = nodes.find((node) => node.id === edge.to_node_id);
  return (
    <div className="rounded-md border border-iris/30 bg-surface px-4 py-3">
      <div className="flex items-center justify-between">
        <p className="text-caption font-semibold uppercase tracking-wider text-iris">
          关系线
        </p>
        <button type="button" onClick={onClose} className="text-faint hover:text-ink">
          <Icon name="x" size={14} />
        </button>
      </div>
      <p className="mt-1 truncate text-small text-ink">
        {from?.title ?? edge.from_node_id} → {to?.title ?? edge.to_node_id}
      </p>
      <div className="mt-2 grid gap-1.5">
        <select
          value={relation}
          onChange={(event) => setRelation(event.target.value)}
          className="focus-ring h-8 rounded-sm border border-line bg-surface px-2 text-small text-ink"
        >
          {RELATIONS.map((value) => (
            <option key={value} value={value}>
              {RELATION_LABELS[value]} · {value}
            </option>
          ))}
        </select>
        <input
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="关系标签（可选）"
          className="focus-ring h-8 rounded-sm border border-line bg-surface px-2 text-small text-ink"
        />
      </div>
      <div className="mt-2 flex gap-1.5">
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() =>
            onPatch({
              relation_type: relation,
              label: label.trim() || null,
            })
          }
        >
          保存关系
        </Button>
        <Button size="sm" variant="danger" disabled={busy} onClick={onDelete}>
          删除
        </Button>
      </div>
    </div>
  );
}

function HistoryPanel({
  revisions,
  loading,
  busy,
  currentRevision,
  onRefresh,
  onRevert,
}: {
  revisions: MindmapRevision[];
  loading: boolean;
  busy: boolean;
  currentRevision: number;
  onRefresh: () => void;
  onRevert: (revisionNo: number) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-caption text-muted">
          每次自动保存都会生成一个 revision；回退本身也会生成新版本。
        </p>
        <Button size="sm" variant="ghost" onClick={onRefresh} disabled={loading}>
          <Icon name="refresh" size={13} />
          刷新
        </Button>
      </div>
      {loading ? (
        <p className="text-small text-muted">读取历史版本…</p>
      ) : revisions.length === 0 ? (
        <p className="text-small text-muted">还没有历史版本。</p>
      ) : (
        <ul className="divide-y divide-line">
          {revisions.map((revision) => (
            <li key={revision.id} className="flex items-center gap-2 py-2">
              <span className="mono w-10 shrink-0 text-caption text-ink">
                r{revision.revision_no}
              </span>
              <span className="min-w-0 flex-1 text-caption text-muted">
                <span className="block">{new Date(revision.created_at).toLocaleString("zh-CN")}</span>
                <span className="text-faint">
                  {revision.node_count} 节点 · {revision.edge_count} 关系线
                </span>
              </span>
              {revision.revision_no === currentRevision ? (
                <Badge tone="signal">当前</Badge>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onRevert(revision.revision_no)}
                  className={buttonClass("secondary", "sm", "shrink-0")}
                >
                  回退
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
