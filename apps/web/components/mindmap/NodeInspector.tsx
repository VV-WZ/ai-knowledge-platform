"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import type { MindmapEdge, MindmapNode } from "@/lib/contracts";
import {
  masteryLabel,
  NODE_COLORS,
  NODE_TYPE_LABELS,
  RELATION_LABELS,
} from "@/components/mindmap/layout";

type Props = {
  workspaceId: string;
  node: MindmapNode;
  nodes: MindmapNode[];
  edges: MindmapEdge[];
  onPatch: (patch: Record<string, unknown>) => Promise<unknown> | void;
  registerFlush?: (flush: (() => Promise<unknown>) | null) => void;
  onStartEdit: () => void;
  onAddChild: () => void;
  onAddSibling: () => void;
  onDelete: () => void;
  onSelectEdge: (edgeId: string) => void;
  onOpenHistory: () => void;
};

const MASTERY_OPTIONS = ["unread", "fuzzy", "understood", "teachable"];

export function NodeInspector({
  workspaceId,
  node,
  nodes,
  edges,
  onPatch,
  registerFlush,
  onStartEdit,
  onAddChild,
  onAddSibling,
  onDelete,
  onSelectEdge,
  onOpenHistory,
}: Props) {
  const [content, setContent] = useState(node.content ?? "");
  const [tags, setTags] = useState((node.tags ?? []).join(", "));
  const [link, setLink] = useState(node.link ?? "");
  const [pageId, setPageId] = useState(node.page_id ?? "");
  const [spanId, setSpanId] = useState(node.source_span_id ?? "");
  const pendingRef = useRef<Record<string, unknown>>({});
  const timerRef = useRef<number | null>(null);
  const onPatchRef = useRef(onPatch);
  onPatchRef.current = onPatch;

  const flush = useRef(async (): Promise<unknown> => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const pending = pendingRef.current;
    pendingRef.current = {};
    if (Object.keys(pending).length === 0) return null;
    return onPatchRef.current(pending);
  }).current;

  useEffect(() => {
    registerFlush?.(flush);
    return () => {
      registerFlush?.(null);
      void flush();
    };
  }, [flush, registerFlush]);

  function schedule(patch: Record<string, unknown>) {
    pendingRef.current = { ...pendingRef.current, ...patch };
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      const pending = pendingRef.current;
      pendingRef.current = {};
      timerRef.current = null;
      if (Object.keys(pending).length > 0) onPatch(pending);
    }, 620);
  }

  function scheduleTags(value: string) {
    setTags(value);
    schedule({
      tags: value
        .split(/[,，]/)
        .map((item) => item.trim())
        .filter(Boolean),
    });
  }

  const nodeEdges = edges.filter(
    (edge) => edge.from_node_id === node.id || edge.to_node_id === node.id,
  );

  return (
    <div className="space-y-5">
      <section>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="iris">{NODE_TYPE_LABELS[node.node_type] ?? node.node_type}</Badge>
          <Badge tone="muted">掌握度：{masteryLabel(node.mastery)}</Badge>
          {node.collapsed ? <Badge tone="amber">已折叠</Badge> : null}
        </div>
        <h3 className="mt-2 text-[15px] font-semibold leading-6 text-ink">{node.title}</h3>
        <button
          type="button"
          onClick={onStartEdit}
          className="mt-1 inline-flex items-center gap-1 text-caption text-signal hover:underline"
        >
          <Icon name="command" size={12} />
          编辑节点文字（双击画布节点 / F2）
        </button>
      </section>

      <section className="space-y-1.5">
        <label className="block text-caption font-medium text-muted">备注 / 详细说明</label>
        <textarea
          value={content}
          onChange={(event) => {
            setContent(event.target.value);
            schedule({ content: event.target.value });
          }}
          rows={4}
          placeholder="一句话定义、推导要点或自己的解释"
          className="focus-ring w-full resize-y rounded-sm border border-line bg-surface px-3 py-2 text-small text-ink"
        />
      </section>

      <section className="space-y-1.5">
        <label className="block text-caption font-medium text-muted">标签（逗号分隔）</label>
        <input
          value={tags}
          onChange={(event) => scheduleTags(event.target.value)}
          placeholder="注意力, 核心"
          className="focus-ring h-9 w-full rounded-sm border border-line bg-surface px-3 text-small text-ink"
        />
      </section>

      <section className="space-y-1.5">
        <label className="block text-caption font-medium text-muted">关联链接</label>
        <div className="flex gap-1.5">
          <input
            value={link}
            onChange={(event) => {
              setLink(event.target.value);
              schedule({ link: event.target.value.trim() || null });
            }}
            placeholder="https://…"
            className="focus-ring h-9 min-w-0 flex-1 rounded-sm border border-line bg-surface px-3 text-small text-ink"
          />
          {node.link && node.link.startsWith("http") ? (
            <a
              href={node.link}
              target="_blank"
              rel="noreferrer"
              className="focus-ring inline-flex h-9 w-9 items-center justify-center rounded-sm border border-line text-muted hover:text-ink"
              title="打开链接"
            >
              <Icon name="external" size={15} />
            </a>
          ) : null}
        </div>
      </section>

      <section>
        <p className="text-caption font-medium text-muted">颜色</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onPatch({ color: null })}
            className={cn(
              "focus-ring h-7 rounded-xs border px-2 text-[11px]",
              !node.color ? "border-ink text-ink" : "border-line text-muted",
            )}
          >
            默认
          </button>
          {Object.entries(NODE_COLORS).map(([key, value]) => (
            <button
              key={key}
              type="button"
              onClick={() => onPatch({ color: key })}
              className={cn(
                "focus-ring inline-flex h-7 items-center gap-1.5 rounded-xs border px-2 text-[11px]",
                node.color === key
                  ? "border-ink text-ink"
                  : "border-line text-muted hover:border-line-strong",
              )}
            >
              <span className={cn("h-2 w-2 rounded-full", value.dot)} />
              {value.label}
            </button>
          ))}
        </div>
      </section>

      <section className="grid grid-cols-2 gap-2">
        <label className="space-y-1 text-caption text-muted">
          折叠状态
          <select
            value={node.collapsed ? "collapsed" : "expanded"}
            onChange={(event) => onPatch({ collapsed: event.target.value === "collapsed" })}
            className="focus-ring h-8 w-full rounded-sm border border-line bg-surface px-2 text-small text-ink"
          >
            <option value="expanded">展开</option>
            <option value="collapsed">折叠</option>
          </select>
        </label>
        <label className="space-y-1 text-caption text-muted">
          掌握状态
          <select
            value={node.mastery}
            onChange={(event) => onPatch({ mastery: event.target.value })}
            className="focus-ring h-8 w-full rounded-sm border border-line bg-surface px-2 text-small text-ink"
          >
            {MASTERY_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {masteryLabel(value)}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="space-y-3 border-t border-line pt-4">
        <h4 className="text-caption font-semibold uppercase tracking-wider text-faint">
          证据与关联
        </h4>
        {node.source_span ? (
          <div className="rounded-sm border border-signal/25 bg-signal/5 px-3 py-2">
            <p className="text-caption font-medium text-signal">
              证据锚点 · {node.source_span.kind}
            </p>
            <p className="mt-1 line-clamp-4 text-small text-ink">
              {node.source_span.quote || "该锚点没有引用文本"}
            </p>
            <p className="mono mt-1 truncate text-[10px] text-faint" title={node.source_span.id}>
              {node.source_span.id}
            </p>
          </div>
        ) : (
          <p className="text-caption text-muted">尚未关联 source_span 证据。</p>
        )}
        {node.page ? (
          <Link
            href={`/w/${workspaceId}/explain?page=${node.page.id}`}
            className="flex items-center gap-2 rounded-sm border border-line bg-surface px-3 py-2 text-small text-ink hover:bg-surface-hover"
          >
            <Icon name="presentation" size={15} className="text-iris" />
            <span className="min-w-0 flex-1 truncate">
              第 {node.page.order_index + 1} 页 · {node.page.title}
            </span>
            <Icon name="chevron-right" size={13} className="text-faint" />
          </Link>
        ) : (
          <p className="text-caption text-muted">尚未关联解读页。</p>
        )}

        <div className="space-y-1.5 rounded-sm border border-line bg-paper px-3 py-2">
          <p className="text-caption text-muted">手动关联解读页 / 证据（UUID）</p>
          <input
            value={pageId}
            onChange={(event) => setPageId(event.target.value)}
            placeholder="page_id"
            className="mono focus-ring h-8 w-full rounded-xs border border-line bg-surface px-2 text-[11px] text-ink"
          />
          <input
            value={spanId}
            onChange={(event) => setSpanId(event.target.value)}
            placeholder="source_span_id"
            className="mono focus-ring h-8 w-full rounded-xs border border-line bg-surface px-2 text-[11px] text-ink"
          />
          <div className="flex gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                onPatch({
                  page_id: pageId.trim() || null,
                  source_span_id: spanId.trim() || null,
                })
              }
            >
              应用关联
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setPageId("");
                setSpanId("");
                onPatch({ page_id: null, source_span_id: null });
              }}
            >
              清除
            </Button>
          </div>
          <p className="text-[10px] leading-4 text-faint">
            后端会校验目标属于当前工作区；当前没有页面列表端点，因此使用 ID 关联。
          </p>
        </div>
      </section>

      <section className="space-y-2 border-t border-line pt-4">
        <h4 className="text-caption font-semibold uppercase tracking-wider text-faint">
          跨分支关系线（{nodeEdges.length}）
        </h4>
        {nodeEdges.length === 0 ? (
          <p className="text-caption text-muted">还没有关系线。</p>
        ) : (
          <ul className="space-y-1">
            {nodeEdges.map((edge) => {
              const otherId =
                edge.from_node_id === node.id ? edge.to_node_id : edge.from_node_id;
              const other = nodes.find((item) => item.id === otherId);
              const outgoing = edge.from_node_id === node.id;
              return (
                <li key={edge.id}>
                  <button
                    type="button"
                    onClick={() => onSelectEdge(edge.id)}
                    className="flex w-full items-center gap-1.5 rounded-xs px-1.5 py-1 text-left text-caption text-ink hover:bg-surface-hover"
                  >
                    <span className="mono text-[10px] text-faint">
                      {outgoing ? "→" : "←"}
                    </span>
                    <span className="shrink-0 text-signal">
                      {RELATION_LABELS[edge.relation_type] ?? edge.relation_type}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {other?.title ?? otherId}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="flex flex-wrap gap-1.5 border-t border-line pt-4">
        <Button size="sm" variant="secondary" onClick={onAddChild}>
          <Icon name="plus" size={14} />
          子节点
        </Button>
        <Button size="sm" variant="secondary" onClick={onAddSibling}>
          <Icon name="plus" size={14} />
          同级
        </Button>
        <Button size="sm" variant="ghost" onClick={onOpenHistory}>
          <Icon name="clock" size={14} />
          历史版本
        </Button>
        <Button size="sm" variant="danger" onClick={onDelete}>
          <Icon name="x" size={14} />
          删除
        </Button>
      </section>

      <section className="rounded-sm border border-amber/30 bg-amber/5 px-3 py-2">
        <p className="text-caption font-medium text-ink">尚未实现的能力</p>
        <ul className="mt-1 space-y-0.5 text-[11px] leading-5 text-muted">
          <li>AI 自动生成节点：后端返回 503（模型服务未配置）</li>
          <li>导出 PNG/SVG/PDF/Markdown：后端返回 501</li>
          <li>AI 变更提案：change_proposals 未接入</li>
        </ul>
      </section>
    </div>
  );
}
