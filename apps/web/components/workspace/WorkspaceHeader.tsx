"use client";

import Link from "next/link";

import { Icon } from "@/components/icons";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import type { Workspace, WorkspaceStats } from "@/lib/contracts";
import { formatDateTime, templateLabel } from "@/lib/format";

export function WorkspaceHeader({
  workspace,
  stats,
}: {
  workspace: Workspace;
  stats: WorkspaceStats | null;
}) {
  return (
    <div className="border-b border-line">
      <div className="mx-auto max-w-[1440px] px-4 pb-5 pt-5 md:px-6">
        <div className="mb-3 flex flex-wrap items-center gap-1.5 text-caption text-faint">
          <Link href="/workspaces" className="transition-colors hover:text-ink">
            我的工作区
          </Link>
          <Icon name="chevron-right" size={12} />
          <span className="max-w-[280px] truncate text-muted">{workspace.name}</span>
        </div>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-[26px] font-semibold leading-9 text-ink sm:text-h1">
                {workspace.name}
              </h1>
              <StatusBadge status={workspace.status} />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-caption text-muted">
              <Badge>{templateLabel(workspace.template)}</Badge>
              <span className="inline-flex items-center gap-1">
                <Icon name="clock" size={12} />
                最后活动 {formatDateTime(workspace.last_activity_at)}
              </span>
              <span className="mono">v{workspace.version}</span>
              {stats ? (
                <span className="inline-flex items-center gap-1">
                  <Icon name="layers" size={12} />
                  {stats.counts.sources ?? 0} 份资料 · {stats.counts.pages ?? 0} 页解读 ·{" "}
                  {stats.counts.mindmap_nodes ?? 0} 个节点
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link
              href="/workspaces"
              className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-sm border border-line bg-surface px-3 text-[13px] text-muted transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <Icon name="chevron-left" size={14} />
              全部工作区
            </Link>
            <Link
              href="/settings#readiness"
              className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-sm border border-line bg-surface px-3 text-[13px] text-muted transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <Icon name="activity" size={14} />
              就绪矩阵
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
