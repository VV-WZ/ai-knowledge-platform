"use client";

import Link from "next/link";

import { Icon } from "@/components/icons";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";
import type { Workspace, WorkspaceStats } from "@/lib/contracts";
import { formatDateTime, pipelineLabel, templateLabel } from "@/lib/format";

const ACCENTS = [
  ["var(--signal-rgb)", "var(--iris-rgb)"],
  ["var(--amber-rgb)", "var(--signal-rgb)"],
  ["var(--iris-rgb)", "var(--sage-rgb)"],
  ["var(--sage-rgb)", "var(--amber-rgb)"],
  ["var(--cinnabar-rgb)", "var(--iris-rgb)"],
];

function accentFor(id: string): [string, string] {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) % 997;
  }
  return ACCENTS[hash % ACCENTS.length] as [string, string];
}

function count(stats: WorkspaceStats | null, key: string): string {
  if (!stats) return "—";
  const value = stats.counts[key];
  return typeof value === "number" ? String(value) : "—";
}

export function WorkspaceCard({
  workspace,
  stats,
  view = "grid",
}: {
  workspace: Workspace;
  stats: WorkspaceStats | null;
  view?: "grid" | "list";
}) {
  const [from, to] = accentFor(workspace.id);

  if (view === "list") {
    return (
      <Link
        href={`/w/${workspace.id}/overview`}
        className="focus-ring group flex items-center gap-4 rounded-md border border-line bg-surface px-4 py-3 transition-colors hover:border-line-strong hover:bg-surface-hover"
      >
        <span
          aria-hidden="true"
          className="h-10 w-14 shrink-0 rounded-sm border border-line"
          style={{
            background: `linear-gradient(135deg, rgb(${from} / 0.28), rgb(${to} / 0.12))`,
          }}
        />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="truncate text-[15px] font-semibold text-ink">
              {workspace.name}
            </span>
            <StatusBadge status={workspace.status} showDot={false} />
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-2 text-caption text-muted">
            <Badge>{templateLabel(workspace.template)}</Badge>
            <span>{formatDateTime(workspace.last_activity_at)}</span>
          </span>
        </span>
        <span className="mono hidden shrink-0 gap-3 text-caption text-muted sm:flex">
          <span>资料 {count(stats, "sources")}</span>
          <span>解读 {count(stats, "pages")}</span>
          <span>节点 {count(stats, "mindmap_nodes")}</span>
        </span>
        <Icon
          name="chevron-right"
          size={16}
          className="shrink-0 text-faint transition-transform group-hover:translate-x-0.5"
        />
      </Link>
    );
  }

  return (
    <Link
      href={`/w/${workspace.id}/overview`}
      className="focus-ring group flex flex-col overflow-hidden rounded-md border border-line bg-surface transition-colors duration-120 hover:border-line-strong hover:bg-surface-hover"
    >
      <div
        aria-hidden="true"
        className="h-[84px] border-b border-line"
        style={{
          background: `linear-gradient(135deg, rgb(${from} / 0.3), rgb(${to} / 0.1) 65%, transparent)`,
        }}
      >
        <div className="flex h-full items-end justify-between px-4 pb-2">
          <span className="mono text-[10px] uppercase tracking-wider text-muted">
            {workspace.template}
          </span>
          <StatusBadge status={workspace.status} showDot={false} />
        </div>
      </div>

      <div className="flex flex-1 flex-col px-4 py-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="min-w-0 truncate text-h3 font-semibold text-ink">
            {workspace.name}
          </h3>
          <Icon
            name="arrow-up-right"
            size={15}
            className="mt-1 shrink-0 text-faint transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
          />
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-caption text-muted">
          <Badge>{templateLabel(workspace.template)}</Badge>
          <span>{formatDateTime(workspace.last_activity_at)}</span>
        </p>

        <dl className="mt-4 grid grid-cols-3 gap-x-2 gap-y-2 border-t border-line pt-3 text-caption">
          {[
            ["资料", "sources"],
            ["解读页", "pages"],
            ["节点", "mindmap_nodes"],
            ["问答", "qa_threads"],
            ["问题", "research_issues"],
            ["笔记", "notebooks"],
          ].map(([label, key]) => (
            <div key={key}>
              <dt className="text-faint">{label}</dt>
              <dd className="mono text-small text-ink">{count(stats, key)}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-3 space-y-1.5 border-t border-line pt-3">
          {stats ? (
            (["parse", "index", "deck"] as const).map((key) => (
              <div
                key={key}
                className="flex items-center justify-between text-[11px] text-muted"
              >
                <span>
                  {key === "parse" ? "解析" : key === "index" ? "索引" : "解读"}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1",
                    stats.pipeline[key] === "failed" && "text-cinnabar",
                    stats.pipeline[key] === "ready" && "text-signal",
                  )}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  {pipelineLabel(stats.pipeline[key] ?? "none")}
                </span>
              </div>
            ))
          ) : (
            <p className="text-[11px] text-faint">统计接口不可用</p>
          )}
        </div>
      </div>
    </Link>
  );
}
