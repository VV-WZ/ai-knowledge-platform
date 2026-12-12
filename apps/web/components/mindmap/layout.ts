import type { MindmapNode } from "@/lib/contracts";

export const NODE_W = 196;
export const NODE_H = 62;
export const ROOT_W = 216;
export const ROOT_H = 68;
const GAP_Y = 18;
const COL_GAP = 88;
const ROOT_GAP = 48;

export type NodeRect = {
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
};

export type MindmapLayout = {
  rects: Map<string, NodeRect>;
  bounds: { x: number; y: number; w: number; h: number };
  hiddenIds: Set<string>;
};

export function nodeSize(node: MindmapNode): { w: number; h: number } {
  return node.parent_id === null
    ? { w: ROOT_W, h: ROOT_H }
    : { w: NODE_W, h: NODE_H };
}

export function buildLayout(
  nodes: MindmapNode[],
  mode: "structured" | "free",
): MindmapLayout {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const children = new Map<string | null, MindmapNode[]>();
  for (const node of nodes) {
    const key = node.parent_id && byId.has(node.parent_id) ? node.parent_id : null;
    const list = children.get(key) ?? [];
    list.push(node);
    children.set(key, list);
  }
  for (const list of children.values()) {
    list.sort(
      (a, b) => a.order_index - b.order_index || a.created_at.localeCompare(b.created_at),
    );
  }

  const hiddenIds = new Set<string>();
  for (const node of nodes) {
    let parentId = node.parent_id;
    const seen = new Set<string>();
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) break;
      if (parent.collapsed) {
        hiddenIds.add(node.id);
        break;
      }
      parentId = parent.parent_id;
    }
  }

  const visibleChildren = (parentId: string): MindmapNode[] =>
    (children.get(parentId) ?? []).filter((node) => !hiddenIds.has(node.id));

  const measureCache = new Map<string, number>();
  function measure(node: MindmapNode): number {
    const cached = measureCache.get(node.id);
    if (cached !== undefined) return cached;
    const kids = node.collapsed ? [] : visibleChildren(node.id);
    const height =
      kids.length === 0
        ? nodeSize(node).h + GAP_Y
        : Math.max(
            nodeSize(node).h + GAP_Y,
            kids.reduce((sum, kid) => sum + measure(kid), 0),
          );
    measureCache.set(node.id, height);
    return height;
  }

  const rects = new Map<string, NodeRect>();
  const roots = nodes.filter((node) => {
    if (hiddenIds.has(node.id)) return false;
    return !node.parent_id || !byId.has(node.parent_id);
  });
  roots.sort(
    (a, b) => a.order_index - b.order_index || a.created_at.localeCompare(b.created_at),
  );

  function place(node: MindmapNode, depth: number, centerY: number) {
    const size = nodeSize(node);
    rects.set(node.id, {
      x: depth * (NODE_W + COL_GAP),
      y: centerY - size.h / 2,
      w: size.w,
      h: size.h,
      depth,
    });
    if (node.collapsed) return;
    const kids = visibleChildren(node.id);
    const total = kids.reduce((sum, kid) => sum + measure(kid), 0);
    let cursor = centerY - total / 2;
    for (const kid of kids) {
      const height = measure(kid);
      place(kid, depth + 1, cursor + height / 2);
      cursor += height;
    }
  }

  const totalRoots = roots.reduce((sum, root) => sum + Math.max(measure(root), ROOT_H + ROOT_GAP), 0);
  let cursor = -totalRoots / 2;
  for (const root of roots) {
    const height = Math.max(measure(root), ROOT_H + ROOT_GAP);
    place(root, 0, cursor + height / 2);
    cursor += height;
  }

  if (mode === "free") {
    for (const node of nodes) {
      if (hiddenIds.has(node.id)) continue;
      const rect = rects.get(node.id);
      if (!rect) continue;
      if (typeof node.x === "number") rect.x = node.x;
      if (typeof node.y === "number") rect.y = node.y;
    }
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const rect of rects.values()) {
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.w);
    maxY = Math.max(maxY, rect.y + rect.h);
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 0;
    maxY = 0;
  }
  return {
    rects,
    bounds: { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
    hiddenIds,
  };
}

export const NODE_TYPE_LABELS: Record<string, string> = {
  center: "中心",
  topic: "主题",
  subtopic: "子主题",
  free: "自由主题",
  summary: "总结",
  concept: "概念",
  proposition: "命题",
  equation: "公式",
  process: "流程",
  chart: "图表",
  source: "来源",
  issue: "问题",
  finding: "发现",
  simulation: "仿真",
};

export const RELATION_LABELS: Record<string, string> = {
  prerequisite: "前置",
  contains: "包含",
  causes: "因果",
  contrasts: "对比",
  applies_to: "应用",
  evidence_for: "证据",
  contradicts: "冲突",
  related_to: "相关",
  custom: "自定义",
};

export const RELATION_COLORS: Record<string, string> = {
  prerequisite: "rgb(var(--iris-rgb))",
  contains: "rgb(var(--signal-rgb))",
  causes: "rgb(var(--amber-rgb))",
  contrasts: "rgb(var(--cinnabar-rgb))",
  applies_to: "rgb(var(--sage-rgb))",
  evidence_for: "rgb(var(--signal-rgb))",
  contradicts: "rgb(var(--cinnabar-rgb))",
  related_to: "rgb(var(--muted-rgb))",
  custom: "rgb(var(--faint-rgb))",
};

// 线型承载语义：实线=结构，点线=证据，虚线=对立/弱关联。
export const RELATION_DASH: Record<string, string | undefined> = {
  prerequisite: undefined,
  contains: undefined,
  causes: undefined,
  applies_to: undefined,
  custom: undefined,
  evidence_for: "2 4",
  contrasts: "5 4",
  contradicts: "3 3",
  related_to: "1 5",
};

export const NODE_COLORS: Record<
  string,
  { node: string; dot: string; label: string }
> = {
  signal: {
    node: "border-signal/45 bg-signal/10",
    dot: "bg-signal",
    label: "信号绿",
  },
  amber: { node: "border-amber/45 bg-amber/10", dot: "bg-amber", label: "琥珀" },
  iris: { node: "border-iris/45 bg-iris/10", dot: "bg-iris", label: "鸢尾蓝" },
  sage: { node: "border-sage/50 bg-sage/10", dot: "bg-sage", label: "鼠尾草" },
  cinnabar: {
    node: "border-cinnabar/45 bg-cinnabar/10",
    dot: "bg-cinnabar",
    label: "朱砂",
  },
};

export function masteryLabel(value: string): string {
  return (
    {
      unread: "未读",
      fuzzy: "似懂非懂",
      understood: "已理解",
      teachable: "可讲解",
    }[value] ?? value
  );
}
