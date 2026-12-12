"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";

import { Icon } from "@/components/icons";
import { cn } from "@/lib/cn";
import type { MindmapEdge, MindmapNode } from "@/lib/contracts";
import {
  buildLayout,
  NODE_COLORS,
  NODE_TYPE_LABELS,
  RELATION_COLORS,
  RELATION_DASH,
  RELATION_LABELS,
  type MindmapLayout,
} from "@/components/mindmap/layout";

export type CanvasHandle = {
  fit: () => void;
  focusNode: (id: string) => void;
  zoomIn: () => void;
  zoomOut: () => void;
};

type DragPreview = {
  id: string;
  dx: number;
  dy: number;
  overId: string | null;
  moved: boolean;
};

const NODE_TYPE_ACCENT: Record<string, string> = {
  center: "bg-paper",
  topic: "bg-amber",
  subtopic: "bg-amber/70",
  concept: "bg-signal",
  proposition: "bg-signal/70",
  equation: "bg-iris",
  process: "bg-iris/70",
  chart: "bg-sage",
  source: "bg-muted",
  issue: "bg-cinnabar",
  finding: "bg-sage",
  simulation: "bg-iris",
  summary: "bg-sage/70",
  free: "bg-line-strong",
};

type Props = {
  mapId: string;
  nodes: MindmapNode[];
  edges: MindmapEdge[];
  mode: "structured" | "free";
  selectedId: string | null;
  selectedEdgeId: string | null;
  searchHits: Set<string>;
  editingId: string | null;
  edgeMode: boolean;
  edgeFromId: string | null;
  onSelectNode: (id: string) => void;
  onSelectEdge: (id: string | null) => void;
  onStartEdit: (id: string | null) => void;
  onRename: (id: string, title: string) => void;
  onToggleCollapse: (node: MindmapNode) => void;
  onReparent: (id: string, parentId: string) => void;
  onFreeMove: (id: string, x: number, y: number) => void;
  onBackgroundClick: () => void;
  onZoomChange: (zoom: number) => void;
};

const MIN_ZOOM = 0.28;
const MAX_ZOOM = 2.4;

function childCount(nodes: MindmapNode[], id: string): number {
  return nodes.filter((node) => node.parent_id === id).length;
}

