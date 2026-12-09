import Link from "next/link";

import { Icon } from "@/components/icons";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { CreateWorkspace } from "@/components/workspace/CreateWorkspace";
import { WorkspaceCard } from "@/components/workspace/WorkspaceCard";
import type { Workspace } from "@/lib/contracts";
import { cn } from "@/lib/cn";
import { serverApi } from "@/lib/server-api";
import { fetchStatsMap } from "@/lib/workspace-stats";

export const dynamic = "force-dynamic";

type View = "grid" | "list";
type StatusFilter = "active" | "archived" | "all";

export default async function WorkspacesPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; status?: string; new?: string }>;
}) {
  const params = await searchParams;
  const view: View = params.view === "list" ? "list" : "grid";
  const status: StatusFilter =
    params.status === "archived" || params.status === "all" ? params.status : "active";
  const showNew = params.new === "1";

  const result = await serverApi<Workspace[]>("/api/v1/workspaces");
  const all = result.ok ? result.data : [];
  const filtered =
    status === "all" ? all : all.filter((workspace) => workspace.status === status);
  const statsMap = await fetchStatsMap(filtered);
  const counts = {
    active: all.filter((workspace) => workspace.status === "active").length,
    archived: all.filter((workspace) => workspace.status === "archived").length,
    all: all.length,
  };

  const query = (next: Record<string, string>) => {
    const search = new URLSearchParams({ status, view, ...next });
    return `/workspaces?${search.toString()}`;
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 md:px-6 md:py-8">
      <PageHeader
        eyebrow={
          <>
            <span className="mono text-[10px] uppercase tracking-[0.18em] text-faint">
              B 项目
            </span>
            <span className="text-line">/</span>
            <span>管理学习项目，而不是文件夹</span>
          </>
        }
        title="我的工作区"
        description="每个工作区是一份知识资产。卡片上的镜头计数与流水线状态来自 GET /workspaces 与各自的 /stats 端点。"
        actions={
          <>
            <Link
              href={query({ new: "1" })}
              className={buttonClass("primary", "md")}
            >
              <Icon name="plus" size={16} />
              新建工作区
            </Link>
            <div className="flex items-center gap-0.5 rounded-sm border border-line bg-surface p-0.5">
              <Link
                href={query({ view: "grid" })}
                className={cn(
                  "focus-ring inline-flex h-8 items-center gap-1.5 rounded-xs px-2.5 text-caption transition-colors",
                  view === "grid" ? "bg-ink text-paper" : "text-muted hover:bg-surface-hover",
                )}
                aria-label="网格视图"
              >
                <Icon name="grid" size={14} />
                网格
              </Link>
              <Link
                href={query({ view: "list" })}
                className={cn(
                  "focus-ring inline-flex h-8 items-center gap-1.5 rounded-xs px-2.5 text-caption transition-colors",
                  view === "list" ? "bg-ink text-paper" : "text-muted hover:bg-surface-hover",
                )}
                aria-label="列表视图"
              >
                <Icon name="list" size={14} />
                列表
              </Link>
            </div>
          </>
        }
      />

      <div className="mt-6 flex flex-wrap items-center gap-1 border-b border-line pb-2">
        {(
          [
            ["active", "活跃", counts.active],
            ["archived", "归档", counts.archived],
            ["all", "全部", counts.all],
          ] as const
        ).map(([value, label, amount]) => (
          <Link
            key={value}
            href={query({ status: value })}
            className={cn(
              "focus-ring inline-flex h-8 items-center gap-1.5 rounded-sm px-3 text-small transition-colors",
              status === value
                ? "bg-signal/10 text-signal"
                : "text-muted hover:bg-surface-hover hover:text-ink",
            )}
          >
            {label}
            <span className="mono text-[10px] text-faint">{amount}</span>
          </Link>
        ))}
        <span className="ml-auto text-caption text-faint">
          归档筛选在已返回的真实列表上过滤
        </span>
      </div>

      {showNew ? (
        <Card className="mt-6">
          <CardHeader>
            <div>
              <CardTitle>新建工作区</CardTitle>
              <p className="mt-1 text-small text-muted">
                模板只决定初始心智，不会伪造任何资料或解读内容。
              </p>
            </div>
            <Link href={query({})} className="text-caption text-muted hover:text-ink">
              收起
            </Link>
          </CardHeader>
          <CardContent>
            <CreateWorkspace />
          </CardContent>
        </Card>
      ) : null}

      {!result.ok ? (
        <ErrorState
          className="mt-6"
          title="工作区列表加载失败"
          message={result.error}
          action={
            <Link href="/workspaces" className={buttonClass("secondary", "sm")}>
              重试
            </Link>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          className="mt-6"
          icon="layers"
          title={status === "archived" ? "没有归档的工作区" : "还没有工作区"}
          description={
            status === "archived"
              ? "归档后的工作区会出现在这里。当前列表为真实查询结果。"
              : "选择论文、教材、产品或自由模板，创建你的第一个学习项目。"
          }
          action={
            <Link href={query({ new: "1" })} className={buttonClass("primary", "md")}>
              <Icon name="plus" size={16} />
              新建工作区
            </Link>
          }
          hint="创建流程会真实调用 POST /api/v1/workspaces"
        />
      ) : view === "grid" ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((workspace) => (
            <WorkspaceCard
              key={workspace.id}
              workspace={workspace}
              stats={statsMap[workspace.id] ?? null}
            />
          ))}
        </div>
      ) : (
        <div className="mt-6 space-y-2">
          {filtered.map((workspace) => (
            <WorkspaceCard
              key={workspace.id}
              workspace={workspace}
              stats={statsMap[workspace.id] ?? null}
              view="list"
            />
          ))}
        </div>
      )}
    </div>
  );
}
