import Link from "next/link";

import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorState } from "@/components/ui/States";
import type { Notebook, Workspace } from "@/lib/contracts";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

export default async function NotebooksPage() {
  const [notebooksResponse, workspacesResponse] = await Promise.all([
    serverApi<Notebook[]>("/api/v1/notebooks"),
    serverApi<Workspace[]>("/api/v1/workspaces"),
  ]);

  if (!notebooksResponse.ok) {
    return <ErrorState title="笔记本加载失败" message={notebooksResponse.error} />;
  }
  const notebooks = notebooksResponse.data;
  const workspaceNames = new Map(
    (workspacesResponse.ok ? workspacesResponse.data : []).map((workspace) => [
      workspace.id,
      workspace.name,
    ]),
  );

  return (
    <div className="mx-auto max-w-5xl px-5 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-[0.2em] text-faint">D 沉淀 / 笔记</p>
          <h1 className="mt-1 font-display text-[26px] font-semibold text-ink">个人笔记本</h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-6 text-muted">
            跨工作区聚合的笔记入口。收藏与拖拽入口位于各工作区的解读页和导图工作台。
          </p>
        </div>
        <Badge tone="muted">{notebooks.length} 本</Badge>
      </div>

      {notebooks.length === 0 ? (
        <EmptyState
          icon="notebook"
          title="还没有笔记本"
          description="进入任意工作区的「笔记」镜，或解读页顶部的智能笔记本投放区，即可创建并收集内容。"
          action={
            <Link
              href="/workspaces"
              className="inline-flex h-9 items-center rounded-sm bg-ink px-4 text-[13px] font-medium text-paper"
            >
              选择工作区
            </Link>
          }
          className="mt-6"
        />
      ) : (
        <div className="mt-6 grid gap-2 md:grid-cols-2">
          {notebooks.map((notebook) => (
            <Link
              key={notebook.id}
              href={`/w/${notebook.workspace_id}/notes?notebook=${notebook.id}`}
              className="group rounded-md border border-line bg-surface px-4 py-3 transition hover:border-signal/40 hover:bg-surface-hover"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-display text-[16px] font-semibold text-ink">
                    {notebook.title}
                  </p>
                  <p className="mt-0.5 truncate text-[10px] text-faint">
                    {workspaceNames.get(notebook.workspace_id) ?? notebook.workspace_id}
                  </p>
                </div>
                <Icon
                  name="arrow-up-right"
                  size={14}
                  className="mt-1 shrink-0 text-faint group-hover:text-signal"
                />
              </div>
              {notebook.description ? (
                <p className="mt-1.5 line-clamp-2 text-[11px] leading-5 text-muted">
                  {notebook.description}
                </p>
              ) : null}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <Badge tone="muted">{notebook.entry_count} 条</Badge>
                <Badge tone="muted">v{notebook.version}</Badge>
                {(notebook.tags ?? []).slice(0, 4).map((tag) => (
                  <Badge key={tag} tone="signal">
                    #{tag}
                  </Badge>
                ))}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