export const MindmapCanvas = forwardRef<CanvasHandle, Props>(function MindmapCanvas(
  {
    mapId,
    nodes,
    edges,
    mode,
    selectedId,
    selectedEdgeId,
    searchHits,
    editingId,
    edgeMode,
    edgeFromId,
    onSelectNode,
    onSelectEdge,
    onStartEdit,
    onRename,
    onToggleCollapse,
    onReparent,
    onFreeMove,
    onBackgroundClick,
    onZoomChange,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const layout = useMemo(() => buildLayout(nodes, mode), [nodes, mode]);
  const layoutRef = useRef<MindmapLayout>(layout);
  layoutRef.current = layout;
  const nodesById = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes],
  );

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 80, y: 80 });
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef(pan);
  panRef.current = pan;
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null);
  const dragPreviewRef = useRef<DragPreview | null>(null);
  const updateDragPreview = useCallback((next: DragPreview | null) => {
    dragPreviewRef.current = next;
    setDragPreview(next);
  }, []);
  const [editingDraft, setEditingDraft] = useState("");
  const closedEditingRef = useRef(false);
  const startedEditingRef = useRef<string | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    onZoomChange(zoom);
  }, [zoom, onZoomChange]);

  const fit = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const { bounds } = layoutRef.current;
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width === 0 || height === 0) return;
    const nextZoom = Math.min(
      MAX_ZOOM,
      Math.max(
        MIN_ZOOM,
        Math.min((width - 120) / Math.max(bounds.w, 1), (height - 100) / Math.max(bounds.h, 1), 1.25),
      ),
    );
    setZoom(nextZoom);
    setPan({
      x: width / 2 - (bounds.x + bounds.w / 2) * nextZoom,
      y: height / 2 - (bounds.y + bounds.h / 2) * nextZoom,
    });
  }, []);

  const focusNode = useCallback((id: string) => {
    const container = containerRef.current;
    const rect = layoutRef.current.rects.get(id);
    if (!container || !rect) return;
    const nextZoom = Math.max(zoomRef.current, 0.9);
    setZoom(nextZoom);
    setPan({
      x: container.clientWidth / 2 - (rect.x + rect.w / 2) * nextZoom,
      y: container.clientHeight / 2 - (rect.y + rect.h / 2) * nextZoom,
    });
  }, []);

  const zoomBy = useCallback((factor: number) => {
    const container = containerRef.current;
    if (!container) return;
    const current = zoomRef.current;
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current * factor));
    const cx = container.clientWidth / 2;
    const cy = container.clientHeight / 2;
    setPan({
      x: cx - (cx - panRef.current.x) * (next / current),
      y: cy - (cy - panRef.current.y) * (next / current),
    });
    setZoom(next);
  }, []);

  useImperativeHandle(ref, () => ({
    fit,
    focusNode,
    zoomIn: () => zoomBy(1.18),
    zoomOut: () => zoomBy(1 / 1.18),
  }));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = container.getBoundingClientRect();
      const mx = event.clientX - rect.left;
      const my = event.clientY - rect.top;
      const current = zoomRef.current;
      const factor = event.deltaY < 0 ? 1.08 : 1 / 1.08;
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current * factor));
      setPan({
        x: mx - (mx - panRef.current.x) * (next / current),
        y: my - (my - panRef.current.y) * (next / current),
      });
      setZoom(next);
    };
    container.addEventListener("wheel", onWheel, { passive: false });
    return () => container.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(fit, 30);
    return () => window.clearTimeout(timer);
  }, [mapId, mode, fit]);

  useEffect(() => {
    if (editingId !== startedEditingRef.current) {
      startedEditingRef.current = editingId;
      closedEditingRef.current = false;
      const node = editingId ? nodesById.get(editingId) : null;
      setEditingDraft(node?.title ?? "");
    }
  }, [editingId, nodesById]);

  function beginNodeDrag(event: React.PointerEvent, node: MindmapNode) {
    if (event.button !== 0) return;
    if (editingId === node.id) return;
    if ((event.target as HTMLElement).closest("button, input, a, [data-no-drag]")) return;
    event.stopPropagation();
    suppressClickRef.current = false;
    const container = containerRef.current;
    if (!container) return;
    const startX = event.clientX;
    const startY = event.clientY;
    let moved = false;

    const onMove = (moveEvent: PointerEvent) => {
      const dx = (moveEvent.clientX - startX) / zoomRef.current;
      const dy = (moveEvent.clientY - startY) / zoomRef.current;
      if (!moved && Math.abs(moveEvent.clientX - startX) + Math.abs(moveEvent.clientY - startY) > 4) {
        moved = true;
      }
      const rect = container.getBoundingClientRect();
      const worldX = (moveEvent.clientX - rect.left - panRef.current.x) / zoomRef.current;
      const worldY = (moveEvent.clientY - rect.top - panRef.current.y) / zoomRef.current;
      let overId: string | null = null;
      for (const [id, candidate] of layoutRef.current.rects) {
        if (id === node.id) continue;
        if (
          worldX >= candidate.x &&
          worldX <= candidate.x + candidate.w &&
          worldY >= candidate.y &&
          worldY <= candidate.y + candidate.h
        ) {
          overId = id;
          break;
        }
      }
      updateDragPreview({ id: node.id, dx, dy, overId, moved });
    };

    const onUp = (upEvent: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const dx = (upEvent.clientX - startX) / zoomRef.current;
      const dy = (upEvent.clientY - startY) / zoomRef.current;
      const preview = dragPreviewRef.current;
      const target = preview?.overId ?? null;
      updateDragPreview(null);
      if (moved) {
        suppressClickRef.current = true;
        if (target && target !== node.id) {
          onReparent(node.id, target);
        } else if (mode === "free") {
          const rect = layoutRef.current.rects.get(node.id);
          if (rect) onFreeMove(node.id, rect.x + dx, rect.y + dy);
        }
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function beginPan(event: React.PointerEvent) {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest("[data-node], [data-edge], button, input")) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const origin = panRef.current;
    let moved = false;
    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      setPan({ x: origin.x + dx, y: origin.y + dy });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (!moved) onBackgroundClick();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  const parentPaths = useMemo(() => {
    const paths: { id: string; d: string; color: string }[] = [];
    for (const node of nodes) {
      if (!node.parent_id) continue;
      const from = layout.rects.get(node.parent_id);
      const to = layout.rects.get(node.id);
      if (!from || !to) continue;
      const ax = from.x + from.w;
      const ay = from.y + from.h / 2;
      const bx = to.x;
      const by = to.y + to.h / 2;
      const mx = (ax + bx) / 2;
      paths.push({
        id: `parent-${node.id}`,
        d: `M ${ax} ${ay} C ${mx} ${ay}, ${mx} ${by}, ${bx} ${by}`,
        color: "rgb(var(--line-strong-rgb))",
      });
    }
    return paths;
  }, [nodes, layout]);

  const relationPaths = useMemo(() => {
    const paths: {
      edge: MindmapEdge;
      d: string;
      color: string;
      labelX: number;
      labelY: number;
    }[] = [];
    for (const edge of edges) {
      const from = layout.rects.get(edge.from_node_id);
      const to = layout.rects.get(edge.to_node_id);
      if (!from || !to) continue;
      const ax = from.x + from.w / 2;
      const ay = from.y + from.h / 2;
      const bx = to.x + to.w / 2;
      const by = to.y + to.h / 2;
      const direction = bx >= ax ? 1 : -1;
      const bend = Math.max(40, Math.min(160, Math.abs(bx - ax) / 2));
      const d = `M ${ax} ${ay} C ${ax + bend * direction} ${ay}, ${bx - bend * direction} ${by}, ${bx} ${by}`;
      paths.push({
        edge,
        d,
        color: RELATION_COLORS[edge.relation_type] ?? RELATION_COLORS.related_to,
        labelX: (ax + bx) / 2,
        labelY: (ay + by) / 2 - 6,
      });
    }
    return paths;
  }, [edges, layout]);

  return (
    <div
      ref={containerRef}
      className="relative h-full min-h-[420px] w-full touch-none overflow-hidden rounded-md border border-line bg-paper"
      style={{
        backgroundImage:
          "radial-gradient(rgb(var(--line-strong-rgb) / 0.55) 1px, transparent 1px)",
        backgroundSize: "22px 22px",
      }}
      onPointerDown={beginPan}
      role="application"
      aria-label="思维导图画布"
      tabIndex={0}
    >
      <div
        className="absolute left-0 top-0 origin-top-left"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
      >
        <svg
          className="pointer-events-none absolute left-0 top-0 overflow-visible"
          width={1}
          height={1}
          aria-hidden
        >
          {parentPaths.map((path) => (
            <path
              key={path.id}
              d={path.d}
              fill="none"
              stroke={path.color}
              strokeWidth={1.4}
            />
          ))}
          {relationPaths.map(({ edge, d, color, labelX, labelY }) => (
            <g key={edge.id}>
              <path
                d={d}
                fill="none"
                stroke={color}
                strokeWidth={selectedEdgeId === edge.id ? 2.6 : 1.8}
                strokeDasharray={RELATION_DASH[edge.relation_type]}
                opacity={selectedEdgeId === edge.id ? 1 : 0.8}
              />
              <circle cx={labelX} cy={labelY + 6} r={2.5} fill={color} />
            </g>
          ))}
        </svg>

        {relationPaths.map(({ edge, labelX, labelY, color, d }) => (
          <button
            key={`hit-${edge.id}`}
            type="button"
            data-edge
            className="absolute cursor-pointer bg-transparent"
            style={{
              left: labelX - 42,
              top: labelY - 12,
              width: 84,
              height: 28,
            }}
            title={`${RELATION_LABELS[edge.relation_type] ?? edge.relation_type}${edge.label ? ` | ${edge.label}` : ""}`}
            onClick={(event) => {
              event.stopPropagation();
              onSelectEdge(edge.id);
            }}
            aria-label={`选择关系线 ${RELATION_LABELS[edge.relation_type] ?? edge.relation_type}`}
          >
            {edge.label || RELATION_LABELS[edge.relation_type] ? (
              <span
                className="pointer-events-none inline-flex max-w-[84px] -translate-y-1 items-center truncate rounded-xs border border-line bg-paper/95 px-1.5 py-0.5 text-micro text-muted"
                style={{ borderColor: color }}
              >
                {edge.label || RELATION_LABELS[edge.relation_type]}
              </span>
            ) : null}
          </button>
        ))}

        {nodes.map((node) => {
          const rect = layout.rects.get(node.id);
          if (!rect) return null;
          const isRoot = node.parent_id === null;
          const color =
            node.color && NODE_COLORS[node.color] ? NODE_COLORS[node.color] : null;
          const childTotal = childCount(nodes, node.id);
          const dragging = dragPreview?.id === node.id;
          const previewDx = dragging ? (dragPreview?.dx ?? 0) : 0;
          const previewDy = dragging ? (dragPreview?.dy ?? 0) : 0;
          const isDropTarget = dragPreview?.overId === node.id && !dragging;
          const isDragging = dragging && (dragPreview?.moved ?? false);
          const isSelected = selectedId === node.id;
          const isEdgeSource = edgeFromId === node.id;
          const isHit = searchHits.has(node.id);
          const isEditing = editingId === node.id;
          return (
            <div
              key={node.id}
              data-node
              role="button"
              tabIndex={0}
              aria-label={`节点 ${node.title}`}
              aria-pressed={isSelected}
              title={node.title}
              className={cn(
                "absolute select-none rounded-md border px-3 py-2 shadow-subtle transition-[box-shadow,border-color,background-color] duration-120",
                isRoot
                  ? "border-ink/30 bg-ink text-paper"
                  : color
                    ? color.node
                    : "border-line bg-surface text-ink",
                isSelected && "ring-2 ring-signal ring-offset-2 ring-offset-paper",
                isHit && !isSelected && "ring-2 ring-amber ring-offset-2 ring-offset-paper",
                isDropTarget && "ring-2 ring-iris ring-offset-2 ring-offset-paper",
                isEdgeSource && "ring-2 ring-cinnabar ring-offset-2 ring-offset-paper",
                isDragging ? "z-30 cursor-grabbing opacity-90" : "cursor-grab",
              )}
              style={{
                left: rect.x + previewDx,
                top: rect.y + previewDy,
                width: rect.w,
                height: rect.h,
              }}
              onPointerDown={(event) => beginNodeDrag(event, node)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelectNode(node.id);
                }
              }}
              onClick={(event) => {
                event.stopPropagation();
                if (suppressClickRef.current) {
                  suppressClickRef.current = false;
                  return;
                }
                onSelectNode(node.id);
              }}
              onDoubleClick={(event) => {
                event.stopPropagation();
                onStartEdit(node.id);
              }}
            >
              {!isRoot ? (
                <span
                  className={cn(
                    "pointer-events-none absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full",
                    NODE_TYPE_ACCENT[node.node_type] ?? "bg-line-strong",
                  )}
                  aria-hidden
                />
              ) : null}
              <div className="flex items-center gap-1.5">
                <span
                  className={cn(
                    "mono text-micro ",
                    isRoot ? "text-paper/60" : "text-faint",
                  )}
                >
                  {NODE_TYPE_LABELS[node.node_type] ?? node.node_type}
                </span>
                {node.source_span_id ? (
                  <span
                    className={cn(
                      "inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border text-micro",
                      isRoot ? "border-paper/40 text-paper/70" : "border-signal/40 text-signal",
                    )}
                    title="已关联证据 source_span"
                  >
                    ●
                  </span>
                ) : null}
                {node.link ? (
                  <span
                    className={cn(
                      "mono text-micro",
                      isRoot ? "text-paper/60" : "text-iris",
                    )}
                    title={node.link}
                  >
                    ↗
                  </span>
                ) : null}
                {(node.tags ?? []).length > 0 ? (
                  <span
                    className={cn(
                      "mono ml-auto text-micro",
                      isRoot ? "text-paper/60" : "text-faint",
                    )}
                  >
                    #{(node.tags ?? []).length}
                  </span>
                ) : null}
              </div>

              {isEditing ? (
                <input
                  autoFocus
                  value={editingDraft}
                  onChange={(event) => setEditingDraft(event.target.value)}
                  onClick={(event) => event.stopPropagation()}
                  onPointerDown={(event) => event.stopPropagation()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      closedEditingRef.current = true;
                      const next = editingDraft.trim();
                      if (next && next !== node.title) onRename(node.id, next);
                      onStartEdit(null);
                    }
                    if (event.key === "Escape") {
                      event.preventDefault();
                      closedEditingRef.current = true;
                      onStartEdit(null);
                    }
                  }}
                  onBlur={() => {
                    if (closedEditingRef.current) return;
                    closedEditingRef.current = true;
                    const next = editingDraft.trim();
                    if (next && next !== node.title) onRename(node.id, next);
                    onStartEdit(null);
                  }}
                  className={cn(
                    "mt-0.5 w-full rounded-xs border px-1 py-0.5 text-small font-medium outline-none",
                    isRoot
                      ? "border-paper/40 bg-paper/10 text-paper"
                      : "border-signal/50 bg-surface text-ink",
                  )}
                />
              ) : (
                <p
                  className={cn(
                    "mt-0.5 line-clamp-2 text-small font-medium leading-5",
                    isRoot ? "text-paper" : "text-ink",
                  )}
                  title={node.title}
                >
                  {node.title}
                </p>
              )}

              {childTotal > 0 ? (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggleCollapse(node);
                  }}
                  onPointerDown={(event) => event.stopPropagation()}
                  className={cn(
                    "absolute -right-2.5 top-1/2 flex h-5 min-w-5 -translate-y-1/2 items-center justify-center rounded-full border px-1 text-micro font-semibold shadow-subtle transition-colors",
                    isRoot
                      ? "border-ink/30 bg-paper text-ink hover:bg-surface-hover"
                      : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink",
                  )}
                  title={node.collapsed ? `展开 ${childTotal} 个子节点` : "折叠子节点"}
                  aria-label={node.collapsed ? "展开子节点" : "折叠子节点"}
                >
                  {node.collapsed ? childTotal : "−"}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-1.5">
        {mode === "structured" ? (
          <span className="rounded-xs border border-line bg-paper/90 px-2 py-1 text-micro text-muted">
            结构模式：拖到另一节点可改父子
          </span>
        ) : (
          <span className="rounded-xs border border-line bg-paper/90 px-2 py-1 text-micro text-muted">
            自由模式：拖到空白保存坐标，拖到节点改父子
          </span>
        )}
        {edgeMode ? (
          <span className="rounded-xs border border-cinnabar/40 bg-cinnabar/10 px-2 py-1 text-micro text-cinnabar">
            连线模式：依次点击起点与终点
          </span>
        ) : null}
      </div>
      {nodes.length === 0 ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="rounded-md border border-line bg-surface/95 px-5 py-4 text-center">
            <Icon name="network" size={22} className="mx-auto text-faint" />
            <p className="mt-2 text-small text-muted">当前导图还没有节点。</p>
          </div>
        </div>
      ) : null}
    </div>
  );
});
